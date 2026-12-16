// Build a standalone canvas renderer for web dashboards without the desktop app.
import { build } from "vite";
await build({
  configFile: false,
  publicDir: false,
  build: {
    outDir: "dist/effects",
    emptyOutDir: false,
    minify: false,
    lib: {
      entry: "src/effects/renderer.ts",
      formats: ["iife"],
      name: "otoArtEffects",
      fileName: () => "renderer.js",
    },
    rollupOptions: {
      output: {
        banner: "// Generated from Oto src/effects with npm run build:effects.",
      },
    },
  },
});
