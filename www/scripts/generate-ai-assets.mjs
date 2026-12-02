// Generates AI-friendly Markdown twins (/md/...), /start.md, /rules.md, /llms.txt,
// /llms-full.txt, /search-index.json, and /.well-known/{ai-catalog,agent-skills/index}.json
// inside www/public/ at build time.
import { readdirSync, readFileSync, writeFileSync, mkdirSync, statSync, existsSync } from "node:fs";
import { createHash } from "node:crypto";
import { join, dirname, relative } from "node:path";
import { fileURLToPath } from "node:url";

import { releaseVersion } from "../../scripts/release/version.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const site = join(here, "..");
const out = join(site, "public");
const SITE_URL = "https://spacepress.dev";

function walkMd(dir, acc = []) {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    const st = statSync(full);
    if (st.isDirectory()) walkMd(full, acc);
    else if (name.endsWith(".md")) acc.push(full);
  }
  return acc;
}

function parseFrontmatter(raw) {
  const m = raw.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);
  if (!m) return { meta: {}, body: raw.trim() };
  const meta = {};
  for (const line of m[1].split(/\r?\n/)) {
    const kv = line.match(/^([a-zA-Z0-9_-]+):\s*(.*)$/);
    if (!kv) continue;
    let val = kv[2].trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    meta[kv[1]] = val;
  }
  return { meta, body: m[2].trim() };
}

function formatMarkdownDoc(title, description, body, url) {
  const lines = [];
  if (!body.startsWith("# ")) {
    lines.push(`# ${title}`, "");
  }
  if (description) {
    lines.push(`> ${description}`, "");
  }
  lines.push(`Source: ${url}`, "", body, "");
  return lines.join("\n");
}

function writeOut(relPath, content) {
  const target = join(out, relPath);
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, content, "utf8");
}

const HANDBOOK_SECTIONS = [
  { id: "mental-model", num: "01", title: "Project Layout & Mental Model", desc: "spacepress.config.ts, sp/ modules, and how the compiler emits native WordPress artifacts." },
  { id: "compiler", num: "02", title: "Rust & OXC Compiler", desc: "TypeScript/TSX parsing in Rust, emitted PHP/SQL/OpenAPI/types, and capital_P_dangit lint." },
  { id: "data-modeling", num: "03", title: "Data Modeling & Migrations", desc: "collection(), table(), global(), extend(\"posts\"), forward-only migration folders, and .column()/.alias() safe renames." },
  { id: "queries-access", num: "04", title: "Queries, Validation & Access", desc: "Typed db queries, row-level filters, field-level .access(), and .validate()." },
  { id: "hooks", num: "05", title: "Hooks & Lifecycle Events", desc: "Transactional collection hooks (.on) and typed WordPress core hooks declared with wp.action() and wp.filter()." },
  { id: "actions-jobs-routes", num: "06", title: "Queries, Mutations, Jobs, Routes & Files", desc: "Typed query() and mutation() functions, Action Scheduler job(), custom HTTP route.ts, and file buckets." },
  { id: "pages-islands", num: "07", title: "Pages, Layouts & Islands", desc: "File-based TSX pages in sp/app/ compiled to PHP and \"use client\" Interactivity API islands." },
  { id: "clients-astro", num: "08", title: "Typed Client, React & Astro", desc: "Generated fetch client, React hooks, and @spacepress/astro external frontend integration." },
  { id: "woocommerce", num: "09", title: "WooCommerce Storefront", desc: "store(), product(), shipping zones, orders, and optimistic cart hooks on native WooCommerce." },
  { id: "react-email", num: "10", title: "React Email Templates", desc: "Transactional email templates in emails/*.tsx rendered via mail.render() and mail.send()." },
  { id: "admin-plugins", num: "11", title: "Admin, Gutenberg & Plugins", desc: "spacepress-admin at /wp-admin/new/, adminScreen(), @spacepress/blocks, and plugins." },
  { id: "markdown-sync", num: "12", title: "Two-Way Markdown Git Sync", desc: "Three-way merges between content/**/*.md and WordPress Admin with stable UIDs." },
  { id: "mcp-agents", num: "13", title: "MCP, Abilities & AI Agents", desc: "WordPress Abilities API annotations and spacepress mcp server for coding agents." },
  { id: "deploy-cli", num: "14", title: "Hosting, Deploy & CLI", desc: "Deploy to Spacefast, Pressable, WordPress.com, or self-hosted WordPress with spacepress push." },
];

export async function generateAiAssets() {
  const scaffold = `npm create spacepress@${await releaseVersion()}`;
  const scaffoldCommand = `${scaffold} my-app`;
  const docsDir = join(site, "content", "docs");
  const postsDir = join(site, "content", "posts");

  const docEntries = [];
  const docSources = {};
  for (const file of walkMd(docsDir).sort()) {
    const rel = relative(docsDir, file).replace(/\\/g, "/");
    const raw = readFileSync(file, "utf8");
    const { meta, body } = parseFrontmatter(raw);
    const isIndex = rel.endsWith("/index.md") || rel === "index.md";
    const docPath = isIndex
      ? rel.replace(/(^|\/)index\.md$/, "")
      : rel.replace(/\.md$/, "");
    docSources[docPath] = rel;
    const section = docPath.includes("/") ? docPath.split("/")[0] : "overview";
    const title = meta.title || docPath.split("/").pop() || "Reference";
    const description = meta.description || "";
    const order = Number(meta.order ?? 999);
    const pageUrl = `${SITE_URL}/docs/${docPath}`;
    const mdRel = `md/docs/${docPath}.md`;
    const mdText = formatMarkdownDoc(title, description, body, pageUrl);

    writeOut(mdRel, mdText);
    if (isIndex && docPath) {
      writeOut(`md/docs/${docPath}/index.md`, mdText);
    }

    docEntries.push({
      title,
      description,
      section,
      order,
      docPath,
      href: `/docs/${docPath}`,
      mdHref: `/${mdRel}`,
      mdText,
    });
  }

  const sourceDir = join(site, "sp", "data");
  mkdirSync(sourceDir, { recursive: true });
  writeFileSync(join(sourceDir, "scaffold.ts"), `export const scaffoldCommand = ${JSON.stringify(scaffoldCommand)};\n`);
  writeFileSync(join(sourceDir, "doc-sources.ts"), `export const docSources: Record<string, string> = ${JSON.stringify(docSources, null, 2)};\n`);

  docEntries.sort((a, b) => a.section.localeCompare(b.section) || a.order - b.order || a.title.localeCompare(b.title));

  const postEntries = [];
  for (const file of walkMd(postsDir).sort()) {
    const raw = readFileSync(file, "utf8");
    const { meta, body } = parseFrontmatter(raw);
    const slug = meta.slug || relative(postsDir, file).replace(/\.md$/, "");
    const title = meta.title || slug;
    const description = meta.excerpt || "";
    const pageUrl = `${SITE_URL}/blog/${slug}`;
    const mdRel = `md/blog/${slug}.md`;
    const mdText = formatMarkdownDoc(title, description, body, pageUrl);
    writeOut(mdRel, mdText);
    postEntries.push({
      title,
      description,
      slug,
      href: `/blog/${slug}`,
      mdHref: `/${mdRel}`,
      mdText,
    });
  }

  const quickStartMd = [
    "# SpacePress Quick Start",
    "",
    "> Go from zero to a running SpacePress application on local WordPress in 3 minutes — no Docker or Rust toolchain required.",
    "",
    `Source: ${SITE_URL}/quick-start/`,
    "",
    "## 1. Scaffold a new project",
    "",
    "```sh",
    scaffoldCommand,
    "cd my-app",
    "```",
    "",
    "## 2. Start local WordPress",
    "",
    "```sh",
    "npm run dev",
    "```",
    "",
    "## 3. Check & auto-fix",
    "",
    "```sh",
    "npx spacepress check",
    "npx spacepress check --fix",
    "```",
    "",
    "## 4. Sync Markdown content",
    "",
    "```sh",
    "npx spacepress sync",
    "```",
    "",
    "## 5. Build & deploy",
    "",
    "Deploy to Spacefast, Pressable, WordPress.com, or any self-hosted WordPress site:",
    "",
    "```sh",
    "npx spacepress build",
    "npx spacepress login https://example.com && npx spacepress push",
    "```",
    "",
  ].join("\n");
  writeOut("md/quick-start.md", quickStartMd);

  const handbookMd = [
    "# The SpacePress Handbook",
    "",
    "> End-to-end engineering handbook covering every layer of SpacePress — Rust/OXC compiler, schemas, SQL migrations, access control, queries and mutations, jobs, TSX pages, WooCommerce, React Email, Markdown sync, MCP, and deployment.",
    "",
    `Source: ${SITE_URL}/handbook/`,
    "",
    "## Chapters",
    "",
    ...HANDBOOK_SECTIONS.map((s) => `- **${s.num}. [${s.title}](${SITE_URL}/handbook/#${s.id})** — ${s.desc}`),
    "",
    "For complete topic-by-topic technical specs, fetch `/llms.txt` or `/llms-full.txt`.",
    "",
  ].join("\n");
  writeOut("md/handbook.md", handbookMd);

  const changelogMd = [
    "# SpacePress Changelog",
    "",
    `Source: ${SITE_URL}/changelog/`,
    "",
    '## v0 "Istanbul" · CLI 0.3.0 · First release',
    "",
    "Write a WordPress application in TypeScript. SpacePress compiles its schema, server functions and TSX pages into plugins that run on PHP.",
    "",
    `- Model editorial content with collections and relational data with SQL tables. SpacePress generates forward-only migrations from your schema. [Schema and storage](${SITE_URL}/docs/core/schema-and-storage/)`,
    `- Read data with \`query()\`, write it with \`mutation()\`, and queue background work with \`job()\`. [Server functions](${SITE_URL}/docs/core/actions-jobs-routes/)`,
    `- Render pages on the server and add interactive components with \`"use client"\`. Islands can call your server functions through the generated typed API. [Pages and islands](${SITE_URL}/docs/core/pages-and-islands/)`,
    `- Keep Markdown in Git and edit the same content in WordPress. This site uses \`@spacepress/docs\` for its documentation pages and navigation. [Build a docs site](${SITE_URL}/docs/integrations/docs-package/)`,
    "",
  ].join("\n");
  writeOut("md/changelog.md", changelogMd);

  // Publish skills under /.well-known/agent-skills/ and catalog at /.well-known/ai-catalog.json
  const repoRoot = join(site, "..");
  const skillsDir = join(repoRoot, "skills");
  const skillEntries = [];
  if (existsSync(skillsDir)) {
    for (const name of readdirSync(skillsDir).sort()) {
      const skillFile = join(skillsDir, name, "SKILL.md");
      if (!existsSync(skillFile)) continue;
      const raw = readFileSync(skillFile, "utf8");
      const { meta } = parseFrontmatter(raw);
      const digest = createHash("sha256").update(raw, "utf8").digest("hex");
      const relOut = `.well-known/agent-skills/${name}/SKILL.md`;
      writeOut(relOut, raw);
      skillEntries.push({
        name: meta.name || name,
        type: "skill-md",
        description: meta.description || "",
        url: `/${relOut}`,
        digest: `sha256:${digest}`,
      });
    }
  }

  const startMd = [
    "# Build a SpacePress app",
    "",
    "You are helping someone build a TypeScript application that compiles directly into native PHP, SQL migrations, and WordPress plugins — headful WordPress by default, zero Node.js in production. Finish with a working local WordPress site they can open and inspect.",
    "",
    "## 1. Inspect the current directory",
    "",
    "Look at what is already in the workspace before scaffolding or asking questions. If the goal is still unclear, ask **one** concise question: *What are you building, and what should editors manage in WordPress?* Do not re-ask anything the user already told you.",
    "",
    "Choose the matching path:",
    "",
    "- **Already a SpacePress project (`spacepress.config.ts` exists):** Read `AGENTS.md` and use the `spacepress` MCP server (`schema`, `check`, `docs_search`, `docs_read`). Do not scaffold over it.",
    "- **Migrating an existing schema (EmDash, Payload, Sanity, or Zero):** Run `npx spacepress migrate config --from emdash|payload|sanity|zero <input> --out spacepress.config.ts` to convert statically without executing source code.",
    `- **Brand new project:** With Node.js 22 or later, run \`${scaffold} <dir>\`. The starter runs \`spacepress init\` to write \`AGENTS.md\`, \`.mcp.json\`, and the installed compiler’s skills. This source ships ${skillEntries.length} skills in both \`.agents/skills/\` and \`.claude/skills/\`.`,
    "- **Different existing app:** Ask before replacing its framework or files.",
    "",
    "## 2. Read the compiler rules first",
    "",
    `Read [${SITE_URL}/rules.md](${SITE_URL}/rules.md) before writing TypeScript so you follow the exact TS-to-PHP subset, import boundaries, access rules, and safe migration conventions on the first try.`,
    "",
    "## 3. Build one complete vertical slice",
    "",
    "1. **Model the data:** Use `collection()` (or `extend(\"posts\")`) for editorial content backed by WordPress posts (Gutenberg, drafts, revisions, `sync: \"content/**/*.md\"`), and `table()` for relational SQL data with explicit `access` rules.",
    "2. **Add server logic & pages:** Export `query()` (reads) and `mutation()` (writes) functions or `job()` queues from `sp/`, and build at least one headful server-rendered TSX page in `sp/app/` (plus a `\"use client\"` island if interactivity is needed). Only generate/wire an external frontend (`sp/_generated/client/` or `@spacepress/astro`) if the user explicitly wants headless.",
    "3. **Compile and check:** Run `npx spacepress check` after every edit (`npx spacepress check --fix` fixes lint warnings like `capital_P_dangit`), and `npx spacepress init` after changing `spacepress.config.ts` so `AGENTS.md` stays in sync.",
    "4. **Boot local WordPress and verify:** Run `npm run dev` (or `npx spacepress dev --detach`). The first run downloads WordPress Studio and sets up WordPress and PHP over the network. Confirm the local site and `/wp-admin/new/` respond cleanly.",
    "5. **Hand back:** Share the local site URL, `/wp-admin/new/` admin URL, what is editable, and any remaining caveats. Do not create production credentials or push to a live site without explicit user approval.",
    "",
    "## 4. Reference & discovery",
    "",
    `- Compiler rules: ${SITE_URL}/rules.md`,
    `- Full documentation index: ${SITE_URL}/llms.txt`,
    `- Full documentation corpus: ${SITE_URL}/llms-full.txt`,
    `- Agent skills catalog: ${SITE_URL}/.well-known/agent-skills/index.json`,
    `- Local dev MCP server: \`npx --no-install spacepress mcp\` (read-only docs, live schema, check, and local queries; separate from a running site's authenticated runtime MCP at \`<site>/wp-json/mcp/spacepress-<app>\`).`,
    "",
  ].join("\n");
  writeOut("start.md", startMd);

  const rulesMd = [
    "# SpacePress Coding Agent Rules",
    "",
    "These rules describe the compiler used to build this site. In an existing app, read its generated `AGENTS.md` and use the local MCP tools `docs_search` and `docs_read` for the installed version.",
    "",
    "With the published 0.3.2 compiler, import visitor-scoped kinds from `spacepress/server/db`, take the input as the first query or mutation argument, and import field builders such as `date` and `number` directly from `spacepress`. The current compiler uses the context and field namespace below.",
    "",
    "## Core compilation model",
    "",
    "- **Server TypeScript compiles to native PHP — not Node.js.** Use supported built-ins and npm sources that fit the compiler subset. Host APIs such as `fs` and `child_process` are unavailable.",
    "- **Headful WordPress is the default.** Files under `sp/app/**/page.tsx` and `layout.tsx` compile directly into server-rendered PHP inside WordPress. Interactive widgets belong in `\"use client\"` components compiled to the WordPress Interactivity API. Only wire `sp/_generated/client/` or `@spacepress/astro` when the user explicitly wants a separate headless frontend.",
    "- **Never edit `sp/_generated/` or `sp/dist/`.** `spacepress build` regenerates them. Commit `sp/_generated/` (migration folders, types, plugin lockfile). Ignore `sp/dist/` and `.sp/` in Git.",
    "- Put project settings in `spacepress.config.ts` and application code in `sp/`. Set `dir` in `defineConfig()` to use a different application directory.",
    "",
    "## Exact import boundaries",
    "",
    "- `\"spacepress\"`: schema and config builders (`collection`, `table`, `global`, `extend`, `taxonomy`, `query`, `mutation`, `job`, `cron`, `env`, and `defineConfig`) and the field namespace `f` (`f.text()`, `f.ref()`).",
    "- `\"spacepress/server\"`: server APIs (`db`, `HttpError`, and input helpers). Read `db` from page and layout props or the first argument of a query or mutation. Import `db` in server components and standalone helpers that have no context. Use `db.<kind>` for visitor-scoped operations and `db.system.<kind>` for trusted operations. The mutation context also supplies `mail` and `once`.",
    "- `\"spacepress/app\"`: page and layout helpers (`Link`, `Content`, `notFound`, `headings`, and `apiReference`). Import per-route types from `./$types`. Hierarchical kinds expose `nav()` and `pager()` on their database handles.",
    "- `\"spacepress/server/wp\"`: typed WordPress functions, `abilities.call()`, and `wp.action()` and `wp.filter()`.",
    "- `\"spacepress/commerce\"`: WooCommerce builders such as `store()` and `product()`. Use `\"spacepress/admin\"` for custom admin screens, dashboards, and widgets.",
    "- `\"react\"`, `\"spacepress/react\"`, & `sp/_generated/api`: standard React hooks (`useState`, `useEffect`, `useRef`) from `\"react\"`, SpacePress hooks (`useLive`, `useMutation`, `useMount`, `useEvent`, `sharedState`, `uploadFile`) from `\"spacepress/react\"`, and typed `api` references from `#sp/api` — valid inside `\"use client\"` components and external React apps.",
    "",
    "- Put an island in a separate `.tsx` file under `sp/components/` starting with `\"use client\"`. Export a capitalized named component, destructure its props, call hooks in the component body, and return one HTML element. Read or write data through the generated `api`. Keep server imports out of the island and its dependencies.",
    "",
    "## Data modeling & migrations",
    "",
    "- Use `collection()` (or `extend(\"posts\")`) for editorial content that needs Gutenberg, drafts, revisions, comments, URL routing, or `sync: \"content/**/*.md\"`.",
    "- Use `table()` for relational application rows (tasks, votes, orders, subscriptions) stored in dedicated SQL tables with `.index([...])` and incremental migrations.",
    "- Export kinds, queries, mutations, and jobs from `spacepress.config.ts` or any file under `sp/` — they register automatically by export name; `defineConfig()` does not list them.",
    "- Use `f.integer()` for whole numbers, `f.number()` for finite numbers including fractions, `f.date()` for a `YYYY-MM-DD` string, and `f.timestamp()` for a UTC ISO timestamp.",
    "- Compiled handlers support `Date.now()` and four Date instance methods: `getTime()`, `valueOf()`, `toISOString()` and `toJSON()`. Use `new Date().toISOString().slice(0, 10)` for a UTC calendar date.",
    `- In \`where\`, a bare scalar means equality. Scalars support \`eq/ne\`, \`gt/gte/lt/lte\`, \`in/notIn\`, and \`isNull/isNotNull\`. For text patterns use \`like/notLike/ilike/notIlike\`. For list membership use \`has\`. Combine conditions with \`AND\`, \`OR\`, or \`NOT\`. [Filter examples and field restrictions](${SITE_URL}/md/docs/core/queries-and-access.md)`,
    "- For `<form action={myMutation}>`, declare the mutation input as `number` to parse a numeric form field. Empty numeric fields are omitted and invalid values produce a field error. An HTML number control alone does not change a string input’s type.",
    "- **Safe renames:** Migrations are forward-only and never rename or drop columns. To rename a field, keep its SQL column with `.column(\"old_name\")` (no DDL) and add `.alias(\"oldName\")` so callers using the old name keep working.",
    "- **WooCommerce checkout:** Whenever a project exports `store()` alongside `sp/app/`, include a public `sp/app/checkout/page.md` containing WooCommerce's native Checkout Block (`<!-- wp:woocommerce/checkout -->`).",
    "- **Markdown sync:** Avoid raw HTML comments (`<!-- ... -->`) in synced `.md` files and never reuse a deleted document's `uid` for a new file.",
    "",
    "## Security & authorization",
    "",
    "- Declare explicit `access` rules on every `collection()`, `table()`, `global()`, `query()`, and `mutation()`, and export `access` or `signature` for HTTP handlers in `route.ts`.",
    "- For user-owned rows, return a row filter (`({ user }) => (user ? { ownerId: user.id } : false)`) rather than only checking truthiness; never trust a client-supplied `userId` in a mutation.",
    "- Attach field-level `.access({ read: \"admin\" })` to sensitive columns so REST, pages, and generated clients strip them automatically.",
    "- `db.<global>.get()` in pages, layouts, and other compiled server code is trusted: it bypasses the global's read rule so a public layout can still read site settings. The HTTP API (`GET /globals/<name>`) still enforces `access.read`. Prefer `read: \"anyone\"` when clients also fetch the global; keep `update` restricted as needed.",
    "- Use `query()` for reads (its Ability is marked read-only, and the build refuses writes in it) and `mutation()` for writes; mark mutations that delete or overwrite with `destructive: true` so agents confirm first (`agents: false` hides a function from REST discovery and MCP). `action()` and `jobs.<name>` are gone: queue a job with `myJob.enqueue(...)`.",
    "",
    "## Verification workflow",
    "",
    "- Run `npx spacepress check` after every edit to `spacepress.config.ts` or `sp/` (`npx spacepress check --fix` applies auto-fixes such as `capital_P_dangit` for proper `WordPress` spelling).",
    "- On a fresh machine, `spacepress dev` needs network access to download WordPress Studio and set up WordPress and PHP.",
    "- Run `npx spacepress init` after config changes (`npx spacepress init --check` in CI).",
    "- Before deploying to production, always run `npx spacepress push --dry-run`, obtain explicit user approval, and verify afterward with `npx spacepress doctor --site <url> --links`.",
    "- On WP Cloud (Pressable / WordPress.com), avoid `/files/*` for custom public downloads and copy top-level `public/*.{js,wasm,txt}` files into `/srv/htdocs/` before purging edge cache.",
    "",
  ].join("\n");
  writeOut("rules.md", rulesMd);

  writeOut(
    ".well-known/agent-skills/index.json",
    JSON.stringify(
      {
        $schema: "https://schemas.agentskills.io/discovery/0.2.0/schema.json",
        skills: skillEntries,
      },
      null,
      2
    ) + "\n"
  );

  writeOut(
    ".well-known/ai-catalog.json",
    JSON.stringify(
      {
        specVersion: "0.9",
        host: {
          displayName: "SpacePress",
          identifier: "spacepress.dev",
          documentationUrl: `${SITE_URL}/docs/`,
        },
        entries: [
          {
            identifier: "urn:air:spacepress.dev:start:guide",
            displayName: "Build a SpacePress app",
            type: "text/markdown",
            url: `${SITE_URL}/start.md`,
            description: "Imperative playbook for an AI coding agent building a headful or optional-headless SpacePress app.",
            tags: ["spacepress", "spacepress", "wordpress", "typescript", "getting-started"],
          },
          {
            identifier: "urn:air:spacepress.dev:rules:guidelines",
            displayName: "SpacePress Coding Agent Rules",
            type: "text/markdown",
            url: `${SITE_URL}/rules.md`,
            description: "Concise TS-to-PHP compiler rules, import boundaries, access patterns, and migration conventions.",
            tags: ["spacepress", "rules", "compiler", "typescript", "php"],
          },
          {
            identifier: "urn:air:spacepress.dev:agent-skills:index",
            displayName: "SpacePress Agent Skills",
            type: "application/agent-skills+json",
            url: `${SITE_URL}/.well-known/agent-skills/index.json`,
            description: "All procedural agent skills bundled in the SpacePress CLI (schema, pages, actions, WooCommerce, Markdown sync, security audit, deployment, migrations).",
            tags: ["spacepress", "agent-skills", "wordpress", "mcp"],
          },
          {
            identifier: "urn:air:spacepress.dev:docs:llms-txt",
            displayName: "SpacePress docs index (llms.txt)",
            type: "text/plain",
            url: `${SITE_URL}/llms.txt`,
            description: "Plain-text index of every SpacePress documentation page and Markdown twin.",
            tags: ["spacepress", "documentation", "llms.txt"],
          },
        ],
      },
      null,
      2
    ) + "\n"
  );

  // Build /llms.txt (grouped cleanly per llms.txt convention)
  const grouped = new Map();
  for (const d of docEntries) {
    if (!grouped.has(d.section)) grouped.set(d.section, []);
    grouped.get(d.section).push(d);
  }

  const llmsLines = [
    "# SpacePress",
    "",
    "> SpacePress is a full-stack TypeScript framework whose Rust and OXC compiler compiles schemas, SQL tables, access rules, queries and mutations, Action Scheduler jobs, and React TSX pages directly into native PHP, SQL migrations, OpenAPI 3.1, and standard WordPress plugins — zero Node.js in production.",
    "",
    `- Start here (agent build playbook): ${SITE_URL}/start.md`,
    `- Compiler rules & guardrails: ${SITE_URL}/rules.md`,
    `- Agent skills catalog: ${SITE_URL}/.well-known/agent-skills/index.json`,
    `- Full corpus: ${SITE_URL}/llms-full.txt`,
    `- Website: ${SITE_URL}`,
    "",
    "## Core Pages",
    "",
    `- [Quick Start](${SITE_URL}/md/quick-start.md): Go from zero to a running SpacePress app on local WordPress in 3 minutes.`,
    `- [The SpacePress Handbook](${SITE_URL}/md/handbook.md): Interactive 14-chapter engineering handbook with live WebAssembly compiler sandboxes.`,
    `- [Changelog](${SITE_URL}/md/changelog.md): Release notes for v0 "Istanbul".`,
    `- [Browser Playground](${SITE_URL}/play/): Edit TypeScript apps in the browser and boot them in WordPress Playground.`,
    `- [Examples](${SITE_URL}/examples/): Real compiled SpacePress applications.`,
    "",
  ];

  for (const [section, items] of grouped.entries()) {
    const label = section.charAt(0).toUpperCase() + section.slice(1);
    llmsLines.push(`## Reference: ${label}`, "");
    for (const d of items) {
      llmsLines.push(`- [${d.title}](${SITE_URL}${d.mdHref})${d.description ? `: ${d.description}` : ""}`);
    }
    llmsLines.push("");
  }

  if (postEntries.length > 0) {
    llmsLines.push("## Blog", "");
    for (const p of postEntries) {
      llmsLines.push(`- [${p.title}](${SITE_URL}${p.mdHref})${p.description ? `: ${p.description}` : ""}`);
    }
    llmsLines.push("");
  }

  writeOut("llms.txt", llmsLines.join("\n"));

  // Build /llms-full.txt
  const fullParts = [
    "# SpacePress — Full Documentation Corpus",
    "",
    `Index: ${SITE_URL}/llms.txt`,
    "",
    "---",
    "",
    startMd,
    "---",
    "",
    rulesMd,
    "---",
    "",
    quickStartMd,
    "---",
    "",
    handbookMd,
    ...docEntries.flatMap((d) => ["---", "", d.mdText]),
    ...postEntries.flatMap((p) => ["---", "", p.mdText]),
  ];
  writeOut("llms-full.txt", fullParts.join("\n"));

  // Build /search-index.json
  const searchIndex = [
    { title: "Quick Start", description: "Go from zero to a running SpacePress app in 3 minutes.", href: "/quick-start/", group: "Start" },
    { title: "The SpacePress Handbook", description: "Complete 14-chapter interactive engineering handbook.", href: "/handbook/", group: "Handbook" },
    { title: "Browser Playground", description: "Edit TypeScript apps, compile in WASM, and run in WordPress Playground.", href: "/play/", group: "Tools" },
    { title: "SpacePress Examples", description: "Real compiled SpacePress applications.", href: "/examples/", group: "Examples" },
    { title: "SpacePress Reference", description: "Browse all topic-by-topic technical reference pages.", href: "/docs/", group: "Reference" },
    { title: "SpacePress Blog", description: "Engineering notes and announcements.", href: "/blog/", group: "Blog" },
    { title: "Changelog (v0 Istanbul)", description: "Release notes for SpacePress.", href: "/changelog/", group: "Project" },
    { title: "Agent Start Playbook (start.md)", description: "Imperative step-by-step instructions for coding agents building a SpacePress app.", href: "/start.md", group: "AI Agents" },
    { title: "Coding Agent Rules (rules.md)", description: "TS-to-PHP compiler rules, import boundaries, access control, and safe migrations.", href: "/rules.md", group: "AI Agents" },
    ...HANDBOOK_SECTIONS.map((s) => ({
      title: `${s.num}. ${s.title}`,
      description: s.desc,
      href: `/handbook/#${s.id}`,
      group: "Handbook",
    })),
    ...docEntries.map((d) => ({
      title: d.title,
      description: d.description,
      href: `${d.href}/`,
      group: `Reference · ${d.section}`,
    })),
    ...postEntries.map((p) => ({
      title: p.title,
      description: p.description,
      href: `${p.href}/`,
      group: "Blog",
    })),
  ];
  writeOut("search-index.json", JSON.stringify(searchIndex));

  return { docs: docEntries.length, posts: postEntries.length, searchItems: searchIndex.length };
}
