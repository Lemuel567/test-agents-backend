// Turns the known problems of packages into findings, one for each package on the person's own list.
import semver from 'semver';
import { stepsFor, stepsForPages } from './advice.js';
import { ORDER } from './words.js';

const worse = (a, b) => (ORDER.indexOf(a) >= ORDER.indexOf(b) ? a : b);

const placeOf = ({ url, file, line }) => (url ? { url } : { file, line });

function summary(list) {
  const titles = [...new Set(list.map((x) => x.title || x.id))];
  return `${titles.slice(0, 3).join('; ')}${titles.length > 3 ? `; and ${titles.length - 3} more` : ''}`;
}

const sorted = (list) => [...list].sort((a, b) => ORDER.indexOf(b.severity) - ORDER.indexOf(a.severity) || (b.score ?? 0) - (a.score ?? 0));
const worstOf = (list) => list.reduce((s, x) => worse(s, x.severity), 'low');
const linksOf = (list) => [...new Map(sorted(list).filter((x) => x.url).map((x) => [x.url, { title: x.id, url: x.url }])).values()].slice(0, 12);

export function reportProblems(problems, report) {
  const groups = new Map();
  for (const p of problems) {
    const harmful = p.list.filter((x) => x.isHarmful);
    const { name, version, via, exact } = p.package;
    if (harmful.length) report({ rule: 'malicious-package', group: `${p.ecosystem}:${name}`, ...placeOf(p.package), certainty: exact ? 'confirmed' : 'likely', title: `The package "${name}" was made to do harm`, note: `${name} ${version}${via === name ? '' : `, which ${via} brings in`}: ${summary(harmful)}`, links: linksOf(harmful) });
    if (harmful.length) continue;
    const key = p.package.boot ? `Spring Boot ${p.package.boot.version}` : p.package.use ? `page:${name}` : `${p.ecosystem}:${via}`;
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
  // One app can hold several old copies of a library.
  const versions = first.use ? [...new Set(own.map((p) => p.package.version))].sort(semver.compare) : own.slice(0, 1).map((p) => p.package.version);
  const called = first.boot ? name : versions.length > 3 ? `${versions.length} old versions of ${name}` : `${name} ${versions.join(', ').replace(/, (?!.*, )/, ' and ')}`;
  const has = versions.length > 1 ? 'have' : 'has';
  // Some package lists do not say which package needs this one.
  const isAlone = !own.length && insideNames.length === 1 && insideNames[0] === first.via;
  const title = own.length && own.every((p) => p.package.use === 'link' || p.package.use === 'live') ? `Your pages load ${called}, which ${has} ${known}`
    : own.length ? `${called} ${has} ${known}${inside.length ? ' (counting the packages it brings in)' : ''}`
    : isAlone ? `${name} ${inside[0].package.version}, which another package needs, has ${known}`
    : `${name} brings in ${insideNames.length === 1 ? `${insideNames[0]}, which has ${known}` : `${insideNames.length} packages with ${known}`}`;
  const rating = worst.isRated === false ? `${count === 1 ? 'This is' : 'These are'} public, so attackers can know about ${count === 1 ? 'it' : 'them'}. The database does not say how bad ${count === 1 ? 'it is' : 'they are'}.`
    : `The worst of these is rated ${worst.severity}${worst.score ? ` (${worst.score} out of 10)` : ''} in the public database, so attackers know about it.`;
  const why = `${rating} SENTINEL cannot tell whether your app uses the affected part, so it is rated ${dev ? 'low here, because the package is only used while developing' : `${severity} here`}.`;
  const shared = {
    rule: 'vulnerable-package', group: key, title: dev ? `${title}, in tools used only while developing` : title, severity, why,
    cvss: dev ? null : worst.vector, score: dev ? null : worst.score, fix: (first.use ? stepsForPages(name, own) : stepsFor({ ecosystem, name, own, inside, isAlone, advice: first.advice })).join(' '), links: linksOf(all),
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
    const from = p.package.comesWith ? `comes with ${p.package.comesWith}` : p.package.exact ? null : `the newest your ${p.package.use === 'link' ? 'link' : 'list'} allows`;
    report({ ...shared, ...placeOf(p.package), certainty: p.package.exact && !p.package.comesWith && !p.package.isGuess ? 'confirmed' : 'likely', note: `${p.package.name} ${p.package.version}${from ? ` (${from})` : ''}: ${summary(p.list)}` });
  }
}
