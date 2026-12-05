import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

export default defineConfig({
  // Relative base: the build works from any path, e.g. a GitHub Pages project site.
  base: "./",
  plugins: [react()],
  server: {
    // In development the Sourcier server runs next to Vite.
    proxy: { "/api": "http://127.0.0.1:8787" },
  },
  test: {
    environment: "node",
  },
});
