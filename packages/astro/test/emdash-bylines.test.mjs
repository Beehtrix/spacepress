import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { createInterface } from "node:readline";
import { test } from "node:test";
import { parseHTML } from "linkedom";
import { entryBylines } from "../src/emdash/bylines.js";

const repo = resolve(import.meta.dirname, "../../..");
const official = join(repo, "examples/emdash/official-sites");

test("older credit terms and native author profiles keep their public fields", () => {
  const authorId = { id: 3, name: "Pen Name", email: "private@example.test", userId: 4 };
  const explicit = entryBylines({ credits: [{ id: 8, name: "Guest", role: "Essay" }] }, "en", authorId);
  assert.equal(explicit.bylines[0].roleLabel, "Essay");
  assert.equal(explicit.byline.displayName, "Guest");
  assert.deepEqual(entryBylines({ credits: [8] }, "en", authorId), { byline: null, bylines: [] });
  const inferred = entryBylines({}, "en", authorId);
  assert.equal(inferred.byline.displayName, "Pen Name");
  assert.equal(inferred.bylines[0].source, "inferred");
  assert.ok(!("email" in inferred.byline) && !("userId" in inferred.byline));
});

test("published WordPress credits render through the pinned Astro byline component", { timeout: 300_000 }, async (t) => {
  const work = mkdtempSync(join(tmpdir(), "spacepress-bylines-"));
  t.after(() => rmSync(work, { recursive: true, force: true }));
  const project = join(work, "app");
  mkdirSync(project);
  cpSync(join(official, "sp"), join(project, "sp"), { recursive: true });
  cpSync(join(official, "spacepress.config.ts"), join(project, "spacepress.config.ts"));
  execFileSync(process.env.SP_BIN ?? join(repo, "target/debug/spacepress"), ["build", project, "--quiet"]);
  const server = spawn("php", [join(repo, "tests/php/wp.php"), "serve", join(project, "sp/dist/wp-content"), "private-account=author"], {
    stdio: ["ignore", "pipe", "inherit"], env: { ...process.env, SP_WP_THEMES: "1", SP_WP_CLI: "1" },
  });
  t.after(() => server.kill("SIGTERM"));
  const site = JSON.parse(await new Promise((ok, fail) => {
    createInterface({ input: server.stdout }).once("line", ok);
    server.once("error", fail);
    server.once("exit", (code) => fail(new Error(`WordPress exited with ${code}`)));
  }));
  const previous = process.env.SP_URL;
  process.env.SP_URL = site.url;
  t.after(() => { if (previous === undefined) delete process.env.SP_URL; else process.env.SP_URL = previous; });
  const { getEmDashEntry, getEmDashCollection } = await import("../src/emdash/client.js");
  async function api(path, body) {
    const response = await fetch(`${site.url}/wp-json/spacepress/v1/${path}`, body === undefined ? {} : {
      method: "POST", headers: { "content-type": "application/json", authorization: `Basic ${btoa(site.users.admin.appPassword)}` },
      body: JSON.stringify(body),
    });
    const json = await response.json();
    assert.ok(response.ok, `${path} returned ${response.status}: ${json.detail ?? json.message}`);
    return json.data;
  }
  const userId = site.users["private-account"].id;
  const pen = await api("credits", { name: "A. Writer", userId, displayNames: { en: "A. Writer", fr: "La Plume" } });
  const guest = await api("credits", { name: "Guest Press", isGuest: true, displayNames: { en: "Guest Press", fr: "Presse invitée" } });
  assert.equal(pen.userId, userId);
  const native = await api(`credits/${pen.id}`);
  assert.equal(native.name, "A. Writer");
  assert.ok(!("userId" in native));
  assert.ok(!(await fetch(`${site.url}/wp-json/wp/v2/users/${userId}`)).ok);
  const post = (title, bylineLocale, credits, role, status = "published") => api("posts", {
    title, bylineLocale, status, credits, creditRoles: { [guest.id]: role },
  });
  await post("First", "fr", [guest.id, pen.id], "Traduction");
  await post("Second", "en", [pen.id, guest.id], "Photography");
  await post("Untranslated", "de", [pen.id], "");
  await post("Secret draft", "en", [guest.id], "", "draft");

  const { entry } = await getEmDashEntry("posts", "first");
  assert.equal(entry.data.byline.displayName, "Presse invitée");
  assert.deepEqual(entry.data.bylines.map(({ byline, sortOrder, roleLabel }) => [byline.displayName, byline.isGuest, sortOrder, roleLabel]), [
    ["Presse invitée", true, 0, "Traduction"], ["La Plume", false, 1, null],
  ]);
  assert.equal(entry.data.byline.translationGroup, String(guest.id));
  const bySlug = new Map((await getEmDashCollection("posts", { rendered: false })).entries.map((e) => [e.id, e.data]));
  assert.deepEqual(bySlug.get("first").bylines, entry.data.bylines);
  assert.equal(bySlug.get("second").bylines[1].roleLabel, "Photography");
  assert.equal(bySlug.get("untranslated").byline, null);
  assert.ok(!bySlug.has("secret-draft"));
  assert.equal((await getEmDashEntry("posts", "secret-draft")).entry, null);

  cpSync(join(repo, "examples/emdash/starter/theme"), join(site.dir, "content/themes/spacepress-publication"), { recursive: true });
  const wp = (...args) => execFileSync("php", [site.wpCli.phar, `--path=${site.wpCli.path}`, `--url=${site.url}`, ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  wp("eval-file", join(repo, "examples/emdash/starter/configure.php"), "blog", site.wpCli.path);
  const sample = (await getEmDashEntry("posts", "the-pleasure-of-a-small-beginning")).entry;
  assert.deepEqual(sample.data.bylines.map((c) => [c.byline.displayName, c.roleLabel]), [
    ["Field Notes Desk", null], ["Guest Contributor", "Guest essay"],
  ]);
  // WP-CLI on PHP 8.5 may print its own deprecations before the JSON line.
  const output = wp("spacepress", "find", "posts");
  const { data: savedPosts } = JSON.parse(output.split("\n").find((line) => line.startsWith("{")));
  const saved = savedPosts.find((item) => item.title === "First");
  assert.deepEqual(saved.credits, [guest.id, pen.id]);
  assert.equal(saved.creditRoles[guest.id], "Traduction");
  const page = await fetch(`${site.url}/posts/first`);
  assert.equal(page.status, 200);
  const nativePage = parseHTML(await page.text()).document;
  assert.match(nativePage.querySelector(".byline").textContent, /Presse invitée \(Traduction\), La Plume/);
  const secondPage = parseHTML(await (await fetch(`${site.url}/posts/second`)).text()).document;
  assert.match(secondPage.querySelector(".byline").textContent, /A\. Writer, Guest Press \(Photography\)/);
  assert.doesNotMatch(secondPage.body.textContent, /private-account/);

  // Build the original display component against the same anonymous WordPress backend.
  const frontend = join(work, "frontend");
  mkdirSync(join(frontend, "src/pages"), { recursive: true });
  symlinkSync(resolve(import.meta.dirname, "../node_modules"), join(frontend, "node_modules"), "dir");
  cpSync(join(official, "blog/src/components/Byline.astro"), join(frontend, "src/Byline.astro"));
  const integration = new URL("../src/emdash/integration.js", import.meta.url).href;
  writeFileSync(join(frontend, "astro.config.mjs"), `import { spEmdash } from ${JSON.stringify(integration)};
export default { integrations: [spEmdash()] };`);
  writeFileSync(join(frontend, "src/pages/index.astro"), `---
import Byline from "../Byline.astro";
import { getEmDashEntry } from "emdash";
const { entry } = await getEmDashEntry("posts", "first");
---
<Byline bylines={entry.data.bylines} layout="list" />`);
  execFileSync(process.execPath, [join(frontend, "node_modules/astro/bin/astro.mjs"), "build"], {
    cwd: frontend, env: { ...process.env, ASTRO_TELEMETRY_DISABLED: "1" },
  });
  const html = readFileSync(join(frontend, "dist/index.html"), "utf8");
  const { document } = parseHTML(html);
  assert.deepEqual([...document.querySelectorAll(".byline-list__name")].map((el) => el.textContent), ["Presse invitée", "La Plume"]);
  assert.equal(document.querySelector(".byline-list__role").textContent, "Traduction");
  assert.doesNotMatch(html, /private-account/);
});
