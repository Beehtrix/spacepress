// The typed client `spacepress build` generates from ../../backend/sp/server.ts, pointed at the
// Space. It is plain `fetch` code with no dependencies; here its `fetch` is the shell's, which
// adds the signed-in person's session to every call.
import { createClient } from "../../backend/sp/_generated/client/index.ts";
import type { Actions } from "../../backend/sp/_generated/client/types.ts";
import { spaceFetch, type Account } from "./shell";

export { SpacePressError } from "../../backend/sp/_generated/client/index.ts";
export type Note = Actions["listNotes"]["output"][number];

/** The backend's functions, typed: `api.listNotes({ search })`, `api.saveNote({ id, body })`, ... */
export function connect(account: Account) {
  return createClient({ url: `${account.space}/wp-json`, fetch: spaceFetch, wordpress: false }).actions;
}
