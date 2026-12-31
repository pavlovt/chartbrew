// Loads .rune.js files, and what they import, for `node --experimental-vm-modules --test`.
// App files are compiled with the transform of the re-runes rollup plugin; packages are the real ones.
import { statSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { fileURLToPath, pathToFileURL } from "node:url";
import vm from "node:vm";
import reRunes from "@re-runes/react/rollup";

// re-runes decides "server or browser" by `document`, once, when it is first imported, and torioki by
// `window` and `document`, when a client is made. On a "server" a bound resource keeps nothing, and an
// action that nobody reads has no `pending` and no `error`. So import this file before either of them.
globalThis.document ??= { visibilityState: "visible", addEventListener() {}, removeEventListener() {} };
globalThis.window ??= globalThis;
// torioki warns of a server that has a `window`, unless it is a test.
process.env.NODE_ENV ??= "test";
globalThis.addEventListener ??= () => {};
globalThis.removeEventListener ??= () => {};
// A rune file that keeps something in the browser's storage finds an empty one, kept in memory.
const kept = new Map();
Object.defineProperty(globalThis, "localStorage", {
  configurable: true,
  writable: true,
  value: {
    getItem: (key) => kept.get(key) ?? null,
    setItem: (key, value) => { kept.set(key, String(value)); },
    removeItem: (key) => { kept.delete(key); },
    clear: () => { kept.clear(); },
  },
});

const plugin = [reRunes()].flat().find((one) => one.name === "re-runes");
const ENDINGS = ["", ".js", "/index.js"];
const slashes = (file) => file.replaceAll("\\", "/");

// "../config/settings" of a file gives the file on disk, and a package gives null.
function fileOf(specifier, importer) {
  if (!/^\.{0,2}\//.test(specifier)) return null;
  const base = fileURLToPath(new URL(specifier, pathToFileURL(importer)));
  const ending = ENDINGS.find((one) => statSync(base + one, { throwIfNoEntry: false })?.isFile());
  if (ending === undefined) throw new Error(`rune-loader: ${specifier} of ${importer} was not found`);
  return slashes(base + ending);
}

// What the transform asks of rollup: where an import leads, to see whether it reaches a rune file.
const rollup = {
  resolve: async (specifier, importer) => {
    const id = fileOf(specifier, importer);
    return id && { id };
  },
  addWatchFile() {},
};

async function compile(file) {
  const code = await readFile(file, "utf8");
  const out = await plugin.transform.handler.call(rollup, code, file);
  return out?.code ?? code;
}

function synthetic(exports) {
  return new vm.SyntheticModule(Object.keys(exports), function set() {
    Object.entries(exports).forEach(([name, value]) => this.setExport(name, value));
  });
}

/**
 * `const load = loader({ "../config/settings": { API_HOST: "http://localhost" } })`, and then
 * `const { todos } = await load(new URL("./todos.rune.js", import.meta.url))`.
 * A fake is named as the import is written, or by the path of its file. One loader is one copy of
 * the app's files, so two files of one `load` share their state, and a new loader starts anew.
 * Packages are loaded once, as `import` does.
 */
export function loader(fakes = {}) {
  const made = new Map();
  const once = (key, make) => made.get(key) ?? made.set(key, make()).get(key);
  const file = (path) => once(path, async () => new vm.SourceTextModule(await compile(path), {
    identifier: pathToFileURL(path).href,
    initializeImportMeta: (meta) => { meta.url = pathToFileURL(path).href; },
  }));
  const link = (specifier, from) => {
    const path = fakes[specifier] ? null : fileOf(specifier, fileURLToPath(from.identifier));
    const fake = fakes[specifier] ?? fakes[path];
    if (fake) return once(fake, () => synthetic(fake));
    if (path) return file(path);
    return once(`package:${specifier}`, async () => synthetic(await import(specifier)));
  };
  return async (entry) => {
    const module = await file(slashes(fileURLToPath(new URL(entry))));
    if (module.status === "unlinked") await module.link(link);
    await module.evaluate();
    return module.namespace;
  };
}
