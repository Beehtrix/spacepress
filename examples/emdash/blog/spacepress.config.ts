import { boolean, collection, defineConfig, email, json, media, ref, richText, select, taxonomy, text, userProjection } from "spacepress";

// Native WordPress titles and blocks; the remaining fields are editable in SCF.
export const posts = collection({
  title: text(),
  body: richText().optional(),
  excerpt: text({ multiline: true }).optional(),
  creditRoles: json<Record<string, string>>().optional(),
  bylineLocale: text().optional(),
  cover: media({ accept: "image" }).optional(),
  seoTitle: text().optional(),
  seoDescription: text({ multiline: true }).optional(),
}, {
  url: "/posts/:slug", label: "Publication posts", title: "title", content: "body", revisions: true,
  // Like the EmDash blog and WordPress's default Discussion settings: readers comment with a name and
  // email, held for moderation the first time. Without `guests`, commenting needs a sign-in.
  comments: { guests: true, moderation: "first-time" },
  access: {
    read: (ctx) => ["admin", "editor", "author"].includes(ctx.user?.role ?? "") ? true : { status: "published" },
    create: "editor", update: "editor", delete: "editor",
  },
});

// Only editors can associate a public pen name with a WordPress account.
export const contributors = userProjection({
  email: email().unique().max(191),
}, { access: { read: "editor", create: "admin", update: "admin", delete: "admin" } });
export const credits = taxonomy({
  userId: ref(contributors).access({ read: "editor" }).optional(),
  isGuest: boolean().default(false),
  displayNames: json<Record<string, string>>().optional(),
}, { label: "Byline credits", on: [posts] });

export const pages = collection({
  template: select(["Default", "Full Width"]).default("Default"),
  title: text(),
  body: richText().optional(),
  seoTitle: text().optional(),
  seoDescription: text({ multiline: true }).optional(),
}, {
  url: "/pages/:slug", label: "Publication pages", title: "title", content: "body", revisions: true,
  access: {
    read: (ctx) => ["admin", "editor", "author"].includes(ctx.user?.role ?? "") ? true : { status: "published" },
    create: "editor", update: "editor", delete: "editor",
  },
});

export default defineConfig({
  name: "emdash-blog",
  // Keep WordPress's complete native admin, plugin and settings screens.
  admin: false,
});
