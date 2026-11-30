import { collection, f, table } from "spacepress";

export const articles = collection({
  title: f.text().min(1).max(140),
  slug: f.slug({ source: "title" }).optional(),
  summary: f.text({ multiline: true }).max(260).optional(),
  body: f.richText().optional(),
  updatedAt: f.timestamp().defaultNow().onUpdate(() => new Date()),
}, {
  label: "Articles",
  title: "title",
  content: "body",
  sync: "content/articles/*.md",
  access: { read: "anyone", create: "author", update: "editor", delete: "editor" },
});

export const claps = table({
  articleId: f.ref(articles).unique().onDelete("cascade"),
  count: f.integer().default(0),
}, {
  access: { read: "anyone", create: "admin", update: "admin", delete: "admin" },
});
