// Follows an import to the file it loads, the way Node and common build tools do.
import { builtinModules } from 'node:module';

const EXTENSIONS = ['.js', '.jsx', '.ts', '.tsx', '.mjs', '.cjs', '.mts', '.cts', '.json', '.vue', '.svelte', '.astro', '.d.ts', '.css', '.scss', '.node', '.html'];
// TypeScript lets you write the name of the file that will be created.
const WRITTEN_AS = { '.js': ['.ts', '.tsx', '.jsx'], '.jsx': ['.tsx'], '.mjs': ['.mts'], '.cjs': ['.cts'] };
const BUILTIN = new Set(builtinModules);
// Names that build tools and runtimes provide. They are not packages.
const PROVIDED = /^(virtual:|astro:|bun:|cloudflare:|npm:|jsr:|https?:|data:|~|\$|#|@theme|@docusaurus\/|@site\/|@generated\/|vscode$|electron$|next\/|server-only$|client-only$|bun$)/;

export function packageName(module) {
  const parts = module.split('/');
  return module.startsWith('@') ? parts.slice(0, 2).join('/') : parts[0];
}

export function isBuiltin(module) {
  return module.startsWith('node:') || BUILTIN.has(module) || BUILTIN.has(module.split('/')[0]);
}

function join(dir, rel) {
  const out = dir ? dir.split('/') : [];
  for (const part of rel.split('/')) {
    if (part === '' || part === '.') continue;
    if (part === '..') {
      if (!out.length) return null; // Outside the project.
      out.pop();
    } else out.push(part);
  }
  return out.join('/');
}

// JSON with comments and trailing commas, as used by tsconfig.json.
export function looseJson(text) {
  // A text or comment that never ends takes all of the rest, so that it is searched only once.
  const clean = text.replace(/"(?:\\[\s\S]|[^"\\])*"?|\/\*(?:[\s\S]*?\*\/|[\s\S]*)|\/\/[^\n]*/g, (m) => (m.startsWith('"') ? m : '')).replace(/,(\s*[}\]])/g, '$1');
  try {
    return JSON.parse(clean);
  } catch {
    return null;
  }
}

// Shortcuts such as "@/" that the project defines, with the folder each one stands for.
function shortcuts(project) {
  const list = [];
  for (const file of project.files) {
    if (/^(ts|js)config(\.\w+)?\.json$/.test(file.name)) {
      const options = looseJson(file.text)?.compilerOptions;
      if (!options) continue;
      const base = join(file.dir, options.baseUrl ?? '.') ?? '';
      for (const [from, targets] of Object.entries(options.paths ?? {})) {
        for (const to of Array.isArray(targets) ? targets : []) {
          if (typeof to !== 'string') continue;
          const folder = join(base, to.replace(/\*$/, ''));
          if (folder !== null) list.push({ dir: file.dir, prefix: from.replace(/\*$/, ''), exact: !from.endsWith('*'), folder });
        }
      }
      if (options.baseUrl) list.push({ dir: file.dir, prefix: '', folder: base, soft: true });
    } else if (/^(vite|vitest|webpack|rspack|rsbuild|craco|next|nuxt|astro|svelte|quasar|vue|babel|metro)\.config\.\w+$|^\.babelrc/.test(file.name)) {
      for (const m of file.text.matchAll(/['"]?([@~#$][\w/-]*|[\w-]+)['"]?\s*:\s*(?:path\.resolve\(\s*(?:__dirname|import\.meta\.dirname)\s*,\s*|resolve\(\s*__dirname\s*,\s*|fileURLToPath\(\s*new URL\(\s*)?['"](\.{0,2}\/?[\w./-]+)['"]/g)) {
        const folder = join(file.dir, m[2]);
        if (folder !== null && /alias/.test(file.text)) list.push({ dir: file.dir, prefix: m[1], folder, soft: !/^[@~#$]/.test(m[1]) });
      }
    }
  }
  // Node's own way, in package.json: "imports": { "#models/*": "./app/models/*.js" }
  for (const { dir, json } of project.packages) {
    for (const [from, target] of Object.entries(json.imports && typeof json.imports === 'object' ? json.imports : {})) {
      const to = typeof target === 'string' ? target : target?.default ?? target?.import;
      const folder = typeof to === 'string' && to.startsWith('./') ? join(dir, to.replace(/\*.*$/, '')) : null;
      if (folder !== null) list.push({ dir, prefix: from.replace(/\*.*$/, ''), exact: !from.includes('*'), folder, soft: true });
    }
  }
  return list.sort((a, b) => b.prefix.length - a.prefix.length || b.dir.length - a.dir.length);
}

export function createResolver(project) {
  const { paths } = project;
  const folders = new Set();
  const lower = new Map();
  for (const p of paths) {
    lower.set(p.toLowerCase(), p);
    for (let cut = p.lastIndexOf('/'); cut > 0; cut = p.lastIndexOf('/', cut - 1)) folders.add(p.slice(0, cut));
  }
  const aliases = shortcuts(project);
  const ownNames = new Set(project.packages.map((p) => p.json.name).filter(Boolean));
  const isLeftOut = (path) => project.skippedFolders.some((f) => path === f.path || path.startsWith(`${f.path}/`)) || project.isIgnored(path) || project.isIgnored(`${path}/x`) || ['.ts', '.js', '.tsx', '.json'].some((e) => project.isIgnored(path + e)) || /(^|\/)(node_modules|dist|build|out|generated|__generated__|\.next|\.nuxt|\.svelte-kit)(\/|$)/.test(path);

  function candidates(path) {
    const list = path ? [path] : [];
    const ext = /\.[a-z]+$/i.exec(path)?.[0];
    for (const other of WRITTEN_AS[ext] ?? []) list.push(path.slice(0, -ext.length) + other);
    if (path) for (const e of EXTENSIONS) list.push(path + e);
    for (const e of EXTENSIONS) list.push(path ? `${path}/index${e}` : `index${e}`);
    return list;
  }

  function find(path) {
    const list = candidates(path);
    const exact = list.find((p) => paths.has(p));
    if (exact) return { kind: project.byPath.has(exact) ? 'file' : 'asset', path: exact };
    if (folders.has(path)) {
      const main = project.packages.find((p) => p.dir === path)?.json.main;
      const target = main ? join(path, main) : null;
      const found = target && target !== path ? find(target) : null;
      if (found) return found;
      // Its main file may only come to life when the package is built: "main": "dist/index.js"
      if (target && target !== path) return find(`${path}/src/index`) ?? (isLeftOut(target) || /(?:^|\/)(?:dist|build|lib|out|es|cjs|esm)\//.test(main) ? { kind: 'unknown' } : null);
    }
    const other = list.map((p) => lower.get(p.toLowerCase())).find(Boolean);
    if (other) return { kind: 'wrong-case', path: other };
    return null;
  }

  // Another package of the same project: '@shop/pay/server/hook' is packages/pay/server/hook.js. The answer has the name of the package.
  function ownPackage(name) {
    const own = project.packages.find((p) => p.json.name === packageName(name));
    const found = own?.dir ? find(join(own.dir, name.slice(own.json.name.length)) ?? '') : null;
    return found?.kind === 'file' ? { ...found, name: own.json.name } : { kind: 'own-package', name: packageName(name) };
  }

  return (from, module) => {
    const name = module.replace(/[?].*$/, '');
    if (!name || module.includes('!') || /[*{}]/.test(name)) return { kind: 'unknown' };
    const cut = from.lastIndexOf('/');
    const dir = cut < 0 ? '' : from.slice(0, cut);
    if (/^\.{1,2}(\/|$)/.test(name)) {
      const target = join(dir, name);
      if (target === null || /(?:^|\/)\+types\//.test(target)) return { kind: 'unknown' }; // React Router makes the files in "+types".
      return find(target) ?? { kind: isLeftOut(target) || project.incomplete ? 'unknown' : 'missing', path: target };
    }
    if (isBuiltin(name)) return { kind: 'builtin' };
    for (const a of aliases) {
      if (a.dir && !from.startsWith(`${a.dir}/`)) continue;
      if (a.exact ? name !== a.prefix : !name.startsWith(a.prefix)) continue;
      const rest = name.slice(a.prefix.length);
      if (!a.exact && a.prefix && !a.prefix.endsWith('/') && rest && !rest.startsWith('/')) continue;
      const target = join(a.folder, rest);
      const found = target === null ? null : find(target);
      if (found) return found;
      // The app's own package may have the same name as the shortcut: "@acme/common/src/dates"
      const own = project.packages.find((p) => p.json.name && p.json.name === packageName(name));
      if (own && find(join(own.dir, name.slice(own.json.name.length)) ?? '')) return ownPackage(name);
      if (!a.soft && a.prefix) return { kind: isLeftOut(target ?? '') || project.incomplete ? 'unknown' : 'missing', path: target };
    }
    if (PROVIDED.test(name) || /^@\//.test(name) || name.startsWith('/')) return { kind: 'unknown' };
    // A part of the project can leave a name open. The app that uses this part says in its tsconfig.json which file it stands for.
    for (const a of aliases) {
      if (a.soft || !a.prefix || !(a.exact ? name === a.prefix : name.startsWith(a.prefix))) continue;
      const found = find(join(a.folder, name.slice(a.prefix.length)) ?? '');
      if (found?.kind === 'file') return found;
    }
    if (ownNames.has(packageName(name))) return ownPackage(name);
    // require('src/orders'), with NODE_PATH set to the folder of the app
    if (name.includes('/') && !name.startsWith('@')) {
      const pkg = project.packageFor(from);
      const found = Object.hasOwn(project.dependenciesOf(pkg), packageName(name)) ? null : find(join(pkg?.dir ?? '', name) ?? '');
      if (found?.kind === 'file') return found;
    }
    return { kind: 'package', name: packageName(name) };
  };
}
