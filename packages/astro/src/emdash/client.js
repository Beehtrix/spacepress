// The `emdash` module for EmDash's official Astro templates, over a SpacePress site's API
// (`/wp-json/spacepress/v1`). spEmdash() points `emdash` here, so a template's
// `import { getEmDashCollection } from "emdash"` reads SpacePress kinds with no code in the template.
//
// The SpacePress app is expected to declare what the templates read: `posts` and `pages` collections
// (title, body, excerpt, cover, seoTitle, seoDescription), `category`, `tag` and `credits`
// taxonomies on posts, and a `widgets` global. Missing pieces read as empty.
import { annotatePreview } from "./edit.js";
export { getEditMeta } from "./edit.js";
import { parseHTML } from "linkedom";
import { shapeContentRows } from "./content-fields.js";

import { connect } from "../index.js";
import { authorProfileExpansion, entryBylines } from "./bylines.js";
import { requestContext } from "./context.js";

const API = "/wp-json/spacepress/v1";
const env = (name) => {
  const value = globalThis.process?.env?.[name];
  return typeof value === "string" && value !== "" ? value : undefined;
};
const noCache = false;

/** The SpacePress site's URL: SP_URL (SP_BACKEND_URL is read too, as the earlier bridge named it). */
export function backendUrl() {
  const url = env("SP_URL") ?? env("SP_BACKEND_URL");
  if (!url) throw new Error("@spacepress/astro/emdash: set SP_URL to the SpacePress site's URL");
  return url.replace(/\/+$/, "");
}

let connection;
// Always as an anonymous visitor: the pages this renders are public, whatever credentials the
// server's environment holds for builds (SP_APP_PASSWORD would show drafts to everyone).
const site = () => (connection ??= connect({ site: backendUrl(), anonymous: true }));
// Only site chrome (settings, menus, media refs, widget areas) uses this helper.
function get(path) {
  const reads = requestContext.getStore()?.reads;
  const pending = reads?.get(path);
  if (pending) return pending;
  const read = site().request("GET", `${API}${path}`).then((r) => r.data).catch((error) => {
    reads?.delete(path);
    throw error;
  });
  reads?.set(path, read);
  return read;
}
const kinds = async () => (await site().describe()).kinds ?? {};
const has = async (name) => Boolean((await kinds())[name]);
/** The kind's slug field, or null: then an entry's id is its row id. */
const slugField = async (kind) => (await kinds())[kind]?.slug ?? null;

const query = (q) => {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(q)) if (v !== undefined && v !== null) p.set(k, typeof v === "object" ? JSON.stringify(v) : String(v));
  const s = p.toString();
  return s ? `?${s}` : "";
};

// ------------------------------------------------------------------------------------------------
// Blocks and entries

/**
 * WordPress's rendered HTML as the Portable Text view the templates read: one block per top-level
 * node (an element, or a run of text), its text for reading time and headings, and `_html` for
 * <PortableText> to render as is. Parsed as HTML, so nesting, void elements and entities are
 * WordPress's own.
 */
const renderedBlocks = new WeakMap();
export const wordpressBlockHtml = (block) => renderedBlocks.get(block);
export function blocksFromHtml(html) {
  if (!html) return [];
  const { document } = parseHTML(`<!doctype html><html><body>${html}</body></html>`);
  const blocks = [];
  let i = 0;
  for (const node of [...document.body.childNodes]) {
    if (node.nodeType === 3) {
      const text = node.textContent.replace(/\s+/g, " ").trim();
      if (text) blocks.push({ _type: "block", _key: String(i++), style: "normal", children: [{ _type: "span", text }], _html: node.toString() });
      continue;
    }
    if (node.nodeType !== 1) continue;
    const tag = node.tagName.toLowerCase();
    const style = /^h[1-6]$/.test(tag) ? tag : tag === "blockquote" ? "blockquote" : "normal";
    blocks.push({ _type: "block", _key: String(i++), style, children: [{ _type: "span", text: node.textContent.replace(/\s+/g, " ").trim() }], _html: node.outerHTML });
  }
  for (const block of blocks) renderedBlocks.set(block, block._html);
  return blocks;
}

function term(t, taxonomy) {
  return { id: String(t.id), name: taxonomy, slug: t.slug, label: t.name,
    ...(t.parent ? { parentId: String(t.parent) } : {}), ...(t.description ? { description: t.description } : {}),
    children: [], locale: t.locale ?? getI18nConfig().defaultLocale, translationGroup: null };
}

/** Core's rendered HTML of each post or page, by id: blocks, shortcodes and embeds as WordPress renders them. */
async function rendered(kind, ids) {
  const out = new Map();
  if (ids.length === 0) return out;
  const spec = (await kinds())[kind];
  const route = spec?.route;
  if (!route || !spec.content || spec.columns?.[spec.content]?.type === "blocks") return out;
  for (let i = 0; i < ids.length; i += 100) {
    const chunk = ids.slice(i, i + 100);
    const items = await site().request("GET", `/?${new URLSearchParams({ rest_route: route, where: JSON.stringify({ id: { in: chunk } }), _fields: "id,content", per_page: "100" })}`).catch(() => []);
    for (const item of Array.isArray(items) ? items : []) if (typeof item?.content?.rendered === "string") out.set(item.id, item.content.rendered);
  }
  return out;
}

/** Use the attachment's full image plus smaller renditions of the same composition.
 * SpacePress media.sizes may also include hard crops intended for different layouts. */
function contentImage(cover) {
  if (!cover || typeof cover !== "object") return null;
  if (cover.src) return cover;
  const { url, width, height } = cover;
  const image = { id: String(cover.id), src: url, alt: cover.alt ?? "", mimeType: cover.mimeType ?? cover.mime, width: width ?? undefined, height: height ?? undefined };
  if (!(width > 0 && height > 0)) return image;
  const candidates = new Map([[width, url]]);
  for (const variant of Object.values(cover.sizes ?? {})) {
    if (!variant.url || !Number.isInteger(variant.width) || variant.width <= 0 || variant.width >= width || !(variant.height > 0)) continue;
    // One pixel of rounding when scaling to the smaller dimensions, as WordPress allows.
    if (Math.abs(Math.round(variant.width * height / width) - variant.height) <= 1) candidates.set(variant.width, variant.url);
  }
  if (candidates.size > 1) image.srcset = [...candidates].sort(([a], [b]) => a - b).map(([w, src]) => `${src} ${w}w`).join(", ");
  return image;
}

/** Resolve native WordPress attachment IDs (or an already public URL) for template media. */
export async function resolveMedia(value) {
  if (!value) return null;
  const media = typeof value === "string" ? { src: value } : value;
  if (media.src || media.url) return { ...media, src: media.src || media.url };
  if (!/^\d+$/.test(String(media.id ?? ""))) return null;
  const attachment = await get(`/media/${media.id}`).catch((error) => {
    if (error.status === 404 || error.status === 403 || error.status === 401) return null;
    throw error;
  });
  if (!attachment) return null;
  return { ...media, ...contentImage(attachment), mimeType: media.mimeType ?? attachment.mimeType ?? attachment.mime };
}

function entry(kind, row, html, taxonomies) {
  const slugKey = kind?.slug;
  const { _rev, __html, ...fields } = row;
  return {
    id: String((slugKey ? row[slugKey] : null) ?? row.id),
    data: {
      ...fields,
      id: String(row.id),
      slug: slugKey ? row[slugKey] ?? null : null,
      createdAt: new Date(row.createdAt ?? row.publishedAt ?? row.updatedAt),
      title: row.title ?? "",
      content: Array.isArray(row.content) ? row.content : kind?.content && Array.isArray(row[kind.content]) ? row[kind.content] : blocksFromHtml(html ?? ""),
      excerpt: row.excerpt ?? "",
      featured_image: row.featured_image ?? contentImage(row.cover),
      publishedAt: row.publishedAt ? new Date(row.publishedAt) : null,
      updatedAt: new Date(row.updatedAt ?? row.publishedAt ?? Date.now()),
      seoTitle: row.seoTitle ?? "",
      seoDescription: row.seoDescription ?? "",
      terms: Object.fromEntries(taxonomies.map((name) => [name, (row[name] ?? []).filter((t) => t && typeof t === "object").map((t) => term(t, name))])),
      ...entryBylines(row, getI18nConfig().defaultLocale, kind?.relations?.authorId?.collection === "authors" ? row.authorId : null),
    },
    edit: {},
  };
}

function taxonomyFields(all, kind) {
  return Object.entries(all[kind]?.relations ?? {}).filter(([, rel]) => all[rel.collection]?.taxonomy).map(([field]) => field);
}

function collectionFilter(column, value) {
  // EmDash exposes checkbox values as "1" and "0". WordPress filters use JSON booleans.
  const scalar = item => {
    if (column.type !== "boolean") return item;
    if (item === "1") return true;
    if (item === "0") return false;
    return item;
  };
  if (Array.isArray(value)) return { in: value.map(scalar) };
  if (typeof value === "object") {
    return Object.fromEntries(Object.entries(value).map(([op, operand]) => [op, Array.isArray(operand) ? operand.map(scalar) : scalar(operand)]));
  }
  return scalar(value);
}

async function withOf(kind) {
  const all = await kinds();
  const columns = all[kind]?.columns ?? {};
  const w = authorProfileExpansion(all[kind], all);
  for (const name of ["cover", "category", "tag", "credits", ...taxonomyFields(all, kind)]) if (columns[name]) w[name] = true;
  return w;
}

async function rows(kind, q) {
  const page = await site().request("GET", `${API}/${kind}${query({ ...q, with: await withOf(kind) })}`);
  return { rows: page.data ?? [], cursor: page.cursor ?? null, total: page.total };
}

function shapeFields(spec, list) {
  return shapeContentRows(list, spec?.columns, ids => get(`/media?include=${ids.join(",")}&limit=${ids.length}`), contentImage);
}

async function entries(kind, list, renderBodies) {
  const all = await kinds();
  const spec = all[kind];
  const [html, shaped] = await Promise.all([
    renderBodies ? rendered(kind, list.map((r) => r.id)) : new Map(),
    shapeFields(spec, list),
  ]);
  const taxonomies = [...new Set(["tag", "category", ...taxonomyFields(all, kind)])];
  return shaped.map((row) => entry(spec, row, html.get(row.id), taxonomies));
}

/** A month (`2026-03`) as a publishedAt range. */
function monthRange(month) {
  const m = /^(\d{4})-(\d{2})$/.exec(month ?? "");
  if (!m || Number(m[2]) < 1 || Number(m[2]) > 12) return null;
  const start = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, 1));
  const end = new Date(Date.UTC(Number(m[1]), Number(m[2]), 1));
  return { publishedAt: { gte: start.toISOString(), lt: end.toISOString() } };
}

const and = (...parts) => {
  const p = parts.filter((x) => x && Object.keys(x).length > 0);
  return p.length === 0 ? undefined : p.length === 1 ? p[0] : { AND: p };
};

// ------------------------------------------------------------------------------------------------
// Collections

const fieldName = (name) => ({ published_at: "publishedAt", created_at: "createdAt", updated_at: "updatedAt" })[name] ?? name;

export async function getEmDashCollection(collection, options = {}) {
  const all = await kinds();
  const spec = all[collection];
  const bounded = Number.isSafeInteger(options.limit) && options.limit > 0;
  const empty = { entries: [], total: 0, hasMore: bounded ? false : undefined, cacheHint: noCache };
  if (!spec?.columns || (options.status && options.status !== "published")) return empty;
  // Older adapter cursors are decimal offsets. Keep existing archive URLs readable.
  const start = options.cursor === undefined ? options.offset : options.cursor;
  const offset = /^\d{1,9}$/.test(String(start ?? "")) ? Number(start) : 0;
  const filters = [];
  for (const [key, value] of Object.entries(options.where ?? {})) {
    if (value == null) continue;
    const name = key === "byline" ? "credits" : fieldName(key);
    if (!Object.hasOwn(spec.columns, name)) return empty;
    const filter = collectionFilter(spec.columns[name], value);
    const related = spec.relations?.[name];
    filters.push({ [name]: related && all[related.collection]?.taxonomy ? { slug: filter } : filter });
  }
  const month = requestContext.getStore()?.month;
  const where = and(spec.columns.status ? { status: "published" } : null, ...filters, month ? monthRange(month) : null);
  const order = Object.entries(options.orderBy ?? { created_at: "desc" })
    .map(([field, direction]) => `${direction === "desc" ? "-" : ""}${fieldName(field)}`);
  if (!order.some((key) => key === "id" || key === "-id")) order.push("-id");

  const found = [];
  const supplied = typeof options.cursor === "string" && options.cursor.length <= 512 && /^[A-Za-z0-9_-]+$/.test(options.cursor) && !/^\d+$/.test(options.cursor)
    ? options.cursor : undefined;
  let cursor = supplied, total;
  do {
    const limit = bounded ? Math.min(100, options.limit - found.length) : 100;
    const pageQuery = { where, orderBy: order.join(","), limit, locale: options.locale };
    let page;
    try {
      page = await rows(collection, { ...pageQuery, ...(cursor ? { cursor } : { offset }) });
    } catch (error) {
      if (!supplied || cursor !== supplied || found.length || error.code !== "invalid_query" || error.pointer !== "/cursor") throw error;
      page = await rows(collection, pageQuery);
    }
    found.push(...page.rows);
    total = page.total;
    if (page.cursor && (page.cursor === cursor || !page.rows.length)) throw new Error("SpacePress collection cursor did not advance");
    cursor = page.cursor;
  } while (cursor && (!bounded || found.length < options.limit));
  return { entries: await entries(collection, found, options.rendered !== false), total: total ?? (offset + found.length),
    hasMore: bounded ? Boolean(cursor) : undefined, nextCursor: cursor ?? undefined, cacheHint: noCache };
}

export async function getEmDashEntry(collection, slug, options = {}) {
  const preview = requestContext.getStore()?.preview;
  const all = await kinds();
  const field = all[collection]?.slug;
  const key = String(slug);
  const byId = /^\d+$/.test(key) ? { id: Number(key) } : null;
  const published = all[collection]?.columns?.status ? { status: "published" } : undefined;
  const match = field ? { [field]: key } : byId;
  const staged = preview ? await previewed(collection, key, preview) : null;
  let row = staged;
  if (!row && match) [row] = (await rows(collection, { where: and(published, match), locale: options.locale, limit: 1 })).rows;
  if (!row && field && byId) [row] = (await rows(collection, { where: and(published, byId), locale: options.locale, limit: 1 })).rows;
  if (!row) return { entry: null, isPreview: false, cacheHint: noCache };
  const html = row.__html !== undefined ? row.__html : (await rendered(collection, [row.id])).get(row.id);
  [row] = await shapeFields(all[collection], [row]);
  const taxonomies = [...new Set(["tag", "category", ...taxonomyFields(all, collection)])];
  const result = entry(all[collection], row, html, taxonomies);
  if (staged) {
    annotatePreview(result, collection);
    if (all[collection]?.type === "post") {
      // The read-only preview can link to the native editor. WordPress authenticates the edit.
      requestContext.getStore().editorUrl = `${backendUrl()}/wp-admin/post.php?post=${encodeURIComponent(row.id)}&action=edit`;
    }
  }
  return { entry: result, isPreview: Boolean(staged), cacheHint: noCache };
}

/** A draft through a signed preview link: SpacePress's staged-version preview, for the item the token names. */
async function previewed(collection, slug, token) {
  const [, payload] = /^([^.]+)\./.exec(token) ?? [];
  let claim;
  try {
    claim = JSON.parse(Buffer.from((payload ?? "").replace(/-/g, "+").replace(/_/g, "/"), "base64").toString("utf8"));
  } catch {
    return null;
  }
  if (!Array.isArray(claim) || claim[0] !== collection || !Number.isInteger(claim[1])) return null;
  const staged = await site().request("GET", `${API}/${collection}/${claim[1]}/staged?preview=${encodeURIComponent(token)}`).then((r) => r.data).catch(() => null);
  const field = await slugField(collection);
  if (!staged?.row || String((field ? staged.row[field] : staged.row.id) ?? "") !== slug) return null;
  // A staged version isn't rendered by WordPress: its block markup is shown as saved.
  return { ...staged.row, __html: staged.row.body ?? "" };
}

export async function getTermsForEntries(collection, ids, taxonomy) {
  const out = new Map();
  if (!ids.length || !(await kinds())[collection]?.columns?.[taxonomy]) return out;
  for (let i = 0; i < ids.length; i += 100) {
    const chunk = ids.slice(i, i + 100).map(Number);
    const { rows: found } = await rows(collection, { where: { id: { in: chunk } }, limit: chunk.length });
    for (const row of found) out.set(String(row.id), (row[taxonomy] ?? []).filter((t) => t && typeof t === "object").map((t) => term(t, taxonomy)));
  }
  return out;
}

export async function getTaxonomyTermsWithCacheHint(taxonomy, options = {}) {
  const spec = (await kinds())[taxonomy];
  if (!spec) return { data: [], cacheHint: noCache };
  const flat = [];
  let cursor;
  do {
    const page = await site().request("GET", `${API}/${taxonomy}${query({ limit: 100, cursor, locale: options.locale })}`);
    flat.push(...(page.data ?? []).map(t => {
      const item = term(t, taxonomy);
      if (options.includeCounts !== false && typeof t.count === "number") item.count = t.count;
      return item;
    }));
    cursor = page.cursor;
  } while (cursor);
  if (!spec.hierarchical) return { data: flat, cacheHint: noCache };
  const byId = new Map(flat.map(t => [t.id, t]));
  const roots = [];
  for (const t of flat) {
    const parent = byId.get(t.parentId);
    (parent ? parent.children : roots).push(t);
  }
  return { data: roots, cacheHint: noCache };
}

// ------------------------------------------------------------------------------------------------
// Site

const mediaRef = async (id) => {
  if (!id) return undefined;
  const m = await get(`/media/${id}`).catch(() => null);
  return m ? { mediaId: String(m.id), alt: m.alt ?? "", url: m.url, width: m.width ?? undefined, height: m.height ?? undefined, contentType: m.mimeType ?? m.mime } : undefined;
};

export async function getSiteSettings() {
  const s = await get("/settings");
  const { globals } = await site().describe();
  const theme = globals?.site ? await get("/site") : undefined;
  const identity = theme?.identity ?? s;
  const ref = async (v) => v?.url ? v : mediaRef(v?.id ?? v?.mediaId ?? v);
  const [logo, favicon] = await Promise.all([ref(identity.logo ?? s.logo), ref(s.favicon ?? s.icon)]);
  return { title: identity.title ?? s.title ?? "", tagline: identity.tagline ?? s.tagline ?? "", timezone: s.timezone,
    url: s.url, social: theme?.social ?? s.social, seo: theme?.seo ?? s.seo, logo, favicon };
}
export const getSiteSettingsWithCacheHint = async () => ({ data: await getSiteSettings(), cacheHint: noCache });

export async function getMenu(name) {
  const menus = await get("/menus?details=1").catch(() => []);
  const menu = (menus ?? []).find((m) => m.location === name);
  const tree = (items) => items.map((i) => ({ id: i.id == null ? undefined : String(i.id), type: i.item ? "content" : "custom", label: i.label, url: i.url ?? "#",
    target: i.target || undefined, titleAttr: i.titleAttr || undefined, cssClasses: i.cssClasses || undefined, children: tree(i.children ?? []) }));
  return menu ? { id: menu.id == null ? undefined : String(menu.id), name, label: menu.label || name, items: tree(menu.items ?? []) } : null;
}

export const getMenuWithCacheHint = async (name) => ({ data: await getMenu(name), cacheHint: noCache });
export const getSiteSetting = async (name) => (await getSiteSettings())[name];
export const getTaxonomyTerms = async (taxonomy, options) => (await getTaxonomyTermsWithCacheHint(taxonomy, options)).data;
export async function getTerm(taxonomy, slug, options) {
  const terms = await getTaxonomyTerms(taxonomy, options);
  for (const t of terms) {
    if (t.slug === slug) return t;
    terms.push(...t.children);
  }
  return null;
}
export const getEntryTerms = async (collection, id, taxonomy) => {
  if (taxonomy) return (await getTermsForEntries(collection, [id], taxonomy)).get(String(id)) ?? [];
  const kindsByName = await kinds();
  const fields = taxonomyFields(kindsByName, collection);
  return (await Promise.all(fields.map(f => getEntryTerms(collection, id, f)))).flat();
};
export const getEntriesByTerm = async (collection, taxonomy, slug, options = {}) =>
  (await getEmDashCollection(collection, { where: { [taxonomy]: slug }, locale: options.locale })).entries;

/** The widget areas, from the app's `widgets` global (`{ areas: [{ name, widgets }] }`). */
export async function getWidgetAreas() {
  if (!(await kinds()) || !(await site().describe()).globals?.widgets) return [];
  const g = await get("/widgets").catch(() => null);
  return Array.isArray(g?.areas) ? g.areas : [];
}

/**
 * The signed-in WordPress user: always null. Core accepts the login cookie only with a REST nonce,
 * which a page served from another origin doesn't have, and taking the cookie alone would let any
 * site learn who a visitor is. So the templates' signed-in extras (the admin link) don't show.
 */
export async function getSession() {
  return { user: null };
}

// ------------------------------------------------------------------------------------------------
// Search and comments

const escapeHtml = (v) => v.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&#39;");
function highlight(title, q) {
  const words = q.split(/\s+/).filter(Boolean).map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  if (!words.length) return escapeHtml(title);
  return title.split(new RegExp(`(${words.join("|")})`, "gi")).map((part, i) => (i % 2 ? `<mark>${escapeHtml(part)}</mark>` : escapeHtml(part))).join("");
}
export class SearchUnavailableError extends Error {}
export async function search(q, options = {}) {
  const all = await kinds();
  const names = options.collections ?? Object.keys(all).filter(k => all[k]?.columns && all[k]?.content);
  const limit = Math.min(100, Math.max(1, Math.trunc(options.limit) || 10));
  const matches = await Promise.all([...new Set(names)].filter(name => all[name]?.columns).map(async (collection) => {
    const spec = all[collection];
    const found = await rows(collection, { search: q, limit, locale: options.locale, ...(spec.columns.status ? { status: "published" } : {}) });
    const slug = spec.slug;
    return found.rows.map(row => ({
      collection, id: String(row.id), slug: String((slug && row[slug]) || row.id),
      locale: row.locale ?? options.locale ?? getI18nConfig().defaultLocale,
      title: row[spec.title ?? "title"] ?? "",
      snippet: highlight(row[spec.title ?? "title"] ?? "", q),
    }));
  }));
  return { items: matches.flat().slice(0, limit) };
}

/**
 * A comment as plain paragraphs of its text, escaped: comment HTML is filtered only when it was
 * saved (not at all for users with unfiltered_html), so none of it is passed on.
 */
function commentHtml(rendered) {
  const { document } = parseHTML(`<!doctype html><html><body>${rendered}</body></html>`);
  const escape = (v) => v.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");
  const paragraphs = [...document.body.querySelectorAll("p")].map((p) => p.textContent.trim()).filter(Boolean);
  const parts = paragraphs.length ? paragraphs : [document.body.textContent.trim()].filter(Boolean);
  return parts.map((p) => `<p>${escape(p)}</p>`).join("\n");
}

/** Approved comments of an item (`GET /comments?post=`), and whether it takes new ones. */
export async function getComments(id) {
  const preview = requestContext.getStore()?.preview;
  if (preview) return { open: false, items: [] };
  const list = await site().request("GET", `${API}/comments${query({ post: id, limit: 100 })}`).then((r) => r.data ?? []).catch(() => []);
  const route = (await kinds()).posts?.route;
  const status = route ? await site().request("GET", `/?${new URLSearchParams({ rest_route: `${route}/${id}`, _fields: "comment_status" })}`).catch(() => null) : null;
  return {
    open: status?.comment_status === "open",
    items: list.filter((c) => c.status === "approved").sort((a, b) => a.id - b.id)
      .map((c) => ({ id: String(c.id), parent: String(c.parent ?? 0), author: c.authorName ?? "", html: commentHtml(c.content ?? "") })),
  };
}

// ------------------------------------------------------------------------------------------------
// The rest of the `emdash` surface the templates use

export function decodeSlug(slug) {
  try {
    return slug ? decodeURIComponent(slug) : undefined;
  } catch {
    return undefined;
  }
}
export const getI18nConfig = () => ({ defaultLocale: env("SP_LOCALE") ?? "en" });
export { createPublicPageContext, getSeoMeta, getContentSeo } from "./page.js";

/** Public fragments are supplied only by the site's trusted WordPress plugins. */
export async function pageFragments(page) {
  if (requestContext.getStore()?.preview || !(await site().describe()).pageFragments) return {};
  const path = "/page-fragments" + query({ path: page.path, kind: page.kind, pageType: page.pageType,
    collection: page.content?.collection, id: page.content?.id, slug: page.content?.slug });
  try {
    return (await get(path)) ?? {};
  } catch (error) {
    if (error.status === 404) return {}; // A site running an earlier SpacePress runtime.
    throw error;
  }
}

/** Astro's live collection filter uses EmDash's type and id field names. */
export function emdashLoader() {
  return {
    name: "emdash",
    async loadCollection({ filter }) {
      try {
        if (!filter?.type) throw new Error("EmDash collection filter requires type");
        const { entries } = await getEmDashCollection(filter.type, filter);
        return { entries };
      } catch (error) { return { error }; }
    },
    async loadEntry({ filter }) {
      try {
        if (!filter?.type || filter.id == null) throw new Error("EmDash entry filter requires type and id");
        const { entry } = await getEmDashEntry(filter.type, filter.id, filter);
        return entry ? { ...entry, cacheHint: {} } : undefined;
      } catch (error) { return { error }; }
    },
  };
}

// Native links, rich-text marks, and template CTA helpers use the same allowlist.
export { sanitizeHref } from "./href.js";
