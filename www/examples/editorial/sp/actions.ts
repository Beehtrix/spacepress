import { mutation } from "spacepress";
import { HttpError } from "spacepress/server";

export const clap = mutation({ access: "anyone" }, async ({ db }, { articleId }: { articleId: number }) => {
  const article = await db.articles.get(articleId);
  if (!article) throw new HttpError(404, "not_found", "Article not found");
  const existing = await db.system.claps.get({ articleId });
  if (existing) {
    const updated = await db.system.claps.update(existing.id, { count: existing.count + 1 });
    return { count: updated.count };
  }
  const created = await db.system.claps.create({ articleId, count: 1 });
  return { count: created.count };
});
