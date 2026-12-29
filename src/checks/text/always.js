// Conditions that decide nothing, in every language: role == "admin" or "editor", and x != 1 or x != 2.
import { partsOf } from '../decisions/conditions.js';
import { brief } from './reading.js';

const FIXED = /^(?:[rbuf]{0,2}(["'])(?:(?!\1)[^\\]|\\.)+\1|(?!0+(?:\.0+)?$)\d+(?:\.\d+)?)$/i;
const MESSAGE = /^[rbuf]{0,2}["'](?:[A-Z¡¿À-Ý]|[^]*\s)/; // Forms ask like this: value.length > 1 or "Two are required"
const COMPARES = /[!=]=|[<>]|\b(?:in|is|not|instanceof)\b|^!/;
const CHOOSES = /\?[^.?]|\bif\b[^]*\belse\b/;
// Whether a part only gives yes or no. In  at >= 0 and names[at]  the last part gives a name.
function isQuestion(part, depth = 0) {
  const { by, parts } = partsOf(part);
  if (by && depth < 6) return by === 'and' ? isQuestion(parts.at(-1), depth + 1) : parts.every((p) => isQuestion(p, depth + 1));
  let outer = part.replace(/(["'])(?:(?!\1)[^\\]|\\.)*\1/g, '_');
  for (let k = 0; k < 8 && /[([{]/.test(outer); k++) outer = outer.replace(/\([^()[\]{}]*\)|\[[^()[\]{}]*\]|\{[^()[\]{}]*\}/g, '_');
  return COMPARES.test(outer) && !CHOOSES.test(outer);
}
const DIFFERS = /^([^"'=!<>]*?(?:\[\s*["'][\w-]+["']\s*\][^"'=!<>]*?)?)\s*(!==?|<>|===?)\s*(["'][^"']*["']|-?\d+(?:\.\d+)?)$/;

/**
 * condition: the text of a condition. isValue: it is worked out for a return or a variable, where  name or "Guest"  is fine.
 * Gives { note, never }, or null.
 */
export function decidesNothing(condition, isValue = false, depth = 0) {
  if (condition.length > 2000 || depth > 6) return null;
  const { by, parts } = partsOf(condition);
  const [or, and] = /\|\||&&/.test(condition) ? ['||', '&&'] : ['or', 'and'];
  if (!by) {
    const inner = /^(?:not\b|!)\s*(\([^]*\))$/.exec(parts[0])?.[1];
    return inner ? decidesNothing(inner, false, depth + 1) : null;
  }
  if (by === 'or') {
    const lone = parts.find((p, i) => i > 0 && FIXED.test(p) && !(isValue && MESSAGE.test(p)));
    if (lone && (!isValue || parts.every((p) => p === lone || FIXED.test(p) || isQuestion(p)))) return { note: `"${or} ${brief(lone, 30)}" is true every time, whatever stands in front of it` };
  }
  // x != "a" or x != "b": every value differs from one of them. x == "a" and x == "b": nothing can be both.
  const sides = parts.map((p) => DIFFERS.exec(p)).filter((m) => m && (by === 'or') === /^(?:!|<>)/.test(m[2]));
  for (const [i, a] of sides.entries()) {
    const b = sides.slice(i + 1).find((x) => x[1] === a[1] && x[3].replace(/["']/g, '') !== a[3].replace(/["']/g, '') && /^["']/.test(x[3]) === /^["']/.test(a[3]));
    if (!b) continue;
    return by === 'or' ? { note: `Every value differs from ${brief(a[3], 20)} or from ${brief(b[3], 20)}. "${and}" is meant here` } : { never: true, note: `Nothing can be ${brief(a[3], 20)} and ${brief(b[3], 20)} at the same time. "${or}" is meant here` };
  }
  for (const p of parts) {
    const inner = decidesNothing(p, isValue, depth + 1);
    if (inner) return inner;
  }
  return null;
}

/** The single questions in a condition: not (a and b) or c → a, b, c */
export function* questionsIn(condition, depth = 0) {
  const { by, parts } = partsOf(condition);
  for (const p of parts) {
    const inner = p.replace(/^(?:not\b|!(?!=))\s*/, '');
    if (depth < 6 && (by || inner !== p)) yield* questionsIn(inner, depth + 1);
    else yield p;
  }
}
