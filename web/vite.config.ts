import { defineConfig } from "vitest/config";
import { viteSingleFile } from "vite-plugin-singlefile";

// One self-contained HTML file, so the tool opens with a double-click.
export default defineConfig({
  plugins: [viteSingleFile()],
  test: { environment: "jsdom", testTimeout: 20000 },
});
