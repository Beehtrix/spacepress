use serde_json::Value;
use std::fs;
use std::path::Path;
use std::process::Command;

fn file(root: &Path, name: &str, bytes: impl AsRef<[u8]>) {
    let path = root.join(name);
    fs::create_dir_all(path.parent().unwrap()).unwrap();
    fs::write(path, bytes).unwrap();
}

fn migrate(dist: &Path, out: &Path, dry_run: bool, expected: bool) -> Value {
    let mut command = Command::new(env!("CARGO_BIN_EXE_spacepress-migrate"));
    command
        .args(["--from", "astro", "dist"])
        .arg(dist)
        .arg("--out")
        .arg(out);
    if dry_run {
        command.arg("--dry-run");
    }
    let run = command.output().unwrap();
    let report: Value =
        serde_json::from_slice(&run.stdout).unwrap_or_else(|_| panic!("{}", String::from_utf8_lossy(&run.stderr)));
    assert_eq!(expected, run.status.success(), "{report}");
    report
}

#[test]
fn migrates_complete_documents_clean_urls_error_status_and_assets() {
    let tmp = tempfile::tempdir().unwrap();
    let dist = tmp.path().join("dist");
    let out = tmp.path().join("app");
    let html = "<!doctype html>\r\n<html lang='de'><head><link rel='stylesheet' href='/_astro/app.css'></head><body>\n<astro-island component-url='/_astro/counter.js' renderer-url='/_astro/renderer.js'><b>Grüße &amp; hello</b></astro-island>\n<script>let s = \"</not-a-tag>$1\";</script></body></html>\n";
    let docs = [
        ("index.html", "", 200),
        ("field-notes/sea/index.html", "field-notes/sea", 200),
        ("journal.html", "journal", 200),
        ("404.html", "404", 404),
        ("500.html", "500", 500),
    ];
    let assets: &[(&str, &[u8])] = &[
        ("_astro/counter.js", b"import './renderer.js';"),
        ("_astro/renderer.js", b"export {};"),
        ("_astro/app.css", b"b { color: teal }"),
        ("field-notes/sea/assets/mark.png", &[0, 255, 42]),
    ];
    for (path, ..) in docs {
        file(&dist, path, format!("{html}<!--{path}-->"));
    }
    for &(path, bytes) in assets {
        file(&dist, path, bytes);
    }

    let plan = migrate(&dist, &out, true, true);
    assert_eq!(plan["status"], "dry-run");
    assert!(!out.exists());
    let report = migrate(&dist, &out, false, true);
    assert_eq!(report["entries"], plan["entries"]);
    assert_eq!(report["status"], "written");
    for &(path, bytes) in assets {
        assert_eq!(fs::read(out.join("public").join(path)).unwrap(), bytes);
    }
    let program = spacepress::loader::load(&out.join("spacepress.config.ts")).unwrap();
    let built =
        spacepress::pipeline::build(&out, &program, || Ok(spacepress::pipeline::Previous::none()), |_| None).unwrap();
    file(tmp.path(), "schema.php", spacepress::schema_php::render(&built.schema));
    file(tmp.path(), "functions.php", built.functions_php);
    let run = Command::new("php")
        .args(["-r", r#"
            require $argv[1];
            require $argv[2] . '/functions.php';
            $app = (require $argv[2] . '/schema.php')['app'];
            foreach ($app['routes'] as $route) {
                $fn = '\\SpacePressApp\\' . $app['files'][$route['handler']]['methods']['GET'];
                $pattern = $route['pattern'];
                foreach (array_unique([$pattern, rtrim($pattern, '/') . '/']) as $path) {
                    $request = new \SpacePress\JsObject(['path' => $path, 'url' => 'https://example.test/site' . $path . '?view=full&view=short']);
                    $result[$path] = json_decode(\SpacePress\Js::jsonStringify($fn($request)), true, flags: JSON_THROW_ON_ERROR);
                }
            }
            echo json_encode($result, JSON_THROW_ON_ERROR);
        "#])
        .arg(Path::new(env!("CARGO_MANIFEST_DIR")).join("../runtime/SpacePress/bootstrap.php"))
        .arg(tmp.path())
        .output()
        .unwrap();
    assert!(run.status.success(), "{}", String::from_utf8_lossy(&run.stderr));
    let responses: Value = serde_json::from_slice(&run.stdout).unwrap();
    for (path, clean, status) in docs {
        let document = fs::read_to_string(dist.join(path)).unwrap();
        for url in [path, clean] {
            let mut uri = format!("/{url}");
            if url == clean && path.ends_with("/index.html") {
                let redirect = &responses[&uri];
                assert_eq!(redirect["status"], 308);
                assert_eq!(redirect["headers"]["location"], "./sea/?view=full&view=short");
                uri.push('/');
            }
            let response = &responses[&uri];
            assert_eq!(response["status"], status);
            assert_eq!(response["headers"]["content-type"], "text/html; charset=utf-8");
            assert_eq!(response["body"], document);
        }
    }

    let refusal = migrate(&dist, &out, false, false);
    assert!(
        refusal["errors"][0]["reason"]
            .as_str()
            .unwrap()
            .contains("already exists")
    );
}

#[test]
fn refuses_collisions_reserved_files_and_server_builds_without_writing() {
    for paths in [
        vec!["guide.html", "guide/index.html"],
        vec!["guide.html", "guide.html.html"],
        vec!["guide.json", "guide.json.html"],
        vec!["guide.JSON", "guide.json.html"],
        vec!["Icon.png", "icon.png"],
        vec!["server/entry.mjs"],
        vec!["_worker.js"],
        vec![".vercel/output/config.json"],
        vec!["node_modules/app/index.js"],
        vec!["folder/.env"],
        vec!["image.php.jpg"],
        vec!["wp-admin/x.js"],
        vec!["robots.txt"],
        vec!["feed.html"],
        vec!["[slug]/index.html"],
        vec!["src/pages/journal.astro"],
        vec!["part?query.js"],
        vec!["news/index.html", "news/route.ts/index.html"],
    ] {
        let tmp = tempfile::tempdir().unwrap();
        let dist = tmp.path().join("dist");
        let out = tmp.path().join("app");
        file(&dist, "index.html", "<!doctype html><html></html>");
        for path in paths {
            file(&dist, path, "");
        }
        migrate(&dist, &out, true, false);
        migrate(&dist, &out, false, false);
        assert!(!out.exists());
    }
}

#[test]
fn refuses_empty_or_mixed_input_and_output_inside_the_static_build() {
    let tmp = tempfile::tempdir().unwrap();
    let dist = tmp.path().join("dist");
    let out = tmp.path().join("new").join("app");
    file(&dist, "asset.js", "");
    migrate(&dist, &out, false, false);
    file(
        &dist,
        "shell.html",
        "<!--[if astro]>server-island-start<![endif]--><script type='module'></script>",
    );
    let shell = migrate(&dist, &out, false, false);
    assert!(shell["errors"][0]["reason"].as_str().unwrap().contains("server island"));
    file(&dist, "shell.html", "Static");
    file(&dist, "utf8.html", [0xff]);
    migrate(&dist, &out, false, false);
    let client = dist.join("client");
    file(&client, "index.html", "Prerendered");
    file(&dist, "server/entry.mjs", "");
    migrate(&client, &out, false, false);
    let published = tmp.path().join("published");
    file(&published, "index.html", "Home");
    migrate(&published, &published.join("build/output"), false, false);
    assert!(!published.join("build").exists());
    assert!(!out.parent().unwrap().exists());
}

#[cfg(unix)]
#[test]
fn refuses_symlinks_including_a_link_to_the_build_itself() {
    use std::os::unix::fs::symlink;
    let tmp = tempfile::tempdir().unwrap();
    let dist = tmp.path().join("dist");
    let out = tmp.path().join("app");
    file(&dist, "index.html", "Public");
    symlink(&dist, tmp.path().join("site")).unwrap();
    migrate(&tmp.path().join("site"), &out, false, false);
    file(tmp.path(), "outside", "Private");
    symlink(tmp.path().join("outside"), dist.join("asset.js")).unwrap();
    migrate(&dist, &out, false, false);
    assert!(!out.exists());
}
