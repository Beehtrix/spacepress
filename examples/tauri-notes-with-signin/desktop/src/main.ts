// What the desktop shell gives the app's window, as `window.spaceNotes`.
//
// The window is a SpacePress page (../../backend/sp/app/(app)/desktop), exported as plain files
// and bundled into the app. A SpacePress client component runs without a bundler, so it cannot
// import an npm library or the Tauri API. This script is where those live: it is built into one
// file (`npm run native`), and the shell runs it in the window before the page loads
// (../src-tauri/src/main.rs).
import { createNotes } from "./notes";
import * as shell from "./shell";

shell.installPageLog();
shell.installWindowChrome();
shell.installFetch();

const notes = createNotes();
const spaceNotes = {
  account: shell.account,
  async signIn() {
    const account = await shell.signIn();
    // Whatever was left unsaved belonged to the session before this one.
    notes.reset();
    return account;
  },
  async signOut() {
    await shell.signOut();
    // Text that wasn't saved yet belonged to the person who just left.
    notes.reset();
  },
  on: shell.on,
  setBadge: shell.setBadge,
  setSidebarShown: shell.setSidebarShown,
  mount: notes.mount,
  open: notes.open,
  close: notes.close,
  took: notes.took,
  hold: notes.hold,
  release: notes.release,
  drop: notes.drop,
  retry: notes.retry,
  reset: notes.reset,
};

declare global {
  interface Window {
    spaceNotes: typeof spaceNotes;
  }
}
window.spaceNotes = spaceNotes;
