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
        println!("cargo:rustc-env={name}={value}");
    }

    tauri_build::build();
}

/// `NAME=value` from an env file: one setting a line, `#` for comments, quotes optional.
fn from_file(file: &str, name: &str) -> Option<String> {
    file.lines().find_map(|line| {
        let (key, value) = line.trim().split_once('=')?;
        (key.trim() == name).then(|| value.trim().trim_matches(['"', '\'']).to_string())
    })
}
