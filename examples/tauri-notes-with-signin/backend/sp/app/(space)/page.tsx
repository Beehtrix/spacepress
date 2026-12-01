// The Space's home page: what the app is, and the download. The published folder's
// public/downloads/ is copied to the site root, so the link below is a file the Space serves itself.
import icon from "./icon.svg";

const VERSION = "0.1.0";
const FILE = `/downloads/Space-Notes-${VERSION}-macos-arm64.zip`;
// The app and this Space are an example in the SpacePress repository.
const SOURCE = "https://github.com/spacefast/spacepress/tree/main/examples/tauri-notes-with-signin";

export default function Home() {
  // The Space serves the file itself (FILE is a path of its own). When the pages are exported for
  // the desktop app (../../../../desktop/scripts/screens.mjs) the file is not among them, and an
  // export refuses a link that leads nowhere. The app never opens this page, so that copy of it
  // goes without the link.
  const exporting = process.env.SPACE_NOTES_EXPORT === "1";
  return (
    <main>
      <header className="intro">
        <img className="app-icon" src={icon} alt="" width="96" height="96" />
        <h1>Space Notes</h1>
        <p className="lead">
          A notes app for the Mac. Your notes are kept on Spacefast, so they are on every Mac you sign in to, and only
          you can read them.
        </p>
        <p>
          {!exporting && (
            <a className="download" href={FILE} download>
              Download for Mac
            </a>
          )}
          <a className="source" href={SOURCE}>
            SpacePress source code
          </a>
        </p>
        <p className="fine">Version {VERSION} · Apple silicon · macOS 13.3 or later</p>
      </header>

      <section aria-labelledby="first-open">
        <h2 id="first-open">Opening it the first time</h2>
        <p>The app is not signed with an Apple Developer ID, so macOS asks for one extra step after a download.</p>
        <ol>
          <li>Open the downloaded zip, and move Space Notes to your Applications folder.</li>
          <li>
            Open Terminal and run this line once. It clears the mark macOS puts on a download, for this app only:
            <pre>
              <code>xattr -cr '/Applications/Space Notes.app'</code>
            </pre>
          </li>
          <li>Open Space Notes, and choose Sign In with Spacefast.</li>
        </ol>
      </section>

      <section aria-labelledby="how">
        <h2 id="how">How it works</h2>
        <ul>
          <li>You sign in with your Spacefast account, in your own browser. The app never sees your password.</li>
          <li>Your notes are stored in this Space's database, under your account. Nobody else's app can read them.</li>
          <li>The session is kept in your Mac's Keychain. Signing out ends it here and on the server.</li>
        </ul>
        <p className="fine">
          Built with <a href="https://spacepress.dev">SpacePress</a> and <a href="https://tauri.app">Tauri</a>.
        </p>
      </section>
    </main>
  );
}
