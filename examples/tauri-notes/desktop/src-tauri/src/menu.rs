//! The macOS menu bar: the standard menus, plus New Note, Find and Hide Sidebar for the screens.

use tauri::menu::{AboutMetadata, Menu, MenuEvent, MenuItem, PredefinedMenuItem, Submenu};
use tauri::menu::{HELP_SUBMENU_ID, WINDOW_SUBMENU_ID};
use tauri::{AppHandle, Emitter, Manager, State, Wry};

/// Items the screens act on: they arrive there as a `menu` event carrying the id.
const NEW_NOTE: &str = "new-note";
const FIND: &str = "find";
const TOGGLE_SIDEBAR: &str = "toggle-sidebar";

/// View > Hide Sidebar, kept so its title can follow the sidebar.
pub struct SidebarItem(MenuItem<Wry>);

pub fn build(app: &AppHandle) -> tauri::Result<Menu<Wry>> {
    let separator = || PredefinedMenuItem::separator(app);

    let app_menu = Submenu::with_items(
        app,
        "Tauri Notes",
        true,
        &[
            &PredefinedMenuItem::about(app, None, Some(AboutMetadata::default()))?,
            &separator()?,
            &PredefinedMenuItem::services(app, None)?,
            &separator()?,
            &PredefinedMenuItem::hide(app, None)?,
            &PredefinedMenuItem::hide_others(app, None)?,
            &PredefinedMenuItem::show_all(app, None)?,
            &separator()?,
            &PredefinedMenuItem::quit(app, None)?,
        ],
    )?;
    let file = Submenu::with_items(
        app,
        "File",
        true,
        &[
            &MenuItem::with_id(app, NEW_NOTE, "New Note", true, Some("CmdOrCtrl+N"))?,
            &separator()?,
            &PredefinedMenuItem::close_window(app, None)?,
        ],
    )?;
    let edit = Submenu::with_items(
        app,
        "Edit",
        true,
        &[
            &PredefinedMenuItem::undo(app, None)?,
            &PredefinedMenuItem::redo(app, None)?,
            &separator()?,
            &PredefinedMenuItem::cut(app, None)?,
            &PredefinedMenuItem::copy(app, None)?,
            &PredefinedMenuItem::paste(app, None)?,
            &PredefinedMenuItem::select_all(app, None)?,
            &separator()?,
            &MenuItem::with_id(app, FIND, "Find", true, Some("CmdOrCtrl+F"))?,
        ],
    )?;
    let sidebar = MenuItem::with_id(app, TOGGLE_SIDEBAR, "Hide Sidebar", true, Some("Ctrl+Cmd+S"))?;
    app.manage(SidebarItem(sidebar.clone()));
    let view = Submenu::with_items(
        app,
        "View",
        true,
        &[&sidebar, &separator()?, &PredefinedMenuItem::fullscreen(app, None)?],
    )?;
    let window = Submenu::with_id_and_items(
        app,
        WINDOW_SUBMENU_ID,
        "Window",
        true,
        &[
            &PredefinedMenuItem::minimize(app, None)?,
            &PredefinedMenuItem::maximize(app, None)?,
            &separator()?,
            &PredefinedMenuItem::bring_all_to_front(app, None)?,
        ],
    )?;
    // An empty Help menu still gets the system's menu search field.
    let help = Submenu::with_id(app, HELP_SUBMENU_ID, "Help", true)?;

    Menu::with_items(app, &[&app_menu, &file, &edit, &view, &window, &help])
}

pub fn handle(app: &AppHandle, event: MenuEvent) {
    let id = event.id().as_ref();
    #[cfg(debug_assertions)]
    eprintln!("menu: {id}");
    if id == NEW_NOTE || id == FIND || id == TOGGLE_SIDEBAR {
        let _ = app.emit("menu", id);
    }
}

/// The screens say whether the sidebar shows: the menu item names what it will do next.
#[tauri::command]
pub fn sidebar_shown(shown: bool, item: State<'_, SidebarItem>) {
    let _ = item.0.set_text(if shown { "Hide Sidebar" } else { "Show Sidebar" });
}
