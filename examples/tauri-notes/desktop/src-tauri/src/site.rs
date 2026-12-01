//! Requests to the site, as the signed-in person. The typed client in the web view builds each
//! request; this side adds the credential and sends it, so the page needs no network access of
//! its own and no cross-origin rules apply.

use std::collections::HashMap;

use reqwest::Method;
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, State};
use tauri_plugin_opener::OpenerExt;
use url::Url;

use crate::session::Sessions;

#[derive(Deserialize)]
pub struct SiteRequest {
    url: String,
    method: String,
    #[serde(default)]
    headers: HashMap<String, String>,
    body: Option<String>,
}

#[derive(Serialize)]
pub struct SiteResponse {
    status: u16,
    headers: HashMap<String, String>,
    body: String,
}

/// Headers the page doesn't get to choose.
const OURS: [&str; 3] = ["authorization", "cookie", "host"];

#[tauri::command]
pub async fn site_fetch(
    request: SiteRequest,
    sessions: State<'_, Sessions>,
    http: State<'_, reqwest::Client>,
) -> Result<SiteResponse, String> {
    let session = sessions.current().ok_or("signed-out")?;
    // The credential goes to the signed-in site and nowhere else.
    let url = Url::parse(&request.url).map_err(|_| "Not a URL.")?;
    let site = Url::parse(&session.rest).map_err(|_| "signed-out")?;
    if url.origin() != site.origin() {
        return Err(format!(
            "{} is not the signed-in site.",
            url.origin().ascii_serialization()
        ));
    }
    let method = Method::from_bytes(request.method.to_uppercase().as_bytes()).map_err(|_| "Not an HTTP method.")?;

    let mut call = http
        .request(method, url)
        .basic_auth(&session.user, Some(&session.password));
    for (name, value) in &request.headers {
        if !OURS.contains(&name.to_lowercase().as_str()) {
            call = call.header(name, value);
        }
    }
    if let Some(body) = request.body {
        call = call.body(body);
    }
    let answer = call.send().await.map_err(|_| "offline")?;

    let status = answer.status().as_u16();
    // `tauri dev` prints each request, the way a development server does.
    #[cfg(debug_assertions)]
    eprintln!("{} {} {status}", request.method.to_uppercase(), answer.url().path());
    let headers = answer
        .headers()
        .iter()
        .filter_map(|(name, value)| Some((name.to_string(), value.to_str().ok()?.to_string())))
        .collect();
    let body = answer.text().await.map_err(|_| "offline")?;
    Ok(SiteResponse { status, headers, body })
}

/// Open SpacePress Admin for the signed-in site in the person's browser.
#[tauri::command]
pub fn open_admin(app: AppHandle, sessions: State<'_, Sessions>) -> Result<(), String> {
    let session = sessions.current().ok_or("signed-out")?;
    let admin = format!("{}/wp-admin/new/", session.site.trim_end_matches('/'));
    app.opener().open_url(admin, None::<&str>).map_err(|e| e.to_string())
}
