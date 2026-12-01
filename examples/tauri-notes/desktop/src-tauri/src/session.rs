//! Who is signed in. The session is one item in the macOS Keychain, so it survives a restart and
//! never sits in a file or in the web view's storage.

use std::sync::Mutex;

use security_framework::passwords::{delete_generic_password, get_generic_password, set_generic_password};
use serde::{Deserialize, Serialize};
use tauri::State;

const SERVICE: &str = "dev.spacepress.examples.tauri-notes";
const ACCOUNT: &str = "session";

#[derive(Clone, Serialize, Deserialize)]
pub struct Session {
    /// The site's address, as the person gave it.
    pub site: String,
    /// Its REST root, as WordPress names it: `https://example.test/wp-json/`.
    pub rest: String,
    pub user: String,
    pub name: String,
    /// The WordPress application password. It never crosses into the web view.
    pub password: String,
}

/// What the screens may know about the session.
#[derive(Serialize)]
pub struct Account {
    pub site: String,
    pub rest: String,
    pub user: String,
    pub name: String,
}

impl From<&Session> for Account {
    fn from(session: &Session) -> Self {
        Account {
            site: session.site.clone(),
            rest: session.rest.clone(),
            user: session.user.clone(),
            name: session.name.clone(),
        }
    }
}

pub struct Sessions(Mutex<Option<Session>>);

impl Sessions {
    /// Read the Keychain once, at launch. No item, or one this version can't read, is signed out.
    pub fn load() -> Self {
        let kept = get_generic_password(SERVICE, ACCOUNT)
            .ok()
            .and_then(|bytes| serde_json::from_slice(&bytes).ok());
        Sessions(Mutex::new(kept))
    }

    pub fn current(&self) -> Option<Session> {
        self.0.lock().unwrap().clone()
    }

    pub fn save(&self, session: Session) -> Result<(), String> {
        let bytes = serde_json::to_vec(&session).map_err(|e| e.to_string())?;
        set_generic_password(SERVICE, ACCOUNT, &bytes).map_err(|e| format!("The Keychain refused the session: {e}"))?;
        *self.0.lock().unwrap() = Some(session);
        Ok(())
    }

    pub fn clear(&self) {
        let _ = delete_generic_password(SERVICE, ACCOUNT);
        *self.0.lock().unwrap() = None;
    }
}

/// The signed-in account, or `null`.
#[tauri::command]
pub fn account(sessions: State<'_, Sessions>) -> Option<Account> {
    sessions.current().as_ref().map(Account::from)
}
