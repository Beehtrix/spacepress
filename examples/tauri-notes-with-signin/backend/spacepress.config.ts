// The backend of a native macOS notes app, published as a Spacefast Space. People sign in with
// their Spacefast account through a team OAuth app; the Tauri app in ../desktop/ then reads and
// writes their notes through the actions in sp/server.ts.
import { defineConfig } from "spacepress";

export default defineConfig({ name: "tauri-notes" });
