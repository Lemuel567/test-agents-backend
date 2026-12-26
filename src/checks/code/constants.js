// Works out values that are the same each time, such as 7 * 18 + 106 > 200 and "ABC".charAt(1).
import { plainOf } from './words.js';

export const ANY = Object.freeze({ isAny: true }); // One of the app's own texts or numbers, but not known which one.
export const givenAt = (index) => ({ isAny: true, ofGiven: new Set([index]) }); // The same, as long as this is fixed that the function is given.
// What is known of a value that is made from these. Null when one of them can be different each time.
export function anyOf(list) {
  if (!list.every(Boolean)) return null;
  const given = list.flatMap((x) => [...(x.ofGiven ?? [])]);
  return given.length ? { isAny: true, ofGiven: new Set(given) } : ANY;
}
const LEVELS = { '||': 1, or: 1, '&&': 2, and: 2, '==': 3, '!=': 3, '===': 3, '!==': 3, '<': 4, '>': 4, '<=': 4, '>=': 4, '+': 5, '-': 5, '*': 6, '/': 6, '%': 6 };
const WORDS = new Map([['true', true], ['false', false], ['null', null], ['nil', null]]);
const IS_CONSTANT = /^[A-Z][A-Z0-9_]*[A-Z0-9]$/; // MAX_SIZE

const fixed = (value, isReal = false) => ({ value, isReal });

function numberOf(text) {
  const plain = text.replaceAll('_', '');
  const isHex = /^0[xXbB]/.test(plain);
  const value = Number(isHex ? plain.replace(/[uUlL]+$/, '') : plain.replace(/[a-zA-Z]+$/, ''));
  return Number.isNaN(value) ? ANY : fixed(value, !isHex && /[.eE]|[fFdDmM]$/.test(plain));
}

// Returns { value }, ANY, or null when the value can be different each time.
// lookUp(v, n) knows about names, lists and calls: what a value is after its first n steps.
export function fixedValue(seq, lookUp) {
  const parts = splitChoice(seq); // a ? b : c
  if (parts) {
    const { value } = fixedValue(parts[0], lookUp) ?? {};
    const ways = typeof value === 'boolean' ? [parts[value ? 1 : 2]] : parts.slice(1);
    return either(ways.map((way) => fixedValue(way, lookUp)));
  }
  let at = 0;

  function sum(level) {
    let left = one();
    while (left && LEVELS[seq[at]?.op] >= level) {
      const { op } = seq[at++];
      const isDecided = (LEVELS[op] === 2 && left.value === false) || (LEVELS[op] === 1 && left.value === true); // false && …
      const right = sum(LEVELS[op] + 1);
      if (!right && !isDecided) return null;
      if (!isDecided) left = combined(op, left, right);
    }
    return left;
  }

  function one() {
    const v = seq[at++];
    if (!v) return null;
    if (v.op === undefined) return whole(v);
    if (v.op === '!' || v.op === 'not') {
      const inner = one();
      return typeof inner?.value === 'boolean' ? fixed(!inner.value) : null;
    }
    if (v.op !== '-') return null;
    const inner = one();
    return typeof inner?.value === 'number' ? fixed(-inner.value, inner.isReal) : inner;
  }

  // A value with its steps: "abc".substring(1).length(), names.get(0), new Names().first()
  function whole(v) {
    let known = null;
    let done = v.steps.length;
    while (!known && done > 0) {
      known = lookUp(v, done);
      if (!known) done--;
    }
    known ??= start(v);
    for (const step of v.steps.slice(done)) known &&= after(known, step);
    return known;
  }

  function start(v) {
    if (v.kind === 'num') return numberOf(v.name);
    if (v.kind === 'sym') return ANY;
    if (v.kind === 'text') {
      if (v.parts.every((p) => typeof p === 'string')) return fixed(plainOf(v.word));
      return anyOf(v.parts.filter((p) => typeof p !== 'string').map((p) => fixedValue(p, lookUp)));
    }
    if (v.kind === 'group') {
      if (v.name === '(' && v.args.length === 1) return fixedValue(v.args[0], lookUp);
      return v.args.length ? anyOf(v.args.map((a) => fixedValue(a, lookUp))) : null;
    }
    if (v.kind !== 'name' || v.args) return lookUp(v, 0);
    if (WORDS.has(v.name)) return fixed(WORDS.get(v.name));
    return lookUp(v, 0) ?? (IS_CONSTANT.test(v.steps.at(-1)?.name ?? v.name) && !v.steps.some((s) => s.args || s.index) ? ANY : null);
  }

  // One step further: .charAt(1), .length(), [2]
  function after(known, step) {
    const args = (step.args ?? step.index ?? []).map((a) => fixedValue(a, lookUp));
    if (args.some((a) => !a)) return null;
    const { value } = known;
    if (typeof value !== 'string' || !args.every((x) => 'value' in x)) return step.name === 'as' ? known : anyOf([known, ...args]);
    const [a, b] = args.map((x) => x.value);
    if (step.name === 'charAt' || step.index) return fixed(value[a] ?? '');
    if (/^(length|size|Length|count)$/.test(step.name)) return fixed(value.length);
    if (/^(equals|Equals|eql\?)$/.test(step.name)) return fixed(value === a);
    if (/^(isEmpty|empty\?)$/.test(step.name)) return fixed(value === '');
    if (step.name === 'substring' && args.length) return fixed(value.substring(a, b));
    return /^(as|toString|to_s|intern)$/.test(step.name) ? known : ANY;
  }

  const first = sum(1);
  return at === seq.length ? first : null;
}

// "a ? b : c" → [a, b, c], or null
export function splitChoice(seq) {
  const at = seq.findIndex((x) => x.op === '?');
  if (at < 1) return null;
  let depth = 0;
  const middle = seq.findIndex((x, k) => k > at && ((x.op === '?' && ++depth < 0) || (x.op === ':' && depth-- === 0)));
  return middle < 0 ? null : [seq.slice(0, at), seq.slice(at + 1, middle), seq.slice(middle + 1)];
}

// What is known when a value can be any one of these.
export function either(list) {
  const [first] = list;
  if (!first || list.some((x) => !x)) return null;
  if (list.every((x) => x === first || ('value' in first && x.value === first.value))) return first;
  return list.some((x) => x.slots) ? null : anyOf(list);
}

function combined(op, left, right) {
  if (!('value' in left) || !('value' in right)) return anyOf([left, right]);
  const [a, b] = [left.value, right.value];
  const isReal = left.isReal || right.isReal;
  if (op === '+') return typeof a === 'number' && typeof b === 'number' ? fixed(a + b, isReal) : fixed(`${a}${b}`);
  if (/^[/%]$/.test(op) && b === 0) return ANY;
  switch (op) {
    case '-': return fixed(a - b, isReal);
    case '*': return fixed(a * b, isReal);
    case '/': return fixed(isReal ? a / b : Math.trunc(a / b), isReal);
    case '%': return fixed(a % b, isReal);
    case '==': case '===': return fixed(a === b);
    case '!=': case '!==': return fixed(a !== b);
    case '<': return fixed(a < b);
    case '>': return fixed(a > b);
    case '<=': return fixed(a <= b);
    case '>=': return fixed(a >= b);
    default: return right; // The left side of && and || did not decide it.
  }
}
