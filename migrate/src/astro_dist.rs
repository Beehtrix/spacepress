use crate::config::{Entry, Failure, entry, fail};
use crate::project;
use serde_json::json;
use std::collections::{BTreeMap, BTreeSet};
use std::fs;
use std::path::{Path, PathBuf};
use std::process::ExitCode;

const USAGE: &str =
    "usage: spacepress-migrate --from astro dist <published-static-dist-dir> --out <new-dir> [--dry-run]";
const CONFIG: &str = "import { defineConfig } from \"spacepress\";\nexport default defineConfig({});\n";

pub fn cli(args: &[String]) -> ExitCode {
    let (input, output, dry_run) = match args {
        [input, flag, output] if flag == "--out" => (input, output, false),
        [input, flag, output, dry] if flag == "--out" && dry == "--dry-run" => (input, output, true),
        _ => {
            eprintln!("{USAGE}");
            return ExitCode::from(2);
        }
    };

    let mut entries = Vec::new();
    let result = migrate(Path::new(input), Path::new(output), dry_run, &mut entries);
    let status = match &result {
        Err(_) => "refused",
        Ok(()) if dry_run => "dry-run",
        Ok(()) => "written",
    };
    let report = json!({
        "version": 1, "source": "astro", "operation": "dist", "status": status, "entries": entries,
        "errors": result.err().into_iter().collect::<Vec<_>>(),
    });
    println!("{report:#}");
    if status == "refused" {
        ExitCode::FAILURE
    } else {
        ExitCode::SUCCESS
    }
}

fn migrate(root: &Path, out: &Path, dry_run: bool, entries: &mut Vec<Entry>) -> Result<(), Failure> {
    project::unused_output(out)?;
    let io = |e: std::io::Error| fail("", e.to_string());
    if !root.symlink_metadata().map_err(io)?.is_dir() {
        return Err(fail(
            "",
            "input must be a real directory containing the published static build",
        ));
    }
    let root = root.canonicalize().map_err(io)?;
    if root.file_name().is_some_and(|name| name == "client") && root.with_file_name("server").exists() {
        return Err(fail(
            "",
            "client files from a server build cannot reproduce its server routes",
        ));
    }
    let absolute = std::path::absolute(out).map_err(io)?;
    if let Some(parent) = absolute.ancestors().find(|p| p.exists())
        && parent.canonicalize().map_err(io)?.starts_with(&root)
    {
        return Err(fail(
            "",
            "choose an output directory outside the published static build",
        ));
    }

    let mut candidate = Candidate::default();
    candidate.read_dir(&root, Path::new(""), entries)?;
    if candidate.routes.is_empty() {
        return Err(fail("", "the static build must contain at least one HTML document"));
    }
    candidate
        .sources
        .insert(PathBuf::from("spacepress.config.ts"), CONFIG.to_owned());
    for asset in candidate.assets.keys() {
        let url = asset.strip_prefix("public/").expect("asset path");
        if candidate.routes.contains(&url.to_ascii_lowercase()) {
            return Err(fail(
                &format!("/{url}"),
                "a public asset and an HTML document claim the same URL",
            ));
        }
    }
    // The compiler reads a virtual filesystem. A route named "route.ts" under another route
    // would need to be both a file and a directory when the candidate is written to disk.
    for path in candidate.sources.keys() {
        if let Some(parent) = path.ancestors().skip(1).find(|p| candidate.sources.contains_key(*p)) {
            return Err(fail(
                "",
                format!("generated file {} collides with a route directory", parent.display()),
            ));
        }
    }
    let built = project::check(&candidate.sources)?;
    let compiled: BTreeSet<_> = built
        .schema
        .app
        .iter()
        .flat_map(|app| {
            app.routes.iter().filter_map(|route| {
                let file = app.files.get(route.handler.as_ref()?)?;
                file.methods
                    .contains_key("GET")
                    .then(|| route.pattern.trim_start_matches('/'))
            })
        })
        .collect();
    if let Some(missing) = candidate.routes.iter().find(|path| !compiled.contains(path.as_str())) {
        return Err(fail(
            &format!("/{missing}"),
            "the compiler did not emit the expected GET handler",
        ));
    }
    if !dry_run {
        candidate
            .assets
            .extend(candidate.sources.into_iter().map(|(path, text)| {
                (
                    path.to_str().expect("UTF-8 generated path").to_owned(),
                    text.into_bytes(),
                )
            }));
        project::write(out, &candidate.assets)?;
    }
    Ok(())
}

#[derive(Default)]
struct Candidate {
    sources: BTreeMap<PathBuf, String>,
    assets: BTreeMap<String, Vec<u8>>,
    routes: BTreeSet<String>,
    paths: BTreeSet<String>,
}

impl Candidate {
    fn read_dir(&mut self, root: &Path, dir: &Path, entries: &mut Vec<Entry>) -> Result<(), Failure> {
        let io = |e: std::io::Error| fail(&format!("/{}", dir.display()), e.to_string());
        let mut children = fs::read_dir(root.join(dir))
            .map_err(io)?
            .collect::<Result<Vec<_>, _>>()
            .map_err(io)?;
        children.sort_by_key(|child| child.file_name());
        for child in children {
            let relative = dir.join(child.file_name());
            let path = relative.to_str().ok_or_else(|| fail("", "file paths must be UTF-8"))?;
            let at = format!("/{path}");
            let kind = child.file_type().map_err(io)?;
            let name = path.rsplit('/').next().unwrap();
            if !self.paths.insert(path.to_ascii_lowercase()) {
                return Err(fail(&at, "paths differ only in letter case"));
            }
            validate_name(name, dir.as_os_str().is_empty(), &at)?;
            if kind.is_dir() {
                self.read_dir(root, &relative, entries)?;
            } else if kind.is_file() {
                if path.ends_with(".html") {
                    let html = fs::read_to_string(child.path()).map_err(|e| fail(&at, e.to_string()))?;
                    self.document(path, html, entries)?;
                } else {
                    if !public_asset(name) {
                        return Err(fail(
                            &at,
                            "expected a publishable static asset with a recognized file extension",
                        ));
                    }
                    let bytes = fs::read(child.path()).map_err(|e| fail(&at, e.to_string()))?;
                    self.assets.insert(format!("public/{path}"), bytes);
                    entries.push(entry(&at, "copied", "public asset at its original URL"));
                }
            } else {
                return Err(fail(
                    &at,
                    "the published build cannot contain symbolic links or special files",
                ));
            }
        }
        Ok(())
    }

    fn document(&mut self, path: &str, html: String, entries: &mut Vec<Entry>) -> Result<(), Failure> {
        let at = format!("/{path}");
        // A prerendered shell can still depend on Astro's on-demand server-island endpoint.
        if html.contains("<!--[if astro]>server-island-start<![endif]-->") {
            return Err(fail(&at, "this document requires an Astro server island"));
        }
        let stem = path.strip_suffix(".html").unwrap();
        let clean = if stem == "index" {
            ""
        } else {
            stem.strip_suffix("/index").unwrap_or(stem)
        };
        let status = match clean {
            "404" => 404,
            "500" => 500,
            _ => 200,
        };
        // Keep one editable document. Both its original filename and clean URL import it as data.
        self.sources.insert(Path::new("sp/astro-dist").join(path), html);
        for route in [clean, path] {
            if !route.is_empty() {
                let first = route.split('/').next().unwrap();
                validate_name(first, true, &at)?;
                if route.split('/').any(|seg| {
                    seg.starts_with('_')
                        || !matches!(
                            spacepress::app::parse_segment(seg),
                            Ok(Some(spacepress::app::Segment::Literal(_)))
                        )
                }) {
                    return Err(fail(
                        &at,
                        format!("SpacePress cannot serve /{route} as a literal route"),
                    ));
                }
            }
            if !self.routes.insert(route.to_owned()) {
                return Err(fail(&at, format!("two files claim the same URL /{route}")));
            }
            let up = "../".repeat(Path::new(route).components().count() + 1);
            let directory_alias = route == clean && stem.ends_with("/index");
            let (request_type, parameter, redirect) = if directory_alias {
                let leaf = serde_json::to_string(clean.rsplit('/').next().unwrap()).unwrap();
                (
                    "import type { RouteRequest } from \"spacepress/app\";\n",
                    "request: RouteRequest",
                    format!(
                        "  if (!request.path.endsWith(\"/\")) {{\n    return {{ status: 308, headers: {{ location: \"./\" + encodeURIComponent({leaf}) + \"/\" + new URL(request.url).search }}, body: \"\" }};\n  }}\n"
                    ),
                )
            } else {
                ("", "", String::new())
            };
            let handler = format!(
                "{request_type}import document from \"{up}astro-dist/{path}?raw\";\n\nexport const access = \"anyone\";\n\nexport function GET({parameter}) {{\n{redirect}  return {{ status: {status}, headers: {{ \"content-type\": \"text/html; charset=utf-8\" }}, body: document }};\n}}\n"
            );
            self.sources
                .insert(Path::new("sp/app").join(route).join("route.ts"), handler);
        }
        let clean_url = if stem.ends_with("/index") {
            format!("/{clean}/")
        } else {
            format!("/{clean}")
        };
        entries.push(entry(
            &at,
            "mapped",
            format!("GET {clean_url} and {at} return the original document with HTTP {status}"),
        ));
        Ok(())
    }
}

fn validate_name(name: &str, top: bool, at: &str) -> Result<(), Failure> {
    let lower = name.to_ascii_lowercase();
    if name.starts_with('.')
        || name.ends_with(['.', ' '])
        || name
            .chars()
            .any(|c| c.is_control() || matches!(c, '\\' | ':' | '?' | '#' | '%' | '"'))
    {
        return Err(fail(at, "hidden, ambiguous or nonportable path in the static build"));
    }
    if top
        && (lower.starts_with("wp-")
            || spacepress::app::RESERVED_SP.contains(&lower.as_str())
            || matches!(lower.as_str(), "license.txt" | "readme.html"))
    {
        return Err(fail(at, "WordPress or SpacePress reserves this URL"));
    }
    const PROJECT_NAMES: &[&str] = &[
        "node_modules",
        "package.json",
        "package-lock.json",
        "composer.json",
        "tsconfig.json",
        "deno.json",
        "vercel.json",
        "wrangler.json",
        "web.config",
    ];
    const SERVER_ROOT: &[&str] = &[
        "server",
        "functions",
        "_functions",
        "_worker.js",
        "_routes.json",
        "_redirects",
        "_headers",
        "_server-islands",
        "entry.mjs",
        "server.js",
        "server.mjs",
        "renderers.mjs",
        "middleware.mjs",
    ];
    // Apache can select a handler from any extension in a multi-extension filename.
    const EXECUTABLE: &[&str] = &[
        "php", "phtml", "phar", "phps", "htaccess", "htpasswd", "ini", "cgi", "fcgi", "shtml", "shtm", "asp", "aspx",
        "jsp", "pl", "py", "sh",
    ];
    if PROJECT_NAMES.contains(&lower.as_str())
        || (top
            && (SERVER_ROOT.contains(&lower.as_str())
                || lower.starts_with("astro.config.")
                || lower.starts_with("manifest_")))
        || lower.split('.').any(|part| {
            EXECUTABLE.contains(&part)
                || part
                    .strip_prefix("php")
                    .is_some_and(|s| !s.is_empty() && s.bytes().all(|b| b.is_ascii_digit()))
        })
    {
        return Err(fail(
            at,
            "server, project or executable files cannot be published as static output",
        ));
    }
    Ok(())
}

fn public_asset(name: &str) -> bool {
    let Some((_, ext)) = name.rsplit_once('.') else {
        return false;
    };
    let lower = ext.to_ascii_lowercase();
    spacepress::assets::kind(Path::new(name)).is_some()
        || matches!(
            lower.as_str(),
            "js" | "mjs" | "json" | "bin" | "gz" | "br" | "xsl" | "rss" | "atom" | "md" | "webvtt"
        )
}
