// The code of a file or a function as text, for searching. Comments are blanked out, and everything stays in its place.
import { withoutComments } from '../text/reading.js';

export function cleanText(info) {
  info.clean ??= withoutComments(info.text, info.lang);
  return info.clean;
}

// The statements of a function, those in its inner blocks included.
export const statementsOf = (fn) => fn.list ?? (fn.from === fn.to ? [fn.head] : fn.info.statements.slice(fn.from, fn.to));

// Where the text of a function starts in its file.
export function startOf(fn) {
  const list = statementsOf(fn).filter(Boolean);
  const own = list.length ? list[0].items[0]?.s ?? list[0].start : Infinity;
  const head = fn.head && !fn.isBlock ? fn.head.items[0]?.s ?? Infinity : Infinity;
  const first = Math.min(own, head);
  return first === Infinity ? fn.head?.items[0]?.s ?? 0 : first;
}

// The text of a function, its head included.
export function codeOf(fn) {
  if (fn.code !== undefined) return fn.code;
  const list = statementsOf(fn).filter(Boolean);
  const clean = cleanText(fn.info);
  if (fn.isRest) fn.code = list.filter((s) => s.items.length).map((s) => clean.slice(s.items[0].s, s.end)).join('\n');
  else fn.code = list.length || fn.head ? clean.slice(startOf(fn), list.reduce((end, s) => Math.max(end, s.end), fn.head && !fn.isBlock ? fn.head.end : 0)) : '';
  return fn.code;
}

// Whether a function has a pattern in it. Every statement may ask, so the answer is kept.
export function holds(fn, pattern) {
  fn.holds ??= new Map();
  const key = `${pattern.flags}/${pattern.source}`;
  if (!fn.holds.has(key)) fn.holds.set(key, pattern.test(codeOf(fn)));
  return fn.holds.get(key);
}
