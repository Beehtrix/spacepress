import node from "@astrojs/node";
import { defineConfig } from "astro/config";
import { spEmdash } from "@spacepress/astro/emdash";
import { installedFonts } from "../fonts.mjs";

const localFonts = installedFonts();

export default defineConfig({
	output: "server",
	security: { allowedDomains: [{ hostname: "127.0.0.1", protocol: "http" }] },
	adapter: node({
		mode: "standalone",
	}),
	image: {
		layout: "constrained",
		responsiveStyles: true,
	},
	integrations: [
		spEmdash({ pagesAt: "/" }),
	],
	fonts: [
		{
			provider: localFonts,
			name: "Host Grotesk",
			cssVariable: "--font-sans",
			weights: [400, 500, 600],
			styles: ["normal", "italic"],
			fallbacks: ["sans-serif"],
		},
		{
			provider: localFonts,
			name: "Fragment Mono",
			cssVariable: "--font-mono",
			weights: [400],
			styles: ["normal"],
			fallbacks: ["monospace"],
		},
	],
	devToolbar: { enabled: false },
});
