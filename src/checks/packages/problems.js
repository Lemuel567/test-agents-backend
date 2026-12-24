// Looks up each package version in the public databases of known security problems, and checks how well kept it is.
import semver from 'semver';
import { cvssScore, severityForScore } from '../../engine/cvss.js';
import { reportProblems } from './findings.js';
import { licenceHit, pythonLicence } from './licences.js';
import { npmRegistry } from './npm.js';
import { otherLists } from './others.js';
import { pageLibraries } from './page-libraries.js';
import { npmProjects } from './locks.js';
import { pythonPackages } from './python.js';
import { npmPackages } from './read.js';
import { eachOf, getJson, remember, SERVICES } from './services.js';
import { fromSpringBoot, springBootAdvice } from './spring.js';
import { firstSentence, isHarmful, plain, WORDS } from './words.js';

const hasOthers = (project) => Object.values(otherLists(project)).some((list) => list.length > 0);
const hasInPages = (project) => pageLibraries(project).packages.length > 0;

export default {
  id: 'package-problems',
  surface: 'Known problems in packages',
  fields: ['dependencies'],
  isEssential: true,
  notApplicable: 'No package list was found, so there are no packages to look up.',
  applies: (project) => npmPackages(project).length > 0 || pythonPackages(project).length > 0 || hasOthers(project) || hasInPages(project),

  async run({ project, report, note, cannot, signal, services = SERVICES, online = true }) {
    if (!online) throw new Error('Online lookups are switched off.');
    const failed = new Set();
    const problems = [];
    // Each gives how many packages it has to look up, and for how many of them a database answered.
    const counts = await Promise.all([
      lookUpNpm(project, { problems, report, note, signal, services, failed }),
      lookUpPython(project, { problems, report, note, signal, services, failed }),
      lookUpOthers(project, { problems, report, note, signal, services, failed }),
    ]);
    reportProblems(problems, report);
    const sum = (key) => counts.reduce((n, c) => n + c[key], 0);
    const answered = sum('answered');
    // With most packages left open, a good score would be misleading.
    const isThin = answered * 2 < sum('all');
    const { open } = counts.at(-1);
    if (open && isThin) cannot(open.text);
    else if (open) note(open.text, { incomplete: open.isMost });
    if (failed.size) {
      const names = [...failed].map((n, i) => (i ? n.replace(/^The /, 'the ') : n)).join(', ').replace(/, (?!.*, )/, ' and ');
      if (isThin) cannot(`${names} could not be reached, so ${answered ? 'most packages were not' : 'no package was'} looked up.`);
      else note(`${names} could not be reached, so not every package was looked up.`, { incomplete: true });
    }
  },
};

async function lookUpNpm(project, { problems, report, note, signal, services, failed }) {
  const listed = npmPackages(project);
  const inPages = pageLibraries(project);
  if (inPages.unknown.length) note(`Library files that do not say their version were not looked up: ${inPages.unknown.slice(0, 4).join(', ')}${inPages.unknown.length > 4 ? ` and ${inPages.unknown.length - 4} more` : ''}.`);
  const packages = [...listed, ...inPages.packages.map((p) => ({ ...p }))];
  if (!packages.length) return { all: 0, answered: 0 };
  const { tagsOf, detailsOf, problemsOf } = npmRegistry({ services, signal, onFail: () => failed.add('The npm registry') });
  if (listed.some((p) => !p.exact)) note('Some packages have no lock file, so the newest version that your list allows was looked up. The one you have installed may be older.');
  const { problems: found, answered } = await problemsOf(packages);
  const counts = { all: packages.length, answered };
  problems.push(...found);
  // Libraries in pages are sent to everybody who opens them.
  await eachOf(packages.slice(listed.length, listed.length + 60), 12, async (p) => {
    const strict = licenceHit(project, 'npm', { ...p, isInPage: true }, (await detailsOf(p.name, p.version))?.license);
    if (strict) report(strict);
  }, () => failed.add('The npm registry'));

  // How well kept the packages on the list are.
  const isPrivate = project.all.some((f) => f.name === '.npmrc' && /registry\s*=/.test(f.text) && !/registry\.npmjs\.org/.test(f.text));
  const notFound = new Set();
  await eachOf(listed.filter((p) => p.direct).slice(0, 250), 12, async (p) => {
    const tags = await tagsOf(p.name);
    if (!tags) {
      notFound.add(p);
      return;
    }
    const details = await detailsOf(p.name, p.version);
    const message = details?.deprecated;
    if (message && typeof message === 'string') report({ rule: 'deprecated-package', file: p.file, line: p.line, certainty: 'confirmed', note: `${p.name}: ${plain(message, 140)}` });
    const strict = !p.licence && licenceHit(project, 'npm', p, details?.license ?? details?.licenses);
    if (strict) report(strict);
    const { latest } = tags;
    if (semver.valid(latest) && semver.major(latest) > semver.major(p.version)) report({ rule: 'outdated-package', file: p.file, line: p.line, certainty: 'confirmed', note: `${p.name} ${p.version} → ${latest}` });
  }, () => failed.add('The npm registry'));
  if (failed.has('The npm registry')) return counts;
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
  return counts;
}

async function lookUpPython(project, { problems, report, note, signal, services, failed }) {
  const all = pythonPackages(project);
  const pinned = all.filter((p) => p.version);
  const counts = { all: pinned.length, answered: 0 };
  if (!all.length) return counts;
  if (pinned.length > 400) note(`Only 400 of the ${pinned.length} Python packages were looked up.`);
  await eachOf(pinned.slice(0, 400), 12, async (p) => {
    const info = await getJson(`${services.pypi}/pypi/${encodeURIComponent(p.name)}/${encodeURIComponent(p.version)}/json`, { signal });
    counts.answered++;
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
      return { id, title: about.title || plain(g.items.map((v) => v.summary).find(Boolean) ?? firstSentence(g.items[0].details)), severity: about.severity, isRated: about.isRated, isHarmful: about.isHarmful, isWhole: about.isWhole, score: about.score, vector: about.vector, url: about.url, fix: fixes[0] ? { version: fixes[0] } : about.fix };
    }));
    if (list.length) problems.push({ ecosystem: 'PyPI', package: { ...p, via: p.name }, list });
  }, () => failed.add('PyPI'));

  const seen = new Set();
  await eachOf(all.filter((p) => p.direct && !seen.has(p.name) && seen.add(p.name)).slice(0, 200), 12, async (p) => {
    if (!p.version) counts.all++;
    const info = await getJson(`${services.pypi}/pypi/${encodeURIComponent(p.name)}/json`, { signal });
    if (!p.version) counts.answered++;
    if (!info) {
      report({ rule: 'package-not-found', group: p.name, file: p.file, line: p.line, certainty: 'confirmed', title: `The package "${p.name}" does not exist`, note: `${p.name} is not on PyPI` });
      return;
    }
    if ((info.info?.classifiers ?? []).some((c) => /Inactive/.test(c))) report({ rule: 'deprecated-package', file: p.file, line: p.line, certainty: 'confirmed', note: `${p.name}: marked as inactive by its authors` });
    const strict = licenceHit(project, 'PyPI', p, pythonLicence(info.info));
    if (strict) report(strict);
    const latest = semver.coerce(info.info?.version);
    const used = semver.coerce(p.version);
    if (used && latest && semver.major(latest) > semver.major(used) && semver.major(used) < 2000) report({ rule: 'outdated-package', file: p.file, line: p.line, certainty: 'confirmed', note: `${p.name} ${p.version} → ${plain(info.info.version, 20)}` });
  }, () => failed.add('PyPI'));
  return counts;
}

async function lookUpOthers(project, { problems, report, note, signal, services, failed }) {
  const lists = otherLists(project);
  for (const p of lists.packages) {
    if (p.abandoned && p.direct) report({ rule: 'deprecated-package', file: p.file, line: p.line, certainty: 'confirmed', note: `${p.name}: abandoned by its authors${typeof p.abandoned === 'string' ? `. They suggest ${plain(p.abandoned, 80)}` : ''}` });
  }
  const boot = await fromSpringBoot(lists, { services, signal, failed });
  const names = [...new Set(boot.open.map((p) => p.name))]; // Without a version.
  let open = null;
  if (names.length) {
    const text = `${names.length} package${names.length === 1 ? ' has' : 's have'} no version in the lists, so ${names.length === 1 ? 'it was' : 'they were'} not looked up: ${names.slice(0, 4).map((n) => plain(n, 80)).join(', ')}${names.length > 4 ? ' and others' : ''}.`;
    open = { text, isMost: names.length > lists.packages.length };
  }
  if (lists.unknown.length) note(`Copied libraries that do not say their version were not looked up: ${lists.unknown.slice(0, 4).map((n) => plain(n, 80)).join(', ')}${lists.unknown.length > 4 ? ` and ${lists.unknown.length - 4} more` : ''}.`);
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
  return { all: packages.length + names.length, answered, open };
}

// The numbers of the known problems of each package. OSV answers in pages, and an empty page can still have more behind it.
async function osvIds(packages, { note, signal, services, failed }) {
  const ids = packages.map(() => []);
  let answered = 0;
  let open = packages.map((p, i) => ({ i, query: { package: { name: p.name, ecosystem: p.ecosystem }, version: p.version } }));
  for (let page = 0; open.length && page < 20; page++) {
    const chunks = [];
    for (let i = 0; i < open.length; i += 500) chunks.push(open.slice(i, i + 500));
    const answers = await eachOf(chunks, 2, (chunk) => getJson(`${services.osv}/v1/querybatch`, { signal, seconds: 45, body: { queries: chunk.map((q) => q.query) } }), () => failed.add('The OSV database'));
    if (!page) answered = answers.reduce((n, answer, c) => n + (answer ? chunks[c].length : 0), 0);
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

function readOsv(record, name) {
  if (!record) return { title: '', severity: 'medium', isRated: false, score: null, vector: null, url: null, fix: null };
  const vector = record.severity?.find((s) => s.type === 'CVSS_V3')?.score ?? null;
  const score = vector ? cvssScore(vector) : null;
  const word = WORDS[String(record.database_specific?.severity ?? '').toLowerCase()];
  const ranges = (record.affected ?? []).filter((a) => a.package?.name?.toLowerCase() === name.toLowerCase()).flatMap((a) => a.ranges ?? []).filter((r) => r.type !== 'GIT').map((r) => r.events ?? []);
  const fixes = ranges.flat().map((e) => e.fixed).filter(Boolean);
  // Rust also lists packages that nobody looks after ("unmaintained") or that can break the safety of the language ("unsound").
  const kind = (record.affected ?? []).map((a) => a.database_specific?.informational).find(Boolean) ?? null;
  return {
    title: plain(record.summary || firstSentence(record.details)), kind, isRated: Boolean(word ?? score), isHarmful: record.id.startsWith('MAL-') || isHarmful(record.summary, record.database_specific?.cwe_ids),
    isWhole: ranges.some((events) => events.some((e) => e.introduced === '0') && !events.some((e) => e.fixed || e.last_affected)),
    severity: word ?? (score ? severityForScore(score) : kind === 'unsound' ? 'low' : 'medium'), score, vector,
    url: record.id.startsWith('GHSA-') ? `https://github.com/advisories/${record.id}` : `https://osv.dev/vulnerability/${encodeURIComponent(record.id)}`,
    fix: fixes.length ? { version: plain(fixes.at(-1), 40) } : null,
  };
}
