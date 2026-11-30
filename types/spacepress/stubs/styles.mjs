// `"spacepress/styles"` runs at build time: SpacePress evaluates the config and reads the starters
// from the compiler (src/style.rs). Importing it in browser code is a mistake.
throw new Error('spacepress/styles is read by `spacepress build` from spacepress.config.ts; it has no runtime.');
