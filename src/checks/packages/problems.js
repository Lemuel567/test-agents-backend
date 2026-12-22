// Looks up each package version in the public databases of known security problems, and checks how well kept it is.
import semver from 'semver';
import { cvssScore, severityForScore } from '../../engine/cvss.js';
import { npmPackages, npmProjects, otherPackages, pythonPackages } from './read.js';
import { eachOf, getJson, npmVersions, SERVICES } from './services.js';

const ORDER = ['info', 'low', 'medium', 'high', 'critical'];
const worse = (a, b) => (ORDER.indexOf(a) >= ORDER.indexOf(b) ? a : b);
const WORDS = { moderate: 'medium', medium: 'medium', low: 'low', high: 'high', critical: 'critical', none: 'info', info: 'info' };
// Text from outside is shown as plain words only, and never long.
const plain = (text, max = 160) => {
  const one = String(text ?? '').replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2066-\u2069]+/g, ' ').replace(/\s+/g, ' ').trim();
  return one.length > max ? `${one.slice(0, max - 1)}…` : one;
};
const link = (url) => (/^https:\/\/(github\.com|osv\.dev|nvd\.nist\.gov)\//.test(url ?? '') ? url : null);

export default {
  id: 'package-problems',
  surface: 'Known problems in packages',
  fields: ['dependencies'],
  isEssential: true,
  notApplicable: 'No package list was found, so there are no packages to look up.',
  applies: (project) => npmPackages(project).length > 0 || pythonPackages(project).length > 0 || otherPackages(project).length > 0,

  async run({ project, report, note, signal, services = SERVICES, online = true }) {
    if (!online) throw new Error('Online lookups are switched off.');
    const failed = new Set();
    const problems = [];
    await Promise.all([
      lookUpNpm(project, { problems, report, note, signal, services, failed }),
      lookUpPython(project, { problems, report, note, signal, services, failed }),
      lookUpOthers(project, { problems, note, signal, services, failed }),
    ]);
    reportProblems(problems, report);
    if (failed.size) {
      const list = [...failed];
      const reached = problems.length > 0 || list.length < 1;
      const message = `${list.join(' and ')} could not be reached, so not every package was looked up.`;
      if (!reached && failed.has('The npm registry') && !pythonPackages(project).length && !otherPackages(project).length) throw new Error('The npm registry could not be reached.');
      note(message, { incomplete: true });
    }
  },
};

// The newest version named in a range such as "<1.2.3" that holds the installed version.
function fixedIn(range, version) {
  try {
    const set = new semver.Range(range, { includePrerelease: true }).set.find((s) => s.every((c) => c.test(version)));
    const upper = set?.find((c) => c.operator === '<' || c.operator === '<=');
    if (!upper) return null;
    return { version: upper.semver.version, after: upper.operator === '<=' };
  } catch {
    return null;
  }
}

async function lookUpNpm(project, { problems, report, note, signal, services, failed }) {
  const packages = npmPackages(project);
  if (!packages.length) return;
  const inAddress = (name) => name.replace('/', '%2f');
  // The newest versions by name, such as { latest: '3.1.0' }. Null when there is no such package.
  const known = new Map();
  const tagsOf = (name) => {
    if (!known.has(name)) known.set(name, getJson(`${services.npm}/-/package/${inAddress(name)}/dist-tags`, { signal }));
    return known.get(name);
  };
  // Without a lock file, look up the version that a fresh install would bring in.
  const open = packages.filter((p) => !p.exact);
  if (open.length) {
    await eachOf(open, 12, async (p) => {
      const latest = (await tagsOf(p.name))?.latest;
      if (!latest) return;
      const newest = semver.satisfies(latest, p.range) ? latest : semver.maxSatisfying(await npmVersions(`${services.npm}/${inAddress(p.name)}`, { signal }) ?? [], p.range);
      if (newest) p.version = newest;
    }, () => failed.add('The npm registry'));
    note('Some packages have no lock file, so the newest version that your list allows was looked up. The one you have installed may be older.');
  }
  const versions = {};
  for (const p of packages) (versions[p.name] ??= new Set()).add(p.version);
  const names = Object.keys(versions);
  const chunks = [];
  for (let i = 0; i < names.length; i += 600) chunks.push(names.slice(i, i + 600));
  const answers = await eachOf(chunks, 3, (chunk) => getJson(`${services.npm}/-/npm/v1/security/advisories/bulk`, { signal, body: Object.fromEntries(chunk.map((n) => [n, [...versions[n]]])) }), () => failed.add('The npm registry'));
  for (const answer of answers) {
    for (const [name, advisories] of Object.entries(answer ?? {})) {
      for (const p of packages.filter((x) => x.name === name)) {
        const hits = (Array.isArray(advisories) ? advisories : []).filter((a) => {
          try {
            return semver.satisfies(p.version, a.vulnerable_versions, { includePrerelease: true });
          } catch {
            return false;
          }
        });
        if (!hits.length) continue;
        problems.push({
          ecosystem: 'npm', package: p,
          list: hits.map((a) => ({ id: /GHSA-[\w-]+/.exec(a.url ?? '')?.[0] ?? String(a.id), title: plain(a.title), severity: WORDS[a.severity] ?? 'high', score: a.cvss?.score || null, vector: a.cvss?.vectorString || null, url: link(a.url), fix: fixedIn(a.vulnerable_versions, p.version) })),
        });
      }
    }
  }

  // How well kept the packages on the list are.
  const isPrivate = project.all.some((f) => f.name === '.npmrc' && /registry\s*=/.test(f.text) && !/registry\.npmjs\.org/.test(f.text));
  const listed = packages.filter((p) => p.direct).slice(0, 250);
  const notFound = new Set();
  await eachOf(listed, 12, async (p) => {
    const tags = await tagsOf(p.name);
    if (!tags) {
      notFound.add(p);
      return;
    }
    const message = (await getJson(`${services.npm}/${inAddress(p.name)}/${encodeURIComponent(p.version)}`, { signal }))?.deprecated;
    if (message && typeof message === 'string') report({ rule: 'deprecated-package', file: p.file, line: p.line, certainty: 'confirmed', note: `${p.name}: ${plain(message, 140)}` });
    const { latest } = tags;
    if (semver.valid(latest) && semver.major(latest) > semver.major(p.version)) report({ rule: 'outdated-package', file: p.file, line: p.line, certainty: 'confirmed', note: `${p.name} ${p.version} → ${latest}` });
  }, () => failed.add('The npm registry'));
  if (failed.size) return;
  const own = new Set(project.packages.map((p) => p.json.name));
  const candidates = [...notFound];
  // Packages without a lock file entry, whose version could not be read, are looked up too.
  for (const { pkg, lock } of npmProjects(project)) {
    if (!lock?.packages) continue;
    const known = new Set(lock.packages.map((p) => p.name));
    for (const [name, range] of Object.entries(project.dependenciesOf(pkg))) {
      if (known.has(name) || !semver.validRange(range) || Object.hasOwn(pkg.json.peerDependencies ?? {}, name) || Object.hasOwn(pkg.json.optionalDependencies ?? {}, name)) continue;
      if (candidates.length < 30 && (await tagsOf(name).catch(() => ({}))) === null) candidates.push({ name, file: pkg.file.path, line: pkg.file.lines.findIndex((l) => l.includes(`"${name}"`)) + 1 });
    }
  }
  for (const p of candidates) {
    if (own.has(p.name) || isPrivate) continue;
    if (p.name.startsWith('@')) note(`${p.name} is not on the public npm registry. That is normal if it is a private package of yours.`);
    else report({ rule: 'package-not-found', group: p.name, file: p.file, line: p.line, certainty: 'confirmed', title: `The package "${p.name}" does not exist`, note: `${p.name} is not on the npm registry` });
  }
}

async function lookUpPython(project, { problems, report, note, signal, services, failed }) {
  const all = pythonPackages(project);
  const pinned = all.filter((p) => p.version);
  if (!all.length) return;
  if (pinned.length > 400) note(`Only 400 of the ${pinned.length} Python packages were looked up.`);
  await eachOf(pinned.slice(0, 400), 12, async (p) => {
    const info = await getJson(`${services.pypi}/pypi/${encodeURIComponent(p.name)}/${encodeURIComponent(p.version)}/json`, { signal });
    if (!info?.vulnerabilities?.length) return;
    // The same problem is often listed under several names.
    const groups = [];
    for (const v of info.vulnerabilities) {
      if (v.withdrawn) continue;
      const ids = [v.id, ...(v.aliases ?? [])];
      const known = groups.filter((g) => ids.some((id) => g.ids.has(id)));
      const merged = { ids: new Set([...ids, ...known.flatMap((g) => [...g.ids])]), items: [...known.flatMap((g) => g.items), v] };
      groups.splice(0, groups.length, ...groups.filter((g) => !known.includes(g)), merged);
    }
    const list = await Promise.all(groups.map(async (g) => {
      const id = [...g.ids].find((x) => x.startsWith('GHSA-')) ?? g.items[0].id;
      const record = await osvRecord(services, 'PyPI', id, signal);
      const about = readOsv(record, p.name);
      const fixes = g.items.flatMap((v) => v.fixed_in ?? []).filter(Boolean);
      return { id, title: about.title || plain(g.items.map((v) => v.summary).find(Boolean) ?? firstSentence(g.items[0].details)), severity: about.severity, score: about.score, vector: about.vector, url: about.url, fix: fixes[0] ? { version: fixes[0] } : about.fix };
    }));
    if (list.length) problems.push({ ecosystem: 'PyPI', package: { ...p, via: p.name }, list });
  }, () => failed.add('PyPI'));

  const seen = new Set();
  await eachOf(all.filter((p) => p.direct && !seen.has(p.name) && seen.add(p.name)).slice(0, 200), 12, async (p) => {
    const info = await getJson(`${services.pypi}/pypi/${encodeURIComponent(p.name)}/json`, { signal });
    if (!info) {
      report({ rule: 'package-not-found', group: p.name, file: p.file, line: p.line, certainty: 'confirmed', title: `The package "${p.name}" does not exist`, note: `${p.name} is not on PyPI` });
      return;
    }
    if ((info.info?.classifiers ?? []).some((c) => /Inactive/.test(c))) report({ rule: 'deprecated-package', file: p.file, line: p.line, certainty: 'confirmed', note: `${p.name}: marked as inactive by its authors` });
    const latest = semver.coerce(info.info?.version);
    const used = semver.coerce(p.version);
    if (used && latest && semver.major(latest) > semver.major(used) && semver.major(used) < 2000) report({ rule: 'outdated-package', file: p.file, line: p.line, certainty: 'confirmed', note: `${p.name} ${p.version} → ${plain(info.info.version, 20)}` });
  }, () => failed.add('PyPI'));
}

async function lookUpOthers(project, { problems, note, signal, services, failed }) {
  const packages = otherPackages(project);
  if (!packages.length) return;
  const chunks = [];
  for (let i = 0; i < packages.length; i += 500) chunks.push(packages.slice(i, i + 500));
  const answers = await eachOf(chunks, 2, (chunk) => getJson(`${services.osv}/v1/querybatch`, { signal, body: { queries: chunk.map((p) => ({ package: { name: p.name, ecosystem: p.ecosystem }, version: p.version })) } }), () => failed.add('The OSV database'));
  const found = [];
  answers.forEach((answer, i) => answer?.results?.forEach((r, k) => {
    if (r?.vulns?.length && chunks[i][k]) found.push({ p: chunks[i][k], ids: r.vulns.map((v) => v.id).slice(0, 40) });
  }));
  const jobs = found.flatMap((f) => f.ids.map((id) => ({ f, id })));
  const records = await eachOf(jobs, 12, ({ f, id }) => osvRecord(services, f.p.ecosystem, id, signal));
  const byPackage = new Map();
  jobs.forEach(({ f, id }, i) => {
    const about = readOsv(records[i], f.p.name);
    if (records[i]?.withdrawn) return;
    const list = byPackage.get(f) ?? byPackage.set(f, []).get(f);
    const aliases = new Set([id, ...(records[i]?.aliases ?? [])]);
    if (!list.some((x) => aliases.has(x.id) || x.aliases?.some((a) => aliases.has(a)))) list.push({ id, aliases: [...aliases], ...about, title: about.title || id });
  });
  for (const [f, list] of byPackage) problems.push({ ecosystem: f.p.ecosystem, package: { ...f.p, via: f.p.name }, list });
  void note;
}

const cache = new Map();
async function osvRecord(services, ecosystem, id, signal) {
  if (!/^[\w.:-]{4,60}$/.test(id)) return null;
  const key = `${services.osvFiles}${ecosystem}${id}`;
  if (!cache.has(key)) {
    cache.set(key, getJson(`${services.osvFiles}/${encodeURIComponent(ecosystem)}/${encodeURIComponent(id)}.json`, { signal, tries: 1 }).catch(() => null)
      .then((record) => record ?? getJson(`${services.osv}/v1/vulns/${encodeURIComponent(id)}`, { signal, tries: 1 }).catch(() => null)));
    if (cache.size > 2000) cache.delete(cache.keys().next().value);
  }
  return cache.get(key);
}

function readOsv(record, name) {
  if (!record) return { title: '', severity: 'high', score: null, vector: null, url: null, fix: null };
  const vector = record.severity?.find((s) => s.type === 'CVSS_V3')?.score ?? null;
  const score = vector ? cvssScore(vector) : null;
  const word = WORDS[String(record.database_specific?.severity ?? '').toLowerCase()];
  const fixes = (record.affected ?? []).filter((a) => a.package?.name?.toLowerCase() === name.toLowerCase()).flatMap((a) => a.ranges ?? []).filter((r) => r.type !== 'GIT').flatMap((r) => r.events ?? []).map((e) => e.fixed).filter(Boolean);
  return {
    title: plain(record.summary || firstSentence(record.details)), severity: word ?? (score ? severityForScore(score) : 'high'), score, vector,
    url: record.id.startsWith('GHSA-') ? `https://github.com/advisories/${record.id}` : `https://osv.dev/vulnerability/${encodeURIComponent(record.id)}`,
    fix: fixes.length ? { version: plain(fixes.at(-1), 40) } : null,
  };
}

const firstSentence = (text) => String(text ?? '').replace(/^#+.*$/gm, '').trim().split(/(?<=[.!?])\s/)[0];

const INSTALL = {
  npm: (name, version) => `npm install ${name}@${version}`, PyPI: (name, version) => `pip install "${name}>=${version}"`,
  Packagist: (name, version) => `composer require ${name}:^${version}`, RubyGems: (name) => `bundle update ${name}`, Go: (name, version) => `go get ${name}@v${version}`,
  'crates.io': (name) => `cargo update -p ${name}`, NuGet: (name, version) => `dotnet add package ${name} --version ${version}`, Pub: (name) => `flutter pub upgrade ${name}`,
};

function newest(list) {
  const versions = list.map((x) => x.fix).filter(Boolean);
  if (!versions.length || versions.length < list.length) return versions.length ? { version: top(versions), partial: true } : null;
  return { version: top(versions), after: versions.find((v) => v.version === top(versions))?.after };
}

function top(versions) {
  return versions.map((v) => v.version).sort((a, b) => {
    const [x, y] = [semver.coerce(a, { includePrerelease: true }), semver.coerce(b, { includePrerelease: true })];
    return x && y ? semver.rcompare(x, y) : 0;
  })[0];
}

function summary(list) {
  const titles = [...new Set(list.map((x) => x.title || x.id))];
  return `${titles.slice(0, 3).join('; ')}${titles.length > 3 ? `; and ${titles.length - 3} more` : ''}`;
}

// One finding for each package on the person's own list, with everything it brings in.
function reportProblems(problems, report) {
  const groups = new Map();
  for (const p of problems) {
    const key = `${p.ecosystem}:${p.package.via}`;
    (groups.get(key) ?? groups.set(key, []).get(key)).push(p);
  }
  for (const [key, list] of groups) {
    const name = list[0].package.via;
    const { ecosystem } = list[0];
    const own = list.filter((p) => p.package.name === name && p.package.direct);
    const inside = list.filter((p) => !own.includes(p));
    const dev = list.every((p) => p.package.dev);
    const all = list.flatMap((p) => p.list);
    // Whether the app reaches the weak part is unknown, so "critical" is kept for flaws in the app itself,
    // and problems in nested packages count one step lower than published.
    const step = (s, by) => ORDER[Math.max(1, ORDER.indexOf(s) - by)];
    const published = all.reduce((s, x) => worse(s, x.severity), 'low');
    const ownWorst = own.flatMap((p) => p.list).reduce((s, x) => worse(s, x.severity), 'low');
    const insideWorst = inside.flatMap((p) => p.list).reduce((s, x) => worse(s, x.severity), 'low');
    const severity = dev ? 'low' : worse(ownWorst === 'critical' ? 'high' : ownWorst, step(insideWorst, 1));
    const worst = [...all].sort((a, b) => ORDER.indexOf(b.severity) - ORDER.indexOf(a.severity) || (b.score ?? 0) - (a.score ?? 0))[0];
    const count = new Set(all.map((x) => x.id)).size;
    const known = `${count} known security problem${count === 1 ? '' : 's'}`;
    const insideNames = [...new Set(inside.map((p) => p.package.name))];
    const version = own[0]?.package.version;
    // Some package lists do not say which package needs this one.
    const isAlone = !own.length && insideNames.length === 1 && insideNames[0] === name;
    const title = own.length ? `${name} ${version} has ${known}${inside.length ? ' (counting the packages it brings in)' : ''}`
      : isAlone ? `${name} ${inside[0].package.version}, which another package needs, has ${known}`
      : `${name} brings in ${insideNames.length === 1 ? `${insideNames[0]}, which has ${known}` : `${insideNames.length} packages with ${known}`}`;
    const fix = own.length ? newest(own.flatMap((p) => p.list)) : null;
    const insideFix = isAlone ? newest(inside.flatMap((p) => p.list)) : null;
    const command = fix && INSTALL[ecosystem]?.(name, fix.version);
    const why = `The worst of these is rated ${published}${worst.score ? ` (${worst.score} out of 10)` : ''} in the public database, so attackers know about it. SENTINEL cannot tell whether your app uses the affected part, so it is rated ${dev ? 'low here, because the package is only used while developing' : `${severity} here`}.`;
    const steps = [];
    if (fix) steps.push(`Update ${name} to ${fix.after ? `a version after ${fix.version}` : `${fix.version} or later`}${command && !fix.after ? `: ${command}` : ''}.${fix.partial ? ' Some of the problems have no fix yet.' : ''}`);
    else if (own.length) steps.push(`No fixed version of ${name} is listed. Look for a replacement, or check whether your app uses the affected part.`);
    if (isAlone) steps.push(`Update the package that needs ${name}, or ${name} itself${insideFix ? ` to ${insideFix.after ? `a version after ${insideFix.version}` : `${insideFix.version} or later`}` : ''}.`);
    else if (inside.length) steps.push(ecosystem === 'npm' ? 'Run "npm audit fix" to update the packages inside it. If some remain, install the newest version of ' + `${name}: npm install ${name}@latest.` : `Update the packages listed below.`);
    steps.push('Test the app afterwards.');
    for (const p of list) {
      report({
        rule: 'vulnerable-package', group: key, file: p.package.file, line: p.package.line, certainty: p.package.exact ? 'confirmed' : 'likely',
        note: `${p.package.name} ${p.package.version}${p.package.exact ? '' : ' (the newest your list allows)'}: ${summary(p.list)}`,
        title: dev ? `${title}, in tools used only while developing` : title, severity, why, cvss: dev ? null : worst.vector, score: dev ? null : worst.score, fix: steps.join(' '),
        links: [...new Map(all.filter((x) => x.url).map((x) => [x.url, { title: x.id, url: x.url }])).values()].slice(0, 12),
      });
    }
  }
}
