---
uid: zr_863af58e96e756fc5907
title: Queries & Access Control
description: Visitor-scoped and system database handles, filtering operators, and declarative access rules.
order: 2
status: published
publishedAt: 2026-11-21T09:05:00.000Z
---
## Visitor-scoped vs trusted database APIs

Pages, layouts and metadata receive a read-only `db` in their props. Queries and mutations receive `db` in their first handler argument. These handles apply the current visitor's access rules, draft visibility, and field masks. One exception: `db.<global>.get()` is trusted (like an access-rule system read), so a public layout can read site settings even when that global's `access.read` is restricted. The HTTP API still enforces the global's read rule.

```ts
import { query } from "spacepress";

export const recentNotes = query({ access: "anyone" }, async ({ db }) => {
  return await db.notes.list({ orderBy: { publishedAt: "desc" }, limit: 20 });
});
```

Server components and helpers without a context can import `{ db }` from `"spacepress/server"`. On a visitor-scoped handle, `db.system.<kind>` explicitly bypasses visitor access rules. Jobs and access rules already receive a system-scoped handle.

## Filtering with `where`

A bare scalar tests equality. For example, `where: { published: true, score: { gte: 3, lt: 5 } }` requires all three conditions. Use `AND` and `OR` with arrays of filters and `NOT` with one filter.

| Field or comparison | Operators |
|---|---|
| Scalar equality and ordering | `eq`, `ne`, `gt`, `gte`, `lt`, `lte` |
| Membership in an array of scalar values | `in`, `notIn` |
| String patterns | `like`, `notLike`, `ilike`, `notIlike`. The latter two ignore case. Use `%` for any sequence, as in `{ title: { ilike: "ship%" } }`. |
| Null checks | `isNull: true`, `isNotNull: true` |
| List fields | `has` for one item, `eq: []` for an empty list |
| JSON fields | `eq` and `ne` compare the whole value. For a post-backed group, repeater or blocks field, filter on a scalar field instead. |

## Search

`list({ search })` and `count({ search })` on a kind, `?search=` on its API and core list routes, `GET /search` and core's `/wp/v2/search` match words at the start of a word in the kind's searchable fields. Results keep the list's own order.

By default the searchable fields are the title, the content and every `text()` or `richText()` field. Mark fields with `.searchable()` to choose them yourself. Once any field of a kind is marked, only the title, the content and the marked fields are searched. `.searchable(false)` removes a field, including the title or content:

```ts
import { collection, f } from "spacepress";

export const recipes = collection({
  title: f.text(),
  method: f.richText().searchable(),
  chef: f.email().searchable(),
  // Not searched: other fields are marked, and this one isn't.
  supplierCode: f.text().optional(),
  // Never searched, whatever else is marked.
  internalName: f.text().optional().searchable(false),
});
```

`.searchable()` takes `text()`, `richText()`, `email()`, `url()` and `slug()` fields of a collection or table. It isn't valid on `select()`, numbers or other kinds, nor inside a group, repeater or blocks field, a global or a taxonomy.

Access still applies to every search. A reader matches only the rows their read rule returns and only the fields they may read. A word found only in a field hidden from the reader never matches. When a build changes a kind's searchable fields, a queued job rebuilds that kind's index.

## Declarative access rules

The role ladder is ordered: `guest < subscriber < author < editor < admin`. Naming a role admits that role and every higher role.

A kind's `access` takes `read`, `create`, `update`, `delete`, `restore` and `purge` rules. Each rule is one of:

- **A shorthand:** `"anyone"`, `"authenticated"`, `"self"`, `"system"`, a role name, or a boolean.
- **A function** `(ctx) => boolean | AccessFilter`, sync or `async`. Returning a filter limits `read`, `update` and `delete` to the matching rows; other rows answer `404`.

### Queries inside access rules

Access functions on collections, tables, globals, queries, mutations, routes and file buckets receive a read-only system `db`. Read rows with `db.<kind>.list()` or a global with `db.<global>.get()`. Use them to check memberships or grants:

```ts
import { f, table } from "spacepress";

export const projects = table({ name: f.text() }, {
  access: { read: "authenticated", create: "editor", update: "editor", delete: "editor" },
});

export const members = table({
  userId: f.integer(),
  project: f.ref(projects).onDelete("cascade"),
  role: f.select(["viewer", "editor"]),
}, { access: { read: "admin", create: "admin", update: "admin", delete: "admin" } });

export const tasks = table({
  title: f.text(),
  project: f.ref(projects).onDelete("cascade"),
}, {
  access: {
    async read({ user, db }) {
      if (!user) return false;
      const rows = await db.members.list({ where: { userId: user.id } });
      return { project: { in: rows.map((row) => row.project) } };
    },
    create: "authenticated",
    update: "editor",
    delete: "editor",
  },
});
```

- A rule's result is kept for the rest of the request when the rule ran without row `data`. Any database write or rollback in the request clears the kept results.
- Writes, visitor-scoped kind reads (`tasks.list()`), `fetch`, mail, jobs, `once`, connectors, Abilities and WordPress functions are refused in access rules.
- Field rules (`.access()` on a column) stay synchronous and can't query, so they never run one query per row.

### Field masks

`.access({ read, create, update })` on a column strips the field from answers, or refuses writes to it, for callers the rule doesn't admit. It applies on REST, pages, Abilities and client queries alike.
