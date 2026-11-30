import { boolean, collection, email, global, json, media, ref, richText, slug, taxonomy, text, userProjection } from "spacepress";

// Native WordPress titles and blocks; the remaining fields are editable in SCF.
export const posts = collection({
  title: text(),
  slug: slug({ source: "title" }),
  body: richText().optional(),
  excerpt: text({ multiline: true }).optional(),
  creditRoles: json<Record<string, string>>().optional(),
  bylineLocale: text().optional(),
  cover: media({ accept: "image" }).optional(),
  seoTitle: text().optional(),
  seoDescription: text({ multiline: true }).optional(),
}, {
  label: "Publication posts", title: "title", content: "body", revisions: true, comments: { guests: true },
  access: { read: (ctx) => ["admin", "editor", "author"].includes(ctx.user?.role ?? "") ? true : { status: "published" }, create: "editor", update: "editor", delete: "editor" },
});

export const pages = collection({
  title: text(),
  slug: slug({ source: "title" }),
  body: richText().optional(),
  seoTitle: text().optional(),
  seoDescription: text({ multiline: true }).optional(),
}, {
  label: "Publication pages", title: "title", content: "body", revisions: true,
  access: { read: (ctx) => ["admin", "editor", "author"].includes(ctx.user?.role ?? "") ? true : { status: "published" }, create: "editor", update: "editor", delete: "editor" },
});

// The template's two vocabularies and its byline credits, as WordPress terms on posts.
export const category = taxonomy({}, { label: "Categories", hierarchical: true, on: [posts] });
export const tag = taxonomy({}, { label: "Tags", on: [posts] });
// Only editors can associate a public pen name with a WordPress account.
export const contributors = userProjection({
  email: email().unique().max(191),
}, { access: { read: "editor", create: "admin", update: "admin", delete: "admin" } });
export const credits = taxonomy({
  userId: ref(contributors).access({ read: "editor" }).optional(),
  isGuest: boolean().default(false),
  displayNames: json<Record<string, string>>().optional(),
  role: text().optional(), // Existing term-wide roles on older sites.
}, { label: "Byline credits", on: [posts] });

// The template's widget areas (sidebar, footer), edited in wp-admin as one record.
export const widgets = global({ areas: json<unknown[]>().default([]) }, { label: "Template widgets", access: { read: "anyone", update: "editor" } });
