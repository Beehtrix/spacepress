// The app is built for one Space and one Sign in with Spacefast app. Which ones is not in the
// source: it comes from the environment when the app is built, or from desktop/.env.local (which
// git ignores; desktop/.env.example lists the names). The README says where each value comes from.
//
// None of them is a secret. They are compiled into the app, so a built app needs no environment.

/// The Space's address, and the OAuth app's client ID.
const REQUIRED: [&str; 2] = ["SPACE_NOTES_URL", "SPACE_NOTES_CLIENT_ID"];
/// The OAuth app's redirect URL, when it is not `<SPACE_NOTES_URL>/callback`.
const OPTIONAL: [&str; 1] = ["SPACE_NOTES_REDIRECT_URL"];

fn main() {
    println!("cargo:rerun-if-changed=../.env.local");
    let file = std::fs::read_to_string("../.env.local").unwrap_or_default();

    for name in REQUIRED.into_iter().chain(OPTIONAL) {
        println!("cargo:rerun-if-env-changed={name}");
        let value = std::env::var(name).ok().or_else(|| from_file(&file, name)).unwrap_or_default();
        // The Space's address is written without its last slash, so paths can follow it. The
        // redirect URL is left to the letter: it must equal the one registered on the OAuth app.
        let value = if name == "SPACE_NOTES_URL" { value.trim().trim_end_matches('/') } else { value.trim() };
        if value.is_empty() && REQUIRED.contains(&name) {
            panic!(
                "{name} is not set. Set it in the environment or in desktop/.env.local \
                 (copy desktop/.env.example); the README lists the settings."
            );
        }
        // The sign-in code and the session travel to the Space's address, so it is HTTPS. Plain
        // HTTP is for a `spacepress dev` on this computer only.
        if name == "SPACE_NOTES_URL" && !(value.starts_with("https://") || is_local(value)) {
            panic!("{name} must be an https:// address, or http:// on localhost for local development: {value}");
        }
        println!("cargo:rustc-env={name}={value}");
    }

    // The shell's script for the window, which src/main.rs compiles in.
    println!("cargo:rerun-if-changed=../gen/native.js");
    if !std::path::Path::new("../gen/native.js").exists() {
        panic!("desktop/gen/native.js is missing. Run `npm run native` in desktop/ (`npm run tauri build` does).");
    }

    tauri_build::build();
}

/// `http://localhost`, `http://127.0.0.1` or `http://[::1]`, with or without a port and a path.
fn is_local(url: &str) -> bool {
    let Some(rest) = url.strip_prefix("http://") else { return false };
    let authority = rest.split('/').next().unwrap_or_default();
    let host = match authority.strip_prefix('[') {
        Some(bracketed) => bracketed.split(']').next().unwrap_or_default(),
        None => authority.split(':').next().unwrap_or_default(),
    };
    !authority.contains('@') && matches!(host, "localhost" | "127.0.0.1" | "::1")
}

/// `NAME=value` from an env file: one setting a line, `#` for comments, quotes optional.
fn from_file(file: &str, name: &str) -> Option<String> {
    file.lines().find_map(|line| {
        let (key, value) = line.trim().split_once('=')?;
        (key.trim() == name).then(|| value.trim().trim_matches(['"', '\'']).to_string())
    })
}
