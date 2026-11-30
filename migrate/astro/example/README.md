# An Astro site migrated to SpacePress

A worked run of the [`spacepress-migrate-astro`](../../skills/spacepress-migrate-astro/SKILL.md) skill.
[`before/`](before) is a small Astro 7 site: three pages, a layout, a Markdown page, a `blog`
collection of Markdown files, and one React island. [`after/`](after) is the same site as a SpacePress
app, as the skill produced it.

Run `spacepress-migrate --from astro app ./before --out ./candidate --dry-run --reviewed-integrations` to check a source. The importer maps supported collection definitions, Markdown pages and static Astro content pages, and copies `public/` and `src/content/`. For example, `src/pages/journal/index.astro` containing `<h1>Journal</h1>` becomes `sp/app/journal/page.tsx`. WordPress renders the literal content at `/journal/`. For server-rendered templates the importer moves supported TypeScript frontmatter into PHP-compiled page and component functions. Relative imports of `.astro` components and layouts become shared modules in `sp/components/astro/`. Typed `Astro.props`, conditional children, list expressions, default and named slots, and slot fallbacks retain their template structure. An on-demand `[name]` page can read `Astro.params.name` when it declares `export const prerender = false`. See the [native templates fixture](templates/src/pages/users/%5Bname%5D.astro).

Request middleware, build-time data or dependencies, document shells, styles, scripts and hydration directives need separate handling. The JSON report gives the reason a route needs review. The source project stays available for the manual port. The generated URLs follow the page paths. If the importer cannot rule out integration middleware from a literal config, it leaves the routes for review. After checking the integrations and accounting for their request handling, pass `--reviewed-integrations` to emit eligible routes. The example uses the React integration for hydration. A source middleware file always keeps routes in review. Review the project settings for base paths and redirects.

For a site that already builds to static HTML, the [static build importer](../../docs/astro-dist.md) preserves the built documents, scripts, styles and assets at their published URLs.

This example uses an `image()` field in its original schema. The importer reports that field and asks for a schema it can translate. The checked-in `after/` shows the completed port.

## What the worked port converted

| Astro (`before/`) | SpacePress (`after/`) | How |
| --- | --- | --- |
| `src/content.config.ts`, `blog` | [`sp/schema.ts`](after/sp/schema.ts) `blog` | moved by hand: `heroImage: image()` has no SpacePress field (the build said so at the field), so the collection moved into `sp/` with `heroImage: text()` |
| `src/content/blog/*.md` | `src/content/blog/*.md`, unchanged but two lines | synced into the kind by `spacepress sync`; `pubDate: 'Mar 02 2026'` became `2026-03-02`, `heroImage: ./first-light.svg` became `/images/first-light.svg` |
| `src/layouts/Base.astro` | [`sp/app/layout.tsx`](after/sp/app/layout.tsx) | `<html>`/`<head>` dropped (WordPress writes them), `<slot />` → `{children}`, `title` prop → `metadata` |
| `src/pages/index.astro`, `src/pages/blog/index.astro` | `sp/app/page.tsx`, `sp/app/blog/page.tsx` | `getCollection("blog")` → `db.query.blog.findMany({ orderBy: { pubDate: "desc" } })` |
| `src/pages/blog/[...slug].astro` | [`sp/app/blog/[...path]/page.tsx`](after/sp/app/blog/[...path]/page.tsx) | `getStaticPaths()` → the kind's `url: "/blog/:path"`; `render(post)` → `<Content value={item.body} />` |
| `src/pages/about.md` | `sp/app/about/page.md` | `layout:` dropped: the app layout wraps it |
| `src/components/Likes.tsx`, `client:load` | [`sp/components/Likes.tsx`](after/sp/components/Likes.tsx) | `"use client"`, `useState` from `"react"`; no React on the page |
| the hero image next to the post | `public/images/first-light.svg` | `astro:assets` doesn't run in SpacePress |

## What it flagged for hand work

- `astro.config.mjs` (`site`, the React integration): nothing to carry. The site URL is
  WordPress's; React isn't used once the island is a `"use client"` component.
- The hero image is shown with a plain `<img>`: Astro's `<Image>` resized it at build time, SpacePress
  doesn't. Resizing is the media library's job if the image moves there.
- Dates: Astro's `z.coerce.date()` reads `'Mar 02 2026'`; SpacePress's `date()` reads `YYYY-MM-DD`
  only, so the front matter changed.

## Check it

[`migrated.test.mjs`](migrated.test.mjs) builds `after/`, seeds the posts as a publish does, serves
it on WordPress-on-SQLite and reads it in Chromium: home lists the posts newest first, the blog
page their dates, a post its body and hero image, the island counts two clicks, and `/about`
renders the Markdown page.

```sh
node --test migrate/astro/example/migrated.test.mjs
```
