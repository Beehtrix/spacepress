import { defineConfig } from "vite";

export default defineConfig({
  clearScreen: false,
  server: {
    // The address src-tauri/tauri.conf.json loads in `tauri dev`.
    port: 1421,
    strictPort: true,
    // The typed client is imported from ../backend/sp/_generated/client.
    fs: { allow: [".."] },
    watch: { ignored: ["**/src-tauri/**"] },
  },
  // WKWebView on macOS 13.3 and later (tauri.conf.json's minimumSystemVersion), which is
  // Safari 16.4's engine. The stylesheets need it: cascade layers, and color-mix() for the focus
  // ring and the tints. Lower the two together, or not at all.
  build: { target: "safari16.4" },
});
