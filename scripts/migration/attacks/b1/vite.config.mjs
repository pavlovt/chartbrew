// The app's own Vite configuration, with React Compiler behind re-runes when COMPILER=1. The app's plugin-react-swc
// has no compiler, so `compiler.mjs` runs babel-plugin-react-compiler.
//   cd client && COMPILER=1 B1_TOOLS=<folder> npx vite build -c ../scripts/migration/attacks/b1/vite.config.mjs --outDir <folder>
import path from "node:path";
import { fileURLToPath } from "node:url";

import app from "../../../../client/vite.config.js";
import { compiler } from "./compiler.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const client = path.resolve(here, "../../../../client");

export default (env) => {
  const config = app(env);
  const plugins = config.plugins.flat();
  if (process.env.COMPILER) {
    const last = plugins.findLastIndex((plugin) => plugin.name?.startsWith("re-runes"));
    plugins.splice(last + 1, 0, compiler());
  }
  return {
    ...config,
    root: client,
    plugins,
    cacheDir: path.join(client, `node_modules/.vite-b1${process.env.COMPILER ? "-compiler" : ""}`),
    resolve: { dedupe: ["react", "react-dom"] },
    server: { ...config.server, fs: { allow: [path.resolve(client, "..")] } },
  };
};
