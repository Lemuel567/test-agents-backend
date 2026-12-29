// How the files fit together: missing files, circles, files nobody loads, and packages that are used but not listed.
import { isBuiltin } from '../../engine/resolve.js';
import { findForgottenFiles } from './kept-files.js';
import { pythonLinks } from './python-links.js';

const ENTRY_NAME = /^(index|main|app|server|start|worker|sw|service-?worker|cli|bin|setup|bootstrap|entry[\w-]*|middleware|instrumentation|proxy|knexfile|ormconfig|gulpfile|gruntfile|jakefile|plopfile|hygen|commitlint\w*|ecosystem[\w.-]*|_app|_document|_layout|background|content|popup|options|preload|electron|expo-env|next-env|env|global|globals|types?|setupTests|reportWebVitals|manifest|robots|sitemap|polyfills?|seed\w*|migrat\w*)$/i;
const ENTRY_PATH = /(^|\/)(pages|app|routes|api|functions|scripts?|bin|tools?|tasks?|cron|jobs|migrations?|seed(er)?s?|commands|plugins|public|static|supabase|netlify|workers?|config|layouts|content|server\/(api|routes|middleware|plugins)|composables|\.[\w-]+)\//i;
export const isEntryName = (name) => ENTRY_NAME.test(name.replace(/\.\w+$/, ''));
const CONFIG_NAME = /(^\.)|\.config\.|\.d\.[mc]?ts$|rc\.[cm]?js$/;
// Used by tools rather than by code, or needed by another package at run time.
const SILENT_PACKAGE = /^(@types\/|eslint|prettier|typescript$|ts-node$|tsx$|nodemon$|husky$|lint-staged$|concurrently$|cross-env$|rimraf$|postcss|autoprefixer$|tailwindcss|@tailwindcss\/|sass|less$|node-sass$|@babel\/|babel-|webpack|vite|rollup|esbuild|@vitejs\/|@swc\/|parcel|gulp|grunt|jest|vitest|mocha|chai|cypress|@playwright\/|playwright|@testing-library\/|msw$|pg$|pg-hstore$|mysql2?$|sqlite3$|better-sqlite3$|tedious$|mariadb$|oracledb$|react-dom$|react-scripts$|react-native|expo|next$|@next\/|nuxt$|sharp$|encoding$|bufferutil$|utf-8-validate$|aws-crt$|@prisma\/client$|prisma$|tslib$|core-js$|regenerator-runtime$|zone\.js$|@angular\/|rxjs$|@nestjs\/|reflect-metadata$|serve$|pm2$|dotenv|source-map-support$|install$|npm$|yarn$|pnpm$|@fontsource|workbox|@expo\/|@emotion\/|ajv$|graphql$|kysely$|ts-loader$|css-loader$|style-loader$|file-loader$|html-webpack-plugin$|patch-package$|postinstall|supertest$|@swc|@capacitor\/|cordova)/;

const FOLLOWED = /^(JavaScript|TypeScript|Vue|Svelte|Astro|Python)$/;
// "cp server/main.js build/server/main.js": the file runs in another folder, next to files that are only made then.
function isCopied(project, path) {
  const dir = project.packageFor(path)?.dir ?? '';
  const inside = dir ? path.slice(dir.length + 1) : path;
  const copied = project.ask('copied files', () => new Set(project.all.filter((f) => /\.sh$|^package\.json$|^[Mm]akefile$/.test(f.name))
    .flatMap((f) => [...f.text.matchAll(/\b(?:cp|cpy|cpx|copyfiles)[ \t]+(?:-[\w-]+[ \t]+)*["']?(?:\.\/)?([\w./-]+\.[cm]?[jt]sx?)\b/g)].map((m) => m[1]))));
  return copied.has(inside);
}

const NOT_PROGRAMS = /^(CSS|HTML|Templates|SQL|Shell scripts)$/;

export default {
  id: 'structure',
  surface: 'How the files fit together',
  fields: ['reliability', 'architecture', 'dependencies'],
  notApplicable: 'The app has no program code.',
  applies: (project) => project.files.some((f) => f.isCode),

  async run({ project, report, note }) {
    const facts = project.facts ?? new Map();
    const edges = new Map(); // path → Map(target → line)
    const loaded = new Set();
    const usedPackages = new Map(); // package.json path → names

    for (const [path, f] of facts) {
      const file = project.byPath.get(path);
      const links = new Map();
      edges.set(path, links);
      for (const { source, line, names } of f.imports) {
        const found = project.resolve(path, source);
        const typeOnly = names.includes('type');
        if (found.kind === 'file' || found.kind === 'asset') {
          loaded.add(found.path);
          // Another package of the same project (with a name) counts as a package here.
          if (found.kind === 'file' && !found.name && found.path !== path && !typeOnly && !links.has(found.path)) links.set(found.path, line);
        } else if (found.kind === 'wrong-case') {
          loaded.add(found.path);
          report({ rule: 'wrong-case-import', file: path, line, certainty: 'confirmed', note: `It says "${source}", but the file is "${found.path.split('/').at(-1)}"` });
        } else if (found.kind === 'missing') {
          if (isCopied(project, path)) continue;
          const text = file.lines[line - 1] ?? '';
          const guarded = /\btry\b/.test(file.lines.slice(Math.max(0, line - 4), line).join(' ')) || /\?\?|\|\||catch/.test(text);
          report({ rule: 'broken-import', file: path, line, certainty: guarded ? 'potential' : typeOnly ? 'likely' : 'confirmed', note: `"${source}" is not in the project` });
        } else if (found.kind === 'package') {
          const pkg = project.packageFor(path);
          if (pkg) (usedPackages.get(pkg.file.path) ?? usedPackages.set(pkg.file.path, new Map()).get(pkg.file.path)).set(found.name, { path, line, typeOnly, isTest: file.isTest });
        }
      }
    }
    // Pages load scripts too.
    for (const page of project.files) {
      if (!/^(html|php|template)$/.test(page.lang)) continue;
      for (const m of page.text.matchAll(/<(?:script|link)\b[^>]*?\b(?:src|href)=["']([^"'#?]+)/gi)) {
        const target = m[1].replace(/^\//, '');
        for (const root of ['', `${page.dir}/`, 'public/', 'static/', `${page.dir}/public/`]) {
          const found = project.resolve(root ? `${root}x` : 'x', `./${target}`);
          if (found.path && found.kind === 'file') {
            loaded.add(found.path);
            break;
          }
        }
      }
    }

    for (const [path, links] of pythonLinks(project)) edges.set(path, links);
    const main = project.languageStats().find((l) => !NOT_PROGRAMS.test(l.name));
    if (main && !FOLLOWED.test(main.name)) note(`SENTINEL cannot follow which ${main.name} files load each other, so circles and unused files were not looked for there.`, { incomplete: true, where: ['architecture'] });

    project.loadedFiles = loaded;
    if (project.incomplete) note('The app was too large to read completely, so missing and unused files are not reported.');
    else {
      findUnused(project, facts, loaded, report);
      findMissingPackages(project, usedPackages, report);
    }
    findCircles(edges, report);
    findHeavyFiles(project, edges, report);
    findForgottenFiles(project, report);
  },
};

function findCircles(edges, report) {
  let counter = 0;
  const index = new Map();
  const low = new Map();
  const stack = [];
  const onStack = new Set();
  const groups = [];
  // Tarjan's algorithm, without recursion so that deep projects do not overflow the stack.
  for (const start of edges.keys()) {
    if (index.has(start)) continue;
    const work = [{ node: start, next: [...(edges.get(start)?.keys() ?? [])], at: 0 }];
    index.set(start, counter);
    low.set(start, counter++);
    stack.push(start);
    onStack.add(start);
    while (work.length) {
      const top = work.at(-1);
      if (top.at < top.next.length) {
        const to = top.next[top.at++];
        if (!edges.has(to)) continue;
        if (!index.has(to)) {
          index.set(to, counter);
          low.set(to, counter++);
          stack.push(to);
          onStack.add(to);
          work.push({ node: to, next: [...edges.get(to).keys()], at: 0 });
        } else if (onStack.has(to)) low.set(top.node, Math.min(low.get(top.node), index.get(to)));
        continue;
      }
      work.pop();
      if (work.length) low.set(work.at(-1).node, Math.min(low.get(work.at(-1).node), low.get(top.node)));
      if (low.get(top.node) === index.get(top.node)) {
        const group = [];
        let node;
        do {
          node = stack.pop();
          onStack.delete(node);
          group.push(node);
        } while (node !== top.node);
        if (group.length > 1) groups.push(group);
      }
    }
  }
  for (const group of groups) {
    const circle = shortestCircle(group, edges);
    const names = [...circle, circle[0]].map((p) => p.split('/').at(-1));
    report({
      rule: 'circular-imports', file: circle[0], line: edges.get(circle[0]).get(circle[1]) ?? 1, certainty: 'confirmed',
      note: `${names.join(' → ')}${group.length > circle.length ? ` (${group.length} files are tied together here)` : ''}`,
    });
  }
}

function shortestCircle(group, edges) {
  const inside = new Set(group);
  let best = null;
  for (const start of [...group].sort().slice(0, 40)) {
    const from = new Map([[start, null]]);
    const queue = [start];
    search: while (queue.length) {
      const node = queue.shift();
      for (const to of edges.get(node).keys()) {
        if (to === start) {
          const path = [];
          for (let n = node; n !== null; n = from.get(n)) path.unshift(n);
          if (!best || path.length < best.length) best = path;
          break search;
        }
        if (inside.has(to) && !from.has(to)) {
          from.set(to, node);
          queue.push(to);
        }
      }
    }
    if (best?.length === 2) break;
  }
  return best ?? group;
}

function findUnused(project, facts, loaded, report) {
  // Files that are found by name while the app runs cannot be followed.
  if (/require\.context\(|import\.meta\.glob|fs\.readdirSync\([\s\S]{0,300}require\(|glob(?:Sync)?\([\s\S]{0,200}(?:require|import)\(/.test(project.codeText)) return;
  if (![...facts.values()].some((f) => f.imports.some((i) => i.source.startsWith('.') || i.source.startsWith('@/')))) return;
  const mains = new Set(project.packages.flatMap((p) => JSON.stringify([p.json.main, p.json.module, p.json.browser, p.json.exports, p.json.bin, p.json.scripts, p.json.types]).match(/[\w./-]+\.\w+/g) ?? []).map((m) => m.split('/').at(-1)));
  for (const [path, f] of facts) {
    const file = project.byPath.get(path);
    if (!file || loaded.has(path) || file.isTest || file.isExample || !/^(javascript|typescript|vue|svelte)$/.test(file.lang)) continue;
    const base = file.name.replace(/\.\w+$/, '');
    if (ENTRY_NAME.test(base) || CONFIG_NAME.test(file.name) || ENTRY_PATH.test(path) || mains.has(file.name) || !file.dir) continue;
    // Pages, commands and models are often loaded by name.
    if (f.routes.some((r) => r.next || r.nest) || project.all.some((other) => other !== file && other.text.includes(base))) continue;
    report({ rule: 'unused-file', file: path, line: 1, certainty: 'potential' });
  }
}

// Whether the lock file says that the package gets installed anyway, because another one needs it. pnpm keeps such packages out of reach.
function comesAlong(project, pkg, name) {
  const near = [pkg.dir, ''].map((dir) => (dir ? `${dir}/` : ''));
  const npm = near.map((dir) => project.byPath.get(`${dir}package-lock.json`)).find(Boolean);
  if (npm) return npm.text.includes(`"node_modules/${name}"`);
  const yarn = near.map((dir) => project.byPath.get(`${dir}yarn.lock`)).find(Boolean);
  return Boolean(yarn && new RegExp(`^"?${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}@`, 'm').test(yarn.text));
}

function findMissingPackages(project, used, report) {
  const workspaceRoot = project.packages.find((p) => p.json.workspaces || project.byPath.has(p.dir ? `${p.dir}/pnpm-workspace.yaml` : 'pnpm-workspace.yaml'));
  const others = project.all.filter((f) => f.name !== 'package.json' && f.lang !== 'lock' && !/(^|\/)(package-lock|npm-shrinkwrap)\.json$|pnpm-lock\.yaml$/.test(f.path));
  for (const pkg of project.packages) {
    const own = project.dependenciesOf(pkg);
    const above = project.packages.filter((p) => p !== pkg && (p.dir === '' || pkg.dir.startsWith(`${p.dir}/`))).map((p) => project.dependenciesOf(p));
    const names = used.get(pkg.file.path) ?? new Map();
    for (const [name, use] of names) {
      const listed = [own, ...above].some((d) => Object.hasOwn(d, name) || Object.hasOwn(d, `@types/${name.replace(/^@(.+)\/(.+)$/, '$1__$2')}`));
      if (listed || use.isTest || (name === '@jest/globals' && [own, ...above].some((d) => Object.keys(d).some((x) => /(?:^|[-/])jest(?:$|-)/.test(x)))) || use.typeOnly || name === pkg.json.name || !/^(@[\w.-]+\/)?[\w.-]+$/.test(name) || isBuiltin(name)) continue;
      if (comesAlong(project, pkg, name)) {
        report({ rule: 'borrowed-dependency', file: use.path, line: use.line, certainty: 'confirmed', note: `${name} is not in ${pkg.file.path}` });
        continue;
      }
      report({ rule: 'missing-dependency', group: name, file: use.path, line: use.line, certainty: workspaceRoot ? 'likely' : 'confirmed', note: `${name} is not in ${pkg.file.path}`, title: `"${name}" is used but is not on the package list`, fix: `Run "npm install ${name}" in the folder that holds ${pkg.file.path}.` });
    }
    // Packages on the list that nothing mentions.
    const everywhere = new Set([...used.values()].flatMap((m) => [...m.keys()]));
    for (const name of Object.keys(pkg.json.dependencies ?? {})) {
      if (everywhere.has(name) || SILENT_PACKAGE.test(name)) continue;
      const scripts = JSON.stringify({ ...pkg.json, dependencies: null, devDependencies: null, optionalDependencies: null, peerDependencies: null });
      if (scripts.includes(name) || others.some((f) => f.text.includes(name))) continue;
      const line = pkg.file.lines.findIndex((l) => l.includes(`"${name}"`)) + 1;
      report({ rule: 'unused-dependency', file: pkg.file.path, line, certainty: 'potential', note: name });
    }
  }
}

function findHeavyFiles(project, edges, report) {
  for (const [path, links] of edges) {
    const file = project.byPath.get(path);
    if (links.size > 25 && !file.isTest && !/^(index|main|app|router|routes)\b/i.test(file.name)) report({ rule: 'knows-too-much', file: path, line: 1, certainty: 'confirmed', note: `It loads ${links.size} other files from this app` });
  }
  const code = project.files.filter((f) => f.isCode && !f.isTest && !f.isExample).map((f) => ({ f, lines: f.lines.filter((l) => l.trim()).length }));
  const total = code.reduce((n, c) => n + c.lines, 0);
  const largest = code.sort((a, b) => b.lines - a.lines)[0];
  if (largest && largest.lines > 600 && largest.lines > total * 0.6) report({ rule: 'one-big-file', file: largest.f.path, line: 1, certainty: 'confirmed', note: `${new Intl.NumberFormat('en-US').format(largest.lines)} of the app's ${new Intl.NumberFormat('en-US').format(total)} lines of code are here` });
}
