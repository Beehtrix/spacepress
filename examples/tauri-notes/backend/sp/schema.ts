import { f, table, type AccessCtx } from "spacepress";
import { HttpError } from "spacepress/server";

// An access rule can return a filter: each person reads and changes only their own notes.
const mine = (ctx: AccessCtx) => (ctx.user ? { ownerId: ctx.user.id } : false);

// What the list shows for a note: its first line that isn't blank, without the marks of a
// Markdown heading. The note itself keeps them.
function titleOf(body: string): string {
  for (const line of body.split("\n")) {
    const text = line.trim().replace(/^#{1,6}\s+/, "");
    if (text !== "") return text.slice(0, 120);
  }
  return "";
}

// A plain SQL table, with its migration written by the build. Deleted notes are kept (soft delete)
// and every save is a revision, so an editor can bring a note back in SpacePress Admin.
export const notes = table({
  body: f.text({ multiline: true }).max(20_000).default(""),
  pinned: f.boolean().default(false),
  // Both are written by the hooks below; a client can't set them.
  title: f.text().max(120).default("").access({ create: false, update: false }),
  ownerId: f.integer().default(0).access({ create: false, update: false }),
}, {
  access: { read: mine, create: "authenticated", update: mine, delete: mine },
}).on({
  beforeCreate({ data, user }) {
    if (!user) throw new HttpError(401, "unauthenticated", "Sign in first.");
    data.ownerId = user.id;
    data.title = titleOf(data.body ?? "");
  },
  beforeUpdate({ patch, existing }) {
    patch.ownerId = existing.ownerId;
    if (patch.body !== undefined) patch.title = titleOf(patch.body);
  },
});
