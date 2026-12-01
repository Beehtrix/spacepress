// Space Notes, a native macOS notes app, as one SpacePress project.
//
// - sp/schema.ts and sp/server.ts are its backend, published as a Spacefast Space. People sign
//   in with their Spacefast account through a team OAuth app.
// - sp/app/(app)/ is the app's window: a page and a client component, which read and write the
//   notes through the functions in sp/server.ts.
// - sp/app/(space)/ is what the Space shows in a browser: its home page and the sign-in callback.
//
// `output: "static"` lets `spacepress export` write the pages as plain files. The desktop app in
// ../desktop/ bundles them: its window is the exported sp/app/(app)/desktop page.
import { defineConfig } from "spacepress";

export default defineConfig({ name: "tauri-notes", output: "static" });
