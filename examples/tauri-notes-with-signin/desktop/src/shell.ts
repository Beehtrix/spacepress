// The screens' side of the bridge to the native shell (../src-tauri/src). The shell keeps the
// session in the Keychain and sends every request to the Space, so the session never reaches
// this page. Opened in a browser instead (`npm run dev`), the screens show signed out: use it to
// work on the look, and the desktop app for everything else.
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";

/** The signed-in person, as src-tauri/src/space.rs describes them. */
export interface Account {
  /** The Space's address: `https://example.space.fast`. */
  space: string;
  name: string;
}

/** True in the Tauri window; false when a browser shows the screens. */
export const native = "__TAURI_INTERNALS__" in window;

/** Who is signed in on this Mac, or null. */
export function account(): Promise<Account | null> {
  return native ? invoke<Account | null>("account") : Promise.resolve(null);
}

/**
 * Sign in with Spacefast, in the person's own browser. Resolves once they signed in there;
 * rejects with a message when it could not start or did not finish, and with "superseded" when
 * a later call took over.
 */
export function signIn(): Promise<Account> {
  if (native) return invoke<Account>("sign_in");
  return Promise.reject("Signing in needs the desktop app: run `npm run tauri dev`.");
}

/** Sign out: the shell ends the session on the backend and forgets it. */
export async function signOut(): Promise<void> {
  if (native) await invoke("sign_out");
}

/** Tell the menu bar whether the sidebar shows, so View offers Hide Sidebar or Show Sidebar. */
export async function setSidebarShown(shown: boolean): Promise<void> {
  if (native) await invoke("sidebar_shown", { shown });
}

/** The count on the Dock icon; 0 clears it. */
export async function setBadge(count: number): Promise<void> {
  if (native) await getCurrentWindow().setBadgeCount(count > 0 ? count : undefined);
}

/** Listen for something the shell reports: a `menu` item, or the `sign-in-link` it opened. */
export function on<T>(event: string, listener: (payload: T) => void): () => void {
  if (!native) return () => {};
  const stop = listen<T>(event, (received) => listener(received.payload));
  return () => void stop.then((off) => off());
}

interface SpaceResponse {
  status: number;
  headers: Record<string, string>;
  body: string;
}
const EMPTY_BODY_STATUSES = [204, 205, 304];

/**
 * `fetch` for the typed client: a call to one of the backend's functions, sent by the shell with
 * the signed-in person's session added. The page itself makes no network request, so no cross-origin rule is
 * involved and the Content Security Policy can forbid them all.
 */
export const spaceFetch: typeof fetch = async (input, init = {}) => {
  const url = input instanceof Request ? input.url : String(input);
  const headers = Object.fromEntries(new Headers(init.headers ?? {}));
  if (init.body != null && typeof init.body !== "string") {
    throw new TypeError("The shell sends text bodies only.");
  }
  let answer: SpaceResponse;
  try {
    answer = await invoke<SpaceResponse>("space_fetch", {
      request: { url, method: init.method ?? "GET", headers, body: init.body ?? null },
    });
  } catch (error) {
    throw new TypeError(error === "offline" ? "The Space cannot be reached." : String(error));
  }
  return new Response(EMPTY_BODY_STATUSES.includes(answer.status) ? null : answer.body, {
    status: answer.status,
    headers: answer.headers,
  });
};

const INTERACTIVE =
  "a[href],button,input,select,textarea,label,summary,[contenteditable],[role=button],[data-sf-no-drag]";
// The strip under the window buttons always moves the window.
const TITLE_STRIP = 28;

/**
 * Make the page behave like a window. Call once, before the first render: native.css keys on
 * the attributes this sets on <html>.
 */
export function installWindowChrome(): void {
  const root = document.documentElement;
  if (!native) {
    // In a browser the screens keep native.css's neutral look. `?desktop=macos` previews the
    // macOS one there, without the window material.
    if (new URLSearchParams(location.search).get("desktop") === "macos") {
      root.dataset.sfDesktop = "macos";
      root.dataset.sfDesktopTitlebar = "overlay";
    }
    return;
  }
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
