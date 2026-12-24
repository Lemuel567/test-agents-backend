// Which npm packages an app uses, and in which version.
import semver from 'semver';
import { keepBest, lineOf, reach } from './basics.js';
import { npmProjects } from './locks.js';
import { isAlwaysTool, useOf } from './tools.js';

// Everything to look up on npm: { name, version, exact, dev, file, line, via }. `via` is the listed package that brings it in.
// `dev` is true for packages that the running app does without. Without a lock file, `version` is the lowest one that `range` allows and `exact` is false.
export const npmPackages = (project) => project.ask('npm-packages', () => findNpm(project)).map((p) => ({ ...p }));

function findNpm(project) {
  const out = new Map();
  const add = (item) => keepBest(out, `${item.name}@${item.version}`, item);
  const lists = new Map();
  for (const { pkg, lock } of npmProjects(project)) {
    const { optionalDependencies, dependencies, devDependencies = {} } = pkg.json;
    const normal = { ...optionalDependencies, ...dependencies };
    const listed = [...Object.entries(normal), ...Object.entries(devDependencies).filter(([name]) => !Object.hasOwn(normal, name))];
    const listOf = (name) => useOf(name, !Object.hasOwn(normal, name), project);
    if (lock?.packages) {
      const own = lists.get(lock) ?? lists.set(lock, new Map()).get(lock);
      const dir = pkg.dir.slice(lock.dir ? lock.dir.length + 1 : 0);
      for (const [name, range] of listed) {
        const id = lock.find(name, range, { dir, owner: typeof pkg.json.name === 'string' ? pkg.json.name : '' });
        const known = own.get(id);
        if (id && !known) own.set(id, { name, pkg, use: listOf(name) });
        else if (known?.use === 'tool') known.use = listOf(name);
      }
      continue;
    }
    for (const [name, range] of listed) {
      if (typeof range !== 'string' || !semver.validRange(range) || /^(\*|x|)$/.test(range.trim())) continue;
      const version = semver.minVersion(range)?.version;
      if (version) add({ name, version, range, exact: Boolean(semver.valid(range)), dev: listOf(name) === 'tool', direct: true, via: name, file: pkg.file.path, line: lineOf(pkg.file, `"${name}"`) });
    }
  }
  for (const [lock, own] of lists) {
    const names = new Map(lock.packages.map((p) => [p.id, p.name]));
    const ids = (use) => [...own].filter(([, x]) => x.use === use).map(([id]) => id);
    const needed = reach(ids('needed'), lock.parents, (id) => isAlwaysTool(names.get(id) ?? ''));
    const used = reach(ids('used'), lock.parents);
    const tools = reach(ids('tool'), lock.parents);
    const any = reach(own.keys(), lock.parents);
    for (const p of lock.packages) {
      const isDev = !needed.has(p.id) && !used.has(p.id) && (p.dev === true || any.has(p.id));
      const from = (isDev ? tools : needed).get(p.id) ?? used.get(p.id) ?? any.get(p.id);
      const listed = own.get(p.id);
      add({ name: p.name, version: p.version, licence: p.licence, exact: true, dev: isDev, direct: Boolean(listed), via: own.get(from)?.name ?? p.name, file: listed ? listed.pkg.file.path : lock.file.path, line: listed ? lineOf(listed.pkg.file, `"${listed.name}"`) : p.line });
    }
  }
  return [...out.values()].filter((p) => semver.valid(p.version));
}
