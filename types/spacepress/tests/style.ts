// `defineConfig({ meta, style })` and `"spacepress/styles"`: what the build reads into the site's look.
import { defineConfig } from "spacepress";
import type { PublicMeta, StyleConfig } from "spacepress";
import { defineStyle, docs, editorial, emerald, studio } from "spacepress/styles";

const brand = defineStyle({
  ...studio,
  colors: { ...studio.colors, light: { ...studio.colors?.light, primary: "#0f766e" } },
  fonts: { sans: "Inter, sans-serif", heading: "Fraunces, serif", mono: "JetBrains Mono, monospace" },
  layout: { contentWidth: "44rem", wideWidth: "72rem" },
  tokens: { sidebar: "#fafafa" },
});
defineConfig({ style: brand, meta: { title: "Docs", description: "How it works", logo: "./logo.svg" } });
defineConfig({ style: { ...editorial, appearance: "dark" } });
defineConfig({ style: { ...docs, ...emerald, radius: "6px" } });
defineConfig({ style: {} });
defineConfig({ meta: { favicon: "https://cdn.example.com/icon.svg", ogImage: "./public/og.png" } });
defineConfig({});

const look: StyleConfig = { appearance: "system", colors: { dark: { background: "#000" } } };
const site: PublicMeta = { title: "Site" };
defineConfig({ style: look, meta: site });

// @ts-expect-error `auto` is not an appearance
defineConfig({ style: { appearance: "auto" } });
// @ts-expect-error `brand` is not a color role
defineConfig({ style: { colors: { light: { brand: "#000" } } } });
// @ts-expect-error `serif` is not a font slot
defineConfig({ style: { fonts: { serif: "Georgia" } } });
// @ts-expect-error token values are CSS strings
defineConfig({ style: { tokens: { sidebar: 1 } } });
// @ts-expect-error `preset` was replaced by spreading a starter
defineConfig({ style: { preset: "zinc" } });
// @ts-expect-error `name` is not public metadata
defineConfig({ meta: { name: "x" } });
// @ts-expect-error `theme` is now `style`
defineConfig({ theme: {} });
