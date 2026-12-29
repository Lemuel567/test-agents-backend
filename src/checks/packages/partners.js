// Packages that need another version of a package than the app has. npm stops with "ERESOLVE could not resolve" then, on every other computer.
import semver from 'semver';
import { json, lineOf } from './basics.js';

/** One entry for each app of the project: { pkg, lock } from npmProjects() */
export function findConflicts(project, { pkg, lock }, report) {
  // Yarn, pnpm and Bun only warn. A lock file further up belongs to several apps, which may each have versions of their own.
  if (!lock?.file || lock.dir !== pkg.dir || !/^(?:package-lock|npm-shrinkwrap)\.json$/.test(lock.file.name)) return;
  const here = pkg.dir ? `${pkg.dir}/` : '';
  if (project.all.some((f) => (f.path === `${here}.npmrc` || f.path === '.npmrc') && /^[ \t]*(?:legacy-peer-deps|force)[ \t]*=[ \t]*true\b/m.test(f.text))) return;
  const packages = json(lock.file).packages ?? {};
  const own = { ...pkg.json.dependencies, ...pkg.json.devDependencies };
  const changed = JSON.stringify(pkg.json.overrides ?? {});
  const found = [];
  for (const name of Object.keys(own)) {
    const wants = packages[`node_modules/${name}`]?.peerDependencies ?? {};
    for (const [other, range] of Object.entries(wants)) {
      const version = packages[`node_modules/${other}`]?.version;
      if (!Object.hasOwn(own, other) || !semver.valid(version) || !semver.validRange(range, true) || changed.includes(`"${name}"`) || changed.includes(`"${other}"`)) continue;
      if (!semver.satisfies(version, range, { loose: true, includePrerelease: true })) found.push({ name, version: packages[`node_modules/${name}`].version, other, has: version, range });
    }
  }
  if (!found.length) return;
  const says = project.all.some((f) => /readme|\.md$|docker|\.ya?ml$|\.toml$|vercel\.json$/i.test(f.path) && /--legacy-peer-deps|--force\b/.test(f.text));
  const [first] = found;
  const more = new Set(found.map((f) => f.name)).size - 1;
  report({
    rule: 'packages-do-not-fit', file: pkg.file.path, line: lineOf(pkg.file, `"${first.name}"`), certainty: 'confirmed', ...(says && { severity: 'low' }),
    note: `${first.name} ${first.version} needs ${first.other} ${first.range}, and the app has ${first.has}${more ? `. ${more} more ${more === 1 ? 'package does' : 'packages do'} not fit either` : ''}`,
  });
}
