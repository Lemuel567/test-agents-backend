// Reads the lock files of npm, Yarn, pnpm and Bun.
// An app can hold several versions of one package, so each copy has an id of its own. A reader returns
// { packages: [{ id, name, version, dev, line, licence }], parents: Map(id → Set(ids that need it)), find(name, range, { dir, owner }) → id }.
// dir and owner: the folder and the name of the package.json that asks for it.
import semver from 'semver';
import { json, lineFinder } from './basics.js';

function links() {
  const parents = new Map();
  return { parents, add: (child, parent) => child && (parents.get(child) ?? parents.set(child, new Set()).get(child)).add(parent) };
}

// npm: the path says who gets which copy. Each package takes the nearest one, from its own folder upwards.
const above = (dir) => dir.slice(0, Math.max(0, dir.lastIndexOf('node_modules/') - 1));

function readNpmLock(file) {
  const lock = json(file);
  const copies = new Map();
  if (lock.packages && typeof lock.packages === 'object') {
    const line = lineFinder(file, /^\s*"((?:[^"]*\/)?node_modules\/[^"]+)"\s*:\s*\{/);
    for (const [id, p] of Object.entries(lock.packages)) {
      const at = id.lastIndexOf('node_modules/');
      if (at < 0 || !p) continue;
      const peers = Object.keys(p.peerDependencies ?? {}).filter((n) => !p.peerDependenciesMeta?.[n]?.optional);
      copies.set(id, { id, name: p.name ?? id.slice(at + 13), version: p.link ? null : p.version, dev: Boolean(p.dev || p.devOptional), line: line(id), licence: p.license, needs: [...Object.keys({ ...p.dependencies, ...p.optionalDependencies }), ...peers] });
    }
  } else {
    const line = nextLine(file);
    const walk = (list, dir, depth) => {
      for (const [name, p] of Object.entries(list ?? {})) {
        if (!p || typeof p !== 'object') continue;
        const id = `${dir}node_modules/${name}`;
        copies.set(id, { id, name, version: semver.valid(p.version) && p.version, dev: Boolean(p.dev), line: line(name), needs: Object.keys(p.requires ?? {}) });
        if (p.dependencies && depth < 50) walk(p.dependencies, `${id}/`, depth + 1);
      }
    };
    walk(lock.dependencies, '', 0);
  }
  const find = (name, range, { dir = '' } = {}) => {
    for (let at = dir; ; at = above(at)) {
      const id = `${at ? `${at}/` : ''}node_modules/${name}`;
      if (copies.has(id)) return id;
      if (!at) return undefined;
    }
  };
  const { parents, add } = links();
  for (const p of copies.values()) for (const name of p.needs) add(find(name, null, { dir: p.id }), p.id);
  return { packages: [...copies.values()].filter((p) => p.version), parents, find };
}

// Old lock files of npm repeat a name for each copy, so the lines are found in the order of the file.
function nextLine(file) {
  const first = lineFinder(file, /^\s*"([^"]+)"\s*:\s*\{/);
  let at = 0;
  let misses = 0;
  return (name) => {
    for (let i = at; misses < 20 && i < file.lines.length; i++) {
      if (!file.lines[i].includes(`"${name}": {`)) continue;
      at = i + 1;
      return at;
    }
    misses++;
    return first(name);
  };
}

// The copy that fits a range best, where the lock file does not say it.
function chooser(packages) {
  const byName = new Map();
  for (const p of packages) (byName.get(p.name) ?? byName.set(p.name, []).get(p.name)).push(p);
  return (name, range) => {
    const list = byName.get(name) ?? [];
    const best = list.length > 1 && semver.validRange(range) && semver.maxSatisfying(list.map((p) => p.version), range);
    return (list.find((p) => p.version === best) ?? list[0])?.id;
  };
}

const withoutQuotes = (text) => text.replace(/^["']|["']$/g, '');

// Yarn: the first line of each package names the ranges that lead to it: semver@^6.0.0, semver@^6.3.0:
const asked = (name, range) => `${name}@${range}`.replace('@npm:', '@');

function readYarnLock(file) {
  const copies = new Map();
  const ranges = new Map();
  const needs = [];
  let current = null;
  let inNeeds = false;
  file.lines.forEach((l, i) => {
    if (/^\S.*:\s*$/.test(l) && !l.startsWith('#')) {
      const list = l.trim().slice(0, -1).split(',').map((s) => withoutQuotes(s.trim()));
      const m = /^((?:@[^@/]+\/)?[^@/]+)@(?:npm:((?:@[^@/]+\/)?[^@/]+)@)?/.exec(list[0]);
      current = m && !/@(workspace|patch|link|portal|file):/.test(l) ? { name: m[2] ?? m[1], list, line: i + 1 } : null;
      inNeeds = false;
    } else if (current) {
      const version = /^\s{2}version:?\s+"?([^"\s]+)"?/.exec(l)?.[1];
      if (version) {
        current.id = `${current.name}@${version}`;
        if (!copies.has(current.id)) copies.set(current.id, { id: current.id, name: current.name, version, dev: null, line: current.line });
        for (const range of current.list) ranges.set(range.replace('@npm:', '@'), current.id);
      }
      if (/^\s{2}\w/.test(l)) inNeeds = /^\s{2}(optionalD|d)ependencies:/.test(l);
      else if (inNeeds && current.id && /^\s{4}\S/.test(l)) {
        const [name, ...range] = l.trim().split(' ');
        needs.push([current.id, withoutQuotes(name.replace(/:$/, '')), withoutQuotes(range.join(' ').trim())]);
      }
    }
  });
  const choose = chooser(copies.values());
  const find = (name, range) => ranges.get(asked(name, range)) ?? choose(name, range);
  const { parents, add } = links();
  for (const [id, name, range] of needs) add(find(name, range), id);
  return { packages: [...copies.values()], parents, find };
}

// pnpm: every package names the exact versions that it gets.
function readPnpmLock(file) {
  const copies = new Map();
  const needs = [];
  const listed = new Map(); // 'apps/web axios' → the version that this app gets
  let section = '';
  let folder = '';
  let name = '';
  let current = null;
  let inNeeds = false;
  file.lines.forEach((l, i) => {
    const top = /^(\w+):/.exec(l);
    if (top) section = top[1];
    if (/^(importers|dependencies|devDependencies|optionalDependencies)$/.test(section)) {
      const [, spaces, key, value] = /^( {2,8})['"]?([^'"\s:]+)['"]?:(.*)$/.exec(l) ?? [];
      const depth = spaces ? spaces.length - (section === 'importers' ? 6 : 2) : NaN;
      if (depth === -4) folder = key === '.' ? '' : key;
      else if (depth === 0) name = key;
      if ((depth === 2 && key === 'version') || (depth === 0 && value.trim())) listed.set(`${folder} ${name}`, versionIn(value));
      return;
    }
    if (!/^(packages|snapshots)$/.test(section)) return;
    const key = /^ {2}['"]?\/?((?:@[^/@\s'"]+\/)?[^/@\s'"(]+)[@/](\d[^\s'"():_]*)[^\n]*:\s*(\{\})?$/.exec(l);
    if (key) {
      const id = `${key[1]}@${key[2]}`;
      current = copies.get(id) ?? copies.set(id, { id, name: key[1], version: key[2], dev: null, line: i + 1 }).get(id);
      inNeeds = false;
    } else if (current) {
      if (/^ {4}\w/.test(l)) inNeeds = /^ {4}(optionalD|d)ependencies:/.test(l);
      if (/^ {4}dev: true/.test(l)) current.dev = true;
      const child = inNeeds && /^ {6}['"]?((?:@[^/'"\s]+\/)?[^'"\s:/@]+)['"]?:/.exec(l);
      if (child) needs.push([current.id, child[1], versionIn(l.slice(child[0].length))]);
    }
  });
  const choose = chooser(copies.values());
  const exact = (child, version) => {
    const other = /^\/?((?:@[^/@]+\/)?[^/@]+)[@/](\d.*)$/.exec(version); // Under another name: /string-width@4.2.3
    const id = other ? `${other[1]}@${other[2]}` : `${child}@${version}`;
    return copies.has(id) ? id : undefined;
  };
  const { parents, add } = links();
  for (const [id, child, version] of needs) add(exact(child, version) ?? choose(child, version), id);
  const find = (child, range, { dir = '' } = {}) => exact(child, listed.get(`${dir} ${child}`) ?? '') ?? choose(child, range);
  return { packages: [...copies.values()], parents, find };
}
// 1.2.3 in: '1.2.3(react@19.0.0)' or 1.2.3_react@19.0.0
const versionIn = (text) => withoutQuotes(text.trim()).split(/[(_]/)[0];

// Bun: "a/b" is the copy of b that a gets. Without one, it gets the common one.
function readBunLock(file) {
  const copies = new Map();
  const line = lineFinder(file, /^\s*"([^"]+)"\s*:\s*\[/);
  for (const [id, entry] of Object.entries(json(file).packages ?? {})) {
    const m = /^((?:@[^/]+\/)?[^@]+)@(\d.*)$/.exec(entry?.[0] ?? '');
    if (!m) continue;
    const { dependencies, optionalDependencies, peerDependencies, optionalPeers = [] } = entry.find((e) => e && typeof e === 'object') ?? {};
    const peers = Object.keys(peerDependencies ?? {}).filter((n) => !optionalPeers.includes?.(n));
    copies.set(id, { id, name: m[1], version: m[2], dev: null, line: line(id), needs: [...Object.keys({ ...dependencies, ...optionalDependencies }), ...peers] });
  }
  const find = (name, range, { owner = '' } = {}) => {
    const path = owner.match(/(?:@[^/]+\/)?[^/]+/g) ?? [];
    for (let i = Math.min(path.length, 50); i >= 0; i--) {
      const id = [...path.slice(0, i), name].join('/');
      if (copies.has(id)) return id;
    }
    return undefined;
  };
  const { parents, add } = links();
  for (const p of copies.values()) for (const name of p.needs) add(find(name, null, { owner: p.id }), p.id);
  return { packages: [...copies.values()], parents, find };
}

const LOCKS = [['package-lock.json', readNpmLock], ['npm-shrinkwrap.json', readNpmLock], ['pnpm-lock.yaml', readPnpmLock], ['yarn.lock', readYarnLock], ['bun.lock', readBunLock]];

function upwards(dir) {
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
export const npmProjects = (project) => project.ask('npm-projects', () => {
  const locks = new Map();
  return project.packages.filter((p) => !/(^|\/)(node_modules|templates?|fixtures?)\//.test(p.file.path) && !p.file.isTest).map((pkg) => {
    const found = upwards(pkg.dir).flatMap((dir) => LOCKS.map(([name, read]) => ({ dir, file: project.byPath.get(at(dir, name)), read }))).find((l) => l.file);
    if (!found) return { pkg, lock: project.paths.has(at(pkg.dir, 'bun.lockb')) ? { unreadable: true } : null };
    if (!locks.has(found.file.path)) locks.set(found.file.path, { file: found.file, dir: found.dir, ...found.read(found.file) });
    return { pkg, lock: locks.get(found.file.path) };
  });
});
