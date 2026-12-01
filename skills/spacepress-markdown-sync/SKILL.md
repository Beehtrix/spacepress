---
name: spacepress-markdown-sync
description: "Use when setting up or troubleshooting two-way Markdown and Git sync in a SpacePress project: configuring sync globs on collections, syncing with spacepress sync, handling UIDs and 3-way merge conflicts, or enabling GitHub sync workflows."
compatibility: "Targets SpacePress 0.3 (WordPress 7.1+, PHP 8.2+). Requires the `spacepress` CLI and Node.js 22+."
---

# Configure two-way Markdown and Git sync

## When to use

- Storing editorial content (docs, blog posts, products) as Markdown files in Git while letting editors work in WordPress Admin.
- Syncing changes between a local repository and a dev or production WordPress site, or resolving a sync conflict.

## Inputs required

- Which collection, `extend("posts" | "pages")`, taxonomy, or product kind should sync, and its target glob (for example `content/guides/**/*.md`).
- Target site URL when syncing against a remote site (local dev site is the default).

## Procedure

1. Add a `sync` glob to the kind declaration. Use `**` for hierarchical collections (folder `index.md` files become parent items):

   ```ts
   // sp/guides-sync.ts
   import { collection, f } from "spacepress";

   export const guides = collection({
     title: f.text().min(1).max(160),
     slug: f.slug({ source: "title" }),
     content: f.richText().optional(),
   }, {
     hierarchical: true,
     sync: "content/guides/**/*.md",
   });
   ```

2. Keep front matter schema-valid and avoid raw HTML comments (`<!-- ... -->`) inside Markdown bodies. Each synced record keeps an immutable `uid` so renames and slug changes stay linked — never reuse a deleted record's `uid` for a brand-new file.

3. Check sync state and perform a 3-way merge:

   ```bash
   spacepress sync status
   spacepress sync
   ```

4. For automated PR-based sync from WordPress Admin edits, scaffold the GitHub workflow and wire repository dispatch:

   ```bash
   spacepress init --github
   spacepress git-dispatch status
   ```

## Verification

Run `spacepress check` and `spacepress sync --check` to confirm front matter validates against the schema and local files match the target site cleanly. The sync check exits with code `2` if it finds pending changes or conflicts.

## Failure modes / debugging

- If a local sync exits with code `5`, edit the conflict draft under `.sp/conflicts/<uid>.md` to keep the desired version. Run `spacepress sync resolve <uid>` followed by `spacepress sync`.
- If `spacepress sync --pr` reports conflicts, read the conflict draft on the sync pull request branch. Make the record agree in WordPress and on the default branch, then rerun `spacepress sync --pr`.
- **Deleted remote post conflicts with local edit:** If replacing a deleted doc with a new page, assign a fresh `uid` instead of reusing the deleted post's `uid`.
- **`core/html can't be written as Markdown`:** Remove raw HTML comments or unsupported raw HTML blocks from the `.md` body.

## Escalation

Read [Two-Way Markdown & Git Sync](https://spacepress.dev/md/docs/integrations/markdown-sync.md). With the local SpacePress MCP server, use `docs_search` and pass a result’s path to `docs_read`. Ask the user before discarding conflicting edits made in WordPress Admin.
