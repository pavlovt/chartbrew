// The harness over the rune files (B1_STATE=runes) or over the slices of `master` (B1_STATE=redux, B1_CLIENT=<its client folder>).
import path from "node:path";
import { pathToFileURL, fileURLToPath } from "node:url";
import { compiler } from "../compiler.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const state = process.env.B1_STATE || "runes";
const client = path.resolve(process.env.B1_CLIENT || path.join(here, "../../../../../client"));
const mine = path.resolve(here, "../../../../../client/node_modules");
const from = async (file) => (await import(pathToFileURL(path.join(mine, file)))).default;
const react = await from("@vitejs/plugin-react-swc/index.js");
const reRunes = await from("@re-runes/react/dist/vite.js");

export default {
  root: process.env.B1_ROOT ? path.resolve(here, process.env.B1_ROOT) : here,
  base: "./",
  define: { "import.meta.env.VITE_APP_API_HOST": JSON.stringify("http://localhost:3201") },
  cacheDir: path.join(process.env.B1_TOOLS, `.vite-${state}`),
  resolve: { alias: { "@app": path.join(client, "src"), "@state": path.join(here, `${state}.jsx`) } },
  plugins: [
    {
      name: "b1-packages",
      enforce: "pre",
      resolveId(id, importer, options) {
        if (/^[./@]?[./\\]|^@app|^@state|^[A-Za-z]:|^\0/.test(id) || !importer?.replaceAll("\\", "/").includes("/attacks/b1/")) return null;
        return this.resolve(id, path.join(client, "src/main.jsx"), { ...options, skipSelf: true });
      },
    },
    ...(state === "runes" ? [reRunes()].flat() : []),
    ...(process.env.COMPILER ? [compiler()] : []),
    react(),
  ],
  build: { target: "esnext", emptyOutDir: true },
  server: { fs: { strict: false } },
};
