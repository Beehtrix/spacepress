// The page's side of the bridge to the native shell (../src-tauri/src). The shell keeps the
// session in the Keychain and sends every call to the Space, so the session never reaches the
// page.
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";

/** The signed-in person, as src-tauri/src/space.rs describes them. */
export interface Account {
  /** The Space's address: `https://example.space.fast`. */
  space: string;
  name: string;
}

/** Who is signed in on this Mac, or null. */
export function account(): Promise<Account | null> {
  return invoke<Account | null>("account");
}

/**
 * Sign in with Spacefast, in the person's own browser. Resolves once they signed in there;
 * rejects with a message when it could not start or did not finish, and with "superseded" when
 * a later call took over.
 */
export function signIn(): Promise<Account> {
  return invoke<Account>("sign_in");
}

/** Sign out: the shell forgets the session and ends it on the backend. */
export async function signOut(): Promise<void> {
  await invoke("sign_out");
}

/** Tell the menu bar whether the sidebar shows, so View offers Hide Sidebar or Show Sidebar. */
export function setSidebarShown(shown: boolean): void {
  void invoke("sidebar_shown", { shown });
}

/** The count on the Dock icon; 0 clears it. */
export function setBadge(count: number): void {
  void getCurrentWindow().setBadgeCount(count > 0 ? count : undefined);
}

/** Listen for something the shell reports: a `menu` item, or the `sign-in-link` it opened. */
export function on(event: string, listener: (payload: string) => void): void {
  void listen<string>(event, (received) => listener(received.payload));
}

interface SpaceResponse {
  status: number;
  headers: Record<string, string>;
  body: string;
}
const EMPTY_BODY_STATUSES = [204, 205, 304];
/** Where the page's typed client calls the backend's functions, on whichever site it was built
 *  against: `…/wp-json/wp-abilities/v1/abilities/tauri-notes/<function>/run`. */
const FUNCTION = /\/wp-abilities\/v1\/abilities\/tauri-notes\/([a-z0-9-]+)\/run\/?$/;

/**
 * Send the page's calls to the backend through the shell.
 *
 * The page is a SpacePress client component: it calls the backend's functions with `fetch`, at
 * the address of the site it was exported from. Here those calls are handed to the shell
 * instead, by the function's name. The shell knows the Space's address and adds the signed-in
 * person's session, so the page itself makes no network request: no cross-origin rule is
 * involved, and the Content Security Policy can forbid them all.
 */
export function installFetch(): void {
  const browser = window.fetch.bind(window);
  window.fetch = async (input, init = {}) => {
    const request = input instanceof Request ? input : null;
    const url = new URL(request ? request.url : String(input), window.location.href);
    const called = FUNCTION.exec(url.pathname);
    if (!called) return browser(input, init);
    const body = request ? await request.clone().text() : init.body;
    if (body != null && typeof body !== "string") throw new TypeError("The shell sends text bodies only.");
    let answer: SpaceResponse;
    try {
      answer = await invoke<SpaceResponse>("call", { name: called[1], body: body || null });
    } catch (error) {
      throw new TypeError(error === "offline" ? "The Space cannot be reached." : String(error));
    }
    return new Response(EMPTY_BODY_STATUSES.includes(answer.status) ? null : answer.body, {
      status: answer.status,
      headers: answer.headers,
    });
  };
}

/**
 * Tell the shell what goes wrong in the page. A debug build prints it next to the calls it
 * prints (`npm run tauri dev`); a release build drops it.
 */
export function installPageLog(): void {
  const say = (message: string) => void invoke("page_log", { message }).catch(() => {});
  window.addEventListener("error", (event) => say(`error: ${event.message} (${event.filename}:${event.lineno})`));
  window.addEventListener("unhandledrejection", (event) => say(`unhandled: ${String(event.reason)}`));
  document.addEventListener("securitypolicyviolation", (event) =>
    say(`blocked by the Content Security Policy: ${event.violatedDirective} ${event.blockedURI}`),
  );
  window.addEventListener("DOMContentLoaded", () => say(`loaded ${window.location.pathname}`));
}

const INTERACTIVE =
  "a[href],button,input,select,textarea,label,summary,[contenteditable],[role=button],[data-sf-no-drag]";
// The strip under the window buttons always moves the window.
const TITLE_STRIP = 28;

/**
 * Make the page behave like a window. Called before the page's first element exists: native.css
 * keys on the attributes this sets on <html>.
 */
export function installWindowChrome(): void {
  const root = document.documentElement;
  // tauri.conf.json gives the window an overlay title bar and the sidebar material.
  root.dataset.sfDesktop = "macos";
  root.dataset.sfDesktopTitlebar = "overlay";
  root.toggleAttribute("data-sf-desktop-translucent", true);

  // A window in the background draws its selection and accents muted.
  const mark = () => root.toggleAttribute("data-sf-desktop-inactive", !document.hasFocus());
  window.addEventListener("focus", mark);
  window.addEventListener("blur", mark);
  mark();

  // Dragging an empty part of a [data-sf-drag] area moves the window, and a double click zooms
  // it, as a title bar does.
  window.addEventListener(
    "mousedown",
    (event) => {
      if (event.button !== 0 || !(event.target instanceof Element)) return;
      if (event.target.closest(INTERACTIVE)) return;
      if (event.clientY >= TITLE_STRIP && !event.target.closest("[data-sf-drag]")) return;
      event.preventDefault();
      const current = getCurrentWindow();
      void (event.detail === 2 ? current.toggleMaximize() : current.startDragging());
    },
    true,
  );

  // The web view's own menu (Reload, Back) is a browser's. Keep the system menu where it
  // belongs: text fields and selected text.
  window.addEventListener("contextmenu", (event) => {
    if (!(event.target instanceof Element)) return;
    const selection = String(window.getSelection() ?? "");
    if (selection || event.target.closest("input,textarea,[contenteditable]")) return;
    event.preventDefault();
  });
}
