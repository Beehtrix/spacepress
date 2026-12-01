//! The Space behind the app: the session, and requests to its backend as the signed-in person.
//!
//! Signing in (sign_in.rs) ends with the backend handing out a session token of its own. It is
//! kept in the macOS Keychain and never reaches the web view: the typed client there builds each
//! request, and this module adds the session to it before sending.

use std::collections::HashMap;
use std::sync::Mutex;
use std::time::Duration;

use reqwest::Method;
use security_framework::passwords::{delete_generic_password, get_generic_password, set_generic_password};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use tauri::State;
use tokio::sync::oneshot;
use url::Url;

/// The Space this app belongs to: the address Spacefast gave ../../backend when it was published.
/// It is set when the app is built (build.rs), as `SPACE_NOTES_URL`.
const SPACE_URL: &str = env!("SPACE_NOTES_URL");
/// The backend's functions (../../backend/sp/server.ts), as the WordPress Abilities they are.
const ABILITIES: &str = "/wp-json/wp-abilities/v1/abilities/tauri-notes/";

const SERVICE: &str = "dev.spacepress.examples.tauri-notes-with-signin";
const ACCOUNT: &str = "session";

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
    /// Calls off the sign-in the person is in the middle of, when sent or dropped.
    pub sign_in: Mutex<Option<oneshot::Sender<()>>>,
}

impl Space {
    /// Read the Keychain once, at launch.
    pub fn load() -> Self {
        let http = reqwest::Client::builder()
            .user_agent(concat!("space-notes/", env!("CARGO_PKG_VERSION")))
            .connect_timeout(Duration::from_secs(10))
            .timeout(Duration::from_secs(30))
            .build()
            .expect("the HTTP client");
        let kept = get_generic_password(SERVICE, ACCOUNT)
            .ok()
            .and_then(|bytes| serde_json::from_slice(&bytes).ok());
        Space {
            http,
            session: Mutex::new(kept),
            sign_in: Mutex::new(None),
        }
    }

    pub fn account(&self) -> Option<Account> {
        let session = self.session.lock().unwrap();
        session.as_ref().map(|session| Account {
            space: space_url(),
            name: session.name.clone(),
        })
    }

    pub fn keep(&self, token: String, name: String) -> Result<Account, String> {
        let session = Session { token, name };
        let bytes = serde_json::to_vec(&session).map_err(|error| error.to_string())?;
        set_generic_password(SERVICE, ACCOUNT, &bytes)
            .map_err(|error| format!("The Keychain refused the session: {error}"))?;
        *self.session.lock().unwrap() = Some(session);
        Ok(self.account().expect("just kept"))
    }

    fn forget(&self) -> Option<Session> {
        let _ = delete_generic_password(SERVICE, ACCOUNT);
        self.session.lock().unwrap().take()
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
    space.account()
}

/// Sign out: end the session on the backend, then forget it here, so the app is signed out even
/// when the Space cannot be reached.
#[tauri::command]
pub async fn sign_out(space: State<'_, Space>) -> Result<(), String> {
    // A sign-in still waiting in the browser must not land after this.
    space.sign_in.lock().unwrap().take();
    if let Some(session) = space.forget() {
        let end = space
            .http
            .post(ability("sign-out"))
            .json(&json!({ "input": { "session": session.token } }));
        let _ = end.send().await;
    }
    Ok(())
}

#[derive(Deserialize)]
pub struct SpaceRequest {
    url: String,
    method: String,
    #[serde(default)]
    headers: HashMap<String, String>,
    body: Option<String>,
}

#[derive(Serialize)]
pub struct SpaceResponse {
    status: u16,
    headers: HashMap<String, String>,
    body: String,
}

/// Headers the page doesn't get to choose.
const OURS: [&str; 4] = ["authorization", "content-length", "cookie", "host"];

/// `fetch` for the typed client in the web view: one of the backend's functions, run as the
/// signed-in person. Each function takes the session as an input; this is where it is added.
#[tauri::command]
pub async fn space_fetch(request: SpaceRequest, space: State<'_, Space>) -> Result<SpaceResponse, String> {
    let mut url = Url::parse(&request.url).map_err(|_| "Not a URL.")?;
    // The session goes to this app's own functions and nowhere else.
    if !request.url.starts_with(&format!("{}{ABILITIES}", space_url())) {
        return Err("Not one of this app's functions.".into());
    }
    let method = Method::from_bytes(request.method.to_uppercase().as_bytes()).map_err(|_| "Not an HTTP method.")?;
    let token = space
        .session
        .lock()
        .unwrap()
        .as_ref()
        .map(|session| session.token.clone());

    // A write sends its input as `{"input": {...}}`; a read sends it as `?input=<JSON>`.
    let mut body = request.body;
    if let Some(token) = token {
        let with_session = |input: Option<&str>| {
            let mut input: Value = input
                .and_then(|text| serde_json::from_str(text).ok())
                .unwrap_or_else(|| json!({}));
            input["session"] = json!(token);
            input
        };
        if let Some(text) = &body {
            let mut sent: Value = serde_json::from_str(text).unwrap_or_else(|_| json!({}));
            sent["input"] = with_session(sent.get("input").map(Value::to_string).as_deref());
            body = Some(sent.to_string());
        } else {
            let kept: Vec<(String, String)> = url
                .query_pairs()
                .into_owned()
                .filter(|(name, _)| name != "input")
                .collect();
            let input = url
                .query_pairs()
                .find(|(name, _)| name == "input")
                .map(|(_, value)| value.into_owned());
            let input = with_session(input.as_deref()).to_string();
            url.query_pairs_mut()
                .clear()
                .extend_pairs(kept)
                .append_pair("input", &input);
        }
    }

    // `tauri dev` prints each request, the way a development server does.
    #[cfg(debug_assertions)]
    let line = format!("{method} {}", url.path());
    let mut call = space.http.request(method, url);
    for (name, value) in &request.headers {
        if !OURS.contains(&name.to_ascii_lowercase().as_str()) {
            call = call.header(name, value);
        }
    }
    if let Some(body) = body {
        call = call.body(body);
    }
    let answer = call.send().await.map_err(offline_or)?;
    let status = answer.status().as_u16();
    #[cfg(debug_assertions)]
    eprintln!("{line} {status}");
    let headers = answer
        .headers()
        .iter()
        .filter_map(|(name, value)| Some((name.to_string(), value.to_str().ok()?.to_string())))
        .collect();
    let body = answer.text().await.map_err(offline_or)?;
    Ok(SpaceResponse { status, headers, body })
}
