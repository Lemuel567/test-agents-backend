// Reads which packages an app uses, and in which version, from lock files and package lists of many languages.
import semver from 'semver';
import { looseJson } from '../../engine/resolve.js';

const json = (file) => looseJson(file.text) ?? {};
const lineOf = (file, text) => Math.max(1, file.lines.findIndex((l) => l.includes(text)) + 1);

// Finds the line of a package in its lock file without searching the whole text for each one.
function lineFinder(file, pattern) {
  let index = null;
  return (key) => {
    if (!index) {
      index = new Map();
      file.lines.forEach((l, i) => {
        const m = pattern.exec(l);
        if (m && !index.has(m[1])) index.set(m[1], i + 1);
      });
    }
    return index.get(key) ?? 1;
  };
}

// Each reader returns { packages: [{ name, version, dev, line }], parents: Map(name → Set(names that need it)) }.
function readNpmLock(file) {
  const lock = json(file);
  const packages = [];
  const parents = new Map();
  const needs = (parent, child) => (parents.get(child) ?? parents.set(child, new Set()).get(child)).add(parent);
  if (lock.packages && typeof lock.packages === 'object') {
    const line = lineFinder(file, /^\s*"((?:[^"]*\/)?node_modules\/[^"]+)"\s*:\s*\{/);
    for (const [key, p] of Object.entries(lock.packages)) {
      const at = key.lastIndexOf('node_modules/');
      if (at < 0 || !p || p.link) continue;
      const name = p.name ?? key.slice(at + 13);
      if (p.version) packages.push({ name, version: p.version, dev: Boolean(p.dev || p.devOptional), line: line(key), nested: key.indexOf('node_modules/') !== at });
      for (const child of Object.keys({ ...p.dependencies, ...p.optionalDependencies })) needs(name, child);
    }
  } else {
    const walk = (list, nested) => {
      for (const [name, p] of Object.entries(list ?? {})) {
        if (p?.version && semver.valid(p.version)) packages.push({ name, version: p.version, dev: Boolean(p.dev), line: 0, nested });
        for (const child of Object.keys(p?.requires ?? {})) needs(name, child);
        if (p?.dependencies) walk(p.dependencies, true);
      }
    };
    walk(lock.dependencies, false);
    const line = lineFinder(file, /^\s*"([^"]+)"\s*:\s*\{/);
    for (const p of packages) p.line = line(p.name);
  }
  return { packages, parents };
}

function readYarnLock(file) {
  const packages = [];
  const parents = new Map();
  let current = null;
  let inNeeds = false;
  file.lines.forEach((l, i) => {
    if (/^\S.*:\s*$/.test(l) && !l.startsWith('#')) {
      const m = /^"?((?:@[^@/"]+\/)?[^@"/]+)@/.exec(l);
      current = m && !/@(workspace|patch|link|portal|file):/.test(l) ? { name: m[1], line: i + 1 } : null;
      inNeeds = false;
    } else if (current) {
      const version = /^\s{2}version:?\s+"?([^"\s]+)"?/.exec(l);
      if (version) packages.push({ name: current.name, version: version[1], dev: null, line: current.line });
      if (/^\s{2}\w/.test(l)) inNeeds = /^\s{2}(optionalD|d)ependencies:/.test(l);
      const child = inNeeds && /^\s{4}"?((?:@[^@/"\s]+\/)?[^@"/\s:]+)"?:?\s/.exec(l);
      if (child) (parents.get(child[1]) ?? parents.set(child[1], new Set()).get(child[1])).add(current.name);
    }
  });
  return { packages, parents };
}

function readPnpmLock(file) {
  const packages = new Map();
  const parents = new Map();
  let section = '';
  let current = null;
  let inNeeds = false;
  file.lines.forEach((l, i) => {
    const top = /^(\w+):/.exec(l);
    if (top) section = top[1];
    if (!/^(packages|snapshots)$/.test(section)) return;
    const key = /^ {2}['"]?\/?((?:@[^/@\s'"]+\/)?[^/@\s'"(]+)[@/](\d[^\s'"():_]*)[^\n]*:\s*(\{\})?$/.exec(l);
    if (key) {
      current = { name: key[1], version: key[2], dev: null, line: i + 1 };
      const id = `${key[1]}@${key[2]}`;
      if (!packages.has(id)) packages.set(id, current);
      current = packages.get(id);
      inNeeds = false;
    } else if (current) {
      if (/^ {4}\w/.test(l)) inNeeds = /^ {4}(optionalD|d)ependencies:/.test(l);
      if (/^ {4}dev: true/.test(l)) current.dev = true;
      const child = inNeeds && /^ {6}['"]?((?:@[^/'"\s]+\/)?[^'"\s:/@]+)['"]?:/.exec(l);
      if (child) (parents.get(child[1]) ?? parents.set(child[1], new Set()).get(child[1])).add(current.name);
    }
  });
  return { packages: [...packages.values()], parents };
}

function readBunLock(file) {
  const packages = [];
  const parents = new Map();
  const line = lineFinder(file, /^\s*"([^"]+)"\s*:\s*\[/);
  for (const [key, entry] of Object.entries(json(file).packages ?? {})) {
    const m = /^((?:@[^/]+\/)?[^@]+)@(\d.*)$/.exec(entry?.[0] ?? '');
    if (!m) continue;
    packages.push({ name: m[1], version: m[2], dev: null, line: line(key) });
    for (const child of Object.keys(entry.find((e) => e && typeof e === 'object')?.dependencies ?? {})) (parents.get(child) ?? parents.set(child, new Set()).get(child)).add(m[1]);
  }
  return { packages, parents };
}

const NPM_LOCKS = [['package-lock.json', readNpmLock], ['npm-shrinkwrap.json', readNpmLock], ['pnpm-lock.yaml', readPnpmLock], ['yarn.lock', readYarnLock], ['bun.lock', readBunLock]];

function above(dir) {
  const list = [dir];
  while (dir) {
    const cut = dir.lastIndexOf('/');
    dir = cut < 0 ? '' : dir.slice(0, cut);
    list.push(dir);
  }
  return list;
}

const at = (dir, name) => (dir ? `${dir}/${name}` : name);

// Every package.json with the lock file that belongs to it, or null when there is none.
export function npmProjects(project) {
  const locks = new Map();
  return project.packages.filter((p) => !/(^|\/)(node_modules|templates?|fixtures?)\//.test(p.file.path) && !p.file.isTest).map((pkg) => {
    const found = above(pkg.dir).flatMap((dir) => NPM_LOCKS.map(([name, read]) => ({ file: project.byPath.get(at(dir, name)), read }))).find((l) => l.file);
    if (!found) return { pkg, lock: project.paths.has(at(pkg.dir, 'bun.lockb')) ? { unreadable: true } : null };
    if (!locks.has(found.file.path)) locks.set(found.file.path, { file: found.file, ...found.read(found.file) });
    return { pkg, lock: locks.get(found.file.path) };
  });
}

// Everything to look up on npm: { name, version, exact, dev, file, line, via }. `via` is the listed package that brings it in.
// Without a lock file, `version` is the lowest one that `range` allows and `exact` is false.
export function npmPackages(project) {
  const out = new Map();
  const projects = npmProjects(project);
  const add = (item) => {
    const key = `${item.name}@${item.version}`;
    const known = out.get(key);
    if (!known) out.set(key, item);
    else {
      known.dev &&= item.dev;
      if (item.direct && !known.direct) Object.assign(known, { direct: true, via: item.via, file: item.file, line: item.line });
    }
  };
  const lists = new Map();
  for (const { pkg, lock } of projects) {
    const normal = { ...pkg.json.optionalDependencies, ...pkg.json.dependencies };
    const dev = pkg.json.devDependencies ?? {};
    if (lock?.packages) {
      const group = lists.get(lock) ?? lists.set(lock, { normal: new Map(), dev: new Map() }).get(lock);
      for (const n of Object.keys(normal)) if (!group.normal.has(n)) group.normal.set(n, pkg);
      for (const n of Object.keys(dev)) if (!group.dev.has(n)) group.dev.set(n, pkg);
      continue;
    }
    for (const [name, range] of [...Object.entries(normal), ...Object.entries(dev)]) {
      if (typeof range !== 'string' || !semver.validRange(range) || /^(\*|x|)$/.test(range.trim())) continue;
      const version = semver.minVersion(range)?.version;
      if (version) add({ name, version, range, exact: Boolean(semver.valid(range)), dev: !(name in normal), direct: true, via: name, file: pkg.file.path, line: lineOf(pkg.file, `"${name}"`) });
    }
  }
  for (const [lock, { normal, dev }] of lists) {
    const reach = (names) => {
      // Which listed package leads to each package, nearest first.
      const children = new Map();
      for (const [child, from] of lock.parents) for (const p of from) (children.get(p) ?? children.set(p, []).get(p)).push(child);
      const via = new Map();
      let queue = [...names].map((n) => [n, n]);
      while (queue.length) {
        const next = [];
        for (const [name, top] of queue) {
          if (via.has(name)) continue;
          via.set(name, top);
          for (const c of children.get(name) ?? []) if (!via.has(c)) next.push([c, top]);
        }
        queue = next;
      }
      return via;
    };
    const fromNormal = reach(normal.keys());
    const fromDev = reach(dev.keys());
    for (const p of lock.packages) {
      const pkg = p.nested ? null : normal.get(p.name) ?? dev.get(p.name);
      const isDev = p.dev === true || (!fromNormal.has(p.name) && fromDev.has(p.name));
      const via = (isDev ? fromDev : fromNormal).get(p.name) ?? fromNormal.get(p.name) ?? fromDev.get(p.name) ?? p.name;
      add({ name: p.name, version: p.version, exact: true, dev: isDev, direct: Boolean(pkg), via, file: pkg ? pkg.file.path : lock.file.path, line: pkg ? lineOf(pkg.file, `"${p.name}"`) : p.line });
    }
  }
  return [...out.values()].filter((p) => semver.valid(p.version));
}

const pyName = (n) => n.toLowerCase().replace(/[-_.]+/g, '-');

// Python: { name, version, exact, direct, file, line }. A version of null means that none was written.
export function pythonPackages(project) {
  const out = [];
  const locks = project.all.filter((f) => /(^|\/)(poetry\.lock|uv\.lock|pdm\.lock)$/.test(f.path) && !f.isTest);
  const direct = new Set();
  for (const f of project.files) {
    if (f.name !== 'pyproject.toml' || f.isTest) continue;
    for (const m of f.text.matchAll(/^[ \t]*["']([A-Za-z][\w.-]*)(?:\[[^\]]*\])?\s*(?:==\s*([\w.!+-]+))?[^"'\n]*["']\s*,?\s*(?:#.*)?$/gm)) {
      direct.add(pyName(m[1]));
      if (m[2] && !locks.length) out.push({ name: pyName(m[1]), version: m[2], exact: true, direct: true, file: f.path, line: f.lineAt(m.index + m[0].indexOf(m[1])) });
    }
    for (const m of f.text.matchAll(/^\[tool\.poetry(?:\.group\.\w+)?\.(?:dev-)?dependencies\]\n([\s\S]*?)(?=^\[|$(?![\s\S]))/gm)) for (const l of m[1].matchAll(/^([A-Za-z][\w.-]*)\s*=/gm)) direct.add(pyName(l[1]));
  }
  for (const f of locks) {
    for (const m of f.text.matchAll(/^\[\[package\]\]\s*\nname = "([^"]+)"\s*\nversion = "([^"]+)"([\s\S]*?)(?=^\[\[package\]\]|$(?![\s\S]))/gm)) {
      if (/source = \{ (virtual|editable|directory|git)/.test(m[3].slice(0, 200))) continue;
      out.push({ name: pyName(m[1]), version: m[2], exact: true, direct: direct.has(pyName(m[1])), file: f.path, line: f.lineAt(m.index) });
    }
  }
  for (const f of project.all) {
    if (f.name === 'Pipfile.lock') {
      const lock = json(f);
      for (const [name, p] of Object.entries({ ...lock.develop, ...lock.default })) if (/^==/.test(p?.version ?? '')) out.push({ name: pyName(name), version: p.version.slice(2), exact: true, direct: true, file: f.path, line: lineOf(f, `"${name}"`) });
    }
    if (!/(^|\/)(requirements[\w.-]*|constraints)\.(txt|in)$|(^|\/)requirements\/[\w.-]+\.txt$/i.test(f.path) || f.isTest) continue;
    f.lines.forEach((l, i) => {
      const m = /^\s*([A-Za-z][\w.-]*)(?:\[[^\]]*\])?\s*(?:(===?|>=|<=|~=|>|<|!=)\s*([\w.*!+-]+))?/.exec(l.replace(/\s+#.*$/, ''));
      if (!m || /^\s*(-|#|https?:|git\+)/.test(l) || / @ /.test(l)) return;
      out.push({ name: pyName(m[1]), version: /^===?$/.test(m[2] ?? '') && !/\*/.test(m[3]) ? m[3] : null, loose: !m[2], exact: true, direct: true, file: f.path, line: i + 1 });
    });
  }
  const seen = new Set();
  return out.filter((p) => {
    const key = `${p.name}@${p.version}`;
    return !seen.has(key) && seen.add(key);
  });
}

// Other languages, with the names OSV uses for them.
const OTHER = [
  ['Packagist', /(^|\/)composer\.lock$/, (f) => {
    const lock = json(f);
    const line = lineFinder(f, /^\s*"name":\s*"([^"]+)"/);
    return [...(lock.packages ?? []), ...(lock['packages-dev'] ?? []).map((p) => ({ ...p, dev: true }))].map((p) => ({ name: p.name, version: String(p.version ?? '').replace(/^v/, ''), dev: Boolean(p.dev), line: line(p.name) }));
  }],
  ['RubyGems', /(^|\/)Gemfile\.lock$/i, (f) => [...f.text.matchAll(/^ {4}([\w.-]+) \((\d[^)\s]*)\)/gm)].map((m) => ({ name: m[1], version: m[2].replace(/-(x86|arm|aarch|java|universal|x64).*$/, ''), line: f.lineAt(m.index) }))],
  ['Go', /(^|\/)go\.mod$/, (f) => [...f.text.matchAll(/^[ \t]*(?:require\s+)?([\w.-]+\.[a-z]+\/[^\s]+)\s+v(\d[^\s/]*)/gm)].map((m) => ({ name: m[1], version: m[2].replace(/\+incompatible$/, ''), line: f.lineAt(m.index + m[0].indexOf(m[1])) }))],
  ['crates.io', /(^|\/)Cargo\.lock$/i, (f) => [...f.text.matchAll(/^name = "([^"]+)"\s*\nversion = "([^"]+)"\s*\nsource = "registry/gm)].map((m) => ({ name: m[1], version: m[2], line: f.lineAt(m.index) }))],
  ['Maven', /(^|\/)pom\.xml$/, (f) => {
    const values = Object.fromEntries([...f.text.matchAll(/<([\w.-]+)>([^<]+)<\/\1>/g)].map((m) => [m[1], m[2]]));
    return [...f.text.matchAll(/<dependency>\s*([\s\S]*?)<\/dependency>/g)].map((m) => {
      const get = (tag) => new RegExp(`<${tag}>([^<]+)</${tag}>`).exec(m[1])?.[1].replace(/\$\{([^}]+)\}/, (_, k) => values[k] ?? '').trim();
      return { name: `${get('groupId')}:${get('artifactId')}`, version: get('version'), dev: get('scope') === 'test', line: f.lineAt(m.index) };
    });
  }],
  ['Maven', /(^|\/)build\.gradle(\.kts)?$/, (f) => [...f.text.matchAll(/\b(\w*(?:implementation|api|compile|runtimeOnly)\w*)\s*\(?\s*["']([\w.-]+:[\w.-]+):([\w.-]+)["']/gi)].map((m) => ({ name: m[2], version: m[3], dev: /test/i.test(m[1]), line: f.lineAt(m.index) }))],
  ['NuGet', /\.(cs|fs|vb)proj$|(^|\/)packages\.config$|(^|\/)Directory\.Packages\.props$/, (f) => [...f.text.matchAll(/<(?:PackageReference|PackageVersion|package)\s+[^<>]{0,300}?(?:Include|id)="([^"<>]+)"[^<>]{0,300}?[Vv]ersion="(\d[^"]*)"/g)].map((m) => ({ name: m[1], version: m[2], line: f.lineAt(m.index) }))],
  ['Pub', /(^|\/)pubspec\.lock$/, (f) => [...f.text.matchAll(/^ {2}(\w+):\n((?: {4,}.*\n?)+)/gm)].map((m) => ({ name: m[1], version: /version: "([^"]+)"/.exec(m[2])?.[1], dev: /direct dev/.test(m[2]), line: f.lineAt(m.index), skip: /source: (sdk|path|git)/.test(m[2]) })).filter((p) => !p.skip)],
];

export function otherPackages(project) {
  const out = [];
  for (const f of project.all) {
    if (f.isTest) continue;
    for (const [ecosystem, name, read] of OTHER) {
      if (!name.test(f.path)) continue;
      for (const p of read(f)) if (p.name && /^\d/.test(p.version ?? '')) out.push({ ecosystem, dev: false, direct: true, exact: true, file: f.path, ...p });
    }
  }
  const seen = new Set();
  return out.filter((p) => {
    const key = `${p.ecosystem}:${p.name}@${p.version}`;
    return !seen.has(key) && seen.add(key);
  });
}
