import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

export default defineConfig({
  // Relative base: the build works from any path, e.g. a GitHub Pages project site.
  base: "./",
  plugins: [react()],
  test: {
    environment: "node",
  },
});
