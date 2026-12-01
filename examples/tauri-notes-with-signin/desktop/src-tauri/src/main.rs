//! Space Notes: a macOS window around a SpacePress app that runs as a Spacefast Space.
//!
//! The window is a SpacePress page (../../backend/sp/app/(app)/desktop), exported as plain files
//! and bundled here. Everything that needs the operating system or the session lives on this
//! side: the Keychain, Sign in with Spacefast in the person's browser, the calls to the Space,
//! and the menu bar.

mod menu;
mod sign_in;
mod space;

fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(window_script())
        .manage(space::Space::load())
        .menu(menu::build)
        .on_menu_event(menu::handle)
        .invoke_handler(tauri::generate_handler![
            menu::sidebar_shown,
            space::account,
            space::sign_out,
            space::call,
            page_log,
            sign_in::sign_in,
        ])
        .run(tauri::generate_context!())
        .expect("Space Notes could not start");
}

/// The shell's script for the window (../src, built by `npm run native`): the bridge to the
/// commands above, and the editor. It runs in the window before the page loads, so the page
/// finds `window.spaceNotes` there when it starts.
fn window_script() -> tauri::plugin::TauriPlugin<tauri::Wry> {
    tauri::plugin::Builder::new("window-script")
        .js_init_script(include_str!("../../gen/native.js").to_string())
        .build()
}

/// What the page reports about itself (../src/shell.ts): `tauri dev` prints it, the way a
/// development server shows a page's errors. A release build drops it.
#[tauri::command]
fn page_log(message: String) {
    #[cfg(debug_assertions)]
    println!("page: {message}");
    #[cfg(not(debug_assertions))]
    drop(message);
}
