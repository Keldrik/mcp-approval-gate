/**
 * Vite config.
 *
 * Bundles the React View (mcp-app.html + src/ui/*) into ONE self-contained HTML
 * file at dist/mcp-app.html, which the MCP server serves as the UI resource.
 * `vite-plugin-singlefile` inlines all JS/CSS so the host can render the View
 * from a single resource with no external requests.
 */
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { viteSingleFile } from "vite-plugin-singlefile";

// The HTML entry to bundle (set by the npm scripts, e.g. INPUT=mcp-app.html).
const INPUT = process.env.INPUT;
if (!INPUT) {
  throw new Error("INPUT environment variable is not set (expected e.g. 'mcp-app.html').");
}

const isDevelopment = process.env.NODE_ENV === "development";

export default defineConfig({
  plugins: [react(), viteSingleFile()],
  build: {
    sourcemap: isDevelopment ? "inline" : undefined,
    cssMinify: !isDevelopment,
    minify: !isDevelopment,
    rollupOptions: {
      input: INPUT,
    },
    outDir: "dist",
    emptyOutDir: false,
  },
});
