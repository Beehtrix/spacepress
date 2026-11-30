use serde_json::Value;
use std::fs;
use std::path::Path;
use std::process::Command;

fn migrate(source: &Path, output: &Path, switches: &[&str]) -> (bool, Value) {
    let run = Command::new(env!("CARGO_BIN_EXE_spacepress-migrate"))
        .args(["--from", "astro", "app"])
        .arg(source)
        .arg("--out")
        .arg(output)
        .args(switches)
        .output()
        .unwrap();
    let report =
        serde_json::from_slice(&run.stdout).unwrap_or_else(|_| panic!("{}", String::from_utf8_lossy(&run.stderr)));
    (run.status.success(), report)
}

#[test]
fn imports_static_astro_markdown_and_assets_at_their_original_urls() {
    let fixture = tempfile::tempdir().unwrap();
    let source = fixture.path().join("source");
    let output = fixture.path().join("candidate");
    fs::create_dir_all(source.join("src/pages/archive")).unwrap();
    fs::create_dir_all(source.join("public")).unwrap();
    let page = "---\nlayout: ../layouts/Base.astro\ntitle: About\n---\n\nThis is the journal.\n";
    fs::write(source.join("src/pages/about.md"), page).unwrap();
    fs::write(source.join("src/pages/index.astro"), "<h1>Journal</h1>").unwrap();
    let html = "<section aria-label='Latest'><h1>Journal &amp; notes</h1>\n  <pre>  a\n b</pre> <a href='/about'>About</a></section>\n";
    fs::write(source.join("src/pages/archive/index.astro"), html).unwrap();
    fs::write(source.join("public/icon.bin"), [0, 255]).unwrap();

    let (ok, plan) = migrate(&source, &output, &["--dry-run"]);
    assert!(ok, "{plan}");
    assert_eq!(plan["source"], "astro");
    assert_eq!(plan["status"], "dry-run");
    assert!(!output.exists());
    let (ok, report) = migrate(&source, &output, &[]);
    assert!(ok, "{report}");
    assert_eq!(report["status"], "written");
    assert_eq!(report["entries"], plan["entries"]);
    assert!(
        report["entries"]
            .as_array()
            .unwrap()
            .iter()
            .any(|entry| { entry["pointer"] == "/src/pages/index.astro" && entry["outcome"] == "mapped" })
    );
    assert_eq!(fs::read(output.join("public/icon.bin")).unwrap(), [0, 255]);
    let converted = fs::read_to_string(output.join("sp/app/about/page.md")).unwrap();
    assert!(converted.contains("This is the journal."));
    assert!(!converted.contains("layout:"));
    assert_eq!(fs::read_to_string(source.join("src/pages/about.md")).unwrap(), page);

    assert_eq!(
        fs::read_to_string(source.join("src/pages/archive/index.astro")).unwrap(),
        html
    );
    assert!(output.join("sp/app/page.tsx").is_file());
    let generated = fs::read_to_string(output.join("sp/app/archive/page.tsx")).unwrap();
    assert!(generated.contains(&serde_json::to_string(html).unwrap()));
    let program = spacepress::loader::load(&output.join("spacepress.config.ts")).unwrap();
    let built = spacepress::pipeline::build(
        &output,
        &program,
        || Ok(spacepress::pipeline::Previous::none()),
        |_| None,
    )
    .unwrap();
    let literal = spacepress::compile::php_str(html);
    assert!(
        built
            .functions_php
            .lines()
            .any(|line| line.contains("Markup::trusted(") && line.contains(&literal)),
        "{}",
        built.functions_php
    );

    let (ok, refusal) = migrate(&source, &output, &[]);
    assert!(!ok, "{refusal}");
    assert_eq!(
        fs::read_to_string(output.join("sp/app/about/page.md")).unwrap(),
        converted
    );
}

#[test]
fn reports_dynamic_and_integration_dependent_astro_without_writing_routes() {
    let fixture = tempfile::tempdir().unwrap();
    let pages = fixture.path().join("source/src/pages");
    fs::create_dir_all(&pages).unwrap();
    let sources = [
        ("computed", "<p>{Astro.url}</p>"),
        (
            "front",
            "---\nimport { getSession } from 'external';\n---\n<h1>{getSession()}</h1>",
        ),
        ("island", "<Counter client:visible />"),
        ("attribute", "<p id={value}>Hi</p>"),
        ("slot", "<div><slot /></div>"),
        ("script", "<script src='/run.js'></script>"),
        ("events", "<p onclick='run()'>Hi</p>"),
        ("style", "<style>p { color: red }</style><p>Hi</p>"),
        ("directive", "<p class:list='large'>Hi</p>"),
        ("layout", "<main><Article /></main>"),
        ("invalid", "<p><b>Text</p>"),
        ("nonvoid", "<div/> A"),
        ("comment", "<p /* ignored */ id='value'>Text</p>"),
        ("volatile", "---\nconst now = Date.now();\n---\n<p>{now}</p>"),
        ("random", "---\nconst m = Math;\n---\n<p>{m.random()}</p>"),
        ("unresolved", "<img src='./local.png' />"),
        ("[slug]", "<h1>Static</h1>"),
        ("404", "<h1>Missing</h1>"),
        ("_ignored", "<h1>Private</h1>"),
    ];
    for (stem, html) in sources {
        fs::write(pages.join(format!("{stem}.astro")), html).unwrap();
    }
    let output = fixture.path().join("candidate");
    let (ok, report) = migrate(&fixture.path().join("source"), &output, &[]);
    assert!(ok, "{report}");
    let entries = report["entries"].as_array().unwrap();
    assert_eq!(entries.len(), sources.len());
    assert!(entries.iter().all(|e| e["outcome"] == "review"), "{report}");
    assert!(!output.join("sp/app").exists());
}

#[test]
fn refuses_two_sources_for_one_url_before_writing() {
    let fixture = tempfile::tempdir().unwrap();
    let pages = fixture.path().join("source/src/pages");
    fs::create_dir_all(pages.join("news")).unwrap();
    fs::write(pages.join("news.astro"), "<h1>News</h1>").unwrap();
    fs::write(pages.join("news/index.md"), "# News").unwrap();
    let output = fixture.path().join("candidate");
    let (ok, report) = migrate(&fixture.path().join("source"), &output, &[]);
    assert!(!ok && report.to_string().contains("map to the same page"), "{report}");
    assert!(!output.exists());
}

#[test]
fn emits_server_components_for_typed_props_slots_and_request_params() {
    let fixture = tempfile::tempdir().unwrap();
    let root = Path::new(env!("CARGO_MANIFEST_DIR")).join("astro/example/templates");
    let output = fixture.path().join("candidate");
    let (ok, report) = migrate(&root, &output, &[]);
    assert!(ok, "{report}");
    assert!(
        report["entries"]
            .as_array()
            .unwrap()
            .iter()
            .all(|e| e["outcome"] == "mapped"),
        "{report}"
    );
    assert!(output.join("sp/components/astro/layouts/Frame.tsx").is_file());
    assert!(output.join("sp/components/astro/components/List.tsx").is_file());
    assert!(output.join("sp/app/users/[name]/page.tsx").is_file());
}

#[test]
fn keeps_middleware_protected_templates_for_review() {
    let dir = tempfile::tempdir().unwrap();
    let src = dir.path().join("source");
    fs::create_dir_all(src.join("src/pages")).unwrap();
    fs::write(
        src.join("src/middleware.ts"),
        "export const onRequest = requireSession;",
    )
    .unwrap();
    fs::write(
        src.join("src/pages/portal.astro"),
        "---\nconst title = 'Account';\n---\n<h1>{title}</h1>",
    )
    .unwrap();
    let output = dir.path().join("candidate");
    let (ok, report) = migrate(&src, &output, &[]);
    assert!(ok, "{report}");
    assert_eq!(report["entries"][0]["outcome"], "review");
    assert!(report["entries"][0]["reason"].as_str().unwrap().contains("middleware"));
    assert!(!output.join("sp/app/portal/page.tsx").exists());
}

#[test]
fn only_routes_that_compile_can_claim_a_destination() {
    let fixture = tempfile::tempdir().unwrap();
    let src = fixture.path().join("source");
    let pages = src.join("src/pages");
    for name in ["_notes", "news"] {
        fs::create_dir_all(pages.join(name)).unwrap();
    }
    fs::write(pages.join("_notes.astro"), "<p>Private</p>").unwrap();
    fs::write(pages.join("_notes/index.astro"), "<p>Also private</p>").unwrap();
    fs::write(pages.join("about.md"), "# About").unwrap();
    fs::write(pages.join("news.astro"), "<p>{unbound}</p>").unwrap();
    fs::write(pages.join("news/index.md"), "# News").unwrap();
    let out = fixture.path().join("candidate");
    let (ok, report) = migrate(&src, &out, &[]);
    assert!(ok, "{report}");
    assert!(out.join("sp/app/about/page.md").is_file());
    assert!(out.join("sp/app/news/page.md").is_file());
    assert!(!out.join("sp/app/_notes").exists());
    assert!(!out.join("sp/app/news/page.tsx").exists());
}

#[test]
fn opaque_integrations_require_review_before_writing_routes() {
    let tmp = tempfile::tempdir().unwrap();
    let src = tmp.path().join("source");
    fs::create_dir_all(src.join("src/pages")).unwrap();
    fs::write(
        src.join("src/pages/portal.astro"),
        "---\nexport const prerender = false;\n---\n<p>Portal</p>",
    )
    .unwrap();
    let config = src.join("astro.config.mts");
    for (index, settings) in [
        "import guard from 'guard'; export default { integrations: [guard()] };",
        "export { default } from './request-config';",
        "export default { ...config };",
    ]
    .iter()
    .enumerate()
    {
        fs::write(&config, settings).unwrap();
        let out = tmp.path().join(format!("review-{index}"));
        let (ok, report) = migrate(&src, &out, &[]);
        assert!(ok, "{report}");
        assert_eq!(report["entries"][0]["outcome"], "review");
        assert!(!out.join("sp/app").exists());
    }
    let out = tmp.path().join("audited");
    let (ok, report) = migrate(&src, &out, &["--reviewed-integrations"]);
    assert!(ok, "{report}");
    assert!(out.join("sp/app/portal/page.tsx").is_file());

    fs::write(&config, "import { defineConfig } from 'astro/config'; export default defineConfig({site: 'https://site.test', integrations: []});").unwrap();
    let out = tmp.path().join("plain");
    let (ok, report) = migrate(&src, &out, &[]);
    assert!(ok, "{report}");
    assert!(out.join("sp/app/portal/page.tsx").is_file());

    fs::write(src.join("src/middleware.mts"), "export const onRequest = guard;").unwrap();
    let out = tmp.path().join("guarded");
    let (ok, report) = migrate(&src, &out, &["--reviewed-integrations"]);
    assert!(ok, "{report}");
    assert!(!out.join("sp/app").exists());
}

#[test]
fn reports_page_and_component_roles_and_preserves_forwarded_slots() {
    let tmp = tempfile::tempdir().unwrap();
    let src = tmp.path().join("source");
    let pages = src.join("src/pages");
    let components = src.join("src/components");
    fs::create_dir_all(&pages).unwrap();
    fs::create_dir_all(&components).unwrap();
    fs::write(
        components.join("Frame.astro"),
        "<article><slot name=\"intro\" /><slot name=\"intro\" /></article>",
    )
    .unwrap();
    fs::write(pages.join("card.astro"), "---\nimport Frame from '../components/Frame.astro';\nconst { label } = Astro.props;\n---\n<Frame><slot name=\"intro\" slot=\"intro\"><b>{label}</b></slot></Frame>").unwrap();
    fs::write(
        pages.join("index.astro"),
        "---\nimport Card from './card.astro';\n---\n<Card label='Default'><p slot='intro'>Intro</p></Card>",
    )
    .unwrap();
    fs::write(pages.join("dynamic.astro"), "---\nimport Frame from '../components/Frame.astro';\nexport const prerender = false;\n---\n<Frame><span slot='intro' title={Math.random()}>X</span></Frame>").unwrap();
    fs::write(pages.join("shifting.astro"), "---\nimport Frame from '../components/Frame.astro';\nconst values = [1, 2];\n---\n<Frame>{values.shift()}</Frame>").unwrap();
    fs::write(pages.join("listing.astro"), "---\nimport Frame from '../components/Frame.astro';\nconst values = [1, 2];\n---\n<Frame>{values.map((v) => <i>{v}</i>)}</Frame>").unwrap();
    let out = tmp.path().join("candidate");
    let (ok, report) = migrate(&src, &out, &[]);
    assert!(ok, "{report}");
    let entries = report["entries"].as_array().unwrap();
    let shifting = entries
        .iter()
        .find(|item| item["pointer"] == "/src/pages/shifting.astro")
        .unwrap();
    assert!(
        shifting["reason"].as_str().unwrap().contains("each placement"),
        "{report}"
    );
    assert!(!out.join("sp/app/shifting").exists());
    assert!(out.join("sp/app/listing/page.tsx").is_file(), "{report}");
    let card = entries
        .iter()
        .find(|item| item["pointer"] == "/src/pages/card.astro")
        .unwrap();
    assert_eq!(card["outcome"], "review", "{report}");
    let reason = card["reason"].as_str().unwrap();
    assert!(
        reason.contains("Astro.props") && reason.contains("server component"),
        "{reason}"
    );
    assert!(out.join("sp/components/astro/pages/card.tsx").is_file());
    assert!(!out.join("sp/app/card").exists());
    assert!(out.join("sp/app/page.tsx").is_file());
    let dynamic = entries
        .iter()
        .find(|item| item["pointer"] == "/src/pages/dynamic.astro")
        .unwrap();
    assert!(
        dynamic["reason"].as_str().unwrap().contains("each placement"),
        "{report}"
    );
    assert!(!out.join("sp/app/dynamic").exists());
}
