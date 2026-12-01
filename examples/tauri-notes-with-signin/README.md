# Space Notes: a macOS app written in SpacePress

A native macOS notes app that is one SpacePress project from the database to the window. The
tables, the functions that read and write them, and the screens that call those functions are
all TypeScript in `backend/sp/`. `spacepress export` writes the screens as plain files, and a
small [Tauri](https://tauri.app) shell bundles them into the app. The backend runs as a
[Spacefast](https://spacefast.com) Space, and people sign in with their Spacefast account, in
their own browser.

It runs at <https://space-notes.space.fast>: the Space's home page offers the app as a download.

```
backend/                       the SpacePress project
  sp/schema.ts                 two tables no client can touch: notes and sessions
  sp/server.ts                 the functions the screens call: signIn, listNotes, saveNote, ...
  sp/components/Notes.tsx      the app's window, a client component
  sp/app/(app)/desktop/        the page that holds it, and its stylesheets
  sp/app/(space)/              what the Space shows in a browser: home page and sign-in callback
released-api/                  three backend files, as the released SpacePress spells them
desktop/                       the macOS app
  scripts/screens.mjs          exports the window's files from backend/ into dist/
  src/                         the shell's script for the window: bridge, editor, save order
  src-tauri/                   the shell (Rust): sign-in, Keychain, calls to the Space, menu bar
  .env.example                 the settings a build needs (below)
```

`backend/` and `desktop/` are siblings on purpose: `spacepress dev` watches its whole project
folder, so a desktop app inside it would restart the site on every save.

Building it requires macOS, Node.js 22+, Rust and Xcode's command line tools, and this
repository's compiler (`cargo build --release` at the repository root). The app runs on macOS
13.3 and later: its stylesheets use cascade layers and `color-mix()`, which the system web view
has from there on.

## Run it

```sh
cd desktop
cp .env.example .env.local   # then fill in the two values; "Settings" below has this example's own
npm install
npm run tauri dev
```

`npm run tauri dev` first builds the window (`npm run build`): the shell's script, then the
export of `backend/`. The export needs a site that runs this very build, so
[`screens.mjs`](desktop/scripts/screens.mjs) starts `backend/` on this computer the way
`spacepress dev` does, at `http://localhost:8897`, and leaves it running. After a change to the
screens, `npm run screens` exports them again in about a second.

## How it fits together

### How the window is built

The screens start as TypeScript in `backend/` and end up as plain files inside the app. Two
builds meet in it: SpacePress compiles and exports the page, and Vite bundles the shell's script.
`npm run tauri build` runs all of it.

```mermaid
flowchart TD
  subgraph project["backend/ : one SpacePress project"]
    server["sp/schema.ts, sp/server.ts<br/>tables and functions"]
    api["sp/_generated/api<br/>typed references to the functions"]
    notes["sp/components/Notes.tsx<br/>'use client': the window"]
    page["sp/app/(app)/desktop/<br/>page.tsx and stylesheets"]
  end
  subgraph script["desktop/src/ : the shell's script"]
    src["shell.ts, editor.ts, saving.ts"]
  end
  server -- "spacepress build" --> api
  api -- "imported as api" --> notes
  notes --> page
  page -- "spacepress dev, started by screens.mjs" --> site["local site<br/>localhost:8897"]
  site -- "spacepress export --site" --> dist
  subgraph dist["desktop/dist/ : the window as plain files"]
    html["desktop.html<br/>the page, rendered"]
    store["notes.HASH.js<br/>Notes.tsx, compiled"]
    client["spacepress-client.js<br/>calls the functions"]
    runtime["Interactivity API runtime"]
  end
  src -- "npm run native (Vite)" --> native["desktop/gen/native.js<br/>one file"]
  dist -- "bundled as the app's pages" --> app
  native -- "compiled into the shell" --> app
  rust["desktop/src-tauri/<br/>the shell (Rust)"] -- "tauri build" --> app(["Space Notes.app"])
```

### How the window runs

Nothing in the window talks to the network. The component calls the backend the way any
SpacePress client component does, and the shell's script hands each call to the shell, which adds
the session and sends it to the Space.

```mermaid
sequenceDiagram
  participant P as Notes component<br/>(compiled Notes.tsx)
  participant S as Shell's script<br/>(window.spaceNotes)
  participant R as Shell<br/>(Rust)
  participant B as Space<br/>(sp/server.ts)

  Note over P,R: The shell opens desktop.html and runs its script before the page loads
  P->>S: account()
  S->>R: account
  R-->>P: who is signed in, from the Keychain

  Note over P,B: Reading the list
  P->>P: useMutation(api.listNotes).mutate()
  P->>S: fetch to list-notes, at the exported address
  Note over S: installFetch takes the call
  S->>R: call, by the function's name
  R->>B: POST list-notes, with the session added
  B-->>R: the person's notes
  R-->>P: the answer, as a Response
  P->>P: setRows: the sidebar redraws

  Note over P,B: Typing in a note
  P->>S: open(id, text): the editor shows the note
  S->>S: the person types, saving.ts orders the saves
  S->>P: save(id, text)
  P->>S: fetch to save-note, through api.saveNote
  S->>R: call
  R->>B: POST save-note, with the session added
  B-->>P: the saved note
```

### The parts

**The screens are a SpacePress client component.**
[`Notes.tsx`](backend/sp/components/Notes.tsx) is the whole window: the signed-out screen, the
sidebar, the toolbar, the delete alert. It starts with `"use client"`, keeps its state with
`useState`, and calls the backend through `useMutation(api.listNotes)`, `api.saveNote` and the
rest, typed references the build writes to `sp/_generated/api`. The compiler turns it into
server-rendered HTML and a small script on WordPress's Interactivity API. No React ships.

**`spacepress export` makes it files.** The project says `output: "static"`, so
`spacepress export` writes each page as plain HTML with its scripts and styles.
`desktop/dist/desktop.html` is the window, and `tauri.conf.json` opens it. The other pages (the
Space's home page, the callback) are exported too and go unused.

**What a client component cannot do comes from the shell.** A client component runs without a
bundler, so it cannot import an npm library or the Tauri API. The shell's script
([`desktop/src/`](desktop/src/main.ts), built into one file by `npm run native`) runs in the
window before the page loads and gives it `window.spaceNotes`:

- who is signed in, signing in and out, the menu bar's items and the Dock badge
  ([`shell.ts`](desktop/src/shell.ts));
- the editor, which is CodeMirror ([`editor.ts`](desktop/src/editor.ts)): `# Hello` is drawn as a
  heading with its `#` still there, dimmed, and what is typed is what is stored;
- the order of saves ([`saving.ts`](desktop/src/saving.ts)): one at a time, the newest text last,
  and what a save could not deliver is kept and tried again every few seconds. It is kept in
  memory only, so quitting the app before a save got through loses that text. `npm test` in
  `desktop/` runs its tests.

`Notes.tsx` declares what it expects of that object as an interface, and shows a line saying so
when the page is opened in a browser instead.

**The page makes no network request of its own.** The component's calls are `fetch` calls to the
site it was exported from. `shell.ts` hands them to the shell by the function's name, and
[`space.rs`](desktop/src-tauri/src/space.rs) sends them to the Space with the signed-in person's
session added. So the session never reaches the page, there is no cross-origin rule to set up,
and the Content Security Policy allows no connection but the bridge to the shell.

**It looks like a Mac app because of its stylesheets**, next to the page in
[`sp/app/(app)/desktop/`](<backend/sp/app/(app)/desktop>). `native.css` carries AppKit's metrics,
the system colors and the person's accent color as `--sf-*` tokens and `sf-` classes. `glass.css`
adds Liquid Glass where Apple's guidelines put it, on the layer of navigation and controls and
never on the content: the sidebar is a floating glass panel, the toolbar's controls are glass
capsules over the note, deleting asks in a glass alert, and the note itself sits on the plain
content background. The sidebar's glass is the real thing: `tauri.conf.json` asks for the
`liquidGlassRegular` window material (the older one before macOS 26), and the page leaves only
the sidebar see-through. `wordpress.css` takes back what the WordPress theme sets on every page.

**The rest of the Mac is in the shell.** [`menu.rs`](desktop/src-tauri/src/menu.rs) builds the
menu bar, with **New Note** (⌘N), **Find** (⌘F) and **Hide Sidebar** (⌃⌘S): the sidebar
collapses, as a Mac sidebar does. `shell.ts` marks `<html>` so the stylesheets know where they
are, dims the selection when the window is in the background, and makes empty toolbar space drag
the window.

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

| Name                    | What it is                                                                                      | This example's own                     |
| ----------------------- | ----------------------------------------------------------------------------------------------- | -------------------------------------- |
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
`sp/server.ts` and the callback, which is a route there and a page here. Published as it is,
`backend/` does not compile there. Until that release catches up,
[`released-api/`](released-api) holds those three files for the released API.

The Space needs the backend, its home page and the callback. It does not need the app's window,
which the app carries itself. So publish a copy without the window and with the three files laid
over it, from a folder outside this repository. From this example's folder:

```sh
rsync -a --delete --exclude public --exclude .spacefast \
  --exclude _generated --exclude dist --exclude .sp \
  --exclude '(app)' --exclude components --exclude 'callback/page.tsx' \
  backend/ ~/space-notes-space/
rsync -a released-api/sp/ ~/space-notes-space/sp/
sed -i '' 's/, output: "static"//' ~/space-notes-space/spacepress.config.ts
cd ~/space-notes-space
npx spacepress@0.3.1 check .
sf publish
```

The `sed` line takes `output: "static"` out of the copy: it is there for the export, and the
Space serves its pages itself. The Space's address is `SPACE_NOTES_URL`. The two versions of the
three files do the same thing, and a change to one in `backend/` belongs in `released-api/` as
well.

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

The redirect goes through the Space because of that HTTPS rule. The page at `/callback` hands the
browser on to `http://127.0.0.1:47811/callback`, where the app is listening. The port is fixed in
three places: `sign_in.rs`, the callback's component in `backend/`
([`Forward.tsx`](backend/sp/components/Forward.tsx)), and the callback route in `released-api/`,
which is the one that gets published. Change all three or none.

### 3. The app

Put the Space's address and the client ID in `desktop/.env.local`, and run it as above.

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
   Space never reads it. `space.rs` adds it to the body of every call, so it never reaches the
   page or an address.

Every function in `server.ts` starts by finding the session, and reads or changes only that
person's notes.

## Ship a download

The Space's home page offers the app as a download, served by the Space itself: a file in the
published folder's `public/downloads/`. Build it on an Apple silicon Mac: the page offers the
download for Apple silicon and the file is named for it, and `tauri build` builds for the Mac it
runs on. From this example's folder:

```sh
(cd desktop && npm run tauri build)
mkdir -p ~/space-notes-space/public/downloads
ditto -c -k --keepParent "desktop/src-tauri/target/release/bundle/macos/Space Notes.app" \
  ~/space-notes-space/public/downloads/Space-Notes-0.1.0-macos-arm64.zip
```

The file name carries the version, and so does `VERSION` in the home page
([`page.tsx`](<backend/sp/app/(space)/page.tsx>)): keep them in step. The published folder is a
copy, so after changing the page, lay the backend over it again (the `rsync` and `sed` lines of
step 1, run from this example's folder) and then publish the folder. Those lines leave
`public/` in the copy alone. The build is not signed, so the page tells people the one Terminal
line macOS needs the first time.

## Work on the backend

The local site `screens.mjs` starts is the backend too. Build the app against it instead of the
Space. The sign-in is still the real one, so the local backend needs the client ID, and the
redirect URL stays the published Space's:

```sh
cd desktop
SPACE_NOTES_URL=http://localhost:8897 SPACE_NOTES_CLIENT_ID=<client id> \
  SPACE_NOTES_REDIRECT_URL=https://<your-space>/callback npm run tauri dev
```

A debug build prints each call it sends, who the window starts as, and what goes wrong in the
page, the way a development server does.

## Good to know

- **The list is asked for, not pushed.** The backend's functions are plain calls, so the window
  asks again every few seconds and when it comes forward. A client that reads a table directly
  gets SpacePress's live reads instead; here the tables are closed to clients.
- **Every function is called with POST**, the two that only read included (`whoAmI` and
  `listNotes` are `mutation`s). A `query` is called with GET and its input in the address, and
  the input here carries the session.
- **The Keychain asks again after a rebuild.** A development build is unsigned, so macOS treats
  each new binary as another app. Choose Always Allow, or sign in again.
- **A session lasts 30 days** (`SESSION_DAYS` in `server.ts`). Signing out deletes it on the
  backend as well as in the Keychain.
- **People are keyed by `sub`**, their Spacefast account id, never by email: an email can change.
- **The export is made against the local site, and the app calls the Space.** The exported
  files carry the local address; `shell.ts` reroutes their calls by function name, so that
  address is never used.
- **The window's page allows inline styles.** The editor adds its own `<style>` elements, so
  `tauri.conf.json` keeps `'unsafe-inline'` for styles and tells Tauri not to replace it.
- **The backend is still named `tauri-notes`** (`spacepress.config.ts`), from before the app was
  called Space Notes. The name is in the address of every function (`ABILITIES` in `space.rs`,
  `FUNCTION` in `shell.ts`), so they change together or not at all.

## What the look was built from

- **Apple's Human Interface Guidelines** decide where the glass goes: on the layer of navigation
  and controls (the sidebar, the toolbar's capsules, the delete alert), never on the content.
- **`native.css`** is the stylesheet Spacefast's desktop apps start from, with its macOS tier.
- **Three community agent skills for Liquid Glass** were read as references for `glass.css`: the
  blur and saturation values of a glass control, the light on its rim, and the fallbacks for
  Reduce Transparency, Increase Contrast and Reduce Motion.
  - [Liquid Glass for the Web](https://github.com/Zettersten/skills/blob/main/skills/liquid-glass/SKILL.md) (Zettersten)
  - [apple-liquid-glass](https://github.com/xenitV1/liquid-glass-skill) (xenitV1), which also covers Tauri windows
  - [liquid-glass](https://tessl.io/registry/skills/github/fengshao1227/ccg-workflow/liquid-glass) (ccg-workflow)

  They style glass in CSS. Here the sidebar shows the system's own material instead
  (`liquidGlassRegular` in `tauri.conf.json`), so only the toolbar's capsules and the alert are
  drawn by the page.
- **The icon** is a black glyph on Spacefast's green, as its
  [brand guide](https://design.space.fast) sets app icons. The glyph was generated with Codex's
  image tool and traced to a path ([`icon.svg`](<backend/sp/app/(space)/icon.svg>)). The home
  page uses the same guide's greys.
