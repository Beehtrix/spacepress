# Space Notes: a macOS app on a Spacefast Space

A native macOS notes app whose backend is a SpacePress app running as a
[Spacefast](https://spacefast.com) Space. People sign in with their Spacefast account, in their
own browser. The window, the menu bar, the Keychain and the network live in a small
[Tauri](https://tauri.app) shell; the screens are a React page; the notes live in the Space's
database, behind the functions in one TypeScript file.

It runs at <https://space-notes.space.fast>: the Space's home page offers the app as a download.

```
backend/                  the SpacePress project (the Space runs it)
  sp/schema.ts            two tables no client can touch: notes and sessions
  sp/server.ts            the functions the app calls: signIn, listNotes, saveNote, ...
  sp/app/callback/        the OAuth redirect page, served at /callback
  sp/app/page.tsx         the Space's home page: what the app is, and the download
released-api/             three of the backend's files, as the released SpacePress spells them
desktop/                  the macOS app
  .env.example            the settings a build needs (below)
  src/                    the screens (React), built on native.css
    saving.ts             a note's text on its way to the backend, in order
  src-tauri/
    build.rs              reads the settings into the build
    src/sign_in.rs        the OAuth flow, in the person's browser
    src/space.rs          the session in the Keychain, and requests that carry it
    src/menu.rs           the menu bar
```

The two folders are siblings on purpose: `spacepress dev` watches its whole project folder, so a
desktop app inside it would restart the site on every save.

Building it requires macOS, Node.js 22+, Rust and Xcode's command line tools. The app runs on
macOS 13.3 and later: its stylesheets use cascade layers and `color-mix()`, which the system web
view has from there on.

## Settings

The source names no Space and no OAuth app. A build of the app gets them from the environment, or
from `desktop/.env.local` (copy [`desktop/.env.example`](desktop/.env.example); git ignores the
copy). [`build.rs`](desktop/src-tauri/build.rs) compiles them in, so a built app needs no
environment, and stops the build with a message when one is missing.

| Name                       | What it is                                                                                           | This example's own                     |
| -------------------------- | ---------------------------------------------------------------------------------------------------- | -------------------------------------- |
| `SPACE_NOTES_URL`          | The Space's address, with no trailing slash.                                                         | `https://space-notes.space.fast`       |
| `SPACE_NOTES_CLIENT_ID`    | The client ID of the team's OAuth app.                                                               | `cb9a573c-69eb-45e6-861f-725dcefcd435` |
| `SPACE_NOTES_REDIRECT_URL` | Optional. The redirect URL registered on the OAuth app, when it is not `<SPACE_NOTES_URL>/callback`. | not set                                |

The backend takes one, as a variable of the Space (`sf env set`, or the Space's settings):

| Name                    | What it is                                                                                    | This example's own                     |
| ----------------------- | --------------------------------------------------------------------------------------------- | -------------------------------------- |
| `SPACE_NOTES_CLIENT_ID` | The same client ID. The backend trades sign-in codes under it, so only this OAuth app's codes work. | `cb9a573c-69eb-45e6-861f-725dcefcd435` |

None of them is a secret, and the example has none: the app is a public OAuth client, so there is
no client secret. The values in the last column build the app against the Space above. To sign in
to it you need a Spacefast account; for your own team, follow the next section.

Two addresses are fixed in the source because they are Spacefast's and the same for everyone: the
OpenID Connect issuer in `sign_in.rs`, and the token and userinfo endpoints in `server.ts`.

## Set it up for your own team

### 1. The Space

`backend/` is written for this repository's `main`. Spacefast compiles a Space with the released
SpacePress (0.3.1 today), which spells three of its files differently: `sp/schema.ts`,
`sp/server.ts` and the callback route. Published as it is, `backend/` does not compile there.
Until that release catches up, [`released-api/`](released-api) holds those three files for the
released API. Publish a copy of the backend with them laid over it, from a folder outside this
repository:

```sh
rsync -a --exclude _generated --exclude dist --exclude .sp backend/ ~/space-notes-space/
rsync -a released-api/sp/ ~/space-notes-space/sp/
cd ~/space-notes-space
npx spacepress@0.3.1 check .
sf publish
```

The Space's address is `SPACE_NOTES_URL`. The two versions do the same thing, and a change to one
of the three files in `backend/` belongs in `released-api/` as well.

Once the OAuth app below exists, give the Space its client ID:

```sh
sf env set SPACE_NOTES_CLIENT_ID <client id>
```

Then set who can reach it. A new Space is private, and neither the app nor a browser in the middle
of signing in has a session on it.

| Setting                  | Value               | Why                                                                              |
| ------------------------ | ------------------- | -------------------------------------------------------------------------------- |
| Sharing → public rule    | `/wp-json`, viewer  | The app calls the backend's functions there. Each one checks the session itself. |
| Sharing → public rule    | `/callback`, viewer | The browser lands there from Spacefast, signed out of the Space.                 |
| Sharing → general access | Public, viewer      | Only for the home page and the download. Leave it off to keep those private.     |
| Sharing → search engines | Blocked             | The home page is an example, not a product page.                                 |
| Title and address        | Yours               | Changing the address later changes `SPACE_NOTES_URL` and the redirect URL below. |

From a terminal, the two rules are:

```sh
sf share grant --to public --role viewer --path '/wp-json/**' --path '/callback' --target live
```

The data stays behind the session check in every function, whatever the sharing is: the tables
are closed (`access: "system"`), so no client reaches a row around the functions.

### 2. The Sign in with Spacefast app

my.spacefast.com → your team → OAuth apps → New Sign-In App.

| Field               | Value                           | Why                                                                                          |
| ------------------- | ------------------------------- | -------------------------------------------------------------------------------------------- |
| Name                | Yours                           | People see it on Spacefast's consent page.                                                   |
| Redirect URL        | `https://<your-space>/callback` | To the letter, and HTTPS: the authorization page refuses `http://`, loopback included.       |
| Server-side app     | Off                             | A desktop app can keep no secret. Off makes it a public client that proves itself with PKCE. |
| Run team connectors | Off                             | The app only needs to know who signed in.                                                    |

The app asks for the scopes `openid profile`: the account id (`sub`) and a name, and no access to
anything else. Its client ID is `SPACE_NOTES_CLIENT_ID`.

The redirect goes through the Space because of that HTTPS rule. The page at `/callback`
([`route.ts`](backend/sp/app/callback/route.ts)) hands the browser on to
`http://127.0.0.1:47811/callback`, where the app is listening. The port is fixed in three places:
`sign_in.rs`, the callback route in `backend/`, and its copy in `released-api/`, which is the one
that gets published. Change all three or none.

### 3. The app

```sh
cd desktop
cp .env.example .env.local   # then fill in the two values
npm install
npm run tauri dev
```

## How the sign-in works

The app is a **Sign in with Spacefast app** of your team (an OAuth app). A desktop app can keep no
secret, so it is a public client and proves itself with PKCE.

1. **The browser.** [`sign_in.rs`](desktop/src-tauri/src/sign_in.rs) opens Spacefast's
   authorization page with a PKCE challenge and a `state`, and listens on a port on this Mac
   (`http://127.0.0.1:47811/callback`). The app never shows a sign-in form: the person's browser
   has their account, their password manager and their passkeys.
2. **The code.** Spacefast sends the browser to the OAuth app's redirect URL with a code. That
   URL is the Space's `/callback`. The page hands the browser on to the port, and only to that
   fixed address. The app checks the `state` and who answered. The code crosses the page, and is
   worth nothing there without the PKCE verifier, which never left the app.
3. **The session.** The app hands the code and the verifier to the backend's `signIn`
   ([`server.ts`](backend/sp/server.ts)). The backend trades them for tokens itself, under its
   own client ID, and asks Spacefast's userinfo endpoint who signed in. Spacefast honors a code
   only for the OAuth app it was issued to, so a code or a token from any other Sign in with
   Spacefast app starts no session here. The backend answers with a session token of its own. It
   stores only the token's SHA-256, next to the person's Spacefast account id (`sub`).
4. **After that**, the Spacefast tokens are dropped; the app never held them. The session token
   lives in the macOS Keychain, in an item named by the Space's address, so a build for another
   Space never reads it. [`space.rs`](desktop/src-tauri/src/space.rs) adds it to the body of
   every call, so it never reaches the web view or an address.

Every function in `server.ts` starts by finding the session, and reads or changes only that
person's notes.

## How the app fits together

**The app talks to the backend through the generated client.** `spacepress build` writes a
dependency-free, typed `fetch` client to `backend/sp/_generated/client/`.
[`client.ts`](desktop/src/client.ts) imports it by path and hands it one thing: the shell's
`fetch`. The screens call `api.listNotes()`, `api.saveNote()` and the rest with the backend's own
types.

**The page makes no network request of its own.** The client builds each request;
[`space.rs`](desktop/src-tauri/src/space.rs) adds the session and sends it, only to the Space. So
there is no CORS to set up, and the Content Security Policy allows no connection but the bridge
to the shell.

**It looks like a Mac app because of two stylesheets.** [`native.css`](desktop/src/native.css)
carries AppKit's metrics, the system colors and the person's accent color as `--sf-*` tokens and
`sf-` classes. [`glass.css`](desktop/src/glass.css) adds Liquid Glass where Apple's guidelines
put it, on the layer of navigation and controls and never on the content: the sidebar is a
floating glass panel, the toolbar's controls are glass capsules over the note, deleting asks in a
glass alert, and the note itself sits on the plain content background. The sidebar's glass is the
real thing: `tauri.conf.json` asks for the `liquidGlassRegular` window material (the older one
before macOS 26), and the page leaves only the sidebar see-through.

**The rest of the Mac is in the shell.** [`shell.ts`](desktop/src/shell.ts) marks `<html>` so the
stylesheets know where they are, dims the selection when the window is in the background, and
makes empty toolbar space drag the window. [`menu.rs`](desktop/src-tauri/src/menu.rs) builds the
menu bar, with **New Note** (⌘N), **Find** (⌘F) and **Hide Sidebar** (⌃⌘S): the sidebar
collapses, as a Mac sidebar does. The Dock icon counts the pinned notes.

**A note is Markdown, styled where it stands.** [`Editor.tsx`](desktop/src/Editor.tsx) draws
`# Hello` as a heading with its `#` still there, dimmed. What is typed is what is stored.

**Saves arrive in order.** [`saving.ts`](desktop/src/saving.ts) sends one save at a time, the
newest text last, and keeps what a save could not deliver: offline, the text stays in the note
and is tried again every few seconds. It is kept in memory only, so quitting the app before a
save got through loses that text. `npm test` in `desktop/` runs its tests.

`npm run dev` serves the screens in a browser at <http://localhost:1421>, signed out, with
native.css's neutral look; `?desktop=macos` previews the macOS one.

## Ship a download

The Space's home page offers the app as a download, served by the Space itself: a file in the
published folder's `public/downloads/`. Build it on an Apple silicon Mac: the page offers the
download for Apple silicon and the file is named for it, and `tauri build` builds for the Mac it
runs on.

```sh
cd desktop && npm run tauri build
mkdir -p ~/space-notes-space/public/downloads
ditto -c -k --keepParent "src-tauri/target/release/bundle/macos/Space Notes.app" \
  ~/space-notes-space/public/downloads/Space-Notes-0.1.0-macos-arm64.zip
```

The file name carries the version, and so does `VERSION` in
[`page.tsx`](backend/sp/app/page.tsx): keep them in step. The published folder is a copy, so after
changing the page, lay the backend over it again (the two `rsync` lines of step 1) and then
publish the folder. The build is not signed, so the page tells people the one Terminal line macOS
needs the first time.

## Work on the backend

Build the compiler first (`cargo build --release` at the repository root). Then run the backend
locally and build the app against it. The sign-in is still the real one, so the redirect URL
stays the published Space's:

```sh
SPACE_NOTES_CLIENT_ID=<client id> ../../target/release/spacepress dev backend --port 8897
cd desktop && SPACE_NOTES_URL=http://localhost:8897 \
  SPACE_NOTES_REDIRECT_URL=https://<your-space>/callback npm run tauri dev
```

## Good to know

- **The list is asked for, not pushed.** The backend's functions are plain calls, so the app asks
  again every few seconds and when its window comes forward. A client that reads a table directly
  gets SpacePress's live reads instead; here the tables are closed to clients.
- **The Keychain asks again after a rebuild.** A development build is unsigned, so macOS treats
  each new binary as another app. Choose Always Allow, or sign in again.
- **Every function is called with POST**, the two that only read included (`whoAmI` and
  `listNotes` are `mutation`s). A `query` is called with GET and its input in the address, and
  the input here carries the session.
- **A session lasts 30 days** (`SESSION_DAYS` in `server.ts`). Signing out deletes it on the
  backend as well as in the Keychain.
- **People are keyed by `sub`**, their Spacefast account id, never by email: an email can change.
- **The backend is still named `tauri-notes`** (`spacepress.config.ts`), from before the app was
  called Space Notes. The name is in the address of every function (`ABILITIES` in `space.rs`),
  so the two change together or not at all.

## What the look was built from

- **Apple's Human Interface Guidelines** decide where the glass goes: on the layer of navigation
  and controls (the sidebar, the toolbar's capsules, the delete alert), never on the content.
- **[`native.css`](desktop/src/native.css)** is the stylesheet Spacefast's desktop apps start
  from, with its macOS tier.
- **Three community agent skills for Liquid Glass** were read as references for
  [`glass.css`](desktop/src/glass.css): the blur and saturation values of a glass control, the
  light on its rim, and the fallbacks for Reduce Transparency, Increase Contrast and Reduce
  Motion.
  - [Liquid Glass for the Web](https://github.com/Zettersten/skills/blob/main/skills/liquid-glass/SKILL.md) (Zettersten)
  - [apple-liquid-glass](https://github.com/xenitV1/liquid-glass-skill) (xenitV1), which also covers Tauri windows
  - [liquid-glass](https://tessl.io/registry/skills/github/fengshao1227/ccg-workflow/liquid-glass) (ccg-workflow)

  They style glass in CSS. Here the sidebar shows the system's own material instead
  (`liquidGlassRegular` in `tauri.conf.json`), so only the toolbar's capsules and the alert are
  drawn by the page.
- **The icon** is a black glyph on Spacefast's green, as its
  [brand guide](https://design.space.fast) sets app icons. The glyph was generated with Codex's
  image tool and traced to a path ([`app-icon.svg`](desktop/app-icon.svg)). The home page uses
  the same guide's greys.
