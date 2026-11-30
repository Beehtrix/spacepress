// Compare the public content returned by Astro and the migrated WordPress app for the same URL.
// Run npm ci in packages/astro, then cargo build -p spacepress -p spacepress-migrate --bins.
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import { cpSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";

const repo = fileURLToPath(new URL("../../..", import.meta.url));
const astroPackage = join(repo, "packages/astro");
const requireAstro = createRequire(join(astroPackage, "package.json"));
const { dev } = await import(pathToFileURL(requireAstro.resolve("astro")).href);

test("Astro and WordPress render the same component tree across requests", async (t) => {
  const work = mkdtempSync(join(tmpdir(), "spacepress-astro-templates-"));
  t.after(() => rmSync(work, { recursive: true, force: true }));
  const source = join(work, "source");
  const output = join(work, "candidate");
  cpSync(new URL("templates", import.meta.url), source, { recursive: true });
  symlinkSync(join(astroPackage, "node_modules"), join(source, "node_modules"), "dir");
  writeFileSync(join(source, "package.json"), JSON.stringify({ type: "module" }));
  const astro = await dev({
    root: source,
    server: { host: "127.0.0.1", port: 0 },
    logLevel: "error",
    devToolbar: { enabled: false },
  });
  try {
    const migrate = process.env.SP_MIGRATE_BIN ?? join(repo, "target/debug/spacepress-migrate");
    const { entries } = JSON.parse(execFileSync(migrate, ["--from", "astro", "app", source, "--out", output]));
    assert.ok(entries.every((e) => e.outcome === "mapped"), JSON.stringify(entries));
    execFileSync(process.env.SP_BIN ?? join(repo, "target/debug/spacepress"), ["build", output, "--quiet"]);
    const server = spawn("php", ["-d", "memory_limit=512M", join(repo, "tests/php/serve_built.php"), join(output, "sp/dist/wp-content")], {
      env: { ...process.env, SP_WP_THEMES: "1" },
      stdio: ["ignore", "pipe", "inherit"],
    });
    const ended = once(server, "exit");
    try {
      const [line] = await Promise.race([
        once(createInterface({ input: server.stdout }), "line"),
        ended.then(([code]) => { throw new Error(`WordPress exited during startup with code ${code}`); }),
      ]);
      const { url } = JSON.parse(line);
      for (const path of ["/", "/users/lina/", "/users/empty/", "/users/second/"]) {
        const pages = await Promise.all([`http://127.0.0.1:${astro.address.port}`, url].map(async (origin) => {
          const response = await fetch(origin + path);
          assert.equal(response.status, 200, origin + path);
          const article = (await response.text()).match(/<article>[\s\S]*?<\/article>/)?.[0];
          assert.ok(article, `missing article at ${origin}${path}`);
          return article;
        }));
        assert.equal(pages[1], pages[0], path);
      }
    } finally {
      server.kill("SIGTERM");
      await ended;
    }
  } finally {
    await astro.stop();
  }
});
