// The table and the two actions that write it. Change anything and it is compiled again, here in your browser.
import { f, mutation, table } from "spacepress";
import { HttpError } from "spacepress/server";

export const tasks = table({
  title: f.text().min(1).max(120),
  done: f.boolean().default(false),
}, { access: { read: "anyone", create: "anyone", update: "anyone", delete: "editor" } });

// Try it: add `priority: f.integer().default(0),` to the table above and watch a migration appear.

export const addTask = mutation({ access: "anyone" }, async ({ db }, { title }: { title: string }) => {
  if (title.length < 1) throw new HttpError(422, "invalid_input", "title must be at least 1 character", "/title");
  if (title.length > 120) throw new HttpError(422, "invalid_input", "title must be at most 120 characters", "/title");
  return await db.tasks.create({ title });
});

export const setDone = mutation({ access: "anyone" }, async ({ db }, { id, done }: { id: number; done: boolean }) => {
  if (!Number.isInteger(id)) throw new HttpError(422, "invalid_input", "id must be an integer", "/id");
  return await db.tasks.update(id, { done });
});
