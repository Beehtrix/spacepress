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
  // WKWebView on macOS 11 and later.
  build: { target: "safari14" },
});
