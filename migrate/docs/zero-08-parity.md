# Zero 0.8 parity

This page compares Zero 0.8 with SpacePress. For each 0.8 capability in the
SDK (`@spacefast/zero` 0.8.1) and the engine, it gives:

- the v2 equivalent, or **missing**;
- what `spacepress-migrate --from zero app` does with it;
- what still needs a person.

v2 runs only PHP at request time. Anything 0.8 did in its JavaScript isolate,
Preact client or Rust runner either has a PHP counterpart or is listed as
missing. [Migrate from Zero](migrating-from-zero.md) has the procedure.

## Corpus census

`migrate/zero/migrate-census.py` runs the converter over known 0.8 source and
counts refusal reasons. Rerun it with:

```sh
cargo build
migrate/zero/migrate-census.py --flag --users          # this branch
migrate/zero/migrate-census.py --zero <old>/sp --flag --users   # a baseline binary
migrate/zero/migrate-census.py --json                  # per-app detail
```

**Formula.** An app is *accepted* when the dry run exits 0 with status
`dry-run`; otherwise it is *refused*. Each error is assigned the first
category whose pattern matches its pointer, or its reason when the pointer is
empty (the table is in the script). `count(category)` is the number of refused
apps with at least one error in that category. An app counts once per
category, so the counts can sum to more than the number of refused apps.
"Pages only", "endpoints only" and "both" partition the refused apps by
whether `pages` and/or `endpoints` are among their categories.

Zero 0.8 publishes compiled output. To migrate a published app, pass its
original source checkout to the converter. A stored finalize manifest can
also identify features that the converter cannot migrate.

**Converting from a finalize manifest.** `spacepress-migrate --from zero app
--manifest <finalize.json> [<source-dir>]` reads that stored payload (or its
bare `artifact`):

- Without a source directory, it reports what the manifest decides on its own:
  sockets, endpoint methods and paths (reserved prefixes, HEAD/OPTIONS, writing
  GETs, `:splat` placement) and document pages, with the same pointers as a
  source run. It then refuses at `/source` with "source not recoverable". Such
  an app is never counted as accepted.
- With a source directory (for example a checkout at the published commit),
  every file in `sourceManifest.files` must match its recorded SHA-256, or the
  app is refused at `/source` ("source differs from the published version").
  Then it converts as a source run does.

The corpus census uses the eight 0.8 projects in
[`migrate/tests/app-migrate/corpus`](../tests/app-migrate/corpus):
the four `sf init --runtime zero` starters, `start-map-studio`, the dashboard's
`/push/new-repo` capsule, the compiler test's "Notes" capsule and the MCP test's
contact capsule. Converter fixtures
built for one mapping each are not counted.

Both columns use `--users`, as a Space with Space Users enabled would. Without
it, `starter-todo` and `starter-guestbook` also refuse `ctx.auth.userId` on both
binaries.

| | #118 (`138bfe46`) | This branch |
| --- | --- | --- |
| Accepted | 0 of 8 | 1 of 8 (`mcp-contact`) |
| Refused | 8 | 7 |
| Refused with a `pages` error | 5 | 4 |
| Refused with an `endpoints` error | 3 | 0 |
| Refused with an `auth-identity` error | 2 | 0 |
| Refused for another reason | 4 | 4 |
| Pages only / endpoints only / both | 2 / 0 / 3 | 4 / 0 / 0 |

The four apps refused for another reason are the same before and after. Each
now has a specific reason:

- `starter-context`: native `pages` content;
- `dashboard-push`: a `declare const` build global (before: a generic
  statement refusal);
- `compile-notes`: JSX on the server (before: the converter ignored
  `sf.jsonc`'s server entry and found no `server/index.ts`);
- `start-map-studio`: a copied helper uses the `in` operator.

With `--users`, every remaining refusal in the corpus is an interactive page
(`useQuery`, `useMutation`, `useState`, event handlers or the 0.8 kit) or one of
those four. No refused corpus app is blocked by endpoints any more.

## Capability table

"Auto" means `spacepress-migrate --from zero app` maps it and a fixture proves it compiles.
**WP** means a WordPress/MariaDB lane proves the behavior
(`migrate/tests/wp/app-migrate/run.sh`, `migrate/tests/wp/legacy/spacefast-run.sh`).

### Capsule and data

| 0.8 capability | v2 equivalent | Converter | Needs a person |
| --- | --- | --- | --- |
| `capsule({ name })` | `defineConfig({ name })`; display titles become plugin slugs | Auto | — |
| Server entry from `sf.jsonc` `runtime.server` (and its aliases) | `server/index.ts` in the candidate | Auto | An executable `spacefast.config.ts`; an entry nested below `server/` (its relative imports would move) |
| `table()` with `string`, `number`, `boolean`, `id`, `userId`, `.optional()`, `.default()` | `table()` over the existing `sf_<space>_<table>_<hash>` table with `existingTable`; string IDs over `BIGINT` | Auto, **WP** | IDs above `Number.MAX_SAFE_INTEGER` |
| `.index(name, fields)`, `by_creation` | Index order plus `createdAt`, `id`, as 0.8 ordered | Auto, **WP** | — |
| `ctx.db.<t>.get/insert/update/delete` | Generated row helpers keeping 0.8's string ids, defaults and optional omission | Auto, **WP** | — |
| `withIndex(...).order().collect/take/sp/count` | `db.query.<t>.findMany` with the same order; `eq: null` matches `IS NULL` | Auto, **WP** | — |
| `withIndex(...).paginate({ numItems, cursor })` | A keyset helper per call site: same order, `numItems` clamp 1–1000, `{ page, isDone, continueCursor }`; the cursor carries its call site and filter values | Auto, **WP** | Clients restart from page one after cutover (old cursors are refused); optional index fields |
| Range on an optional field, `.where()`, `.orderBy()`, `.limit()`, `.offset()` | `db.query` filters exist; not mapped | Refused | Port the query |
| `query()`, `mutation()`, `action()` | `query()` or `mutation()` at `POST /wp-json/spacepress/v1/actions/<name>` with named inputs | Auto, **WP** | Update callers to the v2 client |
| `type PaginationOptions`, `Id<T>` | Structural types in the candidate | Auto | — |
| `collections`, native `posts`, `content/posts/` | Collections and a post-backed `posts` collection; data copied with IDs | Auto for declared collections, **WP**; undeclared `content/posts/` is refused (`Z08_OMITTED_POSTS`) | Native `pages` and `media` collections; rich blocks; multiple references; declaring `posts` for undeclared content |
| `sync` declarations | `spacepress sync` (local) | Refused (`Z08_OMITTED_SYNC`) | Declare the collection with `sync` in `spacepress.config.ts`; hosted edits do not rebuild a frontend |
| `connectors` | The Space config's `connectors` (Spacefast Connectors v2), served to pages on the engine's `/__spacefast/connectors/<role>/<tool>` and called with `@spacefast/client` | Auto: each role carried into the candidate's `sf.jsonc` under the same name, as Spacefast froze it for 0.8 (`owner` is `personal`, every tool, the default cache); a role declared without a `connector` slug is refused (`Z08_OMITTED_CONNECTORS`) | Narrow `tools` if the page doesn't need every one |
| `favicon` | Nothing to map: no 0.8 compiler, engine or runner read it, so the icon was always the published `/favicon.ico` | Dropped with a review entry | Keep the icon file in `public/` |
| Pure helpers, classes, local `shared/` modules | Copied | Auto | Helpers outside the v2 subset (for example `in`, `URL`) |
| `declare const NAME` build globals | `process.env.NAME` in handlers, `env("NAME")` in webhook and upload settings | Refused, names the fix | Replace the global |

### Identity

| 0.8 capability | v2 equivalent | Converter | Needs a person |
| --- | --- | --- | --- |
| `auth.requireSignIn` | A 401 gate on every generated action and route | Auto, **WP** | — |
| `auth.onGuestUpgrade` | `sp_identity_guest_upgraded` (keeps the same user id) | Refused | Usually unnecessary: v2 guests keep their id on upgrade |
| `ctx.auth.isSignedIn`, `isAuthenticated`, `isGuest`, `displayName` | `ctx.user` and its role | Auto | — |
| `ctx.auth.userId` with Space Users | The member's hidden `spacefastSubject`, which `migrate-spacefast` copies from `spacefast_app_subject_<id>_<space>` | Auto with `--users`, **WP** | New users answer `wp:<id>`; rows owned by `guest:<id>` or `account:<id>` principals have no v2 user |
| `ctx.auth.requireSignedIn()`, `requireIdentity()` | Same refusal (401), same returned fields | Auto with `--users` | — |
| `ctx.auth.userId` without Space Users (Spacefast accounts, guests) | **open owner decision**: v2 users are WordPress users, and how a Spacefast account or a 0.8 `guest:<id>` becomes one waits on Sign in with Spacefast | Refused (`Z08_CTX_AUTH_USERS`, which names the decision) | Keep the app on 0.8 until the decision lands |
| `ctx.auth.email`, `emailVerified`, `picture`, `provider`, `subject`, `identityAliases` | With Space Users: what 0.8 gave a Space Users session, `provider` `"space-users"` (`"guest"` for a guest, `null` signed out) and the rest unset. Without them: **open owner decision**, tied to Sign in with Spacefast | Auto with `--users`; otherwise refused (`Z08_CTX_AUTH_PROFILE`, naming the decision) | Keep the app on 0.8 until the decision lands |
| Users, passwords, sessions, Google bindings, Space Users subjects | `wp spacepress migrate-spacefast`; a users receipt without the candidate's subjects refuses (`sp_spacefast_subjects_missing`) and `--verify` reports `incomplete` | Data command, **WP** | Original auth salt and cookie alias on the host |
| `verifyUser()` (server SDK) | `GET /wp-json/spacepress-identity/v1/account` | Not applicable (runs outside the capsule) | Port callers |

### Context services

| 0.8 capability | v2 equivalent | Converter | Needs a person |
| --- | --- | --- | --- |
| `ctx.env.NAME` | `process.env["NAME"]`: process environment, then a `wp-config.php` constant | Auto, **WP** | Move secrets to the host's variables; a name 0.8 left unset may now resolve to a host constant |
| `ctx.log.info/warn/error/debug` | `console.*` to the PHP error log | Auto | — |
| `ctx.invalidate(...)` | Committed writes announce themselves | Owned by the realtime PR (#128) | — |
| `ctx.email.send` | `mail.send` from `"first"` (#133), queued with the write, sent after commit | Auto once #133 lands | Spacefast engine connects `sp_mail_transport` to the Space sender (#5063) |
| `ctx.spam.check/reportSpam/reportHam` | **missing** | Refused | **Gap** |
| `ctx.gravatar` | `avatarUrl` is the same URL (SHA-256 of the trimmed, lower-cased address, same options); `profile` fetches Gravatar's public profile with `fetch` and projects it as 0.8 did | Auto | Bad `avatarUrl` options answer 422 `service_payload_invalid` with the 0.8 message |
| `ctx.crypto.sha256/hmacSha256/timingSafeEqual` | `createHash`/`createHmac`/`timingSafeEqual` from `"node:crypto"`, byte for byte 0.8's output on the 452 recorded vectors; a named key reads `process.env` trimmed | Auto | — |
| `ctx.jwt.sign` | **missing** | Refused | **Gap** |
| `ctx.storage.list/get/delete` | [files](config-api.md#files) buckets | Refused | Port to file buckets |
| `ctx.connectors.<role>.<tool>()` | **missing** in server code: SpacePress has no PHP connector broker. Pages call the same role with `@spacefast/client` | Refused (`Z08_CTX_CONNECTORS`), with the fix to call the role from the page | Move the call to the page |
| `fetch()` in actions | The same global `fetch`, unchanged: HTTPS only, private and special-purpose addresses refused after every redirect, 10 s, 1 MiB | Auto | — |

### HTTP

| 0.8 capability | v2 equivalent | Converter | Needs a person |
| --- | --- | --- | --- |
| `endpoint({ method, path, readOnly })` for GET, POST, PUT, PATCH, DELETE | a [`sp/app/**/route.ts`](config-api.md#http-routes) handler at the same method and path (`:id` becomes a `[id]` folder, a final `:splat` a `[...splat]` folder plus a route at the bare prefix); v2 prefers literal segments over params, as 0.8 did | Auto, **WP** | Unsafe methods need `X-WP-Nonce` for a signed-in caller, otherwise they run anonymously (a review entry says so); v2 adds `Cache-Control: private, no-store` unless the endpoint sets its own |
| `json()`, `text()`, `empty()`, `redirect()`, plain values, `undefined` → 204 | The same status, headers and body | Auto, **WP** | — |
| `request.text()`, `json()`, `headers.get/has`, `query.get/getAll/has`, `params`, `method` | `req.body`, `req.headers`, `req.query` (URLSearchParams semantics: first value, byte-exact names), `req.params` | Auto, **WP** | — |
| `request.json().catch(fn)`, `text().catch(fn)`, and a returned `json()`/`text()` | The same read; invalid JSON calls `fn` as 0.8's rejection did | Auto | — |
| The request passed to a function in the same module (`readBody(req)`, `authed(ctx, req)`) | The function takes a `RouteRequest`; its request reads convert under the same rules | Auto | — |
| `request.url` | `req.url` (#203), which v2 builds as 0.8 did: `https://`, the host without its port, share-link secrets redacted | Auto, **WP** | — |
| `bytes()`, `arrayBuffer()`, `headers.entries`, `query.entries`, `path`, the request or its `headers`/`query`/`params` as a value, a body read held as a promise | **missing** on `RouteRequest` or not yet mapped | Refused with pointer | Port |
| `HEAD`, `OPTIONS` endpoints | GET answers HEAD; **missing** OPTIONS | Refused | Port |
| `:param` segments | `:param` | Auto, **WP** | — |
| A final `:splat` (0.8's only catch-all; `*` is refused at publish) | `*splat` (#134), one or more decoded segments joined with `/`, plus a second route at the bare prefix, which 0.8's `:splat` also answered with an empty `params.splat` | Auto, **WP** | — |
| A writing `GET` (`readOnly: false`) | **missing** by design: GET routes take cookies without a nonce | Refused | Move to POST |
| Paths under `wp-*`, `feed`, `auth`, `__zero`, … | Owned by WordPress or SpacePress | Refused | Move the endpoint |
| `ImageResponse` | **missing** (PHP has no JSX renderer) | Refused | Pre-render the image |
| `/llms.txt`, `/api/ping` defaults | Not converter work | — | The host serves them |

### Pages and client

| 0.8 capability | v2 equivalent | Converter | Needs a person |
| --- | --- | --- | --- |
| Static `pages/*.tsx` (no hooks, event attributes, browser globals, clocks, client or kit imports) | `sp/app/<path>/page.tsx`, compiled to PHP and rendered by WordPress on each request; the data modules beside them move to `sp/app/` too, so relative imports keep working | Auto, **WP** (hosted compile) | — |
| `client/index.tsx` static `Layout` | `sp/app/layout.tsx` | Auto, **WP** | — |
| Client app without pages (`client/` served as a single-page app) | Static files in `public/`: the client compiled to browser modules, mounted by `public/index.html`, with `public/sp/client.js` answering `@spacefast/zero/client` | Auto (native CLI and the WebAssembly compiler give the same files) | Check each screen on the candidate; reads refresh on this browser's writes and on focus |
| `"use client"` pages with `useQuery`, `useMutation`, `useAction`, `useState`, `useAuth` | A `sp/app/` page that reads as the visitor, plus `"use client"` components that call actions | Refused, lists what each page uses | Port each page |
| `usePaginatedQuery` | In a client app without pages: the bridge calls the paginated action, passing `{ numItems, cursor }` to the handler's `PaginationOptions` parameter. In a `"use client"` page: a `"use client"` component over the paginated action | Auto in a client app; refused in a page | Port pages |
| `@spacefast/zero/kit` components | **missing**: plain markup and CSS | Refused | Restyle |
| `@spacefast/zero/charts` | **missing** | Refused | **Gap** |
| `@spacefast/zero/context` (`ContextPage`, editor) | **missing** | Refused | **Gap** |
| `@spacefast/zero/content` blocks (`PostLoop`, …) | `content.query` in `load()` | Refused | Port |
| Islands (`client/` components in document pages) | `<Island>` with an Interactivity API module | Refused | Port |
| `pages/[param].tsx` | `collectionPage()` for collection items | Refused | Port |
| `pages/*.md`, `pages/*.html` documents | `sp/app/**/page.md`, a WordPress Page ([Pages](pages.md#markdown-pages)); `.html` documents are **missing** | Refused: the migrator does not convert them | Move a Markdown document to `sp/app/<path>/page.md` by hand; move other text into a TSX page or a collection |
| `_pages/` system pages (404, access gate) | The host's own pages | Refused | — |
| Tailwind `zero.css` | No generator: SpacePress does not compile Tailwind | Client app without pages: the published `zero.css` goes to `public/zero.css`, linked first as 0.8 linked it. It comes from `--zero-css <file>` (wasm `zeroCss`) or from a `--manifest` payload that kept its bytes; without it the app is refused with `Z08_CLIENT_STYLES` | For a version whose payload kept no bytes, compile it with 0.8's `compileZeroUtilityStylesheet` over the published source |
| Live updates, realtime | `watch()` in the v2 client (#128) | Owned by #128 | Replace subscriptions |
| `Link`, `navigate`, `Router` | Plain links; WordPress routes the page | Refused with the page | Port |

### Engine routes

| 0.8 route | v2 equivalent | Notes |
| --- | --- | --- |
| `/__zero/run` | `/wp-json/spacepress/v1/actions/<name>` | Clients change; a converted client app calls it through `public/sp/client.js` |
| `/__zero/config` | `/__spacefast/client.js` | Clients change; the converted client app's bridge needs no config |
| `/__zero/auth/start`, `/sign-out` | `/wp-json/spacepress-identity/v1/*` | Identity plugin |
| `/__zero/realtime/*` | #128 transport | |
| `/__spacefast/zero/connectors/<role>/*` | `/__spacefast/connectors/<role>/<tool>` | The engine answers it before WordPress on every Space, SpacePress included |

## v2 runtime gaps

Each gap below is a missing v2 runtime feature, not converter work. They are
ordered by how many 0.8 capsules need them, roughly. Each one goes in its own
PR stacked on #118, implemented in PHP:

1. **Outbound HTTP in handlers** (`fetch`): done in #131; the global `fetch` since the host-globals change.
2. **Hashing builtins** (`ctx.crypto`): done in #132; mapped to `node:crypto` since the host-globals change.
3. **Free-form email from handlers** (`ctx.email.send`): done in #133. The
   Spacefast engine still has to connect its sender (see #133).
4. **Catch-all route segments**: done in #134 as v2's `*rest`. The converter
   maps 0.8's final `:splat` onto it.
5. **Raw request bytes**. `RouteRequest.url` landed in #203; `bytes()` and
   `arrayBuffer()` still need the raw body on the route request.
6. **Gravatar, spam and JWT services**. Each is small to medium. Spam needs a
   provider decision first.
7. **Connector calls from server code**. Pages already call roles through
   `@spacefast/client` and the engine's route; `ctx.connectors` in handlers
   needs a broker in PHP and stays unsupported for now.
8. **Kit, charts and the context editor** for pages. Large and product-shaped,
   so they are not converter work.

Items 1–4 each have their own PR. The converter maps the 0.8 calls once those
land; the rest remain open.

## Executable evidence

| Claim | Proof |
| --- | --- |
| Candidates compile and type-check | `cargo test -p spacepress-migrate --test app_migrate` (12 tests, `tsc` on each candidate) |
| Retained rows, generated actions, rollback | `migrate/tests/wp/app-migrate/run.sh`: `adoption.test.ts` |
| Pagination order, clamp, cursor scoping | `migrate/tests/wp/app-migrate/run.sh`: `feed.test.ts` |
| Endpoints at their original paths, `ctx.env` from wp-config | `migrate/tests/wp/app-migrate/run.sh`: `endpoints.test.ts` |
| Static pages served from the hosted compile | `migrate/tests/wp/app-migrate/run.sh`: `site.test.ts` |
| Space Users subjects copied and masked | `migrate/tests/wp/legacy/spacefast-run.sh` (`copied` phase) |
| Census | `migrate/zero/migrate-census.py` |
