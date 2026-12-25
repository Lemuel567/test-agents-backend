// Runs every check and collects what they find. A check that fails never stops the others.
import { CODE_CHECKS, SITE_CHECKS } from '../checks/index.js';
import { RULES } from '../rules/index.js';
import { isEntryName } from '../checks/project/structure.js';
import { isSampleData } from './files.js';
import { hasTimeFor, isTimeUp } from './time.js';

const IN_TESTS = new Set(['leaked-key', 'leaked-webhook', 'private-key-file', 'database-password-in-url', 'merge-conflict', 'syntax-error']);
// When both are found on one line, only the first says something new.
const COVERS = {
  'sql-injection': ['sql-string-building'], 'command-injection': ['command-string-building'], 'code-from-input': ['code-from-text'],
  'xss-from-input': ['html-from-variable'], 'leaked-key': ['hardcoded-secret', 'default-secret'], 'leaked-webhook': ['hardcoded-secret'], 'test-key': ['hardcoded-secret'],
  'browser-api-key': ['hardcoded-secret'], 'database-password-in-url': ['hardcoded-secret'], 'hardcoded-login': ['hardcoded-secret', 'plain-text-password'], 'easy-first-account': ['hardcoded-secret'], 'cors-any-site-login': ['cors-any-site'],
  'fast-password-hash': ['weak-hash'], 'docker-secret': ['hardcoded-secret'], 'secret-in-public-setting': ['hardcoded-secret'], 'default-secret': ['hardcoded-secret'],
  'control-no-name': ['fake-link'], 'broken-import': ['wrong-case-import'], 'jwt-not-verified': ['jwt-no-expiry'],
};
const LEVELS = ['potential', 'likely', 'confirmed'];
const lower = (certainty, to) => (LEVELS.indexOf(certainty) > LEVELS.indexOf(to) ? to : certainty);

const NO_TIME = 'There was no time left for this on this server. Send a smaller part of the app, or run SENTINEL on your own computer.';
// What checks leave for later ones and for the report, such as the passwords that the report has to hide.
const LEFT_BEHIND = ['endpoints', 'loadedFiles', 'handOvers', 'hidden'];

// skip: checks to leave out, as { id, why }
// kept: what checks found in an earlier attempt, by their id. They do not run again. late: checks that there is no time for.
// onPart: gets what each check found, as soon as it is finished
export async function runChecks(list, subject, context, { onProgress = async () => {}, signal, from = 0, to = 100, skip = [], kept = new Map(), late = [], onPart = async () => {} } = {}) {
  const hits = [];
  const runs = [];
  const notes = [];
  const total = list.reduce((n, c) => n + c.share, 0);
  let done = 0;
  for (const { check, step, share } of list) {
    const before = kept.get(check.id);
    if (before) {
      Object.assign(subject, before.left);
      runs.push(before.run);
      notes.push(...before.notes);
      for (const h of before.hits) hits.push(h);
      done += share;
      continue;
    }
    const at = (part) => Math.round(from + ((done + share * part) / total) * (to - from));
    const fields = typeof check.fields === 'function' ? check.fields(subject) : check.fields;
    const run = { id: check.id, surface: check.surface, fields, isEssential: Boolean(typeof check.isEssential === 'function' ? check.isEssential(subject) : check.isEssential), isExtra: Boolean(check.isExtra), status: 'checked', why: null };
    runs.push(run);
    const left = skip.find((s) => s.id === check.id);
    if (left) {
      Object.assign(run, { status: 'failed', why: left.why });
      notes.push(`${check.surface}: ${left.why}`);
      done += share;
      continue;
    }
    const isLate = late.includes(check.id);
    let applies = false;
    try {
      applies = (isLate && check.isBuiltOnOthers) || check.applies(subject);
    } catch (err) {
      console.error(`The check "${check.id}" could not decide whether it applies:`, err);
    }
    if (!applies) {
      run.status = 'not-applicable';
      run.why = check.notApplicable ?? null;
      done += share;
      await onPart({ id: check.id, run, hits: [], notes: [] });
      continue;
    }
    if (isLate || isTimeUp()) {
      Object.assign(run, { status: 'failed', why: NO_TIME });
      done += share;
      continue;
    }
    await onProgress(at(0), step, check.id);
    signal?.throwIfAborted();
    if (subject.blocked && (subject.isUnreachable || check.id !== 'site-connection')) {
      Object.assign(run, { status: 'failed', why: subject.blocked });
      done += share;
      continue;
    }
    const found = [];
    const own = [];
    try {
      await check.run({
        ...context, signal,
        report: (hit) => {
          if (!RULES[hit.rule]) throw new Error(`Unknown rule: ${hit.rule}`);
          found.push({ certainty: 'confirmed', ...hit, check: check.id });
        },
        // where: the fields in which the gap matters, when it does not matter in all fields of the check.
        note: (text, { incomplete = false, where = null } = {}) => {
          own.push(text);
          if (incomplete) Object.assign(run, { status: 'partial', why: text, where });
        },
        cannot: (text) => {
          own.push(text);
          Object.assign(run, { status: 'failed', why: text, where: null });
        },
        progress: async (part) => onProgress(at(part), step, check.id),
      });
    } catch (err) {
      signal?.throwIfAborted();
      const known = /could not be (reached|opened)|switched off|took too long/i.test(err?.message ?? '');
      if (known) own.push(err.message);
      else console.error(`The check "${check.id}" stopped:`, err);
      Object.assign(run, { status: found.length ? 'partial' : 'failed', why: known ? err.message : 'This check stopped because of an internal problem, so its results may be incomplete.' });
    }
    notes.push(...own);
    for (const h of found) hits.push(h);
    done += share;
    await onPart({ id: check.id, run, hits: found, notes: own, left: Object.fromEntries(LEFT_BEHIND.filter((name) => subject[name]).map((name) => [name, subject[name]])) });
  }
  return { hits, runs, notes };
}

// What to do with the results of an earlier attempt, which ended because one check got stuck or ran out of memory.
// earlier: { parts, took }: what each finished check found, and how long all of them took
function goOnFrom({ parts = [], took = 0 } = {}, skip = []) {
  const kept = new Map(parts.map((part) => [part.id, part]));
  const late = CODE_CHECKS.filter(({ check, shares }) => shares && !kept.has(check.id) && !skip.some((s) => s.id === check.id)).map(({ check }) => check.id);
  if (!kept.size || !late.length) return { kept };
  // The checks that share were not finished. With enough time all of them run again, and otherwise the missing ones are left out.
  return hasTimeFor(took) ? {} : { kept, late };
}

// Checks the code, the live site, or both. Either may be null. skip: checks to leave out, as { id, why }.
export async function scanApp({ project = null, site = null }, { online = true, services, allowLocal = false, skip, earlier, onPart, onProgress, signal } = {}) {
  const middle = project && site ? 65 : project ? 100 : 0;
  const code = project ? await runChecks(CODE_CHECKS, project, { project, online, ...(services && { services }) }, { onProgress, signal, skip, onPart, ...goOnFrom(earlier, skip), from: 0, to: middle }) : null;
  const live = site ? await runChecks(SITE_CHECKS, site, { site, project, allowLocal, online, ...(services && { services }) }, { onProgress, signal, skip, from: middle, to: 100 }) : null;
  return {
    hits: tidy([...(code?.hits ?? []), ...(live?.hits ?? [])], project),
    runs: [...(code?.runs ?? []), ...(live?.runs ?? [])],
    notes: [...(project?.notes ?? []), ...(site?.notes ?? []), ...(code?.notes ?? []), ...(live?.notes ?? [])],
  };
}

// Leaves out what does not matter, and lowers the certainty where the surroundings give reason to.
export function tidy(hits, project) {
  const seen = new Map();
  const kept = [];
  for (const hit of hits) {
    const rule = RULES[hit.rule];
    const file = hit.file ? project?.byPath.get(hit.file) : null;
    if (file?.isTest && rule.field !== 'testing') {
      if (!IN_TESTS.has(hit.rule)) continue;
      hit.certainty = lower(hit.certainty, 'potential');
    }
    if (file?.isExample) {
      if (rule.field !== 'security') continue;
      hit.certainty = lower(hit.certainty, 'potential');
    }
    if (hit.file && isSampleData(hit.file) && (hit.rule === 'easy-first-account' || (hit.rule === 'hardcoded-secret' && /"[^"]*(pass|pwd)[^"]*"/i.test(hit.note ?? '')))) {
      hit.certainty = 'potential';
      hit.note = `${hit.note ? `${hit.note}. ` : ''}It looks like sample data. Make sure these accounts never exist in the real app`;
    }
    if (hit.rule === 'syntax-error' && project?.loadedFiles && !project.loadedFiles.has(hit.file) && !isEntryName(file?.name ?? '') && /^(javascript|typescript)$/.test(file?.lang ?? '')) {
      hit.certainty = 'potential';
      hit.note = `${hit.note}. Nothing else loads this file, so it may not matter`;
    }
    const key = [hit.rule, hit.group ?? '', hit.file ?? hit.url ?? '', hit.line ?? '', hit.line ? '' : hit.note ?? ''].join('|');
    // Of two findings in one place, the surer one stays: GET and POST may lead to the same function.
    const known = seen.get(key);
    if (known !== undefined) {
      if (LEVELS.indexOf(hit.certainty) > LEVELS.indexOf(kept[known].certainty)) kept[known] = hit;
      continue;
    }
    seen.set(key, kept.length);
    kept.push(hit);
  }
  const atLine = new Map();
  for (const h of kept) if (h.file && h.line) (atLine.get(`${h.file}:${h.line}`) ?? atLine.set(`${h.file}:${h.line}`, new Set()).get(`${h.file}:${h.line}`)).add(h.rule);
  return kept.filter((h) => !h.file || !h.line || ![...atLine.get(`${h.file}:${h.line}`)].some((other) => COVERS[other]?.includes(h.rule)));
}
