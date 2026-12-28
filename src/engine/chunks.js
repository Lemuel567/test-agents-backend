// Finds the other scripts that a script or a page names. Build tools cut an app into pieces, and each page only loads its own.
import { parseExpressionAt } from 'acorn';
import { isSameSite } from './net.js';

const IMPORTS = /\bimport\s*\(\s*(?:\/\*[^*]*\*\/\s*)*["'`]([^"'`\n$]{1,300})["'`]|\b(?:from|import)\s*["']([^"'\n]{1,300})["']/g;
const SCRIPT = /\.(?:m?js|jsx|tsx?|vue|svelte)$/i;
const OF_TOOLS = /\/@|\/node_modules\/|\/\.vite\//;

// text: the script or page. url: its address. root: the start of the site
export function chunksIn(text, url, root) {
  const found = new Set();
  const add = (address, base) => {
    const target = URL.parse(address, base);
    if (!target || !/^https?:$/.test(target.protocol) || !isSameSite(target, new URL(url)) || !SCRIPT.test(target.pathname) || OF_TOOLS.test(target.pathname)) return;
    target.hash = '';
    found.add(target.href);
  };
  for (const [, late, early] of text.matchAll(IMPORTS)) if (/^(?:\.{0,2}\/|https?:)/.test(late ?? early)) add(late ?? early, url);
  // Next.js names the pieces of each page in the page itself, or in a list called _buildManifest.js.
  if (text.includes('static/chunks/')) {
    const top = /^(.*?\/_next\/)/.exec(new URL(url).pathname)?.[1] ?? /["'(](\/[\w/.-]*?_next\/)static\//.exec(text)?.[1] ?? '/_next/';
    for (const [, name] of text.matchAll(/["'\\/]((?:static\/chunks\/)[\w/.()[\]%@~-]+?\.js)\b/g)) add(top + name, root);
  }
  for (const { name, start } of webpackNames(text)) add(name, start === null ? topOf(url, name) : new URL(start, root));
  return [...found];
}

// static/js/787.9de54ac0.chunk.js is named by /my-app/static/js/main.js, so it stands below /my-app/.
function topOf(url, name) {
  const folder = name.slice(0, name.lastIndexOf('/') + 1);
  const { pathname } = new URL(url);
  const at = folder ? pathname.lastIndexOf(`/${folder}`) : -1;
  return new URL(at >= 0 ? pathname.slice(0, at + 1) : pathname.replace(/[^/]*$/, ''), url);
}

// e => "static/js/" + e + "." + { 787: "9de54ac0" }[e] + ".chunk.js": the formula with which webpack makes the names of its pieces
function webpackNames(text) {
  const names = [];
  let last = -1;
  for (const m of text.matchAll(/\]\s*\)?\s*\+\s*["'][^"'\n]{0,40}\.js["']/g)) {
    const from = Math.max(text.lastIndexOf('return', m.index) + 6, text.lastIndexOf('=>', m.index) + 2);
    if (from < 7 || from === last || m.index - from > 200_000) continue;
    last = from;
    try {
      const formula = parseExpressionAt(text, from, { ecmaVersion: 'latest' });
      const ids = new Set();
      collectIds(formula, ids);
      const start = /[\w$]\.p\s*=\s*["']([^"'\n]*)["']/.exec(text)?.[1] ?? null;
      for (const id of [...ids].slice(0, 400)) {
        const name = work(formula, id);
        if (typeof name === 'string' && /^[\w./~@%-]+\.js$/.test(name)) names.push({ name, start });
      }
    } catch { /* It is something else that ends in .js. */ }
  }
  return names;
}

const keyOf = (p) => String(p.key.name ?? p.key.value);
function collectIds(n, ids) {
  if (!n || typeof n !== 'object') return;
  if (n.type === 'MemberExpression' && n.computed && n.object.type === 'ObjectExpression') for (const p of n.object.properties) ids.add(keyOf(p));
  if (n.type === 'BinaryExpression' && /^={2,3}$/.test(n.operator)) for (const side of [n.left, n.right]) if (side.type === 'Literal') ids.add(String(side.value));
  for (const key of ['left', 'right', 'test', 'consequent', 'alternate', 'object']) collectIds(n[key], ids);
}

// Works out the formula for one piece. Only what these formulas are made of is known here.
function work(n, id) {
  switch (n.type) {
    case 'Literal': return n.value;
    case 'Identifier': return id;
    case 'BinaryExpression': {
      const [a, b] = [work(n.left, id), work(n.right, id)];
      if (n.operator === '+') return a === undefined || b === undefined ? undefined : `${a}${b}`;
      return /^={2,3}$/.test(n.operator) && String(a) === String(b);
    }
    case 'LogicalExpression': return n.operator === '||' ? work(n.left, id) || work(n.right, id) : undefined;
    case 'ConditionalExpression': return work(n.test, id) ? work(n.consequent, id) : work(n.alternate, id);
    case 'MemberExpression': {
      if (!n.computed) return ''; // o.p, the start of the address. It is added later.
      const p = n.object.type === 'ObjectExpression' ? n.object.properties.find((x) => keyOf(x) === String(id)) : null;
      return p ? work(p.value, id) : undefined;
    }
    default: return undefined;
  }
}
