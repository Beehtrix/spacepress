import { createHash, randomBytes } from "node:crypto";
import { mutation, type ReadOnlyDb } from "spacepress";
import { HttpError } from "spacepress/server";

// Spacefast's OpenID Connect endpoints: where a sign-in code is traded for tokens, and where
// Spacefast says who an access token belongs to.
const TOKEN = "https://api.spacefast.com/v1/auth/oauth2/token";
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
 * holds the code Spacefast answered with, and the PKCE verifier that goes with it. This trades
 * them for tokens itself, as this Space's own OAuth app (`SPACE_NOTES_CLIENT_ID`, a variable of
 * the Space), and then for a session of this app.
 *
 * The trade is what ties a session to this app: Spacefast honors a code only for the OAuth app it
 * was issued to. Were the app to send an access token instead, any other Sign in with Spacefast
 * app a person uses could send theirs and read their notes.
 */
export const signIn = mutation(
  { access: "anyone", rateLimit: "10/min", agents: false },
  async ({ db }, { code, verifier, redirectUri }: { code: string; verifier: string; redirectUri: string }) => {
    const clientId = process.env.SPACE_NOTES_CLIENT_ID;
    if (!clientId) throw new HttpError(500, "not_configured", "This Space has no SPACE_NOTES_CLIENT_ID.");

    // The redirect URL is the app's to say: Spacefast checks it against the one the sign-in began
    // with, and against the OAuth app's own list.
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
    await db.system.sessions.create({
      tokenHash: sha256(session),
      owner,
      name,
      expiresAt: new Date(Date.now() + SESSION_DAYS * 86_400_000).toISOString(),
    });
    return { session, name };
  },
);

export const signOut = mutation({ access: "anyone", agents: false }, async ({ db }, { session }: { session?: string }) => {
  const row = await db.system.sessions.get({ tokenHash: sha256(session ?? "") });
  if (row) await db.system.sessions.delete(row.id);
  return { ok: true };
});

// The two reads below are `mutation`s on purpose. A `query` is called with GET, its input in the
// address, and the input here carries the session: a credential in an address ends up in access
// logs and error reports. A mutation is called with POST, its input in the body.

/** Who the session is, or a 401 once it has ended. */
export const whoAmI = mutation({ access: "anyone", agents: false }, async ({ db }, { session }: { session?: string }) => {
  return { name: (await sessionOf(db, session)).name };
});

/** The person's notes: pinned first, then the latest edit. `search` matches the text. */
export const listNotes = mutation({ access: "anyone", agents: false }, async ({ db }, { session, search }: { session?: string; search?: string }) => {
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
