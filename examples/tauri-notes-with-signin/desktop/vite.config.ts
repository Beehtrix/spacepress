import { defineConfig } from "vite";

// The shell's script for the window (src/main.ts), as one file with everything it imports in
// it: the shell runs it in the window before the page loads, where nothing can be imported.
export default defineConfig({
  clearScreen: false,
  build: {
    // WKWebView on macOS 13.3 and later (tauri.conf.json's minimumSystemVersion), which is
    // Safari 16.4's engine. The stylesheets need it: cascade layers, and color-mix() for the
    // focus ring and the tints. Lower the two together, or not at all.
    target: "safari16.4",
    outDir: "gen",
    emptyOutDir: true,
    lib: { entry: "src/main.ts", formats: ["iife"], name: "spaceNotesScript", fileName: () => "native.js" },
  },
});
