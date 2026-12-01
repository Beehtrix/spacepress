// The app's window as plain files: `spacepress export` of ../backend, into ./dist.
//
// The window is the SpacePress page ../backend/sp/app/(app)/desktop. Its client component calls
// the backend's functions, and an export keeps such calls only when a site that runs this very
// build stands behind it (`--site`). The published Space cannot be that site while Spacefast
// compiles with an older SpacePress, so this script starts the project on this computer, as
// `spacepress dev` does, and exports against that.
//
// The files then call that local address. The shell's script reroutes those calls to the Space
// the app is built for (src/shell.ts `installFetch`), so the address they were exported with
// never matters.
//
//   node scripts/screens.mjs            (or `npm run screens`)
//
// Settings, from the environment or .env.local: SP_BIN for the `spacepress` to run (default:
// this repository's release build), SPACE_NOTES_DEV_PORT for the local site (default 8897), and
// SPACE_NOTES_CLIENT_ID, which the local backend needs only if the app is built to sign in to it.
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, rmSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const desktop = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const backend = resolve(desktop, "../backend");
const out = resolve(desktop, "dist");

// .env.local, where the environment doesn't say.
const settings = { ...process.env };
const file = resolve(desktop, ".env.local");
if (existsSync(file)) {
  for (const line of readFileSync(file, "utf8").split("\n")) {
    const at = line.indexOf("=");
    if (at < 1 || line.trim().startsWith("#")) continue;
    const name = line.slice(0, at).trim();
    if (!settings[name]) settings[name] = line.slice(at + 1).trim().replace(/^["']|["']$/g, "");
  }
}
const spacepress = settings.SP_BIN ?? resolve(desktop, "../../../target/release/spacepress");
if (!existsSync(spacepress)) {
  console.error(`No spacepress at ${spacepress}. Build it (cargo build --release at the repository root), or set SP_BIN.`);
  process.exit(1);
}
const port = settings.SPACE_NOTES_DEV_PORT ?? "8897";
const site = `http://localhost:${port}`;
// Examples build as users build them: with locales turned off.
delete settings.SPACEPRESS_LOCALES;
// The home page leaves its download link out of an export: the file is not among the pages.
settings.SPACE_NOTES_EXPORT = "1";

const run = (args, env = settings) => execFileSync(spacepress, args, { cwd: backend, env, encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] });

// A site started earlier runs with the settings it was started with. Start it again with these.
try {
  run(["dev", "stop", "."]);
} catch {
  // It wasn't running.
}
console.log(`Starting ${backend} at ${site}…`);
run(["dev", ".", "--port", port, "--detach"]);

// The export reads the pages signed in as an editor: a password for this run, on the local site.
const password = run(["wp", "user", "application-password", "create", "admin", `screens ${Date.now()}`, "--porcelain"]).trim().split("\n").pop();

rmSync(out, { recursive: true, force: true });
process.stdout.write(run(["export", ".", "--site", site, "--out", out], { ...settings, SP_APP_PASSWORD: `admin:${password}` }));
console.log(`The window is ${resolve(out, "desktop.html")}. The local site keeps running; stop it with: spacepress dev stop ${backend}`);
