// Python texts with places for values: "%s and %(name)s" % (a, b) and "{} and {name:>5}".format(a, b).
import { dataNames } from './name-lists.js';

const PERCENT = /%(?:\((\w*)\))?[-+#0 ]*[\d*]*(?:\.[\d*]+)?([a-zA-Z%])/g;
const BRACES = /\{\{|\}\}|\{([^{}:!]*)(?:![rsa])?(:[^{}]*(?:\{[^{}]*\}[^{}]*)*)?\}/g;
const TAKES_NUMBER = /^[diouxXeEfFgG]$/;
const SHOWS_NUMBER = /[bcdeEfFgGnoxX%,]$/;

function placesIn(text, sign) {
  const out = [];
  for (const m of text.matchAll(sign === '%' ? PERCENT : BRACES)) {
    if (sign === '%' ? m[2] === '%' : /^(?:\{\{|\}\})$/.test(m[0])) continue;
    out.push({
      name: sign === '%' ? m[1] ?? '' : /^\w*/.exec(m[1])[0],
      before: text.slice(0, m.index),
      isNumber: sign === '%' ? TAKES_NUMBER.test(m[2]) : SHOWS_NUMBER.test(m[2] ?? ''),
    });
  }
  return out;
}

// The values that go into a text, each with the text in front of it: [{ seq, before, isNumber }].
// Those whose place is not known have no "before".
// Whether this is data and not a page: {"name": name}, data = {…}, or what a function of the app gives that ends like that. It is sent as JSON.
export function givesData(seq, env) {
  if (seq.length !== 1) return false;
  const [v] = seq;
  if (v.kind === 'group') return v.name !== '(' && !v.steps.length;
  if (v.kind !== 'name') return false;
  if (!v.args && !v.steps.length) return (env.fn.dataNames ??= dataNames(env.text)).has(v.name);
  const own = env.find(v, v.steps.length);
  return own.length > 0 && own.every((fn) => env.app.answerOf(fn).isData);
}

export function filledIn(text, sign, args) {
  const places = placesIn(text, sign);
  const named = new Map(args.filter((a) => a.label).map((a) => [a.label, a]));
  const inOrder = args.filter((a) => !a.label && !/^\*/.test(a[0]?.op ?? ''));
  const used = new Set();
  const out = [];
  let count = 0;
  for (const place of places) {
    const seq = !place.name ? inOrder[count++] : /^\d+$/.test(place.name) ? inOrder[Number(place.name)] : named.get(place.name);
    if (!seq) continue;
    used.add(seq);
    out.push({ seq, before: place.before, isNumber: place.isNumber });
  }
  for (const seq of args) if (!used.has(seq)) out.push({ seq, before: null, isNumber: false });
  return out;
}

// What stands behind the % of a text: one value, (a, b) or {'name': a}
export function percentValues(right) {
  const [v] = right;
  if (right.length === 1 && v.kind === 'group' && !v.steps.length && (v.name === '(' || v.name === '{')) return v.args;
  return [right];
}
