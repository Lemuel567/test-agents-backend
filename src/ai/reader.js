// Lets an AI model read the app the way a person would: first it looks for flaws, then it goes through all of them once more and tries to prove them wrong.
import { RULES } from '../rules/index.js';
import { AI_CHECK, asHit, atMost, isNamed, isRepeat, isSameFlaw, markOf, milder, readFound, readJudged } from './answers.js';
import { chooseFiles } from './choose.js';
import { createQuestions } from './questions.js';
import { isCovered, isOneTopic } from './topics.js';

const FIELDS = ['security', 'privacy', 'reliability', 'completeness', 'performance', 'setup'];
const MOST_KNOWN = 60;
const MOST_LOOKED_AT_AGAIN = 12; // Findings of SENTINEL itself, for each part
const LEVELS = ['critical', 'high', 'medium', 'low', 'info'];
const SURE = ['potential', 'likely', 'confirmed'];
// After one of these problems, the next question would fail as well.
const ENDS_IT = new Set(['setup', 'used-up', 'away', 'time']);
const SHORTEST = 15_000;

const files = (n) => `${n} ${n === 1 ? 'file' : 'files'}`;
const nameOf = (hit) => hit.title ?? RULES[hit.rule].title;

// A model can think in circles. So no question gets more than twice its share of the time that is left, and the others still get their turn.
export const fairShare = (left, questions) => Math.min(left, Math.max(4 * 60_000, Math.round((2 * left) / questions)));

// project, site: what was handed in. hits: what the other checks found. earlier: the findings in the report before this one
// skip: what crashed on this app before, as { id, why }
// ask: takes { system, text, schema } and returns { answer, model }. end: when it has to be finished
// isBrief: for a small model, which should not think for too long. It agrees with nearly everything it is asked, so what it finds is never more than "Check by hand".
// Returns { hits, run, notes }: all hits, with the new ones, and what to say about this check in the report.
export async function readWithAi({ project, site, hits, earlier = [], skip = [], ask, room, most, isBrief = false, end = Infinity, progress = async () => {}, signal }) {
  const outside = project ? null : site?.outside?.project ?? null;
  const app = project ?? outside;
  const run = { id: AI_CHECK, surface: 'Reading by an AI model', fields: FIELDS, isEssential: false, isExtra: true, status: 'checked', why: null };
  const left = skip.find((s) => s.id === AI_CHECK);
  if (left) return { hits, run: { ...run, status: 'failed', why: left.why }, notes: [`${run.surface}: ${left.why}`] };
  const chosen = app ? chooseFiles([app], { room, most }) : { parts: [], read: 0, all: 0 };
  if (!chosen.parts.length) {
    const why = 'There was nothing here that an AI model could read.';
    return { hits, run: { ...run, status: 'not-applicable', why }, notes: [] };
  }

  const inApp = (hit) => hit.file && Boolean(outside) === (hit.check === 'site-code') && app.fileAt(hit.file);
  const inside = hits.filter(inApp);
  const found = []; // { claim, hit }
  const opinions = new Map(); // hit of SENTINEL → what the AI model says about it
  const problems = [];
  const models = new Set();
  let isOver = false;
  let asked = 0;
  let answered = 0;
  const steps = chosen.parts.length * (outside ? 2 : 3);

  const put = async (question) => {
    if (isOver) return null;
    const left = end - Date.now();
    if (left < SHORTEST) {
      problems.push({ reason: 'time', message: 'There was no time left for more.' });
      isOver = true;
      return null;
    }
    await progress(asked / steps);
    signal?.throwIfAborted();
    const share = fairShare(left, steps - asked++);
    const limit = Number.isFinite(share) ? AbortSignal.timeout(share) : null;
    try {
      const { answer, model } = await ask(question, { signal: signal && limit ? AbortSignal.any([signal, limit]) : signal ?? limit ?? undefined });
      models.add(model);
      answered++;
      return answer;
    } catch (err) {
      signal?.throwIfAborted();
      const problem = limit?.aborted ? { reason: share < left ? 'slow' : 'time', message: 'The AI model took too long.' } : { reason: err.reason ?? 'broken', message: err.reason ? err.message : 'Reading the answer of the AI model failed.' };
      if (!err.reason && !limit?.aborted) console.error('A question to the AI model failed:', err);
      problems.push(problem);
      isOver ||= ENDS_IT.has(problem.reason);
      return null;
    }
  };

  for (const part of chosen.parts) {
    if (isOver) break;
    const here = new Map(part.map((p) => [p.file.path, p]));
    const own = inside.filter((h) => here.has(h.file));
    const known = [...new Set(own.filter((h) => FIELDS.includes(RULES[h.rule].field)).sort((a, b) => LEVELS.indexOf(a.severity ?? RULES[a.rule].severity) - LEVELS.indexOf(b.severity ?? RULES[b.rule].severity)).map((h) => `${h.file}: ${nameOf(h)}`))].slice(0, MOST_KNOWN);
    const questions = createQuestions(part, {
      isWhole: chosen.parts.length === 1 && chosen.read === chosen.all, isOutside: Boolean(outside), isBrief, address: site?.url,
      addresses: chosen.parts.length > 1 ? (app.endpoints ?? []).slice(0, 150).map((e) => `${e.method} ${e.path} (${e.file}${{ yes: ', asks for a login', no: ', no login needed' }[e.login] ?? ''})`) : [],
    });

    const claims = [];
    // Models report again what they were told about, in other words or at another place.
    const isReported = (c) => own.some((h) => h.file === c.file.path && h.line === c.row.line && isNamed(c.title, nameOf(h))) || isCovered(c.title, { file: c.file.path, line: c.row.line }, inside);
    for (const search of questions.searches) {
      const answer = await put(search([...known, ...claims.map((c) => `${c.file.path}: ${c.title}`)]));
      const isKnown = (c) => claims.some((d) => isSameFlaw(d, c) || isRepeat(d, c)) || isReported(c);
      if (answer) claims.push(...readFound(answer, part).claims.filter((c) => !isKnown(c)));
    }
    // What was found the last time is looked at again as long as its line is still there. So a flaw does not disappear by chance.
    for (const f of earlier.filter((x) => x.check === AI_CHECK)) {
      const [, kind, mark, nth] = /^by-ai-([\w-]+)#(.*?)(?:~(\d+))?$/s.exec(f.key) ?? [];
      for (const place of f.places) {
        const p = here.get(place.file) ?? part.find((x) => x.file.url && x.file.url === place.url);
        const row = p?.rows.find((r) => mark === markOf(p.file.path, p.file.lines[r.line - 1] ?? ''));
        if (!row || !RULES[`by-ai-${kind}`]) continue;
        const last = { file: p.file, row, kind, nth: Number(nth ?? 1), title: f.title, why: f.why, fix: f.fix, severity: milder(f.severity, 'high'), certain: true };
        // Found again: then it keeps its name and its place, and gets the new words.
        const again = claims.find((c) => !c.nth && (isSameFlaw(c, last, 3) || isOneTopic(c.title, last.title)));
        if (again) Object.assign(again, { file: p.file, row, kind, nth: last.nth, severity: atMost(kind, again.severity) });
        else if (!isReported(last)) claims.push(last);
      }
    }
    await judge({ part, claims, own, known, questions });
  }

  async function judge({ part, claims, own, known, questions }) {
    const again = pickForAgain(own);
    const all = [
      ...again.map((hit) => ({ hit, file: hit.file, line: rowNear(part, hit), title: nameOf(hit), why: `${RULES[hit.rule].why}${hit.note ? ` (${hit.note})` : ''}` })),
      ...claims.map((claim) => ({ claim, file: claim.file.path, line: claim.row.text.trim(), title: claim.title, why: claim.why })),
    ].map((c, i) => ({ ...c, number: i + 1 }));
    if (!all.length) return;
    const answer = await put(questions.judge(all, known));
    const judged = answer ? readJudged(answer, all.map((c) => c.number), part) : new Map();
    const isGone = (number) => /^(false|known)$/.test(judged.get(number)?.verdict ?? '');
    for (const { number, hit, claim } of all) {
      const said = judged.get(number);
      if (hit) {
        if (said && /^(true|false)$/.test(said.verdict)) opinions.set(hit, { agrees: said.verdict === 'true', reason: said.reason });
        continue;
      }
      if (isGone(number) || (said?.sameAs && !isGone(said.sameAs))) continue;
      // Without the second look, many claims are wrong. Then only the ones count about which the model was sure, and those from the last report.
      if (!said && !claim.nth && (!claim.certain || claim.severity === 'low')) continue;
      const isAgreed = said?.verdict === 'true' && claim.certain && !isBrief;
      const made = asHit({ ...claim, severity: said?.severity ? milder(claim.severity, said.severity) : claim.severity }, isAgreed ? 'likely' : 'potential');
      if (!said) made.note = 'The AI model did not check this a second time';
      if (outside) Object.assign(made, { isOutside: true, url: claim.file.url, ...(claim.file.isLive && { element: claim.row.text.trim().slice(0, 300) }) });
      // A file that is in several parts can lead to the same flaw twice, and five forms without a protection need one change. Then the surest and worst claim counts.
      const twin = found.find((f) => isSameFlaw(f.claim, claim) || isOneTopic(f.claim.title, claim.title));
      if (!twin) found.push({ claim, hit: made });
      else if (isStronger(made, twin.hit)) {
        const { title, why, fix, severity, certainty } = made;
        const { note, ...place } = twin.hit;
        // A flaw from the last report keeps its name and its place.
        if (twin.claim.nth) twin.hit = { ...place, title, why, fix, severity, certainty, ...(made.note && { note: made.note }) };
        else Object.assign(twin, { claim, hit: made });
      }
    }
  }

  nameApart(found);

  // The second opinion moves a finding by one step at most, and never hides it.
  const looked = hits.map((hit) => {
    const second = opinions.get(hit);
    if (!second) return hit;
    const at = SURE.indexOf(hit.certainty);
    return { ...hit, second, certainty: second.agrees ? SURE[Math.max(at, 1)] : SURE[Math.max(0, at - 1)] };
  });
  const by = models.size ? `The AI model ${[...models].join(' and ')}` : 'The AI model';
  const how = `${by} read ${chosen.read === chosen.all ? (chosen.all === 1 ? 'the only file' : `all ${files(chosen.all)}`) : `the ${files(chosen.read)} that say most about the app, of ${chosen.all}`}.`;
  if (!answered) return { hits, run: { ...run, status: 'failed', why: problems[0].message }, notes: [`No AI model read this app: ${problems[0].message}`] };
  if (problems.length) return { hits: [...looked, ...found.map((f) => f.hit)], run: { ...run, status: 'partial', why: `${by} did not finish. ${problems[0].message.replace(/^The AI model\b/, 'It')}` }, notes: [] };
  return { hits: [...looked, ...found.map((f) => f.hit)], run: { ...run, why: how }, notes: [] };
}

const isStronger = (a, b) => (SURE.indexOf(a.certainty) - SURE.indexOf(b.certainty) || LEVELS.indexOf(b.severity) - LEVELS.indexOf(a.severity)) > 0;

// Two flaws of one kind on the same line need two names. A flaw that was there the last time keeps the one it had.
function nameApart(found) {
  const taken = new Set();
  for (const { claim, hit } of found.toSorted((a, b) => Boolean(b.claim.nth) - Boolean(a.claim.nth))) {
    const name = (nth) => `${hit.rule}#${hit.group}${nth > 1 ? `~${nth}` : ''}`;
    let nth = claim.nth ?? 1;
    while (taken.has(name(nth))) nth++;
    taken.add(name(nth));
    if (nth > 1) hit.group += `~${nth}`;
  }
}

// Findings of SENTINEL that are serious or that it is not sure about, at most three of a kind
function pickForAgain(own) {
  const counts = new Map();
  const levelOf = (h) => LEVELS.indexOf(h.severity ?? RULES[h.rule].severity);
  return own.filter((h) => h.line && FIELDS.includes(RULES[h.rule].field) && levelOf(h) <= 2 && (h.certainty !== 'confirmed' || levelOf(h) <= 1))
    .sort((a, b) => levelOf(a) - levelOf(b) || SURE.indexOf(a.certainty) - SURE.indexOf(b.certainty))
    .filter((h) => counts.set(h.rule, (counts.get(h.rule) ?? 0) + 1).get(h.rule) <= 3)
    .slice(0, MOST_LOOKED_AT_AGAIN);
}

// The line of a finding the way the AI model got it, with its secrets hidden. An empty line or a comment line may be missing there.
function rowNear(part, hit) {
  const { rows } = part.find((p) => p.file.path === hit.file);
  return (rows.find((r) => r.line === hit.line) ?? rows.findLast((r) => r.line < hit.line) ?? rows[0]).text.trim();
}
