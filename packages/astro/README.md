# `@spacepress/astro`

Use a **SpacePress** (`spacepress.dev`) WordPress backend as the content source for an **Astro 7+** site — with build-time and live Content Layer loaders, automatic cache tags, signed webhook invalidation, and EmDash integration.

## Requirements

- **Node.js >= 22.23.4**
- **Astro >= 7.4.0 < 8**

## Installation

```bash
npm install @spacepress/astro
```

## Configuration

Set environment variables (or pass options directly to each loader):

- `SP_URL` — your SpacePress site URL (e.g. `https://cms.example.com`)
- `SP_APP_PASSWORD` — optional `user:application-password` for Basic auth (needed for drafts/private kinds)
- `SP_TOKEN` — optional SpacePress Identity bearer token
- `SP_WEBHOOK_SECRET` — shared secret matching `webhooks[].secret` in `spacepress.config.ts`

In your SpacePress project's `spacepress.config.ts`, set `frontend: "https://your-astro-site.com"` so WordPress permalinks, previews, and feeds point to your Astro site.

## Build-Time & Live Content Collections

```ts
// src/content.config.ts
import { defineCollection } from "astro:content";
import { spLoader, spLiveLoader } from "@spacepress/astro";

export const collections = {
  // Fetched at build time with media & relation expansion
  docs: defineCollection({
    loader: spLoader("docs", {
      where: { status: "published" },
      with: { parent: true },
    }),
  }),

  // Fetched live per request; returns cacheHint.tags (<kind>, <kind>:<id>)
  posts: defineCollection({
    loader: spLiveLoader("posts", {
      rendered: "entries",
      with: { cover: true },
    }),
  }),
};
```

For a directory or index that only displays fields, use
`spLoader("docs", { rendered: "never" })`. This skips the additional WordPress
rendered-body request. The default, `"always"`, stores HTML for Astro's
`render(entry)`. Switching either way refreshes existing entries on the next build.

Build-time collection types follow the site's relation definitions. For example,
`with: { parent: { columns: { title: true } } }` exposes `entry.data.parent?.title`.
Many relations are arrays. Nested media stays an ID until expanded, and fields
with read restrictions stay optional.

EmDash templates that list titles or generate paths can call
`getEmDashCollection("posts", { rendered: false })` to skip body requests.
Entries with a WordPress post body then have an empty Portable Text `content` array. Native block fields are still available. Full entries and collections render their bodies by default.

EmDash's `Image` uses the full WordPress attachment and its configured same-aspect
media sizes. It emits dimensions, `srcset` when there are multiple widths, and
the template's `sizes` value. Repeated menu, settings, media-reference and widget
reads during a page render share the same request to WordPress.

The official marketing template reads WordPress block fields. The portfolio
template also reads repeater fields, project tags and media galleries. The adapter
uses the collection schema to resolve nested attachment IDs and translate EmDash
checkbox filters into WordPress booleans.

From the repository root, run `node examples/emdash/test.mjs official-source`
to build the pinned templates and exercise them against local WordPress sites.
Set `OFFICIAL_TEMPLATE` to `blank`, `starter`, `blog`, `marketing` or `portfolio`
to run one template.

## EmDash bylines

The blog stores each public pen name in the `credits` taxonomy. Set a term’s
`userId` to link a WordPress contributor, or set `isGuest` for a guest profile.
An editor can read the account link. Public pages use the term’s name and
description. A post’s `credits` array sets its editorial order. Set `creditRoles`
on the post to a map from term ID to role, for example `{ "12": "Photography" }`.
Posts without this map keep their older term-wide roles.

For multilingual profiles, set the term’s `displayNames` to a map such as
`{ "en": "Field Notes", "fr": "Carnet de terrain" }`. Astro selects the entry’s
`locale`, then its optional `bylineLocale`, then the configured `SP_LOCALE`
(default `en`). A missing translation omits that credit. Terms without a map
keep their original name in every locale.

Both `getEmDashEntry` and `getEmDashCollection` return the ordered credits
in `data.bylines` and the first displayed profile in `data.byline`. On sites
using the `authorId: ref(authors)` convention from `examples/blog`, a post without
explicit credits can use its readable author profile. A WordPress login or
email is never used as a display-name fallback.

## Signed Webhook Cache Invalidation

Mount `spWebhook()` as an Astro endpoint to verify `SpacePress-Signature` HMAC-SHA256 headers (with 5-minute replay tolerance) and purge matching cache tags (`<collection>` and `<collection>:<id>`):

```ts
// src/pages/api/sp-webhook.ts
import { spWebhook } from "@spacepress/astro";

export const POST = spWebhook({
  onEvent: async ({ tags, event }) => {
    console.log("Invalidated tags:", tags, event.event);
  },
});
```

## Additional Exports

- `connect(options)` — shared low-level HTTP client (`request`, `describe`)
- `verifySignature(secret, header, body)` & `eventTags(event)` — manual webhook verification helpers
- `SpacePressError` — structured API error class (`status`, `code`, `detail`, `pointer`)
- `@spacepress/astro/emdash` — integration adapter for running EmDash templates against a SpacePress backend

## License

MIT
