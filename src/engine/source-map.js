// Reads the original files out of a source map, which a build tool writes next to the script that it packs.

const KEEP = /\.(?:jsx?|tsx?|mjs|cjs|mts|vue|svelte|astro|html?|css|s[ac]ss|less|json)$/i;
const OF_TOOLS = /(?:^|\/)node_modules\/|(?:^|\/)~\/|^(?:\([^)]*\)\/)?(?:webpack|vite|turbopack|\[turbopack\]|next|rolldown|buildin|external|ignored|commonjs|util)\b[\w-]*(?:[ :/|]|$)|\0|__vite|commonjsHelpers|commonjs-dynamic|_virtual\/|^\[(?!project\])|<define:|\/webpack\/(?:bootstrap|runtime)|browser-external|\.(?:min|bundle)\.js$/i;

// webpack://my-app/./src/App.js?1a2b → src/App.js, or null for what the tools have added
export function nameOf(source) {
  const scheme = /^([a-z][\w+.-]*):\/\/(?:[^/]*\/)?/i.exec(source);
  let path = scheme ? source.slice(scheme[0].length) : source;
  if (scheme && /^\.\.\//.test(path)) return null; // With webpack, everything outside the app starts like this.
  path = path.replace(/[?#].*$/s, '').replace(/^\/?\[project\]\//, '');
  if (OF_TOOLS.test(path)) return null;
  const parts = [];
  for (const part of path.split(/[/\\]/)) {
    if (part === '..') parts.pop();
    else if (part && part !== '.') parts.push(part);
  }
  path = parts.join('/');
  return path && KEEP.test(path) && path.length < 300 && !OF_TOOLS.test(path) ? path : null;
}

const levelsUp = (source) => /^(?:\.\.\/)*/.exec(source)[0].length / 3;

// What loaders leave behind instead of the real file
const IS_STUB = /^\s*(?:(?:import|export)\b[^\n]*["']-?!|\/\/ extracted by |module\.exports\s*=\s*__webpack_|export default __webpack_|\/\* harmony|var render = function|import mod from)/;

// Returns [{ path, text }]. Its `names` lists all the sources, also those of the packages.
export function sourcesIn(text) {
  let map;
  try {
    map = JSON.parse(text.replace(/^\)\]\}'?[^\n]*\n/, ''));
  } catch {
    return null;
  }
  const found = new Map();
  const names = [];
  for (const part of Array.isArray(map?.sections) ? map.sections.map((s) => s?.map) : [map]) {
    if (!Array.isArray(part?.sources)) continue;
    // The packages stand next to the app, in ../node_modules. What is further away, such as ../../src/errors.ts, came with a package.
    const top = Math.min(...part.sources.filter((s) => /^(?:\.\.\/)*node_modules\//.test(s)).map(levelsUp));
    part.sources.forEach((source, i) => {
      if (typeof source !== 'string') return;
      names.push(source);
      const content = part.sourcesContent?.[i];
      const path = typeof content === 'string' && content.trim() && !(levelsUp(source) > top) ? nameOf(source) : null;
      if (!path || IS_STUB.test(content.slice(0, 300))) return;
      if (/\.(?:vue|svelte)$/i.test(path) && !/<(?:template|script|style)\b/i.test(content)) return;
      if (!found.has(path) || found.get(path).length < content.length) found.set(path, content);
    });
  }
  return Object.assign([...found].map(([path, content]) => ({ path, text: content })), { names });
}

// The packages that went into the script, with their version when the name of the folder tells it: name → version or '*'
export function packagesIn(names) {
  const found = new Map();
  for (const source of names) {
    const m = /(?:^|\/)node_modules\/(?!\.)((?:@[\w.~-]+\/)?[\w.~-]+)(?!.*\/node_modules\/)/.exec(source);
    if (!m) continue;
    const version = /\/\.pnpm\/(?:@[\w.-]+\+)?[\w.-]+@(\d+\.\d+\.\d+[\w.-]*)/.exec(source)?.[1];
    if (!found.has(m[1]) || version) found.set(m[1], version ?? '*');
  }
  return found;
}
