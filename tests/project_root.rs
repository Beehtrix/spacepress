//! Project-scoped discovery and reads stay inside the project's real directory: a symlink that leads
//! out of it is refused by name (`spacepress::project_root`), one that stays inside is followed.
#![cfg(all(unix, feature = "cli"))]

use spacepress::{loader, pipeline};
use std::os::unix::fs::symlink;
use std::{fs, path::Path};

fn write(root: &Path, rel: &str, content: &str) {
    let path = root.join(rel);
    fs::create_dir_all(path.parent().unwrap()).unwrap();
    fs::write(path, content).unwrap();
}

const CONFIG: &str = "import { defineConfig } from 'spacepress'; export default defineConfig({ name: 'rooted' });";
const LAYOUT: &str =
    "export default function Root({ children }: { children: JSX.Element }) { return <main>{children}</main>; }\n";

/// A project with a root layout, and a folder beside it that is not part of it.
fn project() -> (tempfile::TempDir, std::path::PathBuf, std::path::PathBuf) {
    let work = tempfile::tempdir().unwrap();
    let project = work.path().join("app");
    write(&project, "spacepress.config.ts", CONFIG);
    write(&project, "sp/app/layout.tsx", LAYOUT);
    write(
        &project,
        "sp/app/page.tsx",
        "export default function Home() { return <h1>Home</h1>; }\n",
    );
    let outside = work.path().join("outside");
    write(
        &outside,
        "about/page.md",
        "---\ntitle: Private\n---\n\nNot this project's.\n",
    );
    write(&outside, "helper.ts", "export const leaked = 1;\n");
    (work, project, outside)
}

fn compile(project: &Path) -> Result<pipeline::Built, String> {
    let program = loader::load_all(&project.join("spacepress.config.ts"))
        .map_err(|d| d.into_iter().map(|d| d.message).collect::<Vec<_>>().join("\n"))?;
    pipeline::build(project, &program, || Ok(pipeline::Previous::none()), |_| None).map_err(|d| d.message)
}

#[test]
fn a_page_md_linked_from_outside_the_project_is_refused() {
    let (_work, project, outside) = project();
    fs::create_dir_all(project.join("sp/app/about")).unwrap();
    symlink(outside.join("about/page.md"), project.join("sp/app/about/page.md")).unwrap();
    let error = compile(&project).err().expect("the outside page.md is refused");
    assert!(error.contains("outside the project"), "{error}");
    assert!(error.contains("page.md"), "{error}");
}

#[test]
fn a_symlinked_route_folder_out_of_the_project_is_refused() {
    let (_work, project, outside) = project();
    // `sp/app` itself is a link elsewhere: its routes are someone else's files.
    fs::remove_dir_all(project.join("sp/app")).unwrap();
    write(&outside, "layout.tsx", LAYOUT);
    write(
        &outside,
        "page.tsx",
        "export default function Home() { return <h1>Home</h1>; }\n",
    );
    symlink(&outside, project.join("sp/app")).unwrap();
    let error = compile(&project).err().expect("the linked sp/app is refused");
    assert!(error.contains("outside the project"), "{error}");
}

#[test]
fn a_symlinked_sp_folder_out_of_the_project_is_refused() {
    let (_work, project, outside) = project();
    let shared = outside.join("sp");
    write(&shared, "server.ts", "export const leaked = 1;\n");
    fs::remove_dir_all(project.join("sp")).unwrap();
    symlink(&shared, project.join("sp")).unwrap();
    let error = compile(&project).err().expect("the linked sp/ is refused");
    assert!(error.contains("outside the project"), "{error}");
}

#[test]
fn a_page_md_linked_inside_the_project_still_builds() {
    let (_work, project, _outside) = project();
    write(&project, "notes/about.md", "---\ntitle: About\n---\n\nWho we are.\n");
    fs::create_dir_all(project.join("sp/app/about")).unwrap();
    symlink(project.join("notes/about.md"), project.join("sp/app/about/page.md")).unwrap();
    let built = compile(&project).unwrap();
    let app = built.schema.app.as_ref().expect("an app");
    assert_eq!(app.content.values().next().map(|p| p.title.as_str()), Some("About"));
}

#[test]
fn capture_refuses_route_files_and_folders_linked_from_outside_the_project() {
    let (work, project, outside) = project();
    // A route file linked from elsewhere.
    fs::create_dir_all(project.join("sp/app/about")).unwrap();
    symlink(outside.join("about/page.md"), project.join("sp/app/about/page.md")).unwrap();
    let error = spacepress::host::sources(&project, &work.path().join("linked"))
        .err()
        .expect("the linked page.md is refused");
    assert!(error.message.contains("outside the project"), "{}", error.message);
    assert!(!work.path().join("linked").exists());

    // The whole route folder linked from elsewhere.
    fs::remove_dir_all(project.join("sp/app")).unwrap();
    write(&outside, "layout.tsx", LAYOUT);
    write(
        &outside,
        "page.tsx",
        "export default function Home() { return <h1>Home</h1>; }\n",
    );
    symlink(&outside, project.join("sp/app")).unwrap();
    let error = spacepress::host::sources(&project, &work.path().join("escape"))
        .err()
        .expect("the linked sp/app is refused");
    assert!(error.message.contains("outside the project"), "{}", error.message);
    assert!(!work.path().join("escape").exists());
}

#[test]
fn a_migration_ledger_linked_from_outside_the_project_is_refused() {
    let (work, project, _outside) = project();
    let elsewhere = work.path().join("ledger");
    fs::create_dir_all(&elsewhere).unwrap();
    fs::create_dir_all(project.join("sp/_generated")).unwrap();
    symlink(&elsewhere, project.join("sp/_generated/migrations")).unwrap();
    let out = std::process::Command::new(env!("CARGO_BIN_EXE_spacepress"))
        .args(["check", project.to_str().unwrap()])
        .env("TMPDIR", std::env::temp_dir())
        .output()
        .unwrap();
    let stderr = String::from_utf8_lossy(&out.stderr);
    assert!(!out.status.success(), "{stderr}");
    assert!(stderr.contains("outside the project"), "{stderr}");
}
