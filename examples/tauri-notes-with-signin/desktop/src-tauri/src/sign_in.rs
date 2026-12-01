//! Sign in with Spacefast, in the person's own browser.
//!
//! The app is an OAuth app of the team (my.spacefast.com → OAuth apps): a public client, since a
//! desktop app can keep no secret, that proves itself with PKCE (RFC 7636). The app never shows
//! the sign-in itself: the person's browser already has their Spacefast account, their password
//! manager and their passkeys. So the app:
//!
//! 1. opens Spacefast's authorization page in the browser, with a challenge only it can answer;
//! 2. waits on this computer (`127.0.0.1`, a port of its own) for the browser to come back with
//!    a code. Spacefast sends it to the OAuth app's redirect URL, a page the Space serves
//!    (../../backend/sp/app/callback/route.ts), and that page hands it on to this port;
//! 3. hands the code, and the answer to the challenge, to the Space's backend
//!    (../../backend/sp/server.ts `signIn`). The backend trades them for tokens as this app's
//!    OAuth client, asks Spacefast who signed in, and starts a session of its own.
//!
//! The code crosses the browser and that page, and is worth nothing there: only this process
//! holds the PKCE verifier that trades it. And the backend trades it under its own client ID, so
//! a code or a token issued to any other app starts no session here.
//!
//! Only that session is kept. The app never holds a Spacefast token.

use std::net::Ipv4Addr;
use std::time::Duration;

use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use base64::Engine;
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use tauri::{AppHandle, Emitter, Manager, State};
use tauri_plugin_opener::OpenerExt;
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::{TcpListener, TcpStream};
use tokio::time::{sleep, timeout, timeout_at, Instant};
use url::Url;

use crate::space::{ability, offline_or, space_url, Account, Space};

/// Spacefast's OpenID Connect issuer. Its endpoints are read from its discovery document.
const ISSUER: &str = "https://api.spacefast.com/v1/auth";
/// The OAuth app's client ID, set when the app is built (build.rs) as `SPACE_NOTES_CLIENT_ID`.
/// It is public: PKCE, not a secret, proves the app.
const CLIENT_ID: &str = env!("SPACE_NOTES_CLIENT_ID");
/// The redirect URL registered on the OAuth app, when it is not the Space's own callback page:
/// `SPACE_NOTES_REDIRECT_URL`, for a build whose Space is a local `spacepress dev`.
const REDIRECT_URL: &str = env!("SPACE_NOTES_REDIRECT_URL");

/// The redirect URL registered on the OAuth app, to the letter: the Space's callback page.
/// Spacefast's authorization endpoint takes an HTTPS address here.
fn redirect_uri() -> String {
    if REDIRECT_URL.is_empty() {
        format!("{}/callback", space_url())
    } else {
        REDIRECT_URL.to_string()
    }
}

/// Where that page sends the browser on: `http://127.0.0.1:47811/callback`, on this Mac.
const REDIRECT_PORT: u16 = 47811;
/// Who signed in: the account id (`sub`) and the name. No access to anything else.
const SCOPE: &str = "openid profile";

/// How long the person has to finish in the browser.
const WAIT: Duration = Duration::from_secs(600);
/// A browser sends its request at once; anything slower is not one.
const REQUEST_WAIT: Duration = Duration::from_secs(5);
const REQUEST_LIMIT: usize = 8 * 1024;

/// What Spacefast sent the browser back with.
struct Reply {
    state: String,
    code: Option<String>,
    iss: Option<String>,
}

/// Resolves to the account once the person signed in; rejects with a message when the sign-in
/// could not start or did not finish, and with "superseded" when a later call took over.
#[tauri::command]
pub async fn sign_in(app: AppHandle, space: State<'_, Space>) -> Result<Account, String> {
    // One sign-in at a time, and the latest wins: the app cannot see a tab the person closed, so
    // asking again starts over, and calls the one before off.
    let (attempt, mut called_off) = space.begin_sign_in();

    let discovery: Value = space
        .http
        .get(format!("{ISSUER}/.well-known/openid-configuration"))
        .send()
        .await
        .map_err(offline_or)?
        .json()
        .await
        .map_err(|_| "Spacefast did not describe its sign-in.")?;
    let mut authorize = discovery["authorization_endpoint"]
        .as_str()
        .and_then(|url| Url::parse(url).ok())
        .filter(|url| url.scheme() == "https")
        .ok_or("Spacefast did not describe its sign-in.")?;

    // The port is the one the callback page knows, so a sign-in called off a moment ago may still
    // hold it for an instant.
    let mut tries = 0;
    let listener = loop {
        match TcpListener::bind((Ipv4Addr::LOCALHOST, REDIRECT_PORT)).await {
            Ok(listener) => break listener,
            Err(error) if tries == 20 => return Err(format!("Port {REDIRECT_PORT} on this Mac is in use: {error}")),
            Err(_) => {
                tries += 1;
                sleep(Duration::from_millis(50)).await;
            }
        }
    };

    // 1. The browser. `state` ties the answer to this sign-in, and only the holder of `verifier`
    // can trade the code.
    let (state, verifier) = (random(), random());
    let challenge = URL_SAFE_NO_PAD.encode(Sha256::digest(verifier.as_bytes()));
    authorize
        .query_pairs_mut()
        .append_pair("response_type", "code")
        .append_pair("client_id", CLIENT_ID)
        .append_pair("redirect_uri", &redirect_uri())
        .append_pair("scope", SCOPE)
        .append_pair("state", &state)
        .append_pair("code_challenge", &challenge)
        .append_pair("code_challenge_method", "S256")
        // The browser may hold several accounts, or one the person did not mean: they always see
        // which one signs in to the app.
        .append_pair("prompt", "select_account");
    // The welcome screen shows the address too, for when the browser doesn't open.
    let _ = app.emit("sign-in-link", authorize.as_str());
    let _ = app.opener().open_url(authorize.as_str(), None::<&str>);

    // 2. Wait for it to come back. Anything on this computer can knock on the port: a browser
    // asking for an icon, another program. Only the answer to this sign-in carries its state.
    let deadline = Instant::now() + WAIT;
    let (mut stream, reply) = loop {
        let accepted = tokio::select! {
            biased;
            _ = &mut called_off => return Err("superseded".into()),
            accepted = timeout_at(deadline, listener.accept()) => accepted,
        };
        let Ok(accepted) = accepted else {
            return Err("Nobody signed in within ten minutes. Try again.".into());
        };
        let Ok((mut stream, _)) = accepted else { continue };
        // A caller that sends half a request is waited on for a few seconds. Starting over must
        // not wait with it: the sign-in after this one needs the port.
        let reply = tokio::select! {
            biased;
            _ = &mut called_off => return Err("superseded".into()),
            reply = read_reply(&mut stream) => reply,
        };
        match reply {
            Some(reply) if reply.state == state => break (stream, reply),
            _ => answer_browser(&mut stream, "404 Not Found", "text/plain", "Not found.").await,
        }
    };
    // The answer is in: give the port back before the slow part, for the sign-in after this one.
    drop(listener);

    // 3. The backend. Starting over or signing out still calls this off, to the last moment:
    // `finish` keeps the session only while this is the sign-in under way.
    let signed_in = tokio::select! {
        biased;
        _ = &mut called_off => Err("superseded".into()),
        signed_in = finish(&space, attempt, &reply, &verifier) => signed_in,
    };
    // Tell the person in the browser how it went, then bring them back.
    answer_browser(
        &mut stream,
        "200 OK",
        "text/html; charset=utf-8",
        &page(signed_in.is_ok()),
    )
    .await;
    if signed_in.is_ok() {
        if let Some(window) = app.get_webview_window("main") {
            let _ = window.set_focus();
        }
    }
    signed_in
}

/// Step 3: the code and the PKCE verifier for a session on the backend.
async fn finish(space: &Space, attempt: u64, reply: &Reply, verifier: &str) -> Result<Account, String> {
    // The answer names who sent it (RFC 9207): one from anywhere else is not Spacefast's.
    if reply.iss.as_deref().is_some_and(|iss| iss != ISSUER) {
        return Err("The sign-in answer did not come from Spacefast.".into());
    }
    // No code: the person said no, or Spacefast did.
    let code = reply.code.as_deref().ok_or("The sign-in was not approved.")?;

    // The backend trades the code as this app's OAuth client, so Spacefast refuses a code that
    // was issued to any other. It needs the redirect URL the sign-in began with to do it.
    let started = space.http.post(ability("sign-in")).json(&json!({
        "input": { "code": code, "verifier": verifier, "redirectUri": redirect_uri() }
    }));
    let answer = started.send().await.map_err(offline_or)?;
    let status = answer.status().as_u16();
    let session: Value = answer.json().await.unwrap_or_default();
    let (Some(token), true) = (session["session"].as_str(), status < 300) else {
        return Err(match session["message"].as_str() {
            Some(message) => message.to_string(),
            None => format!("The Space refused the sign-in (HTTP {status})."),
        });
    };
    let name = session["name"].as_str().unwrap_or_default().to_string();
    let kept = space.keep(attempt, token.to_string(), name);
    if kept.is_err() {
        // Called off while the backend was answering: the session it started is nobody's.
        space.end(token).await;
    }
    kept
}

/// 32 random bytes as text: a `state`, or a PKCE verifier (43 characters).
fn random() -> String {
    let mut bytes = [0u8; 32];
    getrandom::fill(&mut bytes).expect("the system's random source");
    URL_SAFE_NO_PAD.encode(bytes)
}

/// The browser's request, when it carries Spacefast's answer: `GET /callback?state=...`.
async fn read_reply(stream: &mut TcpStream) -> Option<Reply> {
    let mut head = Vec::new();
    let mut chunk = [0u8; 1024];
    let read = async {
        while !head.windows(4).any(|window| window == b"\r\n\r\n") {
            if head.len() > REQUEST_LIMIT {
                return false;
            }
            match stream.read(&mut chunk).await {
                Ok(0) | Err(_) => return false,
                Ok(count) => head.extend_from_slice(&chunk[..count]),
            }
        }
        true
    };
    if !timeout(REQUEST_WAIT, read).await.unwrap_or(false) {
        return None;
    }
    let head = String::from_utf8_lossy(&head);
    let mut line = head.lines().next()?.split(' ');
    let (method, target) = (line.next()?, line.next()?);
    if method != "GET" || !target.starts_with('/') {
        return None;
    }
    let url = Url::parse(&format!("http://127.0.0.1{target}")).ok()?;
    if url.path() != "/callback" {
        return None;
    }
    let value = |wanted: &str| {
        let found = url.query_pairs().find(|(name, _)| name == wanted);
        found
            .map(|(_, value)| value.into_owned())
            .filter(|value| !value.is_empty())
    };
    Some(Reply {
        state: value("state")?,
        code: value("code"),
        iss: value("iss"),
    })
}

async fn answer_browser(stream: &mut TcpStream, status: &str, content_type: &str, body: &str) {
    let response = format!(
        "HTTP/1.1 {status}\r\nContent-Type: {content_type}\r\nContent-Length: {}\r\nCache-Control: no-store\r\nReferrer-Policy: no-referrer\r\nConnection: close\r\n\r\n{body}",
        body.len()
    );
    let _ = stream.write_all(response.as_bytes()).await;
    let _ = stream.shutdown().await;
}

/// What the person reads in the browser once the app has its answer. The address still shows
/// the code Spacefast sent, so the page clears it.
fn page(signed_in: bool) -> String {
    let (title, lead) = if signed_in {
        (
            "You\u{2019}re signed in",
            "Go back to Space Notes. You can close this tab.",
        )
    } else {
        ("Sign-in didn\u{2019}t finish", "Go back to Space Notes and try again.")
    };
    format!(
        r#"<!doctype html>
<html lang="en">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light dark">
<title>{title}</title>
<style>
body {{ margin: 0; min-height: 100vh; display: grid; place-items: center; font: 17px/1.5 system-ui, sans-serif; }}
main {{ width: min(100% - 48px, 420px); text-align: center; }}
h1 {{ margin: 0 0 8px; font-size: 1.4rem; line-height: 1.2; }}
p {{ margin: 0; opacity: 0.7; }}
</style>
<main>
<h1>{title}</h1>
<p>{lead}</p>
</main>
<script>history.replaceState(null, "", "/");</script>
"#
    )
}
