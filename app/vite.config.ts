import { defineConfig } from "vite";

// Relative base keeps every asset working on GitHub Pages project sites
// such as https://<user>.github.io/<repo>/ as well as at a domain root.
export default defineConfig({
  base: "./",
  build: {
    target: "es2022",
    cssCodeSplit: false,
    sourcemap: false,
    assetsInlineLimit: 4096,
    // The complete game + Three.js is intentionally one cached entry chunk
    // (~1.0 MiB raw / ~0.3 MiB gzip), far below the documented 4.0 MiB
    // initial-transfer budget. Raising the warning threshold avoids noise.
    chunkSizeWarningLimit: 1200,
  },
  server: {
    host: "0.0.0.0",
  },
});
