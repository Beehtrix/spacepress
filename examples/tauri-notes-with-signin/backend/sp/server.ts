import { createHash, randomBytes } from "node:crypto";
import { mutation, query, type ReadOnlyDb } from "spacepress";
import { HttpError } from "spacepress/server";

// Where Spacefast says who an access token belongs to (the `userinfoEndpoint` of the OAuth app).
const USERINFO = "https://api.spacefast.com/v1/auth/oauth2/userinfo";
const SESSION_DAYS = 30;

const sha256 = (text: string) => createHash("sha256").update(text).digest("hex") as string;

// What the list shows for a note: its first line that isn't blank, without the marks of a
// Markdown heading. The note itself keeps them.
function titleOf(body: string): string {
  for (const line of body.split("\n")) {
    const text = line.trim().replace(/^#{1,6}\s+/, "");
    if (text !== "") return text.slice(0, 120);
  }
  return "";
}

/** The session a token names, while it lasts. Every function below starts here. */
async function sessionOf(db: ReadOnlyDb, session: string | undefined): Promise<{ owner: string; name: string }> {
  const row = await db.system.sessions.get({ tokenHash: sha256(session ?? "") });
  if (!row) throw new HttpError(401, "unauthenticated", "Sign in first.");
  if (row.expiresAt < new Date().toISOString()) throw new HttpError(401, "unauthenticated", "Your session ended. Sign in again.");
  return { owner: row.owner, name: row.name };
}

/** The Spacefast account behind a session: the owner of the notes. */
async function ownerOf(db: ReadOnlyDb, session: string | undefined): Promise<string> {
  return (await sessionOf(db, session)).owner;
}

/** The id of one of the person's own notes, or a 404: another person's note doesn't exist for them. */
async function own(db: ReadOnlyDb, owner: string, id: number): Promise<number> {
  const note = await db.system.notes.get({ id, owner });
  if (!note) throw new HttpError(404, "not_found", "Note not found.");
  return note.id;
}

/**
 * Sign in with Spacefast, the last step. The app ran the OAuth flow in the person's browser and
 * holds a Spacefast access token; this trades it for a session of this app. Spacefast itself says
 * whose token it is, so nothing the app sends is trusted for that.
 */
export const signIn = mutation({ access: "anyone", rateLimit: "10/min", agents: false }, async ({ db }, { accessToken }: { accessToken: string }) => {
  const answer = await fetch(USERINFO, { headers: { authorization: `Bearer ${accessToken}` } });
  if (!answer.ok) throw new HttpError(401, "unauthenticated", "Spacefast did not accept the sign-in.");
  const person = (await answer.json()) as { sub?: string; name?: string };
  const owner = person.sub;
  if (!owner) throw new HttpError(401, "unauthenticated", "Spacefast did not say who signed in.");

  const session = randomBytes(32).toString("base64url");
  const name = person.name ?? "";
  await db.system.sessions.create({
    tokenHash: sha256(session),
    owner,
    name,
    expiresAt: new Date(Date.now() + SESSION_DAYS * 86_400_000).toISOString(),
  });
  return { session, name };
});

export const signOut = mutation({ access: "anyone", agents: false }, async ({ db }, { session }: { session?: string }) => {
  const row = await db.system.sessions.get({ tokenHash: sha256(session ?? "") });
  if (row) await db.system.sessions.delete(row.id);
  return { ok: true };
});

/** Who the session is, or a 401 once it has ended. */
export const whoAmI = query({ access: "anyone", agents: false }, async ({ db }, { session }: { session?: string }) => {
  return { name: (await sessionOf(db, session)).name };
});

/** The person's notes: pinned first, then the latest edit. `search` matches the text. */
export const listNotes = query({ access: "anyone", agents: false }, async ({ db }, { session, search }: { session?: string; search?: string }) => {
  const owner = await ownerOf(db, session);
  return await db.system.notes.list({
    // No search is `%%`, which every note matches.
    where: { owner, body: { ilike: `%${search ?? ""}%` } },
    orderBy: { pinned: "desc", updatedAt: "desc" },
    limit: 100,
  });
});

export const createNote = mutation({ access: "anyone", agents: false }, async ({ db }, { session, body = "" }: { session?: string; body?: string }) => {
  const owner = await ownerOf(db, session);
  return await db.system.notes.create({ owner, body, title: titleOf(body) });
});

export const saveNote = mutation({ access: "anyone", agents: false }, async ({ db }, { session, id, body }: { session?: string; id: number; body: string }) => {
  const note = await own(db, await ownerOf(db, session), id);
  return await db.system.notes.update(note, { body, title: titleOf(body) });
});

export const pinNote = mutation({ access: "anyone", agents: false }, async ({ db }, { session, id, pinned }: { session?: string; id: number; pinned: boolean }) => {
  const note = await own(db, await ownerOf(db, session), id);
  return await db.system.notes.update(note, { pinned });
});

export const deleteNote = mutation({ access: "anyone", agents: false }, async ({ db }, { session, id }: { session?: string; id: number }) => {
  const note = await own(db, await ownerOf(db, session), id);
  await db.system.notes.delete(note);
  return { ok: true };
});
