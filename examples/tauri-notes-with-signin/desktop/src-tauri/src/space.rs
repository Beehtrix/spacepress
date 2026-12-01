//! The Space behind the app: the session, and requests to its backend as the signed-in person.
//!
//! Signing in (sign_in.rs) ends with the backend handing out a session token of its own. It is
//! kept in the macOS Keychain and never reaches the web view: the typed client there builds each
//! request, and this module adds the session to it before sending.

use std::collections::HashMap;
use std::sync::Mutex;
use std::time::Duration;

use security_framework::passwords::{delete_generic_password, get_generic_password, set_generic_password};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use tauri::State;
use tokio::sync::oneshot;

/// The Space this app belongs to: the address Spacefast gave ../../backend when it was published.
/// It is set when the app is built (build.rs), as `SPACE_NOTES_URL`.
const SPACE_URL: &str = env!("SPACE_NOTES_URL");
/// The backend's functions (../../backend/sp/server.ts), as the WordPress Abilities they are.
const ABILITIES: &str = "/wp-json/wp-abilities/v1/abilities/tauri-notes/";

/// `errSecItemNotFound`: there was no item to delete.
const ITEM_NOT_FOUND: i32 = -25300;

/// The Keychain item: one per Space, named by the Space's address. A build for another Space, a
/// local `spacepress dev` included, never reads this one's session or sends it there.
const SERVICE: &str = "dev.spacepress.examples.tauri-notes-with-signin";

/// The Space's address.
pub fn space_url() -> String {
    SPACE_URL.to_string()
}

/// One of the backend's functions, as an address: `sign-in`, `list-notes`, ...
pub fn ability(name: &str) -> String {
    format!("{}{ABILITIES}{name}/run", space_url())
}

#[derive(Clone, Serialize, Deserialize)]
pub struct Session {
    /// The backend's session token. It stays on this side of the bridge.
    token: String,
    name: String,
}

/// The signed-in person, as the screens may know them.
#[derive(Serialize)]
pub struct Account {
    /// The Space's address.
    pub space: String,
    pub name: String,
}

pub struct Space {
    pub http: reqwest::Client,
    session: Mutex<Option<Session>>,
    sign_in: Mutex<SignIn>,
}

/// The sign-in the person is in the middle of, if any.
#[derive(Default)]
struct SignIn {
    /// Counts sign-ins begun and called off. Only the one whose number this still is may finish.
    attempt: u64,
    /// Calls that sign-in off, when dropped.
    call_off: Option<oneshot::Sender<()>>,
}

impl Space {
    /// Read the Keychain once, at launch.
    pub fn load() -> Self {
        let http = reqwest::Client::builder()
            .user_agent(concat!("space-notes/", env!("CARGO_PKG_VERSION")))
            // The session rides in the body of each call. A redirect that keeps the body would
            // carry it wherever the answer points, so none is followed: the Space's functions
            // and Spacefast's sign-in answer where they are asked.
            .redirect(reqwest::redirect::Policy::none())
            .connect_timeout(Duration::from_secs(10))
            .timeout(Duration::from_secs(30))
            .build()
            .expect("the HTTP client");
        let kept = get_generic_password(SERVICE, SPACE_URL)
            .ok()
            .and_then(|bytes| serde_json::from_slice(&bytes).ok());
        Space {
            http,
            session: Mutex::new(kept),
            sign_in: Mutex::default(),
        }
    }

    /// Begin a sign-in, calling off the one before: the latest wins. Answers with this one's
    /// number, for `keep`, and with what resolves when it is called off in turn.
    pub fn begin_sign_in(&self) -> (u64, oneshot::Receiver<()>) {
        let (call_off, called_off) = oneshot::channel();
        let mut sign_in = self.sign_in.lock().unwrap();
        sign_in.attempt += 1;
        sign_in.call_off = Some(call_off);
        (sign_in.attempt, called_off)
    }

    /// Call off the sign-in under way, wherever it has got to.
    pub fn call_off_sign_in(&self) {
        let mut sign_in = self.sign_in.lock().unwrap();
        sign_in.attempt += 1;
        sign_in.call_off = None;
    }

    pub fn account(&self) -> Option<Account> {
        let session = self.session.lock().unwrap();
        session.as_ref().map(|session| Account {
            space: space_url(),
            name: session.name.clone(),
        })
    }

    /// Keep the session sign-in number `attempt` ended with, unless that sign-in was called off
    /// meanwhile (by a later one, or by signing out): then nothing is kept, and the answer is
    /// "superseded". Checking and keeping happen under one lock, so neither can slip between.
    pub fn keep(&self, attempt: u64, token: String, name: String) -> Result<Account, String> {
        let mut sign_in = self.sign_in.lock().unwrap();
        if sign_in.attempt != attempt {
            return Err("superseded".into());
        }
        let session = Session { token, name };
        let bytes = serde_json::to_vec(&session).map_err(|error| error.to_string())?;
        set_generic_password(SERVICE, SPACE_URL, &bytes)
            .map_err(|error| format!("The Keychain refused the session: {error}"))?;
        *self.session.lock().unwrap() = Some(session);
        sign_in.call_off = None;
        Ok(self.account().expect("just kept"))
    }

    /// Forget the session on this Mac. If the Keychain will not let go of it, nothing is
    /// forgotten: the app would otherwise look signed out and be signed in again at next launch.
    fn forget(&self) -> Result<Option<Session>, String> {
        match delete_generic_password(SERVICE, SPACE_URL) {
            Ok(()) => {}
            Err(error) if error.code() == ITEM_NOT_FOUND => {}
            Err(error) => return Err(format!("The Keychain kept the session: {error}")),
        }
        Ok(self.session.lock().unwrap().take())
    }

    /// End a session on the backend. Signing out does, and so does a sign-in that was called off
    /// after the backend had already started one.
    pub async fn end(&self, token: &str) {
        let end = self.http.post(ability("sign-out")).json(&json!({ "input": { "session": token } }));
        let _ = end.send().await;
    }
}

pub fn offline_or(error: reqwest::Error) -> String {
    if error.is_connect() || error.is_timeout() {
        "offline".into()
    } else {
        error.to_string()
    }
}

/// The signed-in account, or `null`. Asks nobody: a session the backend has ended shows as a
/// 401 on the first request, and the screens sign out then.
#[tauri::command]
pub fn account(space: State<'_, Space>) -> Option<Account> {
    let account = space.account();
    // `tauri dev` says who the window starts as, next to the calls it prints.
    #[cfg(debug_assertions)]
    println!("account: {}", account.as_ref().map_or("signed out", |account| account.name.as_str()));
    account
}

/// Sign out: forget the session here, then end it on the backend. Forgetting comes first, so the
/// app is signed out even when the Space cannot be reached; the session it could not end there
/// is one nobody holds any more, and runs out by itself.
#[tauri::command]
pub async fn sign_out(space: State<'_, Space>) -> Result<(), String> {
    // A sign-in still under way must not land after this, wherever it has got to.
    space.call_off_sign_in();
    if let Some(session) = space.forget()? {
        space.end(&session.token).await;
    }
    Ok(())
}

#[derive(Serialize)]
pub struct SpaceResponse {
    status: u16,
    headers: HashMap<String, String>,
    body: String,
}

/// One call of the page to the backend: a function of ../../backend/sp/server.ts, by the name of
/// its Ability (`list-notes`, `save-note`, ...), run as the signed-in person.
///
/// The page names the function and gives its input. The address is this side's to know, and so
/// is the session: each function takes it as an input, and this is where it is added. It only
/// ever travels in a request's body, which is why every function is called with POST.
#[tauri::command]
pub async fn call(name: String, body: Option<String>, space: State<'_, Space>) -> Result<SpaceResponse, String> {
    let named = !name.is_empty() && name.bytes().all(|byte| byte.is_ascii_lowercase() || byte.is_ascii_digit() || byte == b'-');
    if !named {
        return Err("Not one of this app's functions.".into());
    }
    let token = space
        .session
        .lock()
        .unwrap()
        .as_ref()
        .map(|session| session.token.clone());

    // A call sends its input as `{"input": {...}}`.
    let mut sent: Value = body
        .as_deref()
        .and_then(|text| serde_json::from_str(text).ok())
        .unwrap_or_else(|| json!({}));
    if !sent["input"].is_object() {
        sent["input"] = json!({});
    }
    if let Some(token) = token {
        sent["input"]["session"] = json!(token);
    }

    // `tauri dev` prints each call, the way a development server does.
    #[cfg(debug_assertions)]
    let line = format!("POST {name}");
    let answer = space.http.post(ability(&name)).json(&sent).send().await.map_err(offline_or)?;
    let status = answer.status().as_u16();
    #[cfg(debug_assertions)]
    println!("{line} {status}");
    let mut headers = HashMap::new();
    if let Some(kind) = answer.headers().get("content-type").and_then(|value| value.to_str().ok()) {
        headers.insert("content-type".to_string(), kind.to_string());
    }
    let body = answer.text().await.map_err(offline_or)?;
    Ok(SpaceResponse { status, headers, body })
}
