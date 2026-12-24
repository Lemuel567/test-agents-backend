// Looks up each package version in the public databases of known security problems, and checks how well kept it is.
import semver from 'semver';
import { cvssScore, severityForScore } from '../../engine/cvss.js';
import { otherLists } from './others.js';
import { npmPackages, npmProjects, pythonPackages } from './read.js';
import { eachOf, getJson, npmVersions, remember, SERVICES } from './services.js';
import { fromSpringBoot, springBootAdvice } from './spring.js';

const ORDER = ['info', 'low', 'medium', 'high', 'critical'];
const worse = (a, b) => (ORDER.indexOf(a) >= ORDER.indexOf(b) ? a : b);
const WORDS = { moderate: 'medium', medium: 'medium', low: 'low', high: 'high', critical: 'critical', none: 'info', info: 'info' };
// Text from outside is shown as plain words only, and never long.
const plain = (text, max = 160) => {
  const one = String(text ?? '').replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2066-\u2069]+/g, ' ').replace(/\s+/g, ' ').trim();
  return one.length > max ? `${one.slice(0, max - 1)}…` : one;
};
const hasOthers = (project) => Object.values(otherLists(project)).some((list) => list.length > 0);
const link = (url) => (/^https:\/\/(github\.com|osv\.dev|nvd\.nist\.gov)\//.test(url ?? '') ? url : null);

export default {
  id: 'package-problems',
  surface: 'Known problems in packages',
  fields: ['dependencies'],
  isEssential: true,
  notApplicable: 'No package list was found, so there are no packages to look up.',
  applies: (project) => npmPackages(project).length > 0 || pythonPackages(project).length > 0 || hasOthers(project),

  async run({ project, report, note, cannot, signal, services = SERVICES, online = true }) {
    if (!online) throw new Error('Online lookups are switched off.');
    const failed = new Set();
    const problems = [];
    // Each gives true when a database answered, and false when none did.
    const answered = await Promise.all([
      lookUpNpm(project, { problems, report, note, signal, services, failed }),
      lookUpPython(project, { problems, report, note, signal, services, failed }),
      lookUpOthers(project, { problems, report, note, cannot, signal, services, failed, isOnly: !npmPackages(project).length && !pythonPackages(project).length }),
    ]);
    reportProblems(problems, report);
    if (failed.size) {
      const names = [...failed].map((n, i) => (i ? n.replace(/^The /, 'the ') : n)).join(', ').replace(/, (?!.*, )/, ' and ');
      if (!answered.includes(true)) throw new Error(`${names} could not be reached, so no package was looked up.`);
      note(`${names} could not be reached, so not every package was looked up.`, { incomplete: true });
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
  if (!packages.length) return false;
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
          list: hits.map((a) => ({ id: /GHSA-[\w-]+/.exec(a.url ?? '')?.[0] ?? String(a.id), title: plain(a.title), severity: WORDS[a.severity] ?? 'high', isRated: true, isHarmful: isHarmful(a.title, a.cwe), score: a.cvss?.score || null, vector: a.cvss?.vectorString || null, url: link(a.url), fix: fixedIn(a.vulnerable_versions, p.version) })),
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
  if (failed.has('The npm registry')) return answers.some(Boolean);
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
  return true;
}

async function lookUpPython(project, { problems, report, note, signal, services, failed }) {
  const all = pythonPackages(project);
  const pinned = all.filter((p) => p.version);
  if (!all.length) return false;
  let answered = false;
  if (pinned.length > 400) note(`Only 400 of the ${pinned.length} Python packages were looked up.`);
  await eachOf(pinned.slice(0, 400), 12, async (p) => {
    const info = await getJson(`${services.pypi}/pypi/${encodeURIComponent(p.name)}/${encodeURIComponent(p.version)}/json`, { signal });
    answered = true;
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
      return { id, title: about.title || plain(g.items.map((v) => v.summary).find(Boolean) ?? firstSentence(g.items[0].details)), severity: about.severity, isRated: about.isRated, isHarmful: about.isHarmful, score: about.score, vector: about.vector, url: about.url, fix: fixes[0] ? { version: fixes[0] } : about.fix };
    }));
    if (list.length) problems.push({ ecosystem: 'PyPI', package: { ...p, via: p.name }, list });
  }, () => failed.add('PyPI'));

  const seen = new Set();
  await eachOf(all.filter((p) => p.direct && !seen.has(p.name) && seen.add(p.name)).slice(0, 200), 12, async (p) => {
    const info = await getJson(`${services.pypi}/pypi/${encodeURIComponent(p.name)}/json`, { signal });
    answered = true;
    if (!info) {
      report({ rule: 'package-not-found', group: p.name, file: p.file, line: p.line, certainty: 'confirmed', title: `The package "${p.name}" does not exist`, note: `${p.name} is not on PyPI` });
      return;
    }
    if ((info.info?.classifiers ?? []).some((c) => /Inactive/.test(c))) report({ rule: 'deprecated-package', file: p.file, line: p.line, certainty: 'confirmed', note: `${p.name}: marked as inactive by its authors` });
    const latest = semver.coerce(info.info?.version);
    const used = semver.coerce(p.version);
    if (used && latest && semver.major(latest) > semver.major(used) && semver.major(used) < 2000) report({ rule: 'outdated-package', file: p.file, line: p.line, certainty: 'confirmed', note: `${p.name} ${p.version} → ${plain(info.info.version, 20)}` });
  }, () => failed.add('PyPI'));
  return answered;
}

async function lookUpOthers(project, { problems, report, note, cannot, isOnly, signal, services, failed }) {
  const lists = otherLists(project);
  for (const p of lists.packages) {
    if (p.abandoned && p.direct) report({ rule: 'deprecated-package', file: p.file, line: p.line, certainty: 'confirmed', note: `${p.name}: abandoned by its authors${typeof p.abandoned === 'string' ? `. They suggest ${plain(p.abandoned, 80)}` : ''}` });
  }
  const boot = await fromSpringBoot(lists, { services, signal, failed });
  if (boot.open.length) {
    const names = [...new Set(boot.open.map((p) => p.name))];
    const text = `${names.length} package${names.length === 1 ? ' has' : 's have'} no version in the lists, so ${names.length === 1 ? 'it was' : 'they were'} not looked up: ${names.slice(0, 4).map((n) => plain(n, 80)).join(', ')}${names.length > 4 ? ' and others' : ''}.`;
    if (isOnly && !lists.packages.length && !boot.packages.length) cannot(text);
    else note(text, { incomplete: names.length > lists.packages.length });
  }
  const packages = [...lists.packages, ...boot.packages];
  const { ids, answered } = await osvIds(packages, { note, signal, services, failed });
  const jobs = packages.flatMap((p, i) => ids[i].slice(0, 300).map((id) => ({ p, id })));
  const records = await eachOf(jobs, 12, ({ p, id }) => osvRecord(services, p.ecosystem, id, signal));
  const byPackage = new Map();
  jobs.forEach(({ p, id }, i) => {
    const record = records[i];
    if (record?.withdrawn) return;
    const about = readOsv(record ?? { id }, p.name);
    if (about.kind === 'unmaintained') {
      if (p.direct) report({ rule: 'deprecated-package', file: p.file, line: p.line, certainty: 'confirmed', note: `${p.name}: ${about.title || 'nobody looks after it any more'}` });
      return;
    }
    if (about.kind === 'notice') return;
    const list = byPackage.get(p) ?? byPackage.set(p, []).get(p);
    const aliases = new Set([id, ...(record?.aliases ?? [])]);
    const same = list.find((x) => aliases.has(x.id) || x.aliases.some((a) => aliases.has(a)));
    if (!same) list.push({ id, aliases: [...aliases], ...about, title: about.title || id });
    else if (about.isRated && !same.isRated) Object.assign(same, about, { title: same.title || about.title || id });
  });
  const advice = new Map();
  await Promise.all([...new Set([...byPackage.keys()].map((p) => p.boot).filter(Boolean))].map(async (app) => advice.set(app, await springBootAdvice(app, { services, signal }))));
  for (const [p, list] of byPackage) problems.push({ ecosystem: p.ecosystem, package: { ...p, via: p.via ?? p.name, advice: advice.get(p.boot) }, list });
  return answered;
}

// The numbers of the known problems of each package. OSV answers in pages, and an empty page can still have more behind it.
async function osvIds(packages, { note, signal, services, failed }) {
  const ids = packages.map(() => []);
  let answered = false;
  let open = packages.map((p, i) => ({ i, query: { package: { name: p.name, ecosystem: p.ecosystem }, version: p.version } }));
  for (let page = 0; open.length && page < 20; page++) {
    const chunks = [];
    for (let i = 0; i < open.length; i += 500) chunks.push(open.slice(i, i + 500));
    const answers = await eachOf(chunks, 2, (chunk) => getJson(`${services.osv}/v1/querybatch`, { signal, seconds: 45, body: { queries: chunk.map((q) => q.query) } }), () => failed.add('The OSV database'));
    answered ||= answers.some(Boolean);
    open = answers.flatMap((answer, c) => chunks[c].flatMap((q, k) => {
      const result = answer?.results?.[k];
      for (const v of Array.isArray(result?.vulns) ? result.vulns : []) if (typeof v?.id === 'string') ids[q.i].push(v.id);
      return result?.next_page_token ? [{ i: q.i, query: { ...q.query, page_token: result.next_page_token } }] : [];
    }));
  }
  if (open.length) note('The OSV database did not finish its answer, so some known problems may be missing.', { incomplete: true });
  return { ids: ids.map((list) => [...new Set(list)]), answered };
}

// Only the parts that are used, because many records are kept.
const brief = (r) => r && {
  id: String(r.id), aliases: r.aliases, withdrawn: r.withdrawn, summary: r.summary, details: r.details?.slice(0, 1000), severity: r.severity,
  database_specific: { severity: r.database_specific?.severity, cwe_ids: r.database_specific?.cwe_ids },
  affected: (r.affected ?? []).map((a) => ({ package: a.package, ranges: a.ranges, database_specific: { informational: a.database_specific?.informational } })),
};
const recordAt = remember(2000, async (file, address) => {
  for (const url of [file, address]) {
    const record = await getJson(url, { tries: 1 }).catch(() => null);
    if (record) return brief(record);
  }
  return null;
});
async function osvRecord(services, ecosystem, id, signal) {
  if (!/^[\w.:-]{4,60}$/.test(id) || signal?.aborted) return null;
  return recordAt(`${services.osvFiles}/${encodeURIComponent(ecosystem)}/${encodeURIComponent(id)}.json`, `${services.osv}/v1/vulns/${encodeURIComponent(id)}`);
}

// Packages that were made to do harm have a list of their own in the public databases.
const isHarmful = (title, cwe = []) => [cwe].flat().includes('CWE-506') || /^(?:embedded )?(?:malware|malicious (?:code|package))\b/i.test(title ?? '');

function readOsv(record, name) {
  if (!record) return { title: '', severity: 'medium', isRated: false, score: null, vector: null, url: null, fix: null };
  const vector = record.severity?.find((s) => s.type === 'CVSS_V3')?.score ?? null;
  const score = vector ? cvssScore(vector) : null;
  const word = WORDS[String(record.database_specific?.severity ?? '').toLowerCase()];
  const fixes = (record.affected ?? []).filter((a) => a.package?.name?.toLowerCase() === name.toLowerCase()).flatMap((a) => a.ranges ?? []).filter((r) => r.type !== 'GIT').flatMap((r) => r.events ?? []).map((e) => e.fixed).filter(Boolean);
  // Rust also lists packages that nobody looks after ("unmaintained") or that can break the safety of the language ("unsound").
  const kind = (record.affected ?? []).map((a) => a.database_specific?.informational).find(Boolean) ?? null;
  return {
    title: plain(record.summary || firstSentence(record.details)), kind, isRated: Boolean(word ?? score), isHarmful: record.id.startsWith('MAL-') || isHarmful(record.summary, record.database_specific?.cwe_ids),
    severity: word ?? (score ? severityForScore(score) : kind === 'unsound' ? 'low' : 'medium'), score, vector,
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

// How to get newer versions of the packages that this one brings in
const UPDATE_ALL = {
  npm: (name) => `Run "npm audit fix" to update the packages inside it. If some remain, install the newest version of ${name}: npm install ${name}@latest.`,
  RubyGems: (name) => `Update the packages it brings in: bundle update ${name}.`,
  Packagist: (name) => `Update the packages it brings in: composer update ${name} --with-all-dependencies.`,
  'crates.io': () => 'Update the packages it brings in: cargo update.',
};

const sorted = (list) => [...list].sort((a, b) => ORDER.indexOf(b.severity) - ORDER.indexOf(a.severity) || (b.score ?? 0) - (a.score ?? 0));
const worstOf = (list) => list.reduce((s, x) => worse(s, x.severity), 'low');
const linksOf = (list) => [...new Map(sorted(list).filter((x) => x.url).map((x) => [x.url, { title: x.id, url: x.url }])).values()].slice(0, 12);

function reportProblems(problems, report) {
  const groups = new Map();
  for (const p of problems) {
    const harmful = p.list.filter((x) => x.isHarmful);
    const { name, version, via, file, line, exact } = p.package;
    if (harmful.length) report({ rule: 'malicious-package', group: `${p.ecosystem}:${name}`, file, line, certainty: exact ? 'confirmed' : 'likely', title: `The package "${name}" was made to do harm`, note: `${name} ${version}${via === name ? '' : `, which ${via} brings in`}: ${summary(harmful)}`, links: linksOf(harmful) });
    if (harmful.length) continue;
    const key = p.package.boot ? `Spring Boot ${p.package.boot.version}` : `${p.ecosystem}:${via}`;
    (groups.get(key) ?? groups.set(key, []).get(key)).push(p);
  }
  for (const [key, list] of groups) reportGroup(key, list, report);
}

// One finding for each package on the person's own list, with everything it brings in.
function reportGroup(key, list, report) {
  const [{ ecosystem, package: first }] = list;
  const name = first.boot ? key : first.via;
  const own = list.filter((p) => p.package.name === first.via && p.package.direct);
  const inside = list.filter((p) => !own.includes(p));
  const dev = list.every((p) => p.package.dev);
  const all = list.flatMap((p) => p.list);
  // Whether the app reaches the weak part is unknown, so "critical" is kept for flaws in the app itself,
  // and problems in nested packages count one step lower than published.
  const step = (s, by) => ORDER[Math.max(1, ORDER.indexOf(s) - by)];
  const ownWorst = worstOf(own.flatMap((p) => p.list));
  const severity = dev ? 'low' : worse(ownWorst === 'critical' ? 'high' : ownWorst, step(worstOf(inside.flatMap((p) => p.list)), 1));
  const [worst] = sorted(all);
  const count = new Set(all.map((x) => x.id)).size;
  const known = `${count} known security problem${count === 1 ? '' : 's'}`;
  const insideNames = [...new Set(inside.map((p) => p.package.name))];
  const called = first.boot ? name : `${name} ${own[0]?.package.version}`;
  // Some package lists do not say which package needs this one.
  const isAlone = !own.length && insideNames.length === 1 && insideNames[0] === first.via;
  const title = own.length ? `${called} has ${known}${inside.length ? ' (counting the packages it brings in)' : ''}`
    : isAlone ? `${name} ${inside[0].package.version}, which another package needs, has ${known}`
    : `${name} brings in ${insideNames.length === 1 ? `${insideNames[0]}, which has ${known}` : `${insideNames.length} packages with ${known}`}`;
  const rating = worst.isRated === false ? `${count === 1 ? 'This is' : 'These are'} public, so attackers can know about ${count === 1 ? 'it' : 'them'}. The database does not say how bad ${count === 1 ? 'it is' : 'they are'}.`
    : `The worst of these is rated ${worst.severity}${worst.score ? ` (${worst.score} out of 10)` : ''} in the public database, so attackers know about it.`;
  const why = `${rating} SENTINEL cannot tell whether your app uses the affected part, so it is rated ${dev ? 'low here, because the package is only used while developing' : `${severity} here`}.`;
  const shared = {
    rule: 'vulnerable-package', group: key, title: dev ? `${title}, in tools used only while developing` : title, severity, why,
    cvss: dev ? null : worst.vector, score: dev ? null : worst.score, fix: stepsFor({ ecosystem, name, own, inside, isAlone, advice: first.advice }).join(' '), links: linksOf(all),
  };
  if (first.boot) { // The packages of one app come from one line, so they are named together.
    for (const app of new Set(list.map((p) => p.package.boot))) {
      const mine = list.filter((p) => p.package.boot === app).sort((a, b) => b.list.length - a.list.length);
      const parts = mine.map((p) => `${p.package.name.split(':').at(-1)} ${p.package.version} (${p.list.length})`);
      report({ ...shared, file: app.file, line: app.line, certainty: 'likely', note: `${parts.slice(0, 8).join(', ')}${parts.length > 8 ? `, and ${parts.length - 8} more` : ''}. The worst: ${worst.title || worst.id}` });
    }
    return;
  }
  for (const p of list) {
    const from = p.package.comesWith ? `comes with ${p.package.comesWith}` : p.package.exact ? null : 'the newest your list allows';
    report({ ...shared, file: p.package.file, line: p.package.line, certainty: p.package.exact && !p.package.comesWith ? 'confirmed' : 'likely', note: `${p.package.name} ${p.package.version}${from ? ` (${from})` : ''}: ${summary(p.list)}` });
  }
}

// A name from someone's package list may hold anything. Only ordinary names go into a command that people copy.
const isOrdinary = (name) => name.length < 200 && /^@?\w[\w./:-]*$/.test(name);

function stepsFor({ ecosystem, name, own, inside, isAlone, advice }) {
  const test = 'Test the app afterwards.';
  if (advice) return [advice, test];
  const steps = [];
  const to = (fix) => (fix.after ? `a version after ${fix.version}` : `${fix.version} or later`);
  const fix = own.length ? newest(own.flatMap((p) => p.list)) : null;
  const command = fix && !fix.after && isOrdinary(name) && INSTALL[ecosystem]?.(name, fix.version);
  const decides = own.find((p) => p.package.comesWith)?.package.comesWith;
  if (fix && decides) steps.push(`${decides} decides this version. Update Spring Boot, or set the version of ${name} yourself: ${to(fix)}.`);
  else if (fix) steps.push(`Update ${name} to ${to(fix)}${command ? `: ${command}` : ''}.${fix.partial ? ' Some of the problems have no fix yet.' : ''}`);
  else if (own.length) steps.push(`No fixed version of ${name} is listed. Look for a replacement, or check whether your app uses the affected part.`);
  if (isAlone) {
    const insideFix = newest(inside.flatMap((p) => p.list));
    steps.push(`Update the package that needs ${name}, or ${name} itself${insideFix ? ` to ${to(insideFix)}` : ''}.`);
  } else if (inside.length) steps.push((isOrdinary(name) && UPDATE_ALL[ecosystem]?.(name)) || 'Update the packages listed below.');
  return [...steps, test];
}
