// Compares each web page with the scripts it loads: elements that are not there (yet), scripts that need each other in another order, and code that no browser can run.
import { means } from '../unfinished/pages.js';
import { shortened } from '../unfinished/words.js';
import { LIBRARIES } from '../js/page-slips.js';
import { closer } from '../text/reading.js';

const START = /<script\b([^>]{0,2000})>/gi;
const attribute = (tag, name) => new RegExp(`(?:^|\\s)${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s"'>]+))`, 'i').exec(tag)?.slice(1).find((x) => x !== undefined) ?? null;
const RUNS = /^(?:module|text\/javascript|application\/(?:x-)?javascript|text\/babel|text\/jsx)?$/i;
const BUNDLERS = ['vite', 'webpack', 'webpack-cli', 'webpack-dev-server', 'parcel', 'parcel-bundler', 'rollup', 'esbuild', 'snowpack', '@web/dev-server', 'browserify', 'watchify', 'gulp', 'laravel-mix', 'laravel-vite-plugin', '@symfony/webpack-encore', 'react-scripts', '@angular/cli', '@vue/cli-service', 'astro', 'next', 'nuxt', 'gatsby', 'meteor-node-stubs', 'electron', 'nw', 'cordova', '@capacitor/core', 'bun', 'tsup', 'microbundle', '@rspack/core', '@rsbuild/core', 'quasar', 'tauri', '@tauri-apps/cli'];

// All scripts of a page in the order in which they stand there: { path, at, line, isModule, isDefer, isAsync, isInline, from, to, source }
export function scriptsOf(file, project, find) {
  const out = [];
  const next = closer(file.text, /<\/script>/gi);
  let after = 0;
  for (const m of file.text.matchAll(START)) {
    if (m.index < after) continue;
    const from = m.index + m[0].length;
    const end = next(from);
    after = end?.stop ?? after;
    const type = attribute(m[1], 'type') ?? '';
    if (!RUNS.test(type)) continue;
    const source = attribute(m[1], 'src');
    const isModule = /^module$/i.test(type);
    out.push({
      source, path: source ? find(source) : file.path, at: m.index, line: file.lineAt(m.index), isModule, isInline: !source,
      isDefer: isModule || (Boolean(source) && /(?:^|\s)defer\b/i.test(m[1])), isAsync: Boolean(source) && /(?:^|\s)async\b/i.test(m[1]),
      isBabel: /babel|jsx/i.test(type), from: file.lineAt(from), to: end ? file.lineAt(end.index) : Infinity,
    });
  }
  return out;
}
const isOutside = (source) => /^(?:https?:)?\/\//i.test(source ?? '');
const quoted = (word) => word.replace(/[^\w]/g, '\\$&');
const sameLetters = (a, b) => a.replace(/[\W_]/g, '').toLowerCase() === b.replace(/[\W_]/g, '').toLowerCase();

export function comparePages(project, pages, report) {
  const facts = project.facts ?? new Map();
  if (!pages.length) return;
  const told = new Set();
  const tell = (finding) => {
    const key = `${finding.rule} ${finding.file} ${finding.line} ${finding.title ?? ''}`;
    if (told.has(key)) return;
    told.add(key);
    report(finding);
  };
  // What scripts write into the page themselves
  const written = [...facts.keys()].map((p) => (project.byPath.get(p)?.lang === 'html' ? inlineCode(project.byPath.get(p)) : project.byPath.get(p)?.text ?? '')).join('\n');
  const made = new Map();
  function isMade({ by, value }) {
    const key = `${by} ${value}`;
    if (!made.has(key)) {
      const ids = by === 'id' ? [value] : [...value.matchAll(/#([\w-]+)/g)].map((m) => m[1]);
      const classes = by === 'css' ? [...value.matchAll(/\.([\w-]+)/g)].map((m) => m[1]) : [];
      const tags = by === 'css' ? [...value.replace(/\[[^\]]*\]|[#.:][\w-]+/g, ' ').matchAll(/[a-z][\w-]*/gi)].map((m) => m[0]) : [];
      made.set(key, ids.some((x) => new RegExp(`\\bid\\s*=\\s*\\\\?["'\`]?(?:[^"'\`\\s>]*\\$\\{[^}]*\\})?${quoted(x)}\\b|\\.id\\s*=\\s*["'\`]${quoted(x)}|\\bid\\s*:\\s*["'\`]${quoted(x)}["'\`]|["'\`]id["'\`]\\s*,\\s*["'\`]${quoted(x)}`).test(written))
        || classes.some((x) => new RegExp(`\\bclass(?:Name)?\\s*[=:]\\s*\\\\?["'\`][^"'\`]*(?<![\\w-])${quoted(x)}(?![\\w-])|(?:classList\\.\\w+|addClass|toggleClass)\\([^)]*["'\`][^"'\`]*(?<![\\w-])${quoted(x)}(?![\\w-])|className\\s*\\+?=[^;\\n]*(?<![\\w-])${quoted(x)}(?![\\w-])`).test(written))
        // make('div', 'grid') of their own: any text that is just this name, unless it is only looked for
        || (by === 'id' ? ids : classes).some((x) => new RegExp(`(?<!(?:getElementById|getElementsByClassName|getElementsByName|getItem|setItem|removeItem)\\(\\s*)["'\`](?:[\\w-]+\\s+){0,6}${quoted(x)}(?:\\s+[\\w-]+){0,6}["'\`]`).test(written))
        || (!ids.length && !classes.length && tags.some((x) => new RegExp(`createElement(?:NS)?\\([^)]*["'\`]${x}["'\`]|<${x}[\\s>]`, 'i').test(written))));
    }
    return made.get(key);
  }
  // A piece of a page that others may load into themselves: header.html without <html>
  const pieces = pages.filter((p) => !p.page.isFull);
  const inPiece = (place) => pieces.some((p) => p.page.elements.some((el) => means(place, el)));
  const loads = (path) => pages.filter((p) => p.page.isFull && p.scripts.some((s) => s.path === path));

  for (const p of pages) {
    if (!p.page.isFull || p.isTemplate) continue;
    const { file, page, scripts, isUnsure } = p;
    const start = (el) => el.node.sourceCodeLocation?.startOffset ?? 0;
    const isPlain = !scripts.some((s) => s.isBabel);
    for (const [i, s] of scripts.entries()) {
      const known = s.path ? facts.get(s.path)?.page : null;
      const script = s.path ? project.byPath.get(s.path) : null;
      if (!known || !script || script.isBuilt || script.isPacked) continue;
      const isMine = (x) => !s.isInline || (x.line >= s.from && x.line <= s.to);
      const place = (line) => ({ file: s.path, line });

      // ---- Elements
      const lost = new Map(); // What the script looks for in vain, by title
      if (isPlain && !isUnsure) for (const t of known.touches.filter((x) => isMine({ line: x.foundLine }))) {
        if (/^[#.]/.test(t.value) && t.by === 'id') continue; // Told in the script itself.
        const el = page.elements.find((e) => means(t, e));
        const what = t.by === 'id' ? `the id "${shortened(t.value, 40)}"` : `"${shortened(t.value, 40)}"`;
        if (el) {
          if (t.when !== 'now' || !t.isFoundNow || s.isDefer || s.isAsync || start(el) < s.at) continue;
          tell({ rule: 'will-crash', ...place(t.line), certainty: 'confirmed', note: `${s.isInline ? 'The script' : file.path.split('/').at(-1)} ${s.isInline ? 'stands' : 'loads it'} above the element with ${what}, so nothing is there yet`,
            title: 'A script runs before the page is there', why: 'The browser reads a page from top to bottom. At this point the element does not exist yet, so the script stops with an error, and everything behind this line never runs.',
            fix: 'Add "defer" to the script tag, or move it to the end of the body.', example: '<script src="app.js" defer></script>' });
          continue;
        }
        if (isMade(t) || inPiece(t)) continue;
        const others = loads(s.path).filter((o) => o !== p && o.page.elements.some((e) => means(t, e)));
        if (others.length && t.when === 'later') continue;
        const almost = t.by === 'id' && page.elements.map((e) => e.attrs.id).find((id) => id && sameLetters(id, t.value));
        const key = almost ? what : others.length ? 'elsewhere' : 'nowhere';
        lost.set(key, [...(lost.get(key) ?? []), { t, what, others, almost }]);
      }
      for (const [{ t, what, others, almost }, ...rest] of lost.values()) {
        const more = [...new Set(rest.map((x) => x.what))].filter((x) => x !== what);
        const same = more.length ? `. The same goes for ${more.length === 1 ? more[0] : `${more.length} more, such as ${more[0]}`}` : '';
        tell({ rule: 'will-crash', ...place(t.line), certainty: p.hasOthers ? 'likely' : 'confirmed',
          note: (others.length ? `${file.path.split('/').at(-1)} loads this script too, but has no element with ${what}. There, everything behind this line never runs` : `No element of the page has ${what}${almost ? `. It has "${shortened(almost, 40)}", but small and capital letters, lines and spaces count, too` : ''}`) + same,
          title: 'A script looks for something that is not on the page', severity: others.length ? 'medium' : 'high',
          why: 'The search finds nothing, and the script stops with an error as soon as it uses the result. Everything behind that line never runs, so other buttons stop working, too.',
          fix: 'Use the same name in the page and in the script. When a script belongs to several pages, look first whether the element is there.',
          example: "const button = document.getElementById('add')\nif (button) button.addEventListener('click', add)" });
      }
      for (const a of known.asks.filter(isMine)) {
        const field = page.elements.find((e) => means(a, e));
        if (field?.tag === 'input' && /^password$/i.test(field.attrs.type ?? '')) tell({ rule: 'hardcoded-login', ...place(a.line), certainty: 'confirmed', note: 'Every visitor can read this in the browser', secrets: [a.word] });
      }
      if (!isPlain) continue;

      // ---- Code for Node
      if (!s.isInline || s.isModule) checkNode(p, s, known, place, isMine, tell);
      else for (const x of known.onlyNode.filter((o) => o.kind !== 'package' && isMine(o))) tell(onlyNode(x, place(x.line)));
      if (!s.isModule && known.isEs && isMine(known.isEs) && !usesBundler(project)) {
        tell({ rule: 'not-for-browsers', ...place(known.isEs.line), certainty: 'confirmed', note: `${file.path.split('/').at(-1)} loads it without type="module", so the browser refuses the whole script`, fix: 'Tell the browser that it is a module.', example: '<script type="module" src="app.js"></script>' });
      }

      // ---- Libraries that come too late or not at all
      if (!isUnsure && !s.isAsync) for (const n of known.needs.filter(isMine)) checkLibrary(p, i, s, n, place, tell);

      // ---- The same name twice
      if (!s.isModule) checkNames(p, i, s, known, place, tell, facts);
      for (const r of known.replaces.filter(isMine)) {
        const later = scripts.slice(i + 1).find((o) => o.path !== s.path && facts.get(o.path)?.page?.replaces.some((x) => x.what === r.what && (!o.isInline || (x.line >= o.from && x.line <= o.to))));
        if (later) tell({ rule: 'handler-replaced', ...place(r.line), certainty: 'confirmed', note: `${later.isInline ? `Another script in ${file.path.split('/').at(-1)}` : later.path.split('/').at(-1)} sets ${r.what} again` });
      }

      // ---- location.href = 'cart.html'
      for (const m of known.moves.filter(isMine)) if (isMissing(project, file, m.to)) tell({ rule: 'broken-link', ...place(m.line), certainty: 'likely', note: `The script opens "${shortened(m.to, 60)}", which is not in the project` });
    }
    checkInline(p, project, tell);
  }
}

const inlineCode = (file) => [...file.text.matchAll(/<script\b(?![^>]{0,500}\bsrc\s*=)[^>]{0,500}>([\s\S]*?)<\/script>/gi)].map((m) => m[1]).join('\n');
// Some use Vite without having it on the list of packages. Then its settings or a command in package.json tell it.
const BUNDLER_FILE = /(?:^|\/)(?:(?:vite|webpack|rollup|snowpack|astro|nuxt|next|svelte|vue|quasar|rspack|rsbuild|farm)\.config\.[cm]?[jt]s|webpack\.mix\.js|gulpfile\.[cm]?js|\.parcelrc|angular\.json)$/;
const RUNS_BUNDLER = /"\s*:\s*"[^"\n]{0,200}\b(?:vite|webpack|parcel|rollup|esbuild|browserify|snowpack|react-scripts|bun build)\b/;
const usesBundler = (project) => (project.usesBundler ??= project.hasPackage(...BUNDLERS) || /\b(?:vite|webpack|parcel|rollup|esbuild|browserify|snowpack)\b/.test(project.packageText)
  || [...project.paths].some((p) => BUNDLER_FILE.test(p)) || project.all.some((f) => f.name === 'package.json' && RUNS_BUNDLER.test(f.text)));

const NODE_ONLY = {
  require: (x) => `The browser does not know require(), so the script stops here. ${/^\./.test(x.name) ? 'Load that file with its own script tag, or use import' : `Load "${shortened(x.name, 30)}" with a script tag`}`,
  process: (x) => `The browser does not know "process", so ${x.name} stops the script`,
  package: (x) => `The browser cannot find "${shortened(x.name, 30)}". It only takes full addresses here`,
};
const onlyNode = (x, place) => ({ rule: 'not-for-browsers', ...place, certainty: 'confirmed', note: NODE_ONLY[x.kind](x) });
function checkNode(p, s, known, place, isMine, tell) {
  const { project } = p;
  const usesTool = usesBundler(project);
  for (const x of known.onlyNode.filter(isMine)) {
    if (x.kind === 'package' ? !s.isModule || usesTool || p.hasImportMap : usesTool && (x.kind === 'process' || /parcel|browserify|electron|nw|webpack|gulp|cordova|meteor|bun/.test(project.packageText))) continue;
    if (x.kind === 'require' && p.scripts.some((o) => /require(?:js)?(?:\.min)?\.js|system(?:js)?(?:\.min)?\.js|almond|curl\.js|cordova\.js/i.test(o.source ?? ''))) continue;
    tell(onlyNode(x, place(x.line)));
  }
}

function checkLibrary(p, i, s, need, place, tell) {
  const { scripts, file, project, hasOthers } = p;
  const [, address, title] = LIBRARIES.find((l) => l[2] === need.library);
  const adds = (o) => (o.source && address.test(o.source)) || (o.path && !isOutside(o.source) && o.path !== s.path && definesName(project.byPath.get(o.path)?.text ?? '', need.name));
  const when = (o, at) => (o.isAsync ? 2 : o.isDefer ? 1 : 0) * 1000 + at;
  const own = when(s, i);
  const at = scripts.findIndex(adds);
  if (at >= 0 ? when(scripts[at], at) <= own : hasOthers) return;
  if (scripts.some((o, k) => adds(o) && when(o, k) <= own)) return;
  const name = file.path.split('/').at(-1);
  tell({ rule: 'will-crash', ...place(need.line), certainty: at >= 0 ? 'confirmed' : 'likely', note: at >= 0 ? `${name} loads ${title} in line ${scripts[at].line}, after this script` : `${name} never loads ${title}, so the browser does not know "${need.name}"`,
    title: at >= 0 ? 'A script runs before the library it needs' : 'A script needs a library that the page does not load', why: 'The browser stops the script at the first word that it does not know. Nothing behind it works.',
    fix: 'Load the library first, in a script tag above your own script.', example: '<script src="https://code.jquery.com/jquery-3.7.1.min.js"></script>\n<script src="app.js"></script>' });
}
const definesName = (text, name) => {
  const n = quoted(name);
  return new RegExp(`(?:window|self|globalThis|root|global|\\w)\\.${n}\\s*=|\\b(?:var|let|const|function|class)\\s+${n}\\b|["']${n}["']\\s*\\]\\s*=`).test(text) || (/^(?:\$|jQuery)$/.test(name) && /jQuery(?: JavaScript Library)? v\d|jQuery\.fn\b/.test(text.slice(0, 4000)));
};

// const title = … in two scripts of one page: the browser refuses the second script completely.
function checkNames(p, i, s, known, place, tell, facts) {
  const isStrong = (kind) => /^(?:let|const|class)$/.test(kind);
  const own = known.names.filter((x) => !s.isInline || (x.line >= s.from && x.line <= s.to));
  for (const o of p.scripts.slice(0, i)) {
    if (o.isModule || !o.path || o.isBabel) continue;
    const before = (facts.get(o.path)?.page?.names ?? []).filter((x) => !o.isInline || (x.line >= o.from && x.line <= o.to));
    const both = own.find((x) => before.some((b) => b.name === x.name && (isStrong(b.kind) || isStrong(x.kind))));
    if (!both) continue;
    const isSame = o.path === s.path && !o.isInline;
    tell({ rule: 'will-crash', ...(isSame ? { file: p.file.path, line: s.line } : place(both.line)), certainty: 'confirmed', note: isSame ? `${p.file.path.split('/').at(-1)} loads "${shortened(s.source, 40)}" twice. The second time, "${shortened(both.name, 30)}" already exists` : `${o.isInline ? `Another script in ${p.file.path.split('/').at(-1)}` : o.path.split('/').at(-1)} already has the name "${shortened(both.name, 30)}"`,
      title: 'Two scripts of one page use the same name', why: 'All scripts of a page share their names. When a name that was made with const or let comes a second time, the browser refuses the whole second script, so nothing in it works.',
      fix: 'Give one of them another name, or load the scripts as modules.', example: '<script type="module" src="one.js"></script>\n<script type="module" src="two.js"></script>' });
    return;
  }
}

function checkInline(p, project, tell) {
  for (const el of p.page.elements) {
    for (const [name, code] of Object.entries(el.attrs)) {
      if (!/^on[a-z]+$/.test(name) || !code) continue;
      const to = /\blocation(?:\.href)?\s*=\s*['"]([^'"]+)['"]|\blocation\.(?:assign|replace)\(\s*['"]([^'"]+)['"]|\bopen\(\s*['"]([^'"]+)['"]/.exec(code)?.slice(1).find(Boolean);
      if (to && /^(?!\w+:|\/\/|#)[^{}<>\s]+\.(?:html?|php)(?:[?#].*)?$/i.test(to) && isMissing(project, p.file, to)) tell({ rule: 'broken-link', file: p.file.path, line: el.line, certainty: 'likely', note: `It opens "${shortened(to, 60)}", which is not in the project` });
    }
  }
}
function isMissing(project, file, to) {
  if (project.incomplete || project.skippedFolders?.length) return false;
  const path = to.split(/[?#]/)[0].replace(/^\.\//, '');
  const parts = `${path.startsWith('/') || !file.dir ? '' : `${file.dir}/`}${path.replace(/^\//, '')}`.split('/');
  const full = [];
  for (const x of parts) x === '..' ? full.pop() : x && x !== '.' && full.push(x);
  const last = path.split('/').at(-1).toLowerCase();
  return !project.paths.has(full.join('/')) && ![...project.paths].some((x) => x.toLowerCase() === last || x.toLowerCase().endsWith(`/${last}`));
}
