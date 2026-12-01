import { f, table } from "spacepress";

// Only the server functions in ./server.ts touch these tables: no client reads or writes a row
// directly, whoever it says it is.
const closed = { read: "system", create: "system", update: "system", delete: "system" } as const;

// One row per sign-in on one Mac. The app holds the session token; this table holds only its
// SHA-256, so a copy of the table signs nobody in.
export const sessions = table({
  tokenHash: f.text().max(64).unique(),
  // The person's Spacefast account id (`sub`): the same on every app that uses Sign in with
  // Spacefast, and never their email, which can change.
  owner: f.text().max(64),
  name: f.text().max(200).default(""),
  expiresAt: f.timestamp(),
}, { access: closed, softDelete: false, revisions: false });

// Deleted notes are kept (soft delete) and every save is a revision.
export const notes = table({
  owner: f.text().max(64),
  body: f.text({ multiline: true }).max(20_000).default(""),
  // The note's first line, set by the server.
  title: f.text().max(120).default(""),
  pinned: f.boolean().default(false),
}, { access: closed });
