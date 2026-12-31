// Checks what an AI model answered. It can make things up, so a flaw only counts when the line that should show it really stands in the app.
import { createHash } from 'node:crypto';
import { maskSecrets } from '../engine/mask.js';
import { KINDS } from './questions.js';

export const AI_CHECK = 'ai-reader';
const MOST_FOUND = 25; // For one question
const LEVELS = ['high', 'medium', 'low'];
// The worst that a kind can be. A page that is slow or not finished harms nobody as much as an open door does.
const AT_MOST = { unfinished: 'medium', slow: 'medium', setup: 'medium' };
const milder = (a, b) => LEVELS[Math.max(LEVELS.indexOf(a), LEVELS.indexOf(b))];
export const atMost = (kind, severity) => milder(severity, AT_MOST[kind] ?? 'high');

const squeeze = (text) => text.replace(/\s+/g, '');

// Plain text of one length. An answer may repeat what stood in the app, so a link that is not from there could lead anywhere.
function plain(value, most, known) {
  const text = maskSecrets(String(value ?? '')).replace(/[\u0000-\u001F\u007F-\u009F\u200B-\u200F\u2028-\u202E\u2066-\u2069]+/g, ' ').replace(/\s+/g, ' ')
    .replace(/https?:\/\/[^\s"'<>)\]]+/gi, (link) => (known.includes(link.replace(/[.,;:]+$/, '')) ? link : 'an address')).trim();
  if (text.length <= most) return text;
  const cut = text.slice(0, most);
  const end = cut.lastIndexOf('. ');
  return end > most / 2 ? cut.slice(0, end + 1) : `${cut.slice(0, cut.lastIndexOf(' '))}…`;
}
const asSentence = (text) => (text && !/[.!?…]$/.test(text) ? `${text}.` : text);

// The file that an answer means: by its whole path, or by the end of it when only one file has that.
function fileFor(path, part) {
  const asked = String(path ?? '').trim().replace(/^(?:FILE\s+)?[./\\]*/, '').replaceAll('\\', '/');
  if (!asked) return null;
  const exact = part.find((p) => p.file.path === asked);
  if (exact) return exact;
  const ending = part.filter((p) => p.file.path.endsWith(`/${asked}`) || asked.endsWith(`/${p.file.path}`));
  return ending.length === 1 ? ending[0] : null;
}

// The words in a text or in a line of code: "session_start" and "sessionStart" are both "session" and "start".
const wordsIn = (text) => new Set(text.replace(/([a-z\d])([A-Z])/g, '$1 $2').toLowerCase().match(/[a-z]{4,}/g) ?? []);

// The row that a quote was copied from. Several rows can read the same, so the one inside of the named function wins.
// about: what the answer says about the flaw. Small models copy several lines, and then the one that it talks about most counts.
export function rowOf(quote, inside, rows, about = '') {
  const talk = wordsIn(about);
  const fits = (line) => {
    const words = [...wordsIn(line)];
    const shared = words.filter((w) => talk.has(w)).length;
    return shared + shared / (words.length + 1);
  };
  // Lines such as "});" stand everywhere and show nothing.
  const telling = String(quote ?? '').split('\n').map((raw) => ({ line: squeeze(raw), fit: fits(raw) })).filter((l) => l.line.length >= 4 && /\w{2}/.test(l.line))
    .sort((a, b) => b.fit - a.fit || b.line.length - a.line.length).map((l) => l.line);
  const squeezed = rows.map((r) => squeeze(r.text));
  for (const line of telling) {
    let found = squeezed.flatMap((r, i) => (r === line ? [i] : []));
    if (!found.length && line.length >= 12) found = squeezed.flatMap((r, i) => (r.includes(line) || (r.length >= 12 && line.includes(r)) ? [i] : []));
    if (!found.length) continue;
    const name = /[\w$]{3,}/.exec(String(inside ?? '').replace(/^(?:async|function|const|def|class)\s+/, ''))?.[0];
    const start = found.length > 1 && name ? rows.findIndex((r) => new RegExp(`(?<![\\w$])${name.replace(/\$/g, '\\$')}(?![\\w$])`).test(r.text)) : -1;
    return rows[found.find((i) => i >= start) ?? found[0]];
  }
  return null;
}

// Words that say nothing about which flaw it is
const EMPTY = new Set('and any all are can for from get has have into its may not only that the this via when while who with without missing lack lacks lacking check checks checked checking everyone anyone everybody every each user users person people page pages app application potential possible never still'.split(' '));
// "cookies" and "cookie", or "limiting" and "limits", count as one word.
const stem = (word) => word.replace(/ies?$/, 'y').replace(/(?<=[a-z]{2}[a-rt-z])s$/, '').replace(/(?<=[a-z]{3})(?:ing|ed)$/, '').replace(/(?<=[a-z]{3})e$/, '');
const tellingWords = (name, line) => {
  const place = new Set([...wordsIn(line)].map(stem));
  const words = name.replace(/([a-z\d])([A-Z])/g, '$1 $2').toLowerCase().match(/[a-z]{3,}/g) ?? [];
  return new Set(words.filter((w) => !EMPTY.has(w)).map(stem).filter((w) => !place.has(w)));
};

// How many telling words two names share, and how many each of them has. Null: one of them says too little.
function compare(a, b, line = '') {
  const [one, other] = [tellingWords(a, line), tellingWords(b, line)];
  return one.size && other.size ? { shared: [...one].filter((w) => other.has(w)).length, fewer: Math.min(one.size, other.size), more: Math.max(one.size, other.size) } : null;
}

// Whether two names mean the same flaw. A login without a limit and a login without a way to get a new password are two, although both
// point to the first line of the login. The words of that line only name the place. Null: the names say too little.
export function isAlike(a, b, line) {
  const words = compare(a, b, line);
  return words && words.shared > words.fewer / 2;
}
// reach: how many lines may lie between them
export const isSameFlaw = (a, b, reach = 0) => a.file === b.file && Math.abs(a.row.line - b.row.line) <= reach && (isAlike(a.title, b.title, a.row.text) ?? a.kind === b.kind);

// SENTINEL names its own finding at the same line in other words, so two that are the same are enough.
export function isNamed(title, name) {
  const words = compare(title, name);
  return Boolean(words && words.shared > 1 && words.shared >= words.fewer / 2);
}

// Small models report a flaw again that they were told about, at another line of the file. Then nearly all words are the same.
export function isRepeat(a, b) {
  const words = a.file === b.file ? compare(a.title, b.title) : null;
  return Boolean(words && words.shared > 1 && words.shared >= words.more * 0.7);
}

// A name for the flaw that stays the same when the app is checked again, however the model puts it then.
export const markOf = (file, text) => `${file}:${createHash('sha256').update(squeeze(text)).digest('hex').slice(0, 10)}`;

// Returns { claims, lost }. lost: how many flaws were thrown away, because they do not fit the app
export function readFound(answer, part) {
  const given = Array.isArray(answer?.flaws) ? answer.flaws.slice(0, MOST_FOUND) : [];
  const claims = [];
  let lost = 0;
  const known = part.map((p) => p.file.text).join('\n');
  for (const f of given) {
    const chosen = f && typeof f === 'object' && Object.hasOwn(KINDS, f.kind) ? fileFor(f.file, part) : null;
    const row = chosen && rowOf(f.line, f.inside, chosen.rows, `${f.title} ${f.why} ${f.fix}`);
    const [title, why, fix] = row ? [plain(f.title, 110, known).replace(/[.:]+$/, ''), asSentence(plain(f.why, 600, known)), asSentence(plain(f.fix, 600, known))] : [];
    // A claim about "•••• (hidden)" is about what SENTINEL has put there. Only a password or a key that really is in the code may be named that way.
    const isAboutHidden = /•{2}|\(hidden\b/.test(`${title} ${why} ${fix}`) && !/^(?:secret|login)$/.test(f.kind);
    if (!row || title.length < 5 || why.length < 10 || fix.length < 5 || isAboutHidden) {
      lost++;
      continue;
    }
    const claim = { file: chosen.file, row, kind: f.kind, title, why, fix, severity: atMost(f.kind, LEVELS.includes(f.severity) ? f.severity : 'medium'), certain: f.certain === true };
    if (!claims.some((c) => isSameFlaw(c, claim))) claims.push(claim);
  }
  return { claims, lost };
}

// Returns what the second look says about each claim: number → { verdict, reason, severity, sameAs }
export function readJudged(answer, numbers, part) {
  const known = part.map((p) => p.file.text).join('\n');
  const judged = new Map();
  for (const a of Array.isArray(answer?.answers) ? answer.answers : []) {
    if (!numbers.includes(a?.number) || judged.has(a.number) || !/^(true|false|unclear|known)$/.test(String(a.verdict))) continue;
    judged.set(a.number, {
      verdict: String(a.verdict), reason: asSentence(plain(a.reason, 400, known)), severity: LEVELS.includes(a.severity) ? a.severity : null,
      sameAs: numbers.includes(a.same_as) && a.same_as < a.number ? a.same_as : null,
    });
  }
  return judged;
}

export function asHit({ file, row, kind, title, why, fix, severity }, certainty) {
  // The line as it stands in the app names the flaw, because that one can be found again in a later check.
  const text = file.lines[row.line - 1] ?? row.text;
  return { rule: `by-ai-${kind}`, check: AI_CHECK, file: file.path, line: row.line, certainty, group: markOf(file.path, text), title, why, fix, severity };
}
export { milder };
