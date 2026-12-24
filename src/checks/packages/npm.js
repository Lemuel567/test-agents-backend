// Asks the npm registry about packages: which versions there are, and which problems are known.
import semver from 'semver';
import { fixFor } from './advice.js';
import { eachOf, getJson, npmVersions } from './services.js';
import { isHarmful, link, plain, WORDS } from './words.js';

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

const isIn = (version, range) => {
  try {
    return semver.satisfies(version, range, { includePrerelease: true });
  } catch {
    return false;
  }
};

// onFail is called when the registry does not answer.
export function npmRegistry({ services, signal, onFail = () => {} }) {
  const at = (name) => `${services.npm}/${name.replace('/', '%2f')}`;
  // The newest versions by name, such as { latest: '3.1.0' }. Null when there is no such package.
  const known = new Map();
  const tagsOf = (name) => {
    if (!known.has(name)) known.set(name, getJson(`${services.npm}/-/package/${name.replace('/', '%2f')}/dist-tags`, { signal }));
    return known.get(name);
  };
  const detailsOf = (name, version) => getJson(`${at(name)}/${encodeURIComponent(version)}`, { signal });

  // The known problems: from { name => versions } to { name => list }. A name that got no answer is missing in it.
  async function ask(versions, onError) {
    const names = [...versions.keys()];
    const chunks = [];
    for (let i = 0; i < names.length; i += 600) chunks.push(names.slice(i, i + 600));
    const out = new Map();
    await eachOf(chunks, 3, async (chunk) => {
      const answer = await getJson(`${services.npm}/-/npm/v1/security/advisories/bulk`, { signal, body: Object.fromEntries(chunk.map((n) => [n, [...versions.get(n)]])) });
      if (answer) for (const n of chunk) out.set(n, Array.isArray(answer[n]) ? answer[n] : []);
    }, onError);
    return out;
  }

  // packages: { name, version, exact, range }. Gives { problems, answered }: one entry in problems for each package that has any, and how many packages got an answer.
  async function problemsOf(packages) {
    // Where only a range is known, look up the version that a fresh install would bring in.
    await eachOf(packages.filter((p) => !p.exact), 12, async (p) => {
      const latest = (await tagsOf(p.name))?.latest;
      if (!latest) return;
      const newest = semver.satisfies(latest, p.range) ? latest : semver.maxSatisfying(await npmVersions(at(p.name), { signal }) ?? [], p.range);
      if (newest) p.version = newest;
    }, onFail);
    const versions = new Map();
    for (const p of packages) (versions.get(p.name) ?? versions.set(p.name, new Set()).get(p.name)).add(p.version);
    const answers = await ask(versions, onFail);
    const problems = [];
    for (const p of packages) {
      const hits = (answers.get(p.name) ?? []).filter((a) => isIn(p.version, a.vulnerable_versions));
      if (!hits.length) continue;
      problems.push({
        ecosystem: 'npm', package: p,
        list: hits.map((a) => ({ id: /GHSA-[\w-]+/.exec(a.url ?? '')?.[0] ?? String(a.id), title: plain(a.title), severity: WORDS[a.severity] ?? 'high', isRated: true, isHarmful: isHarmful(a.title, a.cwe), score: a.cvss?.score || null, vector: a.cvss?.vectorString || null, url: link(a.url), fix: fixedIn(a.vulnerable_versions, p.version), range: a.vulnerable_versions })),
      });
    }
    await Promise.all([findGoals(problems), judgeHarmful(problems)]);
    return { problems, answered: packages.filter((p) => answers.has(p.name)).length };
  }

  // Some packages were made to do harm. Others are fine, but strangers got something into one version.
  async function judgeHarmful(problems) {
    await eachOf(problems.filter((p) => p.list.some((x) => x.isHarmful)), 8, async (p) => {
      const { name, version } = p.package;
      const [tags, details] = await Promise.all([tagsOf(name), detailsOf(name, version)]);
      const harmful = p.list.filter((x) => x.isHarmful);
      const latest = tags?.latest;
      // Where npm removed a whole package, an empty version such as 0.0.1-security takes its place.
      const isFine = semver.valid(latest) && !/-security/.test(latest) && !harmful.some((x) => isIn(latest, x.range));
      for (const x of harmful) {
        if (!isFine) x.isWhole = true;
        else x.fix ??= { version: latest, isNewest: true };
      }
      p.systems = Array.isArray(details?.os) ? details.os : [];
    }, onFail);
  }

  // The version that closes the problems can have others. Then the newest one is better, if that has none.
  async function findGoals(problems) {
    const goals = [];
    await eachOf(problems.filter((p) => p.package.direct), 12, async (p) => {
      const { latest } = (await tagsOf(p.package.name)) ?? {};
      if (!semver.valid(latest)) return;
      // "Anything after 1.8.3" does not help when 1.8.3 is the last one there is.
      for (const x of p.list) if (x.fix?.after && semver.lte(latest, x.fix.version)) x.fix = null;
      const fix = fixFor(p.list);
      if (fix && semver.valid(fix.version) && semver.gt(latest, fix.version)) goals.push({ p, fix, latest });
    });
    if (!goals.length) return;
    const versions = new Map();
    for (const { p, fix, latest } of goals) versions.set(p.package.name, new Set([...(versions.get(p.package.name) ?? []), latest, ...(fix.after ? [] : [fix.version])]));
    const answers = await ask(versions);
    for (const { p, fix, latest } of goals) {
      const isClean = (version) => answers.has(p.package.name) && !answers.get(p.package.name).some((a) => isIn(version, a.vulnerable_versions));
      if ((fix.after || !isClean(fix.version)) && isClean(latest)) p.goTo = latest;
    }
  }

  return { tagsOf, detailsOf, problemsOf };
}
