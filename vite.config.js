import { fileURLToPath } from "node:url";
import { svelte } from "@sveltejs/vite-plugin-svelte";
export default {
  resolve: {
    alias: [
      {
        find: /^@faanau\/kuromoji$/,
        replacement: fileURLToPath(
          new URL(
            "./node_modules/@faanau/kuromoji/src/kuromoji.js",
            import.meta.url,
          ),
        ),
      },
    ],
  },
  plugins: [
    svelte(),
    {
      name: "japanese-dictionary",
      apply: "build",
      async generateBundle() {
        const { readFile, readdir } = await import("node:fs/promises");
        const root = "node_modules/@faanau/kuromoji/";
        for (const file of [
          "LICENSE-2.0.txt",
          "NOTICE.md",
          ...(await readdir(root + "dict")).map((name) => "dict/" + name),
        ]) {
          this.emitFile({
            type: "asset",
            fileName: "japanese/" + file.replace(/\.gz$/, ".bin"),
            source: await readFile(root + file),
          });
        }
        this.emitFile({
          type: "asset",
          fileName: "japanese/doublearray-license.txt",
          source: await readFile("node_modules/doublearray/LICENSE.txt"),
        });
      },
    },
  ],
  server: { port: 5173, strictPort: true },
};
