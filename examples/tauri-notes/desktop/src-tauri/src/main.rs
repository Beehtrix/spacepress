//! Tauri Notes: a macOS window around a SpacePress app.
//!
//! The screens (../src) are a web view. Everything that needs the operating system or the site's
//! credential lives here: the Keychain, the sign-in in the person's browser, the requests to
//! WordPress, and the menu bar.

mod menu;
mod session;
mod sign_in;
mod site;

use std::time::Duration;

fn main() {
    let http = reqwest::Client::builder()
        .user_agent(concat!("tauri-notes/", env!("CARGO_PKG_VERSION")))
        .timeout(Duration::from_secs(30))
        .build()
        .expect("the HTTP client");

    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .manage(session::Sessions::load())
        .manage(sign_in::Attempts::default())
        .manage(http)
        .menu(menu::build)
        .on_menu_event(menu::handle)
        .invoke_handler(tauri::generate_handler![
            menu::sidebar_shown,
            session::account,
            sign_in::sign_in,
            sign_in::sign_out,
            site::site_fetch,
            site::open_admin,
        ])
        .run(tauri::generate_context!())
        .expect("Tauri Notes could not start");
}
