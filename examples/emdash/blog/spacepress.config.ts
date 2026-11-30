import { collection, defineConfig, extend, f, taxonomy } from "spacepress";

// Native WordPress titles and blocks; the remaining fields are editable in SCF.
export const posts = collection({
  title: f.text(),
  body: f.richText().optional(),
  excerpt: f.text({ multiline: true }).optional(),
  creditRoles: f.json<Record<string, string>>().optional(),
  bylineLocale: f.text().optional(),
  cover: f.media({ accept: "image" }).optional(),
  seoTitle: f.text().optional(),
  seoDescription: f.text({ multiline: true }).optional(),
}, {
  label: "Publication posts", title: "title", content: "body", revisions: true,
  // Like the EmDash blog and WordPress's default Discussion settings: readers comment with a name and
  // email, held for moderation the first time. Without `guests`, commenting needs a sign-in.
  comments: { guests: true, moderation: "first-time" },
  access: {
    read: (ctx) => ["admin", "editor", "author"].includes(ctx.user?.role ?? "") ? true : { status: "published" },
    create: "editor", update: "editor", delete: "editor",
  },
});

// Only editors can associate a public pen name with a WordPress account.
export const contributors = extend("users", { fields: {
  email: f.email().unique().max(191),
}, access: { read: "editor", create: "admin", update: "admin", delete: "admin" } });
export const credits = taxonomy({
  userId: f.ref(contributors).access({ read: "editor" }).optional(),
  isGuest: f.boolean().default(false),
  displayNames: f.json<Record<string, string>>().optional(),
}, { label: "Byline credits", on: [posts] });

export const pages = collection({
  template: f.select(["Default", "Full Width"]).default("Default"),
  title: f.text(),
  body: f.richText().optional(),
  seoTitle: f.text().optional(),
  seoDescription: f.text({ multiline: true }).optional(),
}, {
  label: "Publication pages", title: "title", content: "body", revisions: true,
  access: {
    read: (ctx) => ["admin", "editor", "author"].includes(ctx.user?.role ?? "") ? true : { status: "published" },
    create: "editor", update: "editor", delete: "editor",
  },
});

export default defineConfig({
  name: "emdash-blog",
  permalinks: { posts: "/posts/:slug", pages: "/pages/:slug" },
  // Keep WordPress's complete native admin, plugin and settings screens.
  admin: false,
});
