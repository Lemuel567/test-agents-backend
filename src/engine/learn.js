// Learns from people's answers how sure SENTINEL should be about a kind of flaw. It only counts, so that every change can be explained.
// A lesson never hides a finding, never changes how serious it is, and never makes SENTINEL "confirm" anything.
import { LANGUAGE_NAMES, languageOf } from './files.js';

export const ANSWERS = ['right', 'wrong', 'fine'];
export const isOut = (answer) => answer === 'wrong' || answer === 'fine';

const SERIOUS = new Set(['critical', 'high']);
// The checks for TypeScript are the ones for JavaScript.
const FAMILY = { typescript: 'javascript' };
const OTHER_NAMES = {
  project: 'The whole project', site: 'Live pages', docker: 'Docker', env: '.env files', config: 'Settings files', json: 'JSON files', yaml: 'YAML files', xml: 'XML files',
  schema: 'Data models', terraform: 'Terraform', docs: 'Docs', keys: 'Key files', lock: 'Lock files',
};
export const nameOfLanguage = (language) => LANGUAGE_NAMES[language] ?? OTHER_NAMES[language] ?? 'Other files';

// Answers count for findings of the same kind: the same rule, in the same language, about which SENTINEL was equally sure.
export function kindOf(finding) {
  const [place] = finding.places;
  const language = place?.file ? languageOf(place.file) : place?.url ? 'site' : 'project';
  return { rule: finding.rule, certainty: finding.learned?.from ?? finding.certainty, language: FAMILY[language] ?? language, isSerious: SERIOUS.has(finding.severity) };
}
const idOf = ({ rule, certainty, language, isSerious }) => [rule, certainty, language, isSerious ? 'serious' : 'other'].join('|');

const FEWEST = 3; // Apps. One or two could be a coincidence.
const Z = 1.28; // 9 times out of 10 the true share is on the safe side of the bound.

// The lowest (-1) or highest (1) share of right answers that still fits what people said (Wilson score).
function bound(right, all, side) {
  const share = right / all;
  const middle = share + Z ** 2 / (2 * all);
  return (middle + side * Z * Math.sqrt((share * (1 - share)) / all + Z ** 2 / (4 * all ** 2))) / (1 + Z ** 2 / all);
}

// How sure SENTINEL should be when people agreed with a kind of finding in "right" of "all" apps.
function decide({ certainty, isSerious }, right, all) {
  if (all < FEWEST) return certainty;
  if (certainty === 'potential') return bound(right, all, -1) > 0.7 ? 'likely' : certainty;
  // A serious flaw is only played down when nobody ever said that it was right.
  if (isSerious) return all > FEWEST && right === 0 ? 'potential' : certainty;
  return bound(right, all, 1) < 0.5 ? 'potential' : certainty;
}

// It was sure and wrong, or it was right and only asked for a check by hand.
const isMistake = (certainty, isRight) => (certainty === 'potential') === isRight;

// The exam: every app takes a turn. SENTINEL learns from the other apps only, and is then asked about this one.
function exam(kind, votes) {
  const right = votes.filter(Boolean).length;
  const to = decide(kind, right, votes.length);
  const count = (certaintyFor) => votes.filter((isRight) => isMistake(certaintyFor(isRight), isRight)).length;
  const before = count(() => kind.certainty);
  const after = count((isRight) => decide(kind, right - Number(isRight), votes.length - 1));
  return { right, all: votes.length, to, before, after, isLearned: to !== kind.certainty && after < before };
}

// How many more apps are needed when people say the same there. Null when it would take very many.
function stillNeeded(kind, votes) {
  for (let more = 1; more <= 20; more++) if (exam(kind, [...votes, ...Array(more).fill(kind.certainty === 'potential')]).isLearned) return more;
  return null;
}

// answers: { app, person, key, rule, certainty, language, isSerious, answer }, the oldest first
export function study(answers) {
  // The newest answer about a finding counts, also when it was taken back.
  const latest = new Map();
  for (const a of answers) latest.set(`${a.app} ${a.key}`, a);
  const given = [...latest.values()].filter((a) => a.answer === 'right' || a.answer === 'wrong');
  const kinds = new Map();
  for (const a of given) {
    const kind = { rule: a.rule, certainty: a.certainty, language: a.language, isSerious: Boolean(a.isSerious) };
    const id = idOf(kind);
    const known = kinds.get(id) ?? kinds.set(id, { kind, apps: new Map(), people: new Set() }).get(id);
    known.apps.set(a.app, (known.apps.get(a.app) ?? 0) + (a.answer === 'right' ? 1 : -1));
    known.people.add(a.person);
  }
  return {
    answers: given.length, apps: new Set(given.map((a) => a.app)).size, people: new Set(given.map((a) => a.person)).size,
    kinds: [...kinds].map(([id, { kind, apps, people }]) => {
      // Every app counts once, however many findings of this kind it has.
      const votes = [...apps.values()].filter(Boolean).map((n) => n > 0);
      const result = exam(kind, votes);
      return { id, ...kind, ...result, people: people.size, needed: result.isLearned || !result.before ? null : stillNeeded(kind, votes) };
    }),
  };
}

// The lessons that the owner chose and that still pass the exam. Without the answers behind it, a lesson ends by itself.
export function lessonsInUse({ kinds }, chosen) {
  return kinds.filter((k) => k.isLearned && chosen.includes(k.id)).map(({ id, to, right, all }) => ({ id, to, right, all }));
}

export function applyLessons(findings, lessons) {
  const known = new Map(lessons.map((l) => [l.id, l]));
  return findings.map((f) => {
    const lesson = known.get(idOf(kindOf(f)));
    return lesson ? { ...f, certainty: lesson.to, learned: { from: f.certainty, right: lesson.right, all: lesson.all } } : f;
  });
}
