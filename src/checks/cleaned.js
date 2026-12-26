// What a replacement takes out of a text, in any language. It is tried on small texts, so it does not matter how the replacement is written.
// Answers with words: no< no" no' no: no/ … for each sign that is gone, esc' and esc" for quotes that are only made harmless for queries,
// sh' for quotes that are made harmless for commands, path when it cannot lead to another folder.
// Two words sum up others: line when it stays on one line, and plain when only letters, digits and - _ . , : @ / are left.
const RISKY = [...'<>"\'`&;|$(){}[]\\*?~#!%=+^\n '];
const SIGNS = [...RISKY, ':', '/', '\r'];
const UPWARD = ['../a', 'a/../b', '....//a', '..././a', '.../...//a']; // ".." alone only names a folder, and that cannot be read like a file.
const LEADS_UP = /(?:^|[\\/])\.\.(?:[\\/]|$)/;

export const EVERYTHING = new Set([...SIGNS.map((s) => `no${s}`), 'path', 'line', 'plain']);

// { text } or { pattern, flags } that is looked for, and what comes instead. Null when only the first place changes, or when the pattern cannot be read.
const changes = new Map();
export function changeBy({ text, pattern, flags = '', by = '', isAll = true }) {
  if (!isAll) return null;
  const key = `${text === undefined ? 'p' : 't'}${text ?? pattern}\n${flags}\n${by}`;
  if (changes.size > 2000) changes.clear();
  if (!changes.has(key)) changes.set(key, made());
  return changes.get(key);

  function made() {
    if (text !== undefined) return text ? (t) => t.replaceAll(text, () => by) : null;
    try {
      const re = new RegExp(pattern, `${flags.replace(/[^imsu]/g, '')}g`);
      return (t) => t.replace(re, by);
    } catch {
      return null;
    }
  }
}

// What one replacement does, without what came before it: the words that it adds, and the signs that it brings back.
const tried = new WeakMap();
function tryOut(change) {
  if (tried.has(change)) return tried.get(change);
  const adds = [];
  const brings = new Set();
  const after = (sign) => change(`a${sign}b`);
  for (const s of SIGNS) {
    if (!after(s).includes(s)) adds.push(`no${s}`);
    for (const sign of after(s).slice(1, -1)) if (sign !== s) brings.add(`no${sign}`);
  }
  for (const s of ["'", '"']) {
    const left = after(s).slice(1, -1);
    if (left === `${s}${s}` || left === `\\${s}`) adds.push(`esc${s}`);
    if (left === `'\\''` || left === `'"'"'`) adds.push("sh'");
  }
  if (UPWARD.every((t) => !LEADS_UP.test(change(t)))) adds.push('path');
  tried.set(change, { adds, brings });
  return tried.get(change);
}

// before: the words that already fit. A sign that a replacement brings back is there again.
export function takenBy(change, before = []) {
  const { adds, brings } = tryOut(change);
  const words = new Set([...[...before].filter((w) => w !== 'plain' && w !== 'line' && !brings.has(w)), ...adds]);
  if (RISKY.every((s) => words.has(`no${s}`))) words.add('plain');
  if (words.has('no\n') && words.has('no\r')) words.add('line');
  return words;
}

// For which uses a value is safe once these words fit, wherever it stands
export function usesAfter(words) {
  const has = (...all) => all.every((w) => words.has(w));
  return [
    ...(has('plain') ? ['sql', 'shell', 'search', 'quoted'] : has("no'") || has('no"') ? ['quoted'] : []),
    ...(has('no<', 'no"', "no'") ? ['html'] : []),
    ...(has('no:', 'no/') ? ['url', 'link'] : has('no:') ? ['link'] : []),
    ...(has('path') ? ['file'] : []),
    ...(has('line') ? ['log', 'mail'] : []),
  ];
}
