// Apps that show their pages with a router: which pages there are, which links lead to them, and which links lead nowhere.
import { calleeName, keyName, propName, receiverOf, staticString, unwrap } from '../js/ast.js';
import { createElements } from './elements.js';
import { shortened } from './words.js';

const SHOWS = /^(?:element|component|Component|components|render|lazy|loader|children|errorElement|ErrorBoundary|redirect|redirectTo|loadChildren|loadComponent|index)$/;
const LOST = /not_?-?found|do(?:es)?(?: ?n['’]?t| not) exist|no such page|nothing here|can(?:no|['’])t find|404|missing|error|lost|unknown|navigate|redirect|catch|fallback|page_?not|no_?match|home|landing/i;
const ADDRESS = /^(?:href|to|path|url|link|route|pathname|slug|page)$/;
const NAME = /^(?:name|label|title|text|children|display|caption|header|heading|id|key|icon)$/;
const USES_ROUTER = /react-router|vue-router|wouter|@angular\/router|\bRouterModule\b|createBrowserRouter|createRouter|VueRouter/;
const GOES = /^(?:push|replace|navigate|navigateByUrl)$/;
const GOER = /^(?:\$?router|history|navigate|navigation|nav|\w*(?:Router|History|Navigat(?:e|ion|or)))$/;

export const noRoutes = () => ({ routes: [], links: [], lists: [], linkProps: [], isOpen: false, base: null, hasRouter: false, catchesRest: false });

const isWhole = (path) => path.startsWith('/'); // Not a part that follows the address of the page around it
const join = (parts) => `/${parts.map((p) => p.replace(/^\/+|\/+$/g, '')).filter(Boolean).join('/')}`;

export function routeRules({ src, taint, facts, file, text }) {
  facts.pages = noRoutes();
  const { pages } = facts;
  pages.hasRouter = USES_ROUTER.test(text);
  const { isElement, elementOf, allAround, textOf, words } = createElements({ src, taint, isBuilt: Boolean(file.isBuilt) });

  // The addresses that a value stands for, or null when they are not known: '/about', ['/a', '/b'], `${path}/edit`, PATHS.about
  function addressesIn(node, depth = 0) {
    const n = unwrap(node);
    if (!n || depth > 5) return null;
    const said = staticString(n);
    if (said !== null) return [said];
    if (n.type === 'ArrayExpression') {
      const all = n.elements.map((e) => addressesIn(e, depth + 1));
      return all.every(Boolean) ? all.flat() : null;
    }
    // What stands in front is only known later. Any beginning counts.
    if (n.type === 'TemplateLiteral') return [n.quasis.map((q) => q.value.cooked ?? '').join('**')];
    if (n.type === 'BinaryExpression' && n.operator === '+') return [`${addressesIn(n.left, depth + 1)?.[0] ?? '**'}${addressesIn(n.right, depth + 1)?.[0] ?? '**'}`];
    const constant = (id) => {
      const def = taint.findVariable(id)?.defs?.[0];
      return def?.type === 'Variable' && def.parent?.kind === 'const' && def.node.id.type === 'Identifier' ? unwrap(def.node.init) : null;
    };
    if (n.type === 'Identifier') return constant(n) ? addressesIn(constant(n), depth + 1) : null;
    if (n.type === 'MemberExpression' && unwrap(n.object).type === 'Identifier') {
      const list = constant(unwrap(n.object));
      const p = list?.type === 'ObjectExpression' ? list.properties.find((x) => x.type === 'Property' && keyName(x) === propName(n)) : null;
      return p ? addressesIn(p.value, depth + 1) : null;
    }
    return null;
  }

  const isRoute = (el) => /Route$/.test(el.tag) || (el.props.has('path') && [...el.props.keys()].some((name) => SHOWS.test(name) && name !== 'children'));
  const add = (node, paths, { above = [], rest = false, shows = '' } = {}) => {
    for (const path of paths) {
      const full = path.startsWith('/') && !above.length ? join([path]) : join([...above, path]);
      const isRest = /^\/(?:\*{1,2}|\(\.\*\)|:\w+\(\.\*\)\*?)$/.test(full);
      if (isRest) pages.catchesRest = true;
      // A page for everything else. When it is no message about a missing page, it may well show many different pages.
      if (isRest && shows && !LOST.test(shows)) pages.isOpen = true;
      if (!isRest) pages.routes.push({ path: full, line: node.loc.start.line, rest });
    }
  };

  function routeFrom(el) {
    const given = el.props.get('path');
    if (el.props.get('errorElement') || el.props.get('ErrorBoundary')) pages.catchesRest = true;
    if (!given) {
      // The last one in a Switch, without an address of its own, gets everything else.
      if (!el.props.has('index') && !el.children.some((c) => c.type === 'JSXElement') && (el.props.has('component') || el.props.has('render'))) pages.catchesRest = true;
      if (el.hasSpread) pages.isOpen = true;
      return;
    }
    const paths = given === true ? null : addressesIn(given);
    if (!paths) return void (isFromList(given) ? null : (pages.isOpen = true));
    const above = [];
    for (const { el: up } of paths.every(isWhole) ? [] : allAround(el)) {
      if (!isRoute(up) || !up.props.has('path')) continue;
      const p = addressesIn(up.props.get('path'));
      if (!p) return void (pages.isOpen = true);
      above.unshift(p[0]);
      if (isWhole(p[0])) break;
    }
    const shown = el.props.get('element') ?? el.props.get('component') ?? el.props.get('Component') ?? el.props.get('render');
    add(el.at, paths, { above: above.map((p) => p.replace(/\/?\*$/, '')), shows: shown && shown !== true ? src.getText(shown) : '' });
  }

  // <Route path={page.path} />, where the pages stand in a list
  const isFromList = (node) => {
    const n = unwrap(node);
    return n?.type === 'MemberExpression' && ADDRESS.test(propName(n) ?? '') && unwrap(n.object).type === 'Identifier' && taint.findVariable(unwrap(n.object))?.defs[0]?.type === 'Parameter' && (pages.linkProps.push(`route:${propName(n)}`), true);
  };

  const say = (el) => shortened(textOf(el).replace(/…/g, '').trim(), 40);
  const linkTo = (node, value, how, label = '') => {
    const paths = value && value !== true ? addressesIn(value) : null;
    if (!paths) {
      const n = unwrap(value === true ? null : value);
      if (n?.type === 'MemberExpression' && ADDRESS.test(propName(n) ?? '')) pages.linkProps.push(propName(n));
      if (n?.type === 'Identifier' && ADDRESS.test(n.name)) pages.linkProps.push(n.name);
      return;
    }
    for (const to of paths) if (/^\/(?!\/)/.test(to) && !to.includes('**')) pages.links.push({ to, line: node.loc.start.line, label, how });
  };

  function examine(node) {
    if (!isElement(node)) return;
    const el = elementOf(node);
    if (/^(?:Browser|Memory|Static)?Router$/.test(el.tag) || el.props.has('basename')) pages.base = addressesIn(el.props.get('basename'))?.[0] ?? pages.base;
    if (el.props.has('path') ? isRoute(el) : /^(?:Private|Protected|Public)?Route$/.test(el.tag)) routeFrom(el);
    // <Redirect to="/" /> at the end of a Switch takes every address that is left. One in a page of its own only sends some people on.
    if (/^(?:Redirect|Navigate)$/.test(el.tag) && (!el.props.has('from') || words(el, 'from') === '/') && [...allAround(el)].some(({ el: up }) => up.tag === 'Switch')) pages.catchesRest = true;
    if (el.props.has('to')) linkTo(el.at, el.props.get('to'), 'link', say(el));
    else if (el.props.has('href') && (el.tag === 'a' || /Link|Button|^[A-Z]/.test(el.tag))) linkTo(el.at, el.props.get('href'), el.tag === 'a' ? 'address' : 'link', say(el));
  }

  return {
    'JSXElement': examine,
    'CallExpression'(node) {
      examine(node);
      const name = calleeName(node) ?? '';
      const on = receiverOf(node);
      if (name === 'createBrowserRouter' || name === 'createHashRouter') {
        const options = unwrap(node.arguments[1]);
        const base = options?.type === 'ObjectExpression' ? options.properties.find((p) => keyName(p) === 'basename') : null;
        if (base) pages.base = addressesIn(base.value)?.[0] ?? pages.base;
      }
      if (!node.arguments.length || !(on ? GOES.test(name) && GOER.test(propName(on) ?? unwrap(on).name ?? '') : name === 'navigate' || (name === 'redirect' && pages.hasRouter))) return;
      const first = unwrap(node.arguments[0]);
      const given = first.type === 'ObjectExpression' ? first.properties.find((p) => /^(?:pathname|path)$/.test(keyName(p) ?? ''))?.value : first;
      if (given) linkTo(node, given, 'code');
    },
    // { path: '/about', element: <About /> } is a page, and { name: 'About', path: '/about' } an entry of a menu.
    'ObjectExpression'(node) {
      const props = new Map(node.properties.filter((p) => p.type === 'Property').map((p) => [keyName(p), p.value]));
      const path = props.get('path');
      if (path && [...props.keys()].some((k) => SHOWS.test(k)) && !(props.has('children') && !pages.hasRouter && !file.isBuilt && ![...props.keys()].some((k) => k !== 'children' && SHOWS.test(k)))) {
        if (props.has('errorElement') || props.has('ErrorBoundary')) pages.catchesRest = true;
        const paths = addressesIn(path);
        if (!paths) return void (pages.isOpen = true);
        const above = [];
        for (let n = paths.every(isWhole) ? null : node.parent; n; n = n.parent) {
          const up = n.type === 'ObjectExpression' ? n.properties.find((p) => p.type === 'Property' && keyName(p) === 'path') : null;
          if (!up) continue;
          const given = addressesIn(up.value);
          if (!given) return void (pages.isOpen = true);
          above.unshift(given[0]);
          if (isWhole(given[0])) break;
        }
        const shown = props.get('element') ?? props.get('component') ?? props.get('Component') ?? props.get('redirect') ?? props.get('redirectTo');
        add(node, paths, { above, rest: props.has('loadChildren'), shows: shown ? src.getText(shown) : '' });
        const alias = props.get('alias');
        if (alias) add(node, addressesIn(alias) ?? [], { above });
        return;
      }
      for (const [name, value] of props) {
        const to = ADDRESS.test(name ?? '') ? staticString(value) : null;
        if (to && /^\/(?!\/)/.test(to) && [...props.keys()].some((k) => k !== name && NAME.test(k ?? ''))) {
          const label = [...props].filter(([k]) => /^(?:name|label|title|text)$/.test(k ?? '')).map(([, v]) => staticString(v)).find(Boolean) ?? '';
          pages.lists.push({ to, line: value.loc.start.line, label: shortened(label, 40), prop: name });
        }
      }
    },
  };
}

// ---- The whole app

const IS_FILE = /\.[a-z\d]{2,5}$/i;
// These are often answered by the server, which can be another project.
const BY_SERVER = /^\/(?:api|auth|oauth2?|login\/oauth|graphql|uploads?|static|public|assets|images?|img|files?|media|storage|downloads?|docs|swagger|admin|sitemap|robots|favicon|_next|cdn-cgi|wp-\w+|ws|socket\.io)(?:\/|$)/i;
const LANGUAGE = /^(?::|\[)(?:lang|locale|lng|language|i18n)\]?\??$/i;
const SOURCE = String.raw`(?:src\/)?`;
// They make their pages out of files too, but each in a way of its own.
const OWN_WAY = ['@remix-run/dev', '@remix-run/react', '@react-router/dev', 'gatsby', 'expo-router', 'vite-plugin-pages', 'unplugin-vue-router', 'vike', 'vite-plugin-ssr', 'umi', '@tanstack/react-router', '@analogjs/platform', 'vitepress', 'vuepress', '@docusaurus/core'];

// The pages of tools that take every file in a folder as a page. Returns their addresses, or null.
function pagesByFile(project, root) {
  const inRoot = [...project.paths].filter((p) => p.startsWith(root)).map((p) => p.slice(root.length));
  const own = project.dependenciesOf(project.packages.find((p) => p.dir === root.replace(/\/$/, '')));
  const has = (name) => Object.hasOwn(own, name);
  if (OWN_WAY.some(has)) return [];
  const found = [];
  const take = (pattern, clean = (p) => p) => {
    for (const p of inRoot) {
      const m = pattern.exec(p);
      if (m) found.push(clean(m[1] ?? ''));
    }
  };
  if (has('next')) {
    take(new RegExp(`^${SOURCE}app\\/(.*?)\\/?(?:page|route)\\.(?:[jt]sx?|mdx?)$`), (p) => p.split('/').filter((s) => !/^\(.*\)$|^@/.test(s)).join('/').replace(/\(\.{1,3}\)/g, ''));
    take(new RegExp(`^${SOURCE}pages\\/(?!_|api\\/)(.*)\\.(?:[jt]sx?|mdx?)$`));
  } else if (has('nuxt')) take(new RegExp(`^(?:src\\/|app\\/)?pages\\/(.*)\\.(?:vue|[jt]sx?)$`));
  else if (has('@sveltejs/kit')) take(/^src\/routes\/(.*?)\/?\+(?:page|server)(?:@\w*)?\.(?:svelte|[jt]s)$/, (p) => p.split('/').filter((s) => !/^\(.*\)$/.test(s)).join('/'));
  else if (has('astro')) take(/^src\/pages\/(.*)\.(?:astro|mdx?|html|[jt]s)$/);
  else return null;
  return found.length ? found.map((p) => join([p.replace(/(?:^|\/)index$/, '')])) : null;
}

// '/shop/:id?', '/shop/[id]', '/files/*' and '**/edit' as patterns
function patternOf(path) {
  const parts = path.split('/').filter(Boolean).map((s) => {
    if (/^\*{1,2}$|^\[\[?\.\.\.|^:\w+(?:\(\.\*\)\*?|\*|\+)$/.test(s)) return '(?:\\/.*)?';
    if (/^:\w+(?:\([^)]*\))?\?$|^\[\[\w+\]\]$/.test(s)) return '(?:\\/[^/]+)?';
    if (/^[\w.~%-]+$/.test(s)) return `\\/${s.replace(/[.\\+*?^$()[\]{}|]/g, '\\$&')}`;
    return s.includes('**') ? '(?:\\/.*)?' : '\\/[^/]+';
  });
  return new RegExp(`^${parts.join('')}\\/?$`, 'i');
}

// The address stands behind a #, or the router only uses real addresses when it is told to.
const BEHIND_HASH = /\b(?:createHashRouter|HashRouter|createWebHashHistory)\b|\buseHash\s*:\s*(?:true|!0)|\bmode\s*:\s*["'`]hash["'`]|\blocation\.hash\.(?:substr|substring|slice)\(1\)/;
const OLD_VUE = /\bcase\s*["'`]abstract["'`]|\bnew VueRouter\(/;
const isPlainPath = (path) => /^\/[\w./~-]*\w$/.test(path) && !/\.\w{2,5}$/.test(path);

// The pages that the scripts of an app show by themselves, without asking the server: { paths, base, has(path) }, or null when nobody can tell.
export function ownPages(project) {
  const files = project.files.filter((f) => project.facts?.get(f.path)?.pages && !f.isTest);
  const all = files.map((f) => project.facts.get(f.path).pages);
  const routes = all.flatMap((p) => p.routes);
  if (!routes.length || !(all.some((p) => p.hasRouter) || files.some((f) => f.isBuilt))) return null;
  const isBehindHash = project.ask('pages behind a #', (code) => BEHIND_HASH.test(code) || (OLD_VUE.test(code) && !/\bmode\s*:\s*["'`]history["'`]/.test(code)));
  if (isBehindHash) return null;
  const patterns = routes.filter((r) => r.path !== '/').map((r) => patternOf(r.rest ? `${r.path}/*` : r.path));
  return {
    paths: [...new Set(routes.map((r) => r.path))].filter(isPlainPath),
    base: all.map((p) => p.base).find((b) => b && b !== '/')?.replace(/\/$/, '') ?? null,
    has: (path) => patterns.some((p) => p.test(path)),
  };
}

// The links in a template: <router-link to="/about">, <a routerLink="/about">, <NuxtLink to="/about">, <a href="/about">
export function linksInTemplate(page, textOf) {
  const links = [];
  for (const el of page.elements) {
    const by = ['to', 'routerlink'].find((k) => el.attrs[k]);
    const to = (by && !/^(?:track|animate\w*|stop)$/.test(el.tag) ? el.attrs[by] : el.tag === 'a' ? el.attrs.href : null)?.trim();
    if (to && /^\/(?!\/)/.test(to) && !/[{}$<%]/.test(to)) links.push({ to, line: el.line, label: shortened(textOf(el.node).replace(/\{\{[^}]*\}\}/g, '').trim(), 40), how: by ? 'link' : 'address' });
  }
  return links;
}

// inTemplates: file → the links that its template holds
export function findMissingPages(project, report, inTemplates = new Map()) {
  const roots = [...new Set([...project.paths].filter((p) => /(?:^|\/)package\.json$/.test(p)).map((p) => p.replace(/package\.json$/, '')))].sort((a, b) => b.length - a.length);
  const rootOf = (path) => roots.find((r) => path.startsWith(r)) ?? '';
  const apps = new Map();
  for (const file of project.files) {
    const own = project.facts?.get(file.path)?.pages;
    const links = inTemplates.get(file.path);
    if ((!own && !links?.length) || file.isTest || file.isExample) continue;
    const pages = { ...(own ?? noRoutes()), links: [...(own?.links ?? []), ...(links ?? [])] };
    const root = rootOf(file.path);
    if (!apps.has(root)) apps.set(root, []);
    apps.get(root).push({ file, pages });
  }
  for (const [root, files] of apps) {
    const byFile = project.origin === 'site' ? null : pagesByFile(project, root);
    if (byFile && !byFile.length) continue;
    const routes = files.flatMap(({ file, pages }) => pages.routes.map((r) => ({ ...r, file })));
    const hasRouter = files.some(({ pages }) => pages.hasRouter) || files.some(({ file }) => file.isBuilt);
    if (byFile ? files.some(({ file }) => /\bNextResponse\.rewrite\(|\bcreatePages\b/.test(file.text)) : !hasRouter || !routes.length || files.some(({ pages }) => pages.isOpen)) continue;
    // <Route path={page.path} />: the list with the pages has to be known.
    const isListed = files.some(({ pages }) => pages.linkProps.some((p) => p.startsWith('route:')));
    if (isListed && routes.length < 2) continue;
    const patterns = [];
    const addresses = byFile ?? routes.map((r) => (r.rest ? `${r.path}/*` : r.path));
    if (byFile) for (const { file } of files) if (/next\.config\.\w+$/.test(file.path)) for (const m of file.text.matchAll(/\bsource\s*:\s*['"`]([^'"`]+)['"`]/g)) addresses.push(m[1]);
    for (const a of addresses) {
      patterns.push(patternOf(a));
      const [first, ...rest] = a.split('/').filter(Boolean);
      if (first && LANGUAGE.test(first)) patterns.push(patternOf(`/${rest.join('/')}`));
    }
    const base = files.map(({ pages }) => pages.base).find((b) => b && b !== '/')?.replace(/\/$/, '') ?? null;
    const served = new Set((project.endpoints ?? []).map((e) => e.path.toLowerCase()));
    const isThere = (to, how) => {
      let path = to.split(/[?#]/)[0].replace(/\/+$/, '') || '/';
      if (how === 'address' && base) {
        if (!path.toLowerCase().startsWith(base.toLowerCase())) return true; // It leads out of this app.
        path = path.slice(base.length) || '/';
      }
      if (path === '/' || path === base || IS_FILE.test(path) || served.has(path.toLowerCase())) return true;
      if ((how === 'address' || how === 'code') && BY_SERVER.test(path)) return true;
      return patterns.some((p) => p.test(path));
    };
    const props = new Set(files.flatMap(({ pages }) => pages.linkProps));
    for (const { file, pages } of files) {
      const tell = (line, to, label, certainty) => report({ rule: 'broken-link', file: file.path, line, certainty, note: `${label ? `"${label}" leads to ${shortened(to, 60)}` : `It leads to ${shortened(to, 60)}`}, but the app has no page there` });
      for (const { to, line, label, how } of pages.links) if (!isThere(to, how)) tell(line, to, label, how === 'link' ? 'confirmed' : 'likely');
      for (const { to, line, label, prop } of pages.lists) if (props.has(prop) && !isThere(to, 'address')) tell(line, to, label, 'likely');
    }
    const first = routes[0];
    if (!byFile && !isListed && new Set(routes.map((r) => r.path)).size > 2 && !files.some(({ pages }) => pages.catchesRest)) report({ rule: 'no-lost-page', file: first.file.path, line: first.line, certainty: 'likely' });
  }
}
