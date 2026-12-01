// The typed client `spacepress build` generates from ../../backend/sp/schema.ts, pointed at the signed-in
// site. It is plain `fetch` code with no dependencies; here its `fetch` is the shell's.
import * as React from "react";
import { createClient } from "../../backend/sp/_generated/client/index.ts";
import { createHooks } from "../../backend/sp/_generated/client/react.ts";
import type { Collections } from "../../backend/sp/_generated/client/types.ts";
import { siteFetch, type Account } from "./shell";

export { SpacePressError } from "../../backend/sp/_generated/client/index.ts";
export type Note = Collections["notes"]["row"];

/** `useQuery` keeps a read current; `useMutation` wraps a write, with optimistic updates. */
export const { useQuery, useMutation } = createHooks(React);

export function connect(account: Account) {
  return createClient({ url: account.rest, fetch: siteFetch, wordpress: false });
}
