import { defineConfig } from "vite";

// The site `spacepress dev` serves. Only the browser preview uses this proxy: in the Tauri window
// every request to the site goes through the shell (src-tauri/src/site.rs).
const backend = process.env.SP_DEV_URL ?? "http://localhost:8896";

export default defineConfig({
  clearScreen: false,
  server: {
    // The address src-tauri/tauri.conf.json loads in `tauri dev`.
    port: 1420,
    strictPort: true,
    // The typed client is imported from ../backend/sp/_generated/client.
    fs: { allow: [".."] },
    proxy: { "/wp-json": { target: backend, changeOrigin: true } },
    watch: { ignored: ["**/src-tauri/**"] },
  },
  // WKWebView on macOS 11 and later.
  build: { target: "safari14" },
});
