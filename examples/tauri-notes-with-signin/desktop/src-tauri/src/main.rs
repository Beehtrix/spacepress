//! Space Notes: a macOS window around a SpacePress app that runs as a Spacefast Space.
//!
//! The screens (../src) are a web view. Everything that needs the operating system or the
//! session lives here: the Keychain, Sign in with Spacefast in the person's browser, the requests
//! to the Space, and the menu bar.

mod menu;
mod sign_in;
mod space;

fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .manage(space::Space::load())
        .menu(menu::build)
        .on_menu_event(menu::handle)
        .invoke_handler(tauri::generate_handler![
            menu::sidebar_shown,
            space::account,
            space::sign_out,
            space::space_fetch,
            sign_in::sign_in,
        ])
        .run(tauri::generate_context!())
        .expect("Space Notes could not start");
}
