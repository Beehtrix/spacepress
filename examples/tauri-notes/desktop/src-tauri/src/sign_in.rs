//! Signing in, in the person's own browser.
//!
//! WordPress has a screen for this: Authorize Application. The app opens it in the browser, the
//! person approves there (signing in to the site however they normally do), and WordPress sends
//! a new application password to a callback only this app is listening on. The app never sees
//! the person's own password, and the application password can be revoked on its own, from
//! their WordPress profile or by signing out here.

use std::sync::atomic::{AtomicU64, Ordering};
use std::time::Duration;

use reqwest::header::LINK;
use serde_json::Value;
use tauri::{AppHandle, Emitter, Manager, State};
use tauri_plugin_opener::OpenerExt;
use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader};
use tokio::net::TcpListener;
use tokio::time::timeout;
use url::Url;
use uuid::Uuid;

use crate::session::{Account, Session, Sessions};

/// The name the person sees on the approval screen and in their list of application passwords.
const APP_NAME: &str = "Tauri Notes";
/// Identifies this app to WordPress, so a new sign-in can be told from another app's.
const APP_ID: &str = "6f1d9c0e-52a7-4f3b-9a3e-0b6c5d1e7a42";
const WAIT: Duration = Duration::from_secs(600);

/// Counts sign-ins: a second click starts over, and the first answer is then dropped.
#[derive(Default)]
pub struct Attempts(AtomicU64);

#[tauri::command]
pub async fn sign_in(
    site: String,
    app: AppHandle,
    sessions: State<'_, Sessions>,
    attempts: State<'_, Attempts>,
    http: State<'_, reqwest::Client>,
) -> Result<Account, String> {
    let mine = attempts.0.fetch_add(1, Ordering::SeqCst) + 1;
    let site = normalize(&site)?;
    let found = discover(&http, &site).await?;

    // The callback: a port on this machine that only this sign-in knows the `state` of.
    let listener = TcpListener::bind(("127.0.0.1", 0))
        .await
        .map_err(|e| format!("Can't listen on 127.0.0.1: {e}"))?;
    let port = listener.local_addr().map_err(|e| e.to_string())?.port();
    let state = Uuid::new_v4().simple().to_string();
    let callback = format!("http://127.0.0.1:{port}/callback?state={state}");

    let mut approve = found.authorize.clone();
    approve
        .query_pairs_mut()
        .append_pair("app_name", APP_NAME)
        .append_pair("app_id", APP_ID)
        .append_pair("success_url", &callback);
    // The welcome screen shows the link too, for when the browser doesn't open.
    let _ = app.emit("sign-in-link", approve.as_str());
    let _ = app.opener().open_url(approve.as_str(), None::<&str>);

    let (user, password) = timeout(WAIT, wait(&listener, &state))
        .await
        .map_err(|_| "No approval arrived in 10 minutes. Try again.")??;
    if attempts.0.load(Ordering::SeqCst) != mine {
        return Err("superseded".into());
    }

    // Use the new credential once before keeping it. SpacePress scopes an application password:
    // it only reads, until the person ticks "Allow writes" on the approval screen.
    let scope = ask(
        &http,
        &found.rest,
        "wp/v2/users/me/application-passwords/introspect",
        &user,
        &password,
    )
    .await
    .map_err(|problem| format!("{site} did not accept the new credential ({problem})."))?;
    if scope["sp_scope"].is_object() && scope["sp_scope"]["write"] != true {
        return Err(format!(
            "{APP_NAME} saves your notes, so it needs \u{201c}Allow writes\u{201d}. Sign in again and tick it before you approve."
        ));
    }
    // The person's name, for the sidebar. Without it their username does.
    let me = ask(&http, &found.rest, "wp/v2/users/me", &user, &password)
        .await
        .unwrap_or_default();
    let name = me["name"]
        .as_str()
        .filter(|name| !name.is_empty())
        .unwrap_or(&user)
        .to_string();

    let session = Session {
        site,
        rest: found.rest,
        user,
        name,
        password,
    };
    let account = Account::from(&session);
    sessions.save(session)?;
    // The person is in their browser: bring them back.
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.set_focus();
    }
    Ok(account)
}

/// Sign out: forget the application password. It stays listed under Application Passwords in the
/// person's WordPress profile until they revoke it there: SpacePress lets no scoped credential
/// change application passwords, its own included.
#[tauri::command]
pub fn sign_out(sessions: State<'_, Sessions>) {
    sessions.clear();
}

/// One signed read of the site's REST API.
async fn ask(http: &reqwest::Client, rest: &str, route: &str, user: &str, password: &str) -> Result<Value, String> {
    let answer = http
        .get(format!("{rest}{route}"))
        .basic_auth(user, Some(password))
        .send()
        .await
        .map_err(|error| error.to_string())?;
    let status = answer.status();
    if !status.is_success() {
        return Err(format!("HTTP {}", status.as_u16()));
    }
    answer.json().await.map_err(|error| error.to_string())
}

/// `localhost:8896` → `http://localhost:8896`, `example.com` → `https://example.com`.
fn normalize(site: &str) -> Result<String, String> {
    let site = site.trim().trim_end_matches('/');
    if site.is_empty() {
        return Err("Enter your site's address.".into());
    }
    let local = ["localhost", "127.0.0.1", "[::1]"]
        .iter()
        .any(|host| site.starts_with(host));
    let with_scheme = match site.split_once("://") {
        Some(_) => site.to_string(),
        None if local => format!("http://{site}"),
        None => format!("https://{site}"),
    };
    let url = Url::parse(&with_scheme).map_err(|_| format!("{site} is not an address."))?;
    if !matches!(url.scheme(), "http" | "https") || url.host_str().is_none() {
        return Err(format!("{site} is not a web address."));
    }
    Ok(with_scheme)
}

struct Found {
    /// The REST root, ending in `/`.
    rest: String,
    /// The Authorize Application screen.
    authorize: Url,
}

/// Ask the site where its REST API is and whether it runs this app's backend.
async fn discover(http: &reqwest::Client, site: &str) -> Result<Found, String> {
    let page = http.get(site).send().await.map_err(|_| unreachable(site))?;
    // WordPress names its REST root on every page: `Link: <…/wp-json/>; rel="https://api.w.org/"`.
    let rest = page
        .headers()
        .get_all(LINK)
        .iter()
        .filter_map(|value| value.to_str().ok())
        .flat_map(|value| value.split(','))
        .find(|link| link.contains("rel=\"https://api.w.org/\""))
        .and_then(|link| link.split_once('<')?.1.split_once('>'))
        .map(|(rest, _)| rest.to_string())
        .ok_or_else(|| format!("{site} is not a WordPress site."))?;
    let same_site = Url::parse(&rest).ok().map(|url| url.origin()) == Url::parse(site).ok().map(|url| url.origin());
    if !same_site {
        return Err(format!("{site} serves its API from another address."));
    }

    let index: Value = http
        .get(&rest)
        .send()
        .await
        .map_err(|_| unreachable(site))?
        .json()
        .await
        .map_err(|_| format!("{site} did not describe its API."))?;
    let namespaces = index["namespaces"].as_array().cloned().unwrap_or_default();
    if !namespaces.iter().any(|namespace| namespace == "spacepress/v1") {
        return Err(format!(
            "{site} doesn't run SpacePress. Start the backend with `spacepress dev`."
        ));
    }
    let authorize = index["authentication"]["application-passwords"]["endpoints"]["authorization"]
        .as_str()
        .and_then(|url| Url::parse(url).ok())
        .filter(|url| matches!(url.scheme(), "http" | "https"))
        .ok_or_else(|| {
            format!("{site} does not accept application passwords. WordPress turns them on only over HTTPS (or on a local site).")
        })?;
    Ok(Found { rest, authorize })
}

/// Wait for WordPress's redirect to the callback and answer the browser. Anything else that
/// reaches the port (a favicon, a wrong `state`) is answered and ignored.
async fn wait(listener: &TcpListener, state: &str) -> Result<(String, String), String> {
    loop {
        let (mut stream, _) = listener
            .accept()
            .await
            .map_err(|e| format!("The local callback failed: {e}"))?;
        let mut line = String::new();
        let read = timeout(Duration::from_secs(5), BufReader::new(&mut stream).read_line(&mut line)).await;
        if !matches!(read, Ok(Ok(_))) {
            continue;
        }
        let target = line.split_whitespace().nth(1).unwrap_or("");
        let request = Url::parse(&format!("http://127.0.0.1{target}")).ok();
        let query = |name: &str| {
            let pairs = request.as_ref()?.query_pairs();
            pairs.into_owned().find(|(key, _)| key == name).map(|(_, value)| value)
        };
        let ours =
            request.as_ref().is_some_and(|url| url.path() == "/callback") && query("state").as_deref() == Some(state);
        let outcome = match (ours, query("user_login"), query("password")) {
            (false, ..) => None,
            (true, Some(user), Some(password)) => Some(Ok((user, password))),
            (true, ..) => Some(Err("The request was not approved on the site.".to_string())),
        };
        let (status, text) = match &outcome {
            Some(Ok(_)) => (
                "200 OK",
                "Signed in. You can close this tab and go back to Tauri Notes.",
            ),
            Some(Err(_)) => ("200 OK", "The request was not approved. You can close this tab."),
            None => ("404 Not Found", "Nothing here."),
        };
        let body = format!("<!doctype html><meta charset=\"utf-8\"><title>{APP_NAME}</title><p>{text}</p>");
        let answer = format!(
            "HTTP/1.1 {status}\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: {}\r\nCache-Control: no-store\r\nReferrer-Policy: no-referrer\r\nConnection: close\r\n\r\n{body}",
            body.len()
        );
        let _ = stream.write_all(answer.as_bytes()).await;
        let _ = stream.shutdown().await;
        if let Some(outcome) = outcome {
            return outcome;
        }
    }
}

fn unreachable(site: &str) -> String {
    format!("Can't reach {site}. Check the address and your connection.")
}
