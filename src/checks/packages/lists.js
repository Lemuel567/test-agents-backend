// The package lists themselves: lock files, versions that are too loose, and licences.
import { reportListedLicences } from './licences.js';
import { npmProjects } from './locks.js';
import { findConflicts } from './partners.js';
import { pythonPackages } from './python.js';
import { npmPackages } from './read.js';

const LOCKS = ['package-lock.json', 'npm-shrinkwrap.json', 'yarn.lock', 'pnpm-lock.yaml', 'bun.lock', 'bun.lockb'];

export default {
  id: 'package-lists',
  surface: 'Package lists',
  fields: ['dependencies'],
  notApplicable: 'No package list for JavaScript, Python, PHP or Ruby was found.',
  applies: (project) => project.packages.length > 0 || project.all.some((f) => /(^|\/)(requirements[\w.-]*\.txt|pyproject\.toml|composer\.json|Gemfile|pubspec\.yaml|Cargo\.toml)$/i.test(f.path)),

  async run({ project, report }) {
    for (const { pkg, lock } of npmProjects(project)) {
      const { file } = pkg;
      const count = Object.keys({ ...pkg.json.dependencies, ...pkg.json.devDependencies }).length;
      if (!lock && count) report({ rule: 'no-lockfile', file: file.path, line: 1, certainty: project.origin === 'github' ? 'confirmed' : 'likely' });
      findConflicts(project, { pkg, lock }, report);
      const here = LOCKS.filter((l) => project.paths.has(pkg.dir ? `${pkg.dir}/${l}` : l));
      const tools = new Set(here.map((l) => (/^(package-lock|npm-shrinkwrap)/.test(l) ? 'npm' : l.startsWith('bun') ? 'bun' : l.split(/[-.]/)[0])));
      if (tools.size > 1) report({ rule: 'two-lockfiles', file: file.path, line: 1, certainty: 'confirmed', note: here.join(' and ') });
      for (const [name, range] of Object.entries({ ...pkg.json.devDependencies, ...pkg.json.dependencies })) {
        if (typeof range !== 'string' || !/^\s*(\*|x|latest|next|>=?\s*\d[\w.]*|)\s*$/.test(range)) continue;
        report({ rule: 'loose-version', file: file.path, line: file.lines.findIndex((l) => l.includes(`"${name}"`)) + 1, certainty: lock ? 'potential' : 'confirmed', note: `${name}: ${range.trim() || 'no version'}` });
      }
    }
    reportListedLicences(project, npmPackages(project), report);
    const hasPythonLock = project.all.some((f) => /(^|\/)(poetry\.lock|uv\.lock|pdm\.lock|Pipfile\.lock)$/.test(f.path));
    if (!hasPythonLock) for (const p of pythonPackages(project)) if (p.loose) report({ rule: 'loose-version', file: p.file, line: p.line, certainty: 'confirmed', note: `${p.name}: no version` });
    const others = [[/(^|\/)composer\.json$/, 'composer.lock'], [/(^|\/)Gemfile$/, 'Gemfile.lock']];
    for (const f of project.files) {
      for (const [name, lockName] of others) {
        if (!name.test(f.path) || f.isTest || project.paths.has(f.dir ? `${f.dir}/${lockName}` : lockName)) continue;
        if (!/"type"\s*:\s*"library"/.test(f.text) && /"require"|^[ \t]*gem\s/m.test(f.text)) report({ rule: 'no-lockfile', file: f.path, line: 1, certainty: project.origin === 'github' ? 'confirmed' : 'likely', note: `${lockName} is missing` });
      }
    }
  },
};
