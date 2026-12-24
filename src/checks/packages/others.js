// Which packages an app in PHP, Ruby, Go, Rust, Java, Kotlin, C#, Dart or Swift uses, with the names that the OSV database has for them.
import { json, keepBest, lineFinder, reach } from './basics.js';
import { jarsOf } from './jars.js';
import { gradleLists, gradleLock, mavenList, springBootOf } from './java.js';
import { replaceParts } from '../text/reading.js';

const isVersion = (v) => v?.length < 80 && /^\d+(?:\.\d+)*(?:[-+._]?[A-Za-z0-9][\w.+-]*)?$/.test(v);
const listIn = (value) => (Array.isArray(value) ? value : []);
const beside = (project, file, name) => project.byPath.get(file.dir ? `${file.dir}/${name}` : name);

// Says who needs whom: needs(parents, 'rails', 'actionpack').
function needs(parents, parent, child) {
  (parents.get(child) ?? parents.set(child, new Set()).get(child)).add(parent);
}

function composer(file, project) {
  const lock = json(file);
  const own = json(beside(project, file, 'composer.json') ?? { text: '{}' });
  const line = lineFinder(file, /^\s*"name":\s*"([^"]+)"/);
  const parents = new Map();
  const list = [...listIn(lock.packages), ...listIn(lock['packages-dev']).map((p) => ({ ...p, dev: true }))].filter((p) => p?.name);
  const packages = list.map((p) => {
    for (const child of Object.keys(p.require ?? {})) if (child.includes('/')) needs(parents, p.name, child);
    return { name: p.name, version: String(p.version ?? '').replace(/^v/, ''), dev: Boolean(p.dev), line: line(p.name), abandoned: p.abandoned, licence: p.license };
  });
  return { packages, parents, normal: Object.keys(own.require ?? {}), dev: Object.keys(own['require-dev'] ?? {}) };
}

// vendor/composer/installed.json: what Composer put into the folder. Older versions of it write a list without anything around it.
function installed(file, project) {
  const all = json(file);
  const list = listIn(Array.isArray(all) ? all : all.packages);
  const dev = new Set(listIn(all['dev-package-names']));
  const beforeVendor = file.dir.split('/').slice(0, -2).join('/');
  return composer({ ...file, dir: beforeVendor, lines: file.lines, text: JSON.stringify({ packages: list.filter((p) => !dev.has(p?.name)), 'packages-dev': list.filter((p) => dev.has(p?.name)) }) }, project);
}

// The gems that a Gemfile only wants while developing or testing.
function devGems(file) {
  const out = new Set();
  const blocks = [];
  for (const l of file?.lines ?? []) {
    const code = l.replace(/#.*$/, '');
    const group = /^[ \t]*group[ \t(]+([:"'\w].*)\bdo[ \t]*$/.exec(code);
    if (group) blocks.push(!/:(?!development\b|test\b)\w+/.test(group[1]));
    else if (/\bdo\b[ \t]*(?:\|[^|]*\|[ \t]*)?$/.test(code)) blocks.push(blocks.at(-1) ?? false);
    else if (/^\s*end\b/.test(code)) blocks.pop();
    const gem = /^\s*gem\s+['"]([\w.-]+)['"](.*)$/.exec(code);
    if (gem && (blocks.at(-1) || /\bgroups?:\s*(?::(?:development|test)\b|\[\s*(?::(?:development|test)\b[\s,]*)+\])/.test(gem[2]))) out.add(gem[1]);
  }
  return out;
}

function bundler(file, project) {
  const packages = [];
  const parents = new Map();
  const listed = [];
  let part = '';
  let current = null;
  file.lines.forEach((l, i) => {
    if (/^\S/.test(l)) part = l.trim();
    const gem = /^ {4}([\w.-]+) \((\d[^)\s]*)\)/.exec(l);
    if (gem) {
      current = gem[1];
      packages.push({ name: gem[1], version: gem[2].replace(/-(x86|arm|aarch|java|universal|x64).*$/, ''), line: i + 1, isLocal: part === 'PATH' || part === 'GIT' });
    } else if (current && /^ {6}[\w.-]+/.test(l)) needs(parents, current, l.trim().split(' ')[0]);
    if (part === 'DEPENDENCIES' && /^ {2}\S/.test(l)) listed.push(l.trim().split(/[\s!(]/)[0]);
  });
  const dev = devGems(beside(project, file, 'Gemfile'));
  return { packages: packages.filter((p) => !p.isLocal), parents, normal: listed.filter((n) => !dev.has(n)), dev: listed.filter((n) => dev.has(n)) };
}

function goModules(file) {
  // Versions that are only left out or replaced
  const text = replaceParts(file.text, /^(?:exclude|retract|replace)[ \t]*\(/gm, /\)/g, (part) => part.replace(/[^\n]/g, ' '));
  return { packages: [...text.matchAll(/^[ \t]*(?:require\s+)?([\w.-]+\.[a-z]+\/[^\s]+)\s+v(\d[^\s/]*)([^\n]*)/gm)].map((m) => ({ name: m[1], version: m[2].replace(/\+incompatible$/, ''), direct: !/\/\/\s*indirect/.test(m[3]), line: file.lineAt(m.index + m[0].indexOf(m[1])) })) };
}

function cargo(file, project) {
  const packages = [];
  const parents = new Map();
  const normal = new Set();
  for (const m of file.text.matchAll(/^\[\[package\]\]\s*\nname = "([^"]+)"\s*\nversion = "([^"]+)"([^[]*(?:\[(?!\[)[^[]*)*)/gm)) {
    const isPublic = /^source = "registry/m.test(m[3]);
    const children = [...(/^dependencies = \[([^\]]*)\]/m.exec(m[3])?.[1] ?? '').matchAll(/"([\w-]+)/g)].map((c) => c[1]);
    if (isPublic) packages.push({ name: m[1], version: m[2], line: file.lineAt(m.index + m[0].indexOf('name =')) });
    for (const child of children) if (isPublic) needs(parents, m[1], child); else normal.add(child);
  }
  const isDev = new Map(); // From every Cargo.toml: false when a package is also used in the app itself.
  for (const f of project.all) {
    if (f.name !== 'Cargo.toml') continue;
    let part = '';
    for (const l of f.lines) {
      const head = /^\s*\[([^\]]+)\]/.exec(l);
      if (head) part = head[1];
      if (part.startsWith('workspace.')) continue; // Only a list of versions
      const name = head ? /dependencies\.([\w-]+)$/.exec(part)?.[1] : /dependencies$/.test(part) ? /^\s*([\w-]+)\s*(?:\.[\w-]+\s*)?=/.exec(l)?.[1] : null;
      if (name) isDev.set(name, /(?:dev|build)-dependencies/.test(part) && isDev.get(name) !== false);
    }
  }
  return { packages, parents, normal: [...normal].filter((n) => !isDev.get(n)), dev: [...normal].filter((n) => isDev.get(n)) };
}

const isTool = (f) => /(?:^|[./])(?:test|tests|spec|benchmarks?)(?:s|proj)?(?:[./]|$)|Tests?\.\w+proj$/i.test(f.path);

// Versions can stand in a setting of these files: $(JsonVersion)
const nugetSettings = new WeakMap();
function nugetSetting(project, name) {
  if (!nugetSettings.has(project)) {
    const found = new Map();
    for (const f of project.all) if (/\.(?:props|targets|\w+proj)$/.test(f.path)) for (const m of f.text.matchAll(/<(\w+)>([^<>]{1,80})<\/\1>/g)) if (!found.has(m[1])) found.set(m[1], m[2].trim());
    nugetSettings.set(project, found);
  }
  return nugetSettings.get(project).get(name);
}

function nugetList(file, project) {
  const packages = [];
  for (const m of file.text.matchAll(/<(?:PackageReference|PackageVersion|GlobalPackageReference|package)\s([^<>]{1,600}?)(\/?)>/g)) {
    const name = /\b(?:Include|Update|id)="([^"<>]+)"/.exec(m[1])?.[1];
    const inside = m[2] ? '' : file.text.slice(m.index + m[0].length, m.index + m[0].length + 400).split(/<\/(?:PackageReference|PackageVersion)>/)[0];
    const version = /\bversion="([^"]+)"/i.exec(m[1])?.[1] ?? /<Version>([^<]+)<\/Version>/.exec(inside)?.[1];
    if (name) packages.push({ name, version: version?.replace(/\$\((\w+)\)/g, (all, key) => nugetSetting(project, key) ?? all).replace(/^\[([^,\]]+)\]$/, '$1'), dev: /\bPrivateAssets="all"/i.test(m[1] + inside) || isTool(file), line: file.lineAt(m.index) });
  }
  return { packages };
}

function nugetLock(file) {
  const packages = [];
  const parents = new Map();
  const line = lineFinder(file, /^\s*"([^"]+)"\s*:\s*\{/);
  for (const list of Object.values(json(file).dependencies ?? {})) {
    for (const [name, p] of Object.entries(list ?? {})) {
      for (const child of Object.keys(p?.dependencies ?? {})) needs(parents, name, child);
      if (p?.resolved && p.type !== 'Project') packages.push({ name, version: p.resolved, dev: isTool(file), direct: p.type !== 'Transitive', line: line(name) });
    }
  }
  return { packages, parents };
}

function pub(file) {
  const packages = [...file.text.matchAll(/^ {2}(\w+):\n((?: {4,}[^\n]*\n?)+)/gm)].filter((m) => !/source: (sdk|path|git)/.test(m[2]))
    .map((m) => ({ name: m[1], version: /version: "([^"]+)"/.exec(m[2])?.[1], dev: /direct dev/.test(m[2]), direct: !/dependency: "?transitive/.test(m[2]), line: file.lineAt(m.index) }));
  return { packages };
}

function swift(file) {
  const all = json(file);
  const line = lineFinder(file, /^\s*"(?:location|repositoryURL)"\s*:\s*"([^"]+)"/);
  return { packages: listIn(all.pins ?? all.object?.pins).map((p) => {
    const address = String(p?.location ?? p?.repositoryURL ?? '');
    return { name: address.replace(/^(?:https?:\/\/|ssh:\/\/)?(?:[\w.-]+@)?/, '').replace(/^([\w.-]+):/, '$1/').replace(/\.git\/?$|\/$/, ''), version: p?.state?.version ?? undefined, line: line(address) };
  }).filter((p) => p.name) };
}

const LISTS = [
  ['Packagist', /(^|\/)composer\.lock$/, composer],
  ['Packagist', /(^|\/)vendor\/composer\/installed\.json$/, installed],
  ['RubyGems', /(^|\/)(?:Gemfile|gems)\.lock$/i, bundler],
  ['Go', /(^|\/)go\.mod$/, goModules],
  ['crates.io', /(^|\/)Cargo\.lock$/i, cargo],
  ['Maven', /(^|\/)pom\.xml$/, mavenList],
  ['Maven', /(^|\/)[\w.-]+\.gradle(\.kts)?$|(^|\/)gradle\/[\w.-]+\.versions\.toml$/, gradleLists],
  ['Maven', /(^|\/)gradle\.lockfile$/, gradleLock],
  ['NuGet', /\.(cs|fs|vb)proj$|(^|\/)packages\.config$|(^|\/)Directory\.(Packages|Build)\.props$/, nugetList],
  ['NuGet', /(^|\/)packages\.lock\.json$/, nugetLock],
  ['Pub', /(^|\/)pubspec\.lock$/, pub],
  ['SwiftURL', /(^|\/)Package\.resolved$/, swift],
];

const known = new WeakMap();

// { packages, open, springBoot, unknown }. `open` holds the packages whose version is not in any list, `unknown` the copies in the app that do not say what they are.
export function otherLists(project) {
  if (!known.has(project)) known.set(project, collect(project));
  return known.get(project);
}
export const otherPackages = (project) => otherLists(project).packages;

function collect(project) {
  const found = new Map();
  const open = new Map();
  const add = (p) => keepBest(found, `${p.ecosystem}:${p.name}@${p.version}`, p);
  for (const c of project.copied) if (c.name && isVersion(c.version)) add({ ecosystem: 'Packagist', name: c.name, version: c.version, exact: true, direct: true, dev: false, via: c.name, file: c.file, line: c.line, copied: c.folder || '.', label: c.label, isSystem: c.isSystem, abandoned: c.abandoned, licence: c.licence });
  const jars = jarsOf(project);
  for (const p of jars.packages) if (isVersion(p.version)) add(p);
  for (const f of [...project.all, ...project.copies]) {
    if (f.isTest || f.isExample) continue;
    for (const [ecosystem, name, read] of LISTS) {
      if (!name.test(f.path)) continue;
      const { packages, parents = new Map(), normal = [], dev = [] } = read(f, project);
      const fromNormal = reach(normal, parents);
      const fromDev = reach(dev, parents);
      const listed = new Set([...normal, ...dev]);
      for (const p of packages) {
        if (!p.name || typeof p.name !== 'string') continue;
        const isDev = Boolean(p.dev) || (!fromNormal.has(p.name) && fromDev.has(p.name));
        const via = (isDev ? fromDev : fromNormal).get(p.name) ?? p.name;
        const item = { ecosystem, exact: true, direct: listed.size ? listed.has(p.name) : true, via, file: f.path, ...p, dev: isDev };
        if (isVersion(p.version)) add(item);
        else if (!open.has(`${f.path}:${p.name}`)) open.set(`${f.path}:${p.name}`, item);
      }
    }
  }
  const packages = [...found.values()];
  const have = new Set(packages.map((p) => `${p.ecosystem}:${p.name}`));
  return { packages, open: [...open.values()].filter((p) => !have.has(`${p.ecosystem}:${p.name}`)), springBoot: springBootOf(project), unknown: [...project.copied.filter((c) => c.isUnknown && c.name).map((c) => c.label), ...jars.unknown] };
}
