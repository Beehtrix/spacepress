import { defineConfig, f, job, table, mutation } from "spacepress";

// The build-store lane edits BUILD_LABEL per build: the same app, different action code.
export const notes = table({ title: f.text() }, { sync: "content/notes/*.json" });

// The host contract lane: a job a tick runs, which mails through the host's transport.
export const notify = job({}, async ({ mail }, { title }: { title: string }) => {
  await mail.send({ from: "app@example.com", to: "editor@example.com", subject: `Added ${title}`, text: title });
});

export const add = mutation({ access: "anyone" }, async ({ db }, { title }: { title: string }) => {
  await db.system.notes.create({ title });
  await notify.enqueue({ title });
  return { added: title };
});

export const which = mutation({ access: "anyone" }, async ({ db }) => {
  const rows = await db.system.notes.list();
  return { build: "BUILD_LABEL", notes: rows.length };
});

export default defineConfig({
  name: "storelane",
});
