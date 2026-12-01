// The backend of a native macOS notes app. SpacePress compiles this project into WordPress plugins;
// the Tauri app in ../desktop/ signs in with a WordPress application password and reads and writes
// the notes through the typed client in sp/_generated/client/.
import { defineConfig } from "spacepress";

export default defineConfig({ name: "tauri-notes" });
