import { createHash, randomBytes } from "node:crypto";
import { mutation } from "spacepress";
import { db, HttpError } from "spacepress/server";
import { notes, sessions } from "./schema";

// Spacefast's OpenID Connect endpoints: where a sign-in code is traded for tokens, and where
// Spacefast says who an access token belongs to.
const TOKEN = "https://api.spacefast.com/v1/auth/oauth2/token";
const USERINFO = "https://api.spacefast.com/v1/auth/oauth2/userinfo";
const SESSION_DAYS = 30;

const sha256 = (text: string) => createHash("sha256").update(text).digest("hex");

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
async function sessionOf(session: string | undefined): Promise<{ owner: string; name: string }> {
  const row = await db.query.sessions.findFirst({ where: { tokenHash: sha256(session ?? "") } });
  if (!row) throw new HttpError(401, "unauthenticated", "Sign in first.");
  if (row.expiresAt < new Date().toISOString()) throw new HttpError(401, "unauthenticated", "Your session ended. Sign in again.");
  return { owner: row.owner, name: row.name };
}

/** The id of one of the person's own notes, or a 404: another person's note doesn't exist for them. */
async function own(owner: string, id: number): Promise<number> {
  const note = await db.query.notes.findFirst({ where: { id, owner } });
  if (!note) throw new HttpError(404, "not_found", "Note not found.");
  return note.id;
}

// The app sends the code Spacefast answered with and its PKCE verifier. This trades them itself,
// as this Space's own OAuth app (SPACE_NOTES_CLIENT_ID, a variable of the Space): Spacefast honors
// a code only for the OAuth app it was issued to, so no other app's code or token signs in here.
export const signIn = mutation({ access: "anyone", rateLimit: "10/min", agents: false }, async ({ code, verifier, redirectUri }: { code: string; verifier: string; redirectUri: string }) => {
  const clientId = process.env.SPACE_NOTES_CLIENT_ID;
  if (!clientId) throw new HttpError(500, "not_configured", "This Space has no SPACE_NOTES_CLIENT_ID.");

  const trade = new URLSearchParams({
    grant_type: "authorization_code",
    code,
    redirect_uri: redirectUri,
    client_id: clientId,
    code_verifier: verifier,
  });
  const traded = await fetch(TOKEN, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: trade.toString(),
  });
  if (!traded.ok) throw new HttpError(401, "unauthenticated", "Spacefast did not accept the sign-in.");
  const tokens = (await traded.json()) as { access_token?: string };
  const accessToken = tokens.access_token;
  if (!accessToken) throw new HttpError(401, "unauthenticated", "Spacefast did not accept the sign-in.");

  const answer = await fetch(USERINFO, { headers: { authorization: `Bearer ${accessToken}` } });
  if (!answer.ok) throw new HttpError(401, "unauthenticated", "Spacefast did not say who signed in.");
  const person = (await answer.json()) as { sub?: string; name?: string };
  const owner = person.sub;
  if (!owner) throw new HttpError(401, "unauthenticated", "Spacefast did not say who signed in.");

  const session = randomBytes(32).toString("base64url");
  const name = person.name ?? "";
  await db.insert(sessions).values({
    tokenHash: sha256(session),
    owner,
    name,
    expiresAt: new Date(Date.now() + SESSION_DAYS * 86_400_000).toISOString(),
  });
  return { session, name };
});

export const signOut = mutation({ access: "anyone", agents: false }, async ({ session }: { session?: string }) => {
  await db.delete(sessions).where({ tokenHash: sha256(session ?? "") });
  return { ok: true };
});

// The two reads below are mutations on purpose: a query is called with GET and its input, which
// carries the session, in the address. A mutation is called with POST, its input in the body.
export const whoAmI = mutation({ access: "anyone", agents: false }, async ({ session }: { session?: string }) => {
  return { name: (await sessionOf(session)).name };
});

export const listNotes = mutation({ access: "anyone", agents: false }, async ({ session, search }: { session?: string; search?: string }) => {
  const owner = (await sessionOf(session)).owner;
  return await db.query.notes.findMany({
    where: { owner, body: { ilike: `%${search ?? ""}%` } },
    orderBy: { pinned: "desc", updatedAt: "desc" },
    limit: 100,
  });
});

export const createNote = mutation({ access: "anyone", agents: false }, async ({ session, body = "" }: { session?: string; body?: string }) => {
  const owner = (await sessionOf(session)).owner;
  const [note] = await db.insert(notes).values({ owner, body, title: titleOf(body) }).returning();
  if (!note) throw new HttpError(500, "internal", "Could not save the note.");
  return note;
});

export const saveNote = mutation({ access: "anyone", agents: false }, async ({ session, id, body }: { session?: string; id: number; body: string }) => {
  const mine = await own((await sessionOf(session)).owner, id);
  const [note] = await db.update(notes).set({ body, title: titleOf(body) }).where({ id: mine }).returning();
  if (!note) throw new HttpError(404, "not_found", "Note not found.");
  return note;
});

export const pinNote = mutation({ access: "anyone", agents: false }, async ({ session, id, pinned }: { session?: string; id: number; pinned: boolean }) => {
  const mine = await own((await sessionOf(session)).owner, id);
  const [note] = await db.update(notes).set({ pinned }).where({ id: mine }).returning();
  if (!note) throw new HttpError(404, "not_found", "Note not found.");
  return note;
});

export const deleteNote = mutation({ access: "anyone", agents: false }, async ({ session, id }: { session?: string; id: number }) => {
  const mine = await own((await sessionOf(session)).owner, id);
  await db.delete(notes).where({ id: mine });
  return { ok: true };
});
