//! `defineConfig({ meta, style })` end to end: `spacepress build` writes the generated theme.json, the
//! runtime and host token sheets, the Tailwind tokens, the managed meta images and Open Graph card, and
//! the manifest's `style` and `meta`; a config without them builds as it did before.
use std::path::Path;
use std::process::Command;

fn build(project: &Path, config: &str) -> std::process::Output {
    std::fs::write(project.join("spacepress.config.ts"), config).unwrap();
    Command::new(env!("CARGO_BIN_EXE_spacepress"))
        .arg("build")
        .arg(project)
        .output()
        .unwrap()
}

fn read(path: impl AsRef<Path>) -> String {
    std::fs::read_to_string(path.as_ref()).unwrap_or_else(|e| panic!("{}: {e}", path.as_ref().display()))
}

fn read_manifest(project: &Path) -> serde_json::Value {
    serde_json::from_str(&read(project.join("sp/dist/wp-content/spacepress-manifest.json"))).unwrap()
}

const LOGO: &str = r#"<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 4 4" width="4" height="4"/>"#;

#[test]
fn meta_and_style_compile_into_every_output() {
    let project = tempfile::tempdir().unwrap();
    let project = project.path();
    std::fs::create_dir_all(project.join("sp")).unwrap();
    std::fs::write(project.join("logo.svg"), LOGO).unwrap();
    // The project's own file still applies, over the generated one.
    std::fs::write(
        project.join("sp/theme.json"),
        r##"{"version":3,"settings":{"color":{"palette":[{"slug":"brand","color":"#123456","name":"Brand"},{"slug":"primary","color":"#ff0000","name":"Primary"}]}}}"##,
    )
    .unwrap();
    let out = build(
        project,
        r##"import { defineConfig } from "spacepress";
import { defineStyle, studio } from "spacepress/styles";
const style = defineStyle({ ...studio, radius: "lg", fonts: { sans: "Inter, sans-serif" } });
export default defineConfig({ name: "themed", admin: false, style, meta: { title: "Themed", logo: "./logo.svg" } });
"##,
    );
    assert!(out.status.success(), "{}", String::from_utf8_lossy(&out.stderr));
    let app = project.join("sp/dist/wp-content/plugins/spacepress-app-themed");

    // WordPress Global Styles: the starter's palette with the project's colors over it by slug.
    let layer: serde_json::Value = serde_json::from_str(&read(app.join("sp/app/theme-preset.json"))).unwrap();
    let palette = layer["settings"]["color"]["palette"].as_array().unwrap();
    assert!(
        palette
            .iter()
            .any(|c| c["slug"] == "primary" && c["color"] == "#ff0000"),
        "{layer}"
    );
    assert_eq!(palette.last().unwrap()["slug"], "brand", "{layer}");
    assert_eq!(
        layer["settings"]["typography"]["fontFamilies"][0]["fontFamily"],
        "Inter, sans-serif"
    );
    assert_eq!(layer["settings"]["layout"]["wideSize"], "80rem");
    // The project's file ships unchanged, for `spacepress styles pull`.
    let shipped: serde_json::Value = serde_json::from_str(&read(app.join("sp/app/theme.json"))).unwrap();
    assert_eq!(shipped["settings"]["color"]["palette"].as_array().unwrap().len(), 2);

    // The runtime sheet: `.light` restores the merged palette, with the project's primary.
    let runtime = read(app.join("sp/app/theme.css"));
    assert!(
        runtime.contains("--primary:var(--wp--preset--color--primary);"),
        "{runtime}"
    );
    assert!(runtime.contains("--radius:0.75rem;"), "{runtime}");
    let light = runtime.lines().find(|l| l.starts_with(":root.light")).unwrap();
    assert!(light.contains("--wp--preset--color--primary:#ff0000;"), "{light}");
    let host = read(project.join("sp/_generated/theme-tokens.css"));
    assert_eq!(host, read(app.join("sp/app/theme-tokens.css")));
    assert!(
        host.contains("  --primary: #ff0000;\n") && !host.contains("--wp--"),
        "{host}"
    );
    assert!(host.contains("  --primary: #818cf8;\n"), "the dark primary: {host}");
    let tailwind = read(project.join("sp/_generated/theme.css"));
    assert!(
        tailwind.contains("  --color-primary: var(--wp--preset--color--primary);\n"),
        "{tailwind}"
    );
    assert!(
        tailwind.contains("  --color-brand: var(--wp--preset--color--brand);\n"),
        "{tailwind}"
    );
    assert!(
        tailwind.contains("  --radius-lg: var(--wp--preset--border-radius--lg);\n"),
        "{tailwind}"
    );

    let manifest = read_manifest(project);
    assert_eq!(manifest["style"]["appearance"], "system");
    assert_eq!(manifest["style"]["colors"]["light"]["primary"], "#ff0000");
    assert_eq!(manifest["style"]["colors"]["light"]["primaryForeground"], "#ffffff");
    assert!(
        manifest["style"]["colors"]["light"].get("brand").is_none(),
        "roles only"
    );
    assert_eq!(
        manifest["style"]["css"],
        "spacepress-app-themed/sp/app/theme-tokens.css"
    );
    assert_eq!(
        manifest["style"]["loginFonts"]["stylesheets"],
        // `fonts: { sans }` replaces the starter's fonts as a spread does: its mono font is gone.
        serde_json::json!(["https://fonts-api.wp.com/css2?family=Inter:wght@400;600;700&display=swap"])
    );
    // The logo is copied into the app's assets; with a title and no image, the build draws a card.
    assert_eq!(manifest["meta"]["title"], "Themed");
    let logo = manifest["meta"]["logo"]["asset"].as_str().unwrap();
    assert_eq!(read(app.join("sp/app/assets").join(logo)), LOGO);
    let card = manifest["meta"]["ogImage"]["asset"].as_str().unwrap();
    assert!(card.starts_with("meta-og-") && card.ends_with(".png"), "{card}");
    assert!(
        std::fs::read(app.join("sp/app/assets").join(card))
            .unwrap()
            .starts_with(b"\x89PNG")
    );
    let schema_php = read(app.join("sp/app/schema.php"));
    assert!(
        schema_php.contains("'meta' => [") && schema_php.contains("'loginFonts' => ["),
        "{schema_php}"
    );

    // A favicon and Open Graph image in public/ are found and served where they are.
    std::fs::create_dir_all(project.join("public")).unwrap();
    std::fs::write(project.join("public/favicon.svg"), LOGO).unwrap();
    std::fs::write(project.join("public/og.png"), b"\x89PNG\r\n\x1a\n").unwrap();
    let out = build(
        project,
        r#"import { defineConfig } from "spacepress";
export default defineConfig({ name: "themed", admin: false, meta: { title: "Themed" } });
"#,
    );
    assert!(out.status.success(), "{}", String::from_utf8_lossy(&out.stderr));
    let manifest = read_manifest(project);
    assert_eq!(
        manifest["meta"]["favicon"],
        serde_json::json!({ "kind": "public", "url": "/favicon.svg" })
    );
    assert_eq!(
        manifest["meta"]["ogImage"],
        serde_json::json!({ "kind": "public", "url": "/og.png" })
    );
    std::fs::remove_dir_all(project.join("public")).unwrap();

    // Without `style` and `meta`: no generated layer, no host sheet, no manifest keys; the project's file alone.
    let out = build(
        project,
        r#"import { defineConfig } from "spacepress";
export default defineConfig({ name: "themed", admin: false });
"#,
    );
    assert!(out.status.success(), "{}", String::from_utf8_lossy(&out.stderr));
    for gone in [
        "sp/app/theme-preset.json",
        "sp/app/theme.css",
        "sp/app/theme-tokens.css",
    ] {
        assert!(!app.join(gone).exists(), "{gone}");
    }
    assert!(!project.join("sp/_generated/theme-tokens.css").exists());
    assert!(app.join("sp/app/theme.json").exists());
    let manifest = read_manifest(project);
    assert!(
        manifest.get("style").is_none() && manifest.get("meta").is_none(),
        "{manifest}"
    );
    let tailwind = read(project.join("sp/_generated/theme.css"));
    assert!(
        !tailwind.contains("--color-background:") && tailwind.contains("--color-brand:"),
        "{tailwind}"
    );
}

#[test]
fn opengraph_image_tsx_draws_the_sites_card() {
    let project = tempfile::tempdir().unwrap();
    let project = project.path();
    std::fs::create_dir_all(project.join("sp/app")).unwrap();
    std::fs::write(
        project.join("sp/app/opengraph-image.tsx"),
        r#"export default function Image(meta: { title?: string }, style: { colors: { primary: string } }) {
  return <div style={{ display: "flex", width: "100%", height: "100%", backgroundColor: style.colors.primary }}><h1>{meta.title}</h1></div>;
}
"#,
    )
    .unwrap();
    std::fs::write(
        project.join("sp/app/page.tsx"),
        "export default function Home() { return <p>Hi</p>; }\n",
    )
    .unwrap();
    let config = r#"import { defineConfig } from "spacepress";
export default defineConfig({ name: "carded", admin: false, meta: { title: "Carded" } });
"#;
    let out = build(project, config);
    assert!(out.status.success(), "{}", String::from_utf8_lossy(&out.stderr));
    let first = read_manifest(project)["meta"]["ogImage"]["asset"]
        .as_str()
        .unwrap()
        .to_string();
    // The card follows the file: a different card is a different asset.
    std::fs::write(
        project.join("sp/app/opengraph-image.tsx"),
        "export default () => <div style={{ width: \"100%\", height: \"100%\", backgroundColor: \"#0f766e\" }} />;\n",
    )
    .unwrap();
    let out = build(project, config);
    assert!(out.status.success(), "{}", String::from_utf8_lossy(&out.stderr));
    assert_ne!(
        read_manifest(project)["meta"]["ogImage"]["asset"].as_str().unwrap(),
        first
    );
    // What it can't draw at build time fails the build with the file's name.
    std::fs::write(
        project.join("sp/app/opengraph-image.tsx"),
        "export default (m) => <div>{fetch(m)}</div>;\n",
    )
    .unwrap();
    let out = build(project, config);
    assert!(!out.status.success());
    let stderr = String::from_utf8_lossy(&out.stderr);
    assert!(
        stderr.contains("sp/app/opengraph-image.tsx: the card is drawn at build time"),
        "{stderr}"
    );
}

#[test]
fn a_meta_path_outside_the_project_fails_the_build() {
    let project = tempfile::tempdir().unwrap();
    let out = build(
        project.path(),
        r#"import { defineConfig } from "spacepress";
export default defineConfig({ name: "themed", meta: { logo: "../logo.svg" } });
"#,
    );
    assert!(!out.status.success());
    let stderr = String::from_utf8_lossy(&out.stderr);
    assert!(
        stderr.contains("meta.logo `../logo.svg` leaves the project"),
        "{stderr}"
    );
    assert!(stderr.contains("spacepress.config.ts:2:"), "{stderr}");
}

#[test]
fn a_style_mistake_fails_the_build_at_the_style_key() {
    let project = tempfile::tempdir().unwrap();
    let out = build(
        project.path(),
        r#"import { defineConfig } from "spacepress";
export default defineConfig({ name: "themed", style: { tokens: { sidebar: ")" } } });
"#,
    );
    assert!(!out.status.success());
    let stderr = String::from_utf8_lossy(&out.stderr);
    assert!(stderr.contains("closes nothing"), "{stderr}");
    assert!(stderr.contains("spacepress.config.ts:2:"), "{stderr}");
}

#[test]
fn source_overrides_build_a_project_without_copying_it() {
    let project = tempfile::tempdir().unwrap();
    let root = project.path();
    std::fs::write(
        root.join("spacepress.config.ts"),
        "import { defineConfig } from \"spacepress\";\nexport default defineConfig({ name: \"onDisk\" });\n",
    )
    .unwrap();
    // The host adapts the config and adds a page that isn't on disk.
    let program = spacepress::loader::load_with_overrides(
        &root.join("spacepress.config.ts"),
        [
            (
                "spacepress.config.ts".to_string(),
                "import { defineConfig } from \"spacepress\";\nimport { docs } from \"spacepress/styles\";\nexport default defineConfig({ name: \"overlaid\", style: docs, meta: { title: \"Overlaid\" } });\n".to_string(),
            ),
            ("sp/app/page.tsx".to_string(), "export default function Home() { return <p>Hi</p>; }\n".to_string()),
        ],
    )
    .unwrap_or_else(|d| panic!("{d:?}"));
    let built = spacepress::pipeline::build(root, &program, || Ok(spacepress::pipeline::Previous::none()), |_| None)
        .unwrap_or_else(|d| panic!("{}", d.message));
    assert_eq!(built.schema.name, "overlaid");
    assert_eq!(built.schema.meta.as_ref().unwrap().title.as_deref(), Some("Overlaid"));
    assert_eq!(built.schema.style.as_ref().unwrap().light["primary"], "#0f766e");
    assert!(
        built
            .schema
            .app
            .as_ref()
            .unwrap()
            .routes
            .iter()
            .any(|r| r.page.is_some())
    );
    assert!(!root.join("sp").exists(), "nothing was written to disk");
}

/// A project reached through a symlinked folder builds with an overlaid config and modules on disk.
#[cfg(unix)]
#[test]
fn source_overrides_resolve_through_a_symlinked_checkout() {
    let dir = tempfile::tempdir().unwrap();
    let real = dir.path().join("real");
    std::fs::create_dir_all(real.join("sp")).unwrap();
    // An import between on-disk modules and a meta image: both compare real paths with the root.
    std::fs::write(
        real.join("sp/lib.ts"),
        "import { f } from \"spacepress\";\nexport const title = () => f.text();\n",
    )
    .unwrap();
    std::fs::write(
        real.join("sp/schema.ts"),
        "import { collection } from \"spacepress\";\nimport { title } from \"./lib\";\nexport const notes = collection({ title: title() });\n",
    )
    .unwrap();
    std::fs::write(real.join("logo.svg"), LOGO).unwrap();
    std::os::unix::fs::symlink(&real, dir.path().join("link")).unwrap();
    let root = dir.path().join("link");
    let program = spacepress::loader::load_with_overrides(
        &root.join("spacepress.config.ts"),
        [(
            "spacepress.config.ts".to_string(),
            "import { defineConfig } from \"spacepress\";\nexport default defineConfig({ name: \"linked\", meta: { logo: \"./logo.svg\" } });\n".to_string(),
        )],
    )
    .unwrap_or_else(|d| panic!("{d:?}"));
    let built = spacepress::pipeline::build(&root, &program, || Ok(spacepress::pipeline::Previous::none()), |_| None)
        .unwrap_or_else(|d| panic!("{}", d.message));
    assert_eq!(built.schema.name, "linked");
    assert!(
        built.schema.collections.values().any(|c| c.key == "notes"),
        "the on-disk module loaded"
    );
    assert!(
        built.schema.meta.as_ref().is_some_and(|m| m.logo.is_some()),
        "the logo was read"
    );
}

/// `meta` images are read only from inside the project, once symlinks are resolved.
#[cfg(unix)]
#[test]
fn a_meta_image_through_a_symlinked_folder_is_not_read() {
    let dir = tempfile::tempdir().unwrap();
    let outside = dir.path().join("outside");
    std::fs::create_dir_all(&outside).unwrap();
    std::fs::write(outside.join("x.png"), b"\x89PNG\r\n\x1a\nsecret").unwrap();
    let project = dir.path().join("p");
    std::fs::create_dir_all(&project).unwrap();
    std::os::unix::fs::symlink(&outside, project.join("assets")).unwrap();
    let out = build(
        &project,
        "import { defineConfig } from \"spacepress\";\nexport default defineConfig({ name: \"p\", meta: { logo: \"./assets/x.png\" } });\n",
    );
    assert!(!out.status.success());
    let stderr = String::from_utf8_lossy(&out.stderr);
    assert!(stderr.contains("meta.logo `./assets/x.png` doesn't exist"), "{stderr}");
}

/// A relative entry works like an absolute one: a found favicon is kept.
#[test]
fn source_overrides_take_a_relative_entry() {
    let cwd = std::env::current_dir().unwrap();
    let dir = tempfile::tempdir_in(&cwd).unwrap();
    let root = dir.path().join("proj");
    std::fs::create_dir_all(root.join("public")).unwrap();
    std::fs::write(root.join("public/favicon.svg"), LOGO).unwrap();
    let relative = root
        .join("spacepress.config.ts")
        .strip_prefix(&cwd)
        .unwrap()
        .to_path_buf();
    assert!(relative.is_relative());
    let program = spacepress::loader::load_with_overrides(
        &relative,
        [(
            "spacepress.config.ts".to_string(),
            "import { defineConfig } from \"spacepress\";\nexport default defineConfig({ name: \"rel\", meta: { title: \"Rel\" } });\n".to_string(),
        )],
    )
    .unwrap_or_else(|d| panic!("{d:?}"));
    let built = spacepress::pipeline::build(&root, &program, || Ok(spacepress::pipeline::Previous::none()), |_| None)
        .unwrap_or_else(|d| panic!("{}", d.message));
    assert_eq!(
        built.schema.meta.as_ref().unwrap().favicon,
        Some(spacepress::meta::Image::Public("/favicon.svg".into()))
    );
}
