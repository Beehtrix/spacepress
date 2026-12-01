import { boolean, table, text, timestamp } from "spacepress";

// Only the server functions in ./server.ts touch these tables: no client reads or writes a row
// directly, whoever it says it is.
const closed = { read: "system", create: "system", update: "system", delete: "system" } as const;

// One row per sign-in on one Mac. The app holds the session token; this table holds only its
// SHA-256, so a copy of the table signs nobody in.
export const sessions = table({
  tokenHash: text().max(64).unique(),
  // The person's Spacefast account id (`sub`), never their email, which can change.
  owner: text().max(64).default(""),
  name: text().max(200).default(""),
  expiresAt: timestamp(),
}, { access: closed, softDelete: false, revisions: false });

// Deleted notes are kept (soft delete) and every save is a revision.
export const notes = table({
  owner: text().max(64).default(""),
  body: text({ multiline: true }).max(20_000).default(""),
  // The note's first line, set by the server.
  title: text().max(120).default(""),
  pinned: boolean().default(false),
}, { access: closed });
