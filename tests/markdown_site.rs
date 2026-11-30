//! A folder of Markdown files and nothing else builds as a SpacePress site (src/markdown_site.rs):
//! no `spacepress.config.ts`, no `package.json`, no `sp/`, and nothing in the folder runs as code.

use std::path::Path;
use std::process::Command;

fn first() -> Command {
    Command::new(env!("CARGO_BIN_EXE_spacepress"))
}

fn text(bytes: &[u8]) -> String {
    String::from_utf8_lossy(bytes).into_owned()
}

#[test]
fn a_folder_of_markdown_builds_as_a_site_of_wordpress_pages() {
    let dir = tempfile::tempdir().unwrap();
    let project = dir.path().join("field-notes");
    std::fs::create_dir_all(project.join("guides")).unwrap();
    std::fs::create_dir_all(project.join("img")).unwrap();
    std::fs::write(
        project.join("index.md"),
        "# Field notes\n\nRead the [guide](guides/setup.md).\n",
    )
    .unwrap();
    std::fs::write(
        project.join("guides/setup.md"),
        "---\ntitle: Setup\nlayout: post\n---\n![map](../img/map.png)\n",
    )
    .unwrap();
    std::fs::write(project.join("img/map.png"), b"\x89PNG\r\n\x1a\n").unwrap();
    std::fs::write(project.join("notes.txt"), "never published").unwrap();

    let check = first().args(["check", "--json"]).arg(&project).output().unwrap();
    assert!(check.status.success(), "{}{}", text(&check.stdout), text(&check.stderr));

    let out = first().arg("build").arg(&project).output().unwrap();
    assert!(out.status.success(), "{}", text(&out.stderr));
    // Nothing is written into the folder but SpacePress's generated and build folders.
    assert!(!project.join("spacepress.config.ts").exists());
    assert!(!project.join("sp/app").exists());
    let plugin = project.join("sp/dist/wp-content/plugins/spacepress-app-field-notes");
    let schema = std::fs::read_to_string(plugin.join("sp/app/schema.php")).unwrap();
    for needle in [
        "'path' => '/', 'slug' => 'home', 'title' => 'Field notes'",
        "'path' => '/guides/setup', 'slug' => 'setup', 'title' => 'Setup'",
    ] {
        assert!(schema.contains(needle), "{needle} in {schema}");
    }
    let bodies = std::fs::read_to_string(plugin.join("sp/app/content.php")).unwrap();
    assert!(bodies.contains("[guide](/guides/setup)"), "{bodies}");
    assert!(bodies.contains("![map](/img/map.png)"), "{bodies}");
    assert!(plugin.join("public/img/map.png").is_file(), "the linked image ships");
    assert!(
        !plugin.join("public/notes.txt").exists(),
        "an unlinked file never ships"
    );

    // A second build of the unchanged folder plans no new migration.
    let again = first().arg("build").arg(&project).output().unwrap();
    assert!(again.status.success(), "{}", text(&again.stderr));
    assert!(
        !text(&again.stdout).contains("new migrations"),
        "{}",
        text(&again.stdout)
    );
}

#[test]
fn a_folder_with_nothing_to_build_says_what_to_add() {
    let dir = tempfile::tempdir().unwrap();
    std::fs::write(dir.path().join("notes.txt"), "").unwrap();
    let out = first().arg("build").arg(dir.path()).output().unwrap();
    assert_eq!(out.status.code(), Some(1));
    let stderr = text(&out.stderr);
    assert!(stderr.starts_with("error[") || stderr.starts_with("error:"), "{stderr}");
    assert!(stderr.contains("no spacepress.config.ts in"), "{stderr}");
    assert!(stderr.contains("Markdown files"), "{stderr}");
    assert!(
        Path::new(dir.path()).read_dir().unwrap().count() == 1,
        "nothing written"
    );
}

/// A link through a symlinked folder (`img/` pointing outside the project) never ships the file it
/// reaches: the build resolves the folder and the project before it copies anything public.
#[cfg(unix)]
#[test]
fn a_symlinked_folder_never_ships_a_file_from_outside_the_project() {
    let dir = tempfile::tempdir().unwrap();
    let outside = dir.path().join("outside");
    std::fs::create_dir_all(&outside).unwrap();
    std::fs::write(outside.join("secret.png"), b"\x89PNG\r\n\x1a\nsecret").unwrap();
    let project = dir.path().join("notes");
    std::fs::create_dir_all(&project).unwrap();
    std::os::unix::fs::symlink(&outside, project.join("img")).unwrap();
    std::fs::write(project.join("index.md"), "# Notes\n\n![leak](img/secret.png)\n").unwrap();

    let out = first().arg("build").arg(&project).output().unwrap();
    assert!(out.status.success(), "{}", text(&out.stderr));
    let plugin = project.join("sp/dist/wp-content/plugins/spacepress-app-notes");
    assert!(
        !plugin.join("public/img/secret.png").exists(),
        "the outside file stays out"
    );
    let bodies = std::fs::read_to_string(plugin.join("sp/app/content.php")).unwrap();
    assert!(
        bodies.contains("![leak](img/secret.png)"),
        "the link is left as written: {bodies}"
    );
}

/// An `emails/` symlink cycle can't hang detection, and a template only a symlink reaches (which the
/// loader never loads) doesn't stop the folder building as Markdown.
#[cfg(unix)]
#[test]
fn a_symlink_under_emails_neither_loops_nor_counts_as_code() {
    let dir = tempfile::tempdir().unwrap();
    let project = dir.path().join("notes");
    std::fs::create_dir_all(project.join("emails")).unwrap();
    std::os::unix::fs::symlink(&project, project.join("emails/up")).unwrap();
    let elsewhere = dir.path().join("elsewhere");
    std::fs::create_dir_all(&elsewhere).unwrap();
    std::fs::write(elsewhere.join("welcome.tsx"), "export default () => null;").unwrap();
    std::os::unix::fs::symlink(&elsewhere, project.join("emails/linked")).unwrap();
    std::fs::write(project.join("index.md"), "# Notes\n").unwrap();
    let out = first().arg("build").arg(&project).output().unwrap();
    assert!(out.status.success(), "{}", text(&out.stderr));
    assert!(
        project
            .join("sp/dist/wp-content/plugins/spacepress-app-notes/sp/app/content.php")
            .is_file()
    );
}
