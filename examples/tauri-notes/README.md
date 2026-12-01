# Tauri Notes

A native macOS notes app whose backend is a SpacePress app. The window, the menu bar, the Keychain
and the network live in a small [Tauri](https://tauri.app) shell; the screens are a React page; the
data lives in WordPress, behind the access rules in one TypeScript file.

```
backend/                  the SpacePress project (spacepress dev serves it)
  sp/schema.ts            the notes table, its access rules and hooks
  sp/_generated/client/   the typed client the build writes; the desktop app imports it
desktop/                  the macOS app
  src/                    the screens (React), built on native.css
  src-tauri/              the shell (Rust): sign-in, Keychain, requests, menu bar
```

The two are siblings on purpose: `spacepress dev` watches its whole project folder, so a desktop
app inside it would restart the site on every save.

## Run it

Requires macOS, Node.js 22+, Rust and Xcode's command line tools. Build the compiler first
(`cargo build --release` at the repository root).

```sh
# 1. The backend: WordPress on http://localhost:8896, rebuilt on save.
../../target/release/spacepress dev backend --port 8896

# 2. The app, in another terminal.
cd desktop
npm install
npm run tauri dev
```

In the app, leave the site as `localhost:8896` and click **Sign In**. Your browser opens
WordPress's own approval screen. Log in with the development account `spacepress dev` printed, tick
**Allow writes**, and approve. The app comes back to the front signed in.

Then open SpacePress Admin (the arrow at the foot of the sidebar) and edit a note there: the app
shows the change within a few seconds, with no reload.

`npm run tauri build` writes `Tauri Notes.app` to `desktop/src-tauri/target/release/bundle/macos/`.

## How it fits together

**The backend is one table.** [`backend/sp/schema.ts`](backend/sp/schema.ts) declares `notes` with
an access rule that returns a filter, so each person reads and changes only their own rows. Two
hooks set what a client may not: the owner, and the note's title, taken from its first line. Soft
deletes and revisions come with the table.

**The app talks to it through the generated client.** `spacepress build` writes a dependency-free,
typed `fetch` client to `backend/sp/_generated/client/`. [`desktop/src/client.ts`](desktop/src/client.ts)
imports it by path and hands it one thing: the shell's `fetch`. `useQuery(client.notes.list(...))`
keeps the list current, and `useMutation` pins and deletes optimistically.

**The credential never reaches the web view.** The client builds each request;
[`site.rs`](desktop/src-tauri/src/site.rs) adds the application password and sends it, only to the
signed-in site. So the page makes no network request of its own: no CORS, and a Content Security
Policy that allows none.

**Sign-in happens in the person's browser.** [`sign_in.rs`](desktop/src-tauri/src/sign_in.rs) opens
WordPress's Authorize Application screen and waits on a `127.0.0.1` port for the answer, the same
flow `spacepress login` uses. The app never sees the person's password. SpacePress scopes the new
application password: it is read-only until the person ticks **Allow writes**, which this app
checks for before it keeps the credential. The session is one item in the macOS Keychain
([`session.rs`](desktop/src-tauri/src/session.rs)).

**It looks like a Mac app because of two stylesheets.**
[`native.css`](desktop/src/native.css) is the stylesheet Spacefast's desktop apps start from, with
its macOS tier: AppKit's metrics, the system colors and the person's accent color as `--sf-*`
tokens and `sf-` classes. [`glass.css`](desktop/src/glass.css) adds Liquid Glass where Apple's
guidelines put it, on the layer of navigation and controls and never on the content: the sidebar
is a floating glass panel, the toolbar's controls are glass capsules over the note, and the note
itself sits on the plain content background. The sidebar's glass is the real thing:
`tauri.conf.json` asks for the `liquidGlassRegular` window material (the older one before
macOS 26), and the page leaves only the sidebar see-through.

[`shell.ts`](desktop/src/shell.ts) marks `<html>` so the stylesheets know where they are, dims the
selection when the window is in the background, and makes empty toolbar space drag the window.
[`menu.rs`](desktop/src-tauri/src/menu.rs) builds the menu bar, with **New Note** (⌘N),
**Find** (⌘F) and **Hide Sidebar** (⌃⌘S): the sidebar collapses, as a Mac sidebar does. The Dock
icon counts the pinned notes.

## Working on the screens in a browser

`npm run dev` serves the screens at <http://localhost:1420> with native.css's neutral look, and
`?desktop=macos` previews the macOS one. A browser has no shell, so the preview signs in from
`desktop/.env.local` (ignored by git), through Vite's proxy to the backend:

```sh
VITE_SP_AUTH=admin:<an application password>
```

Create one with `../../../target/release/spacepress wp user application-password create admin preview --porcelain`
from `backend/`. The desktop app never reads this file.

## Good to know

- **Signing out** forgets the credential on this Mac. It stays listed under Users → Profile →
  Application Passwords until you revoke it there: SpacePress lets no scoped credential change
  application passwords, its own included.
- **The Keychain asks again after a rebuild.** A development build is unsigned, so macOS treats each
  new binary as another app. Choose Always Allow, or sign in again.
- **A site that isn't local needs HTTPS.** WordPress offers application passwords only over HTTPS
  or on a local site.

## What the look was built from

Apple's Human Interface Guidelines decide where the glass goes. Three community agent skills for
Liquid Glass were read as references for `glass.css` (the blur and saturation of a glass control,
the light on its rim, and the fallbacks for Reduce Transparency, Increase Contrast and Reduce
Motion):

- [Liquid Glass for the Web](https://github.com/Zettersten/skills/blob/main/skills/liquid-glass/SKILL.md) (Zettersten)
- [apple-liquid-glass](https://github.com/xenitV1/liquid-glass-skill) (xenitV1), which also covers Tauri windows
- [liquid-glass](https://tessl.io/registry/skills/github/fengshao1227/ccg-workflow/liquid-glass) (ccg-workflow)

They style glass in CSS. Here the sidebar shows the system's own material instead, so only the
toolbar's capsules and the delete alert are drawn by the page.
