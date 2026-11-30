import { collection, extend, f, global, taxonomy } from "spacepress";

// Native WordPress titles and blocks; the remaining fields are editable in SCF.
export const posts = collection({
  title: f.text(),
  slug: f.slug({ source: "title" }),
  body: f.richText().optional(),
  excerpt: f.text({ multiline: true }).optional(),
  creditRoles: f.json<Record<string, string>>().optional(),
  bylineLocale: f.text().optional(),
  cover: f.media({ accept: "image" }).optional(),
  seoTitle: f.text().optional(),
  seoDescription: f.text({ multiline: true }).optional(),
}, {
  label: "Publication posts", title: "title", content: "body", revisions: true, comments: { guests: true },
  access: { read: (ctx) => ["admin", "editor", "author"].includes(ctx.user?.role ?? "") ? true : { status: "published" }, create: "editor", update: "editor", delete: "editor" },
});

export const pages = collection({
  title: f.text(),
  slug: f.slug({ source: "title" }),
  body: f.richText().optional(),
  seoTitle: f.text().optional(),
  seoDescription: f.text({ multiline: true }).optional(),
}, {
  label: "Publication pages", title: "title", content: "body", revisions: true,
  access: { read: (ctx) => ["admin", "editor", "author"].includes(ctx.user?.role ?? "") ? true : { status: "published" }, create: "editor", update: "editor", delete: "editor" },
});

// The template's two vocabularies and its byline credits, as WordPress terms on posts.
export const category = taxonomy({}, { label: "Categories", hierarchical: true, on: [posts] });
export const tag = taxonomy({}, { label: "Tags", on: [posts] });
// Only editors can associate a public pen name with a WordPress account.
export const contributors = extend("users", { fields: {
  email: f.email().unique().max(191),
}, access: { read: "editor", create: "admin", update: "admin", delete: "admin" } });
export const credits = taxonomy({
  userId: f.ref(contributors).access({ read: "editor" }).optional(),
  isGuest: f.boolean().default(false),
  displayNames: f.json<Record<string, string>>().optional(),
  role: f.text().optional(), // Existing term-wide roles on older sites.
}, { label: "Byline credits", on: [posts] });

// The template's widget areas (sidebar, footer), edited in wp-admin as one record.
export const widgets = global({ areas: f.json<unknown[]>().default([]) }, { label: "Template widgets", access: { read: "anyone", update: "editor" } });
