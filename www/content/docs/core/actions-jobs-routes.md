---
uid: zr_cafaa9320a72607c6f4f
title: Queries, Mutations, Jobs, Hooks & HTTP Routes
description: Server functions with query() and mutation(), Action Scheduler jobs, transactional hooks, custom routes, connectors, and file buckets.
order: 3
status: published
publishedAt: 2026-11-21T09:06:00.000Z
---
## Server functions

Export `query(options, handler)` for a function that reads and `mutation(options, handler)` for one that writes. The input is the handler's parameter type: the server validates it before the handler runs. Any `.ts` file under `sp/` outside the reserved folders (`app/`, `components/`, `wp-hooks/`, `content/`, `public/`, `dist/`, `_generated/`, `node_modules/`) can export them; `sp/server.ts` is the usual place.

```ts
// sp/server.ts
import { mutation, query } from "spacepress";
import { db, HttpError } from "spacepress/server";
import { tasks } from "./schema";

export const openTasks = query({ access: "authenticated" }, async ({ limit }: { limit?: number }) => {
  return await db.query.tasks.findMany({ where: { done: false }, limit: limit ?? 20 });
});

export const completeTask = mutation({ access: "authenticated", idempotent: true }, async ({ id }: { id: number }) => {
  const [row] = await db.update(tasks).set({ done: true }).where({ id }).returning();
  if (!row) throw new HttpError(404, "not_found", "Task not found");
  return row;
});
```

| Option | On | What it does |
|---|---|---|
| `access` | both | Who may call it. Default `"editor"`. A function rule can run read-only queries; see [access rules](/docs/core/queries-and-access#declarative-access-rules). |
| `rateLimit` | both | Calls per user (or per address when signed out), such as `"10/min"`. A mutation open to `"anyone"` defaults to `"30/min"`; `false` turns it off. |
| `agents` | both | Publish it as an Ability agents can discover. Default `true`. |
| `idempotent` | mutation | Safe to retry with the same input. |
| `destructive` | mutation | Deletes or overwrites data; agents confirm before calling it. |
| `signature` | mutation | Verify a signed webhook (`{ secret, header, scheme }`) instead of an access rule. |

A query may not write, in its own body or in anything it calls; the build refuses it. A mutation runs in one database transaction: a throw rolls back its writes, its queued jobs and its queued mail.

Every function is also a WordPress Ability, `<app>/<kebab-name>`. Islands and the typed client call it through `api.actions.<name>` and core's run route; see [Typed Clients](/docs/integrations/astro-and-clients#how-calls-reach-wordpress). A page form posts to it directly; see [Forms that post to an action](/docs/core/pages-and-islands#forms-that-post-to-an-action). Its HTTP endpoint on the app API is `POST /wp-json/spacepress/v1/actions/<name>` (a query also accepts `GET`).

## Node built-ins

Server handlers can import `node:buffer`, `node:crypto`, `node:events`, `node:path`, `node:querystring`, `node:string_decoder`, `node:util`, and `node:zlib`. The bare module names work too. Use `crypto.subtle` and `crypto.getRandomValues` for Web Crypto.

```ts
import { query } from "spacepress";
import { createHash } from "node:crypto";

export const checksum = query({}, (_ctx, { text }: { text: string }) => {
	return createHash("sha256").update(text).digest("hex") as string;
});
```

Use `isUtf8(bytes)` or `isAscii(bytes)` from `node:buffer` to validate an upload before decoding it. Both check the selected bytes of a Buffer or typed-array view, or the full contents of an ArrayBuffer.

Module results are checked JavaScript values. Use a scalar assertion such as `as string` to check a value in typed code. Encode bytes as hex or base64 before returning them from a handler.

For Bun-style binary operations, import `bytes` from `spacepress/server`. `bytes.xxHash32(input, seed?)` returns an unsigned 32-bit checksum and accepts an unsigned 32-bit integer seed. Use `bytes.deflateSync` and `bytes.inflateSync` for raw DEFLATE, or `bytes.gzipSync` and `bytes.gunzipSync` for gzip. They take a string, ArrayBuffer, or byte view and return a plain Uint8Array. Compression uses default settings, decompression reads one stream, and output is capped at 16 MiB. Use `node:zlib` for compression options and concatenated gzip members.

RSA-PSS and OAEP digests other than SHA-1 require PHP 8.5. The compatibility reference lists the supported operations, input limits, and differences from Node. [Tested compiler compatibility](/docs/reference/language-support#node-modules)

## Background jobs

Export `job(options, handler)` and queue it with `theJob.enqueue(input, { delay, key })`:

```ts
import { cron, job, mutation } from "spacepress";
import { db, once } from "spacepress/server";
import { tasks } from "./schema";

export const summarize = job({ retries: 5 }, async ({ id }: { id: number }) => {
  await once(`summary:${id}`, async () => {
    const res = await fetch(`https://api.example.com/summaries/${id}`);
    return res.status;
  });
});

export const addTask = mutation({ access: "authenticated" }, async ({ title, project }: { title: string; project: number }) => {
  const [row] = await db.insert(tasks).values({ title, project }).returning();
  if (row) await summarize.enqueue({ id: row.id }, { delay: 60, key: `summary-${row.id}` });
  return row;
});

export const nightly = cron("0 3 * * *", async () => {
  await summarize.enqueue({ id: 0 });
});
```

- Jobs run on WordPress Action Scheduler. `enqueue` joins the caller's transaction: the job runs after commit, and a rollback drops it.
- `delay` is in seconds. A `key` collapses duplicates that are still waiting.
- `retries` defaults to 3 (0 to 20). Wrap side effects in `once(key, fn)` so a retry doesn't repeat them.
- `every: "1h"` on a job also runs it on that schedule (s, m, h, d or w; at least a minute). `cron("0 3 * * *", handler)` runs a job on a five-field UTC schedule.
- `fetch()` in a job may take 60 seconds and read up to 16 MiB. In request handlers the limits are 10 seconds and 1 MiB.
- Jobs aren't Abilities unless you set `agents: true`.

## Transactional hooks & WordPress hooks

- Chain `.on({ beforeCreate, afterCreate, beforeUpdate, afterUpdate, beforeDelete, afterDelete, beforeRestore, afterRestore, beforePurge, afterPurge, afterPublish })` onto a collection or table. Hooks run inside the write's transaction; a throw aborts the request and rolls it back.
- Put typed WordPress core actions and filters in `sp/wp-hooks/<hook>.ts`, each default-exporting a `Handler<"<hook>">` from `"spacepress/server/wp"`.

## Custom HTTP routes

Create `sp/app/<path>/route.ts` exporting `GET`, `POST`, `PUT`, `PATCH` or `DELETE` handlers, plus `export const guard` (an access rule) or `export const signature` (a signed webhook):

```ts
// sp/app/api/schedule/route.ts
import { db } from "spacepress/server";
import type { RouteRequest, RouteResponse } from "spacepress/app";

export const guard = "anyone";

export async function GET(request: RouteRequest): Promise<RouteResponse> {
  const limit = Number(request.query.get("limit") ?? "10");
  const rows = await db.query.events.findMany({ where: { status: "published" }, limit });
  return { status: 200, headers: { "content-type": "application/json" }, body: JSON.stringify(rows) };
}
```

## Connectors

`connectors`, passed on the handler's `ctx`, calls a tool the host manages, such as a Space's Slack or GitHub connection. Credentials stay with the host; the app names a role and a tool.

- `await connectors.call(role, tool, args?)` calls it now and returns its answer.
- `await connectors.enqueue(role, tool, args?, { key?, delay? })` queues the call in the current transaction. It runs after commit, outside any transaction, and retries with backoff. A queued call runs at least once and may repeat.
- `await connectors.crm.deals.list(args?)` is the same call written as a path: the first name is the role and the rest, joined with dots, is the tool, so it compiles to `connectors.call("crm", "deals.list", args)`. `connectors.crm.deals.list.enqueue(args?, { key?, delay? })` queues it the same way.

A host can declare its roles and tools so the editor checks the arguments and types the answers. Put the declaration in a `.d.ts` file your `tsconfig.json` includes, such as `sp/_generated/connectors.d.ts`.

```ts
import "spacepress";

declare module "spacepress" {
  interface Register {
    connectors: {
      crm: { "deals.list": { input: { stage?: string }; output: { id: string }[] } };
      slack: { post_message: { input: { channel: string; text: string } } };
    };
  }
}
```

With no declaration, dot-path calls return `unknown`. With a declaration, use `connectors.call(role, tool, args?)` for roles and tools outside it. Use the explicit form for tools named `enqueue` or ending in `.enqueue`. A final `.enqueue` in a dot path queues the preceding tool.

The host answers through the `sp_connectors_call` filter; see the [Host Contract](/docs/reference/host-contract). Without a host that handles it, a call fails with `503`.

## Private files

Define a private upload bucket with `files({ accept, maxBytes, access })`. Files live on local disk or in S3-compatible storage (`uploads: { backend: "s3", ... }` in `defineConfig()`).

```ts
import { files } from "spacepress";

export const attachments = files({
  accept: ["application/pdf", "image/*"],
  maxBytes: 10_000_000,
  access: { create: "authenticated", read: "authenticated" },
});
```

- Islands upload with [`uploadFile("attachments", file)`](/docs/core/pages-and-islands#upload-a-file-from-an-island); external clients use `client.files.attachments.upload(file)`.
- Loading a `file(bucket)` column through `with` gives a signed URL that lasts 5 minutes.
- Hooks, queries, mutations, routes and jobs read files directly: `await attachments.get(id)` returns the metadata and a signed URL (or `null`), `await attachments.readText(id)` the UTF-8 text, and `await attachments.readBase64(id)` the bytes as base64, up to 16 MiB. Access rules can't read files.

## Reading CSV and decimal amounts

Import the helpers from `spacepress/server` and call them inside a server function. For example, a semicolon-delimited price list can use commas for decimal fractions.

```ts
import { query } from "spacepress";
import { parseCsv, parseMinorUnits, formatMinorUnits, HttpError } from "spacepress/server";
import type { MoneyFormat } from "spacepress/server";

const euros: MoneyFormat = { scale: 2, decimalSeparator: ",", groupSeparator: "." };

export const previewPrices = query({ access: "editor" }, async (_ctx, { text }: { text: string }) => {
  return parseCsv(text, ";").map((row) => {
    const [label, price] = row;
    if (row.length !== 2 || !label || price === undefined) {
      throw new HttpError(422, "invalid_input", "Each row needs a label and a price.");
    }
    const minor = parseMinorUnits(price, euros);
    return { label, minor, display: formatMinorUnits(minor, euros) };
  });
});
```

`parseCsv(text, delimiter)` returns all records as `string[][]`, including any header. Pass a one-byte delimiter such as a comma, semicolon, pipe or tab. A double quote, carriage return, line feed or NUL is invalid. The reader skips an initial UTF-8 BOM and accepts LF and CRLF record endings. Inside a double-quoted cell, delimiters and line endings are data. Write `""` for a literal quote. A backslash is ordinary data. Empty and trailing cells are empty strings. An empty document has zero records, and a blank record has one empty cell.

The input limit is 262,144 bytes (256 KiB), including the BOM. The result can contain up to 4,096 records and 65,536 cells in total. Exceeding any limit or using an invalid delimiter throws `HttpError` with status `422` and code `invalid_input`. The reader follows PHP's permissive `fgetcsv` quoting rules. In particular, an open quote can consume the rest of the document as one field. Validate column counts and required headers in the caller. As with other handler validation errors, an `HttpError` propagates out of the handler.

`parseMinorUnits(text, format)` accepts ASCII digits, an optional leading sign, and up to `scale` fractional digits. The integer part needs at least one digit. For example, `"-1.234,5"` with the format above gives `-123450`. Grouping is optional on input. When present, the first group has one through three digits and each later group has three. Currency symbols, exponents, and excess fractional digits cause `invalid_input`. Spaces are allowed only as configured group separators. Input is limited to 256 bytes.

`formatMinorUnits(minorUnits, format)` prints exactly `scale` fractional digits and inserts the configured grouping separator. With the same format, `-123450` gives `"-1.234,50"`. Set `scale` to an integer from 0 through 12. Use a period or comma for `decimalSeparator`. Set `groupSeparator` to an empty string to disable grouping, or use a distinct period, comma, straight or curly apostrophe (U+2019), space, nonbreaking space (U+00A0), or narrow nonbreaking space (U+202F).

Both money helpers throw `HttpError` with status `422` and code `invalid_input` for an invalid amount or format. Minor units must fit in the inclusive range from `-(2**53 - 1)` through `2**53 - 1`. Formatting also requires a whole number.
