// React Compiler as a Vite plugin, to put behind re-runes. B1_TOOLS is a folder outside the repository with
// `npm i @babel/core@7 babel-plugin-react-compiler` (with Babel 8 it gives up on default values of props). COMPILER_ERRORS=1 prints what it could not compile.
import { createRequire } from "node:module";
import path from "node:path";

// Without it a handler that reads `datasetToDelete.id` makes the compiled component read it in render, and `/datasets`
// throws while nothing is chosen, on `master` as well. COMPILER=strict leaves it out.
const environment = { enableTreatFunctionDepsAsConditional: process.env.COMPILER !== "strict" };
const counts = { CompileSuccess: 0, CompileError: 0, CompileSkip: 0 };
const errors = new Map();

export function compiler() {
  const require = createRequire(path.join(process.env.B1_TOOLS, "package.json"));
  const { transformAsync } = require("@babel/core");
  const logger = {
    logEvent(file, event) {
      if (event.kind in counts) counts[event.kind] += 1;
      if (event.kind === "CompileError") {
        const reason = event.detail?.reason || event.detail?.options?.reason || "?";
        errors.set(reason, [...(errors.get(reason) || []), path.basename(file)]);
      }
    },
  };
  return {
    name: "b1-react-compiler",
    enforce: "pre", // before the swc plugin turns JSX into calls
    async transform(code, id) {
      const file = id.split("?")[0];
      if (!/\.jsx?$/.test(file) || file.includes("node_modules") || !/from ["']react["']|react\/|<[A-Za-z]/.test(code)) return null;
      const result = await transformAsync(code, {
        filename: file, babelrc: false, configFile: false, sourceMaps: true, parserOpts: { plugins: ["jsx"] },
        plugins: [[require("babel-plugin-react-compiler"), { target: "19", panicThreshold: "none", logger, environment }]],
      });
      return { code: result.code, map: result.map };
    },
    buildEnd() {
      process.stdout.write(`compiler: ${JSON.stringify(counts)}\n`);
      if (process.env.COMPILER_ERRORS) for (const [reason, files] of errors) process.stdout.write(`${files.length} ${reason}: ${files.slice(0, 4)}\n`);
    },
  };
}
