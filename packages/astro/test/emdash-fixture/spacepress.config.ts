import { defineConfig } from "spacepress";

export default defineConfig({ name: "emdash-fixture", admin: false, media: { sizes: { wide: { width: 80 }, square: { width: 40, height: 40, fit: "cover" } } } });
