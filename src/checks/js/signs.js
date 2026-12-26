// What a value can no longer hold after it was cleaned: name.replace(/</g, '&lt;') leaves no "<" behind.
// The words for what is gone are explained in cleaned.js.
import { answersIn } from './answers.js';
import { calleeName, enclosingFunction, isFunction, propName, receiverOf, staticString, unwrap } from './ast.js';
import { changeBy, EVERYTHING as ALL, takenBy as taken } from '../cleaned.js';

// These words are kept together in one text, with spaces between them.
const isWord = (w) => !/\s/.test(w);
const takenBy = (change) => new Set([...taken(change)].filter(isWord));

const KEEPS = /^(?:trim|trimStart|trimEnd|toString|toLowerCase|toUpperCase|slice|substring|substr|normalize|pop|shift|at|filter|reverse|sort|concat|valueOf)$/;
const DECODES = /^(?:decodeURIComponent|decodeURI|unescape|atob)$/;
const NOTHING = new Set();
const EVERYTHING = new Set([...ALL].filter(isWord));
const DEEPEST = 20;
const MOST_STEPS = 400; // for one value

const both = (sets) => (sets.length ? new Set([...sets[0]].filter((w) => sets.every((s) => s.has(w)))) : NOTHING);

// isOf(node): whether a part of a value matters at all. Fixed text and what no visitor chose does not.
export function createSigns({ findVariable, isFixed, ownFunction }) {
  // The pattern or text that is looked for: { change: (text) => text } or null.
  function changeOf(what, by, isAll) {
    const w = unwrap(what);
    const written = by ? staticString(by) : null;
    if (by && written === null && !isFunction(unwrap(by)) && isFixed(by)) return null;
    const instead = written ?? ''; // replace(/[<>]/g, (sign) => NAMES[sign])
    const text = staticString(w);
    if (text !== null) return changeBy({ text, by: instead, isAll });
    const { pattern, flags } = patternOf(w) ?? {};
    return pattern === undefined ? null : changeBy({ pattern, flags, by: instead, isAll: isAll || flags.includes('g') });
  }

  function patternOf(node, depth = 0) {
    const n = unwrap(node);
    if (n?.regex) return n.regex;
    if ((n?.type === 'NewExpression' || n?.type === 'CallExpression') && n.callee.name === 'RegExp') {
      const pattern = staticString(n.arguments[0]);
      return pattern === null ? patternOf(n.arguments[0], depth + 1) : { pattern, flags: staticString(n.arguments[1]) ?? '' };
    }
    if (n?.type !== 'Identifier' || depth > 2) return null;
    const v = findVariable(n);
    return v?.defs.length === 1 && v.defs[0].type === 'Variable' && v.defs[0].node.id.type === 'Identifier' && v.references.every((r) => !r.isWrite() || r.init) ? patternOf(v.defs[0].node.init, depth + 1) : null;
  }

  // What the last line before this place put into a variable, when it was put there in any case.
  function lastWrites(id) {
    const v = findVariable(id);
    if (!v || v.defs.length !== 1) return null;
    const own = enclosingFunction(id);
    const writes = v.references.filter((r) => r.isWrite() && r.writeExpr).sort((a, b) => a.identifier.range[0] - b.identifier.range[0]);
    if (writes.some((r) => enclosingFunction(r.identifier) !== own && r.identifier.range[0] > v.defs[0].name.range[0] && !r.init)) return null;
    const found = [];
    for (const r of writes.filter((w) => w.identifier.range[0] < id.range[0] && w.writeExpr.range[1] <= id.range[0]).reverse()) {
      found.push(r.writeExpr);
      if (r.init || isAlwaysBefore(r.identifier, id)) return found;
    }
    return v.defs[0].type === 'Parameter' ? null : found.length ? found : null;
  }

  function isAlwaysBefore(write, use) {
    for (let n = write.parent; n && !isFunction(n); n = n.parent) {
      if (/^(?:IfStatement|ConditionalExpression|LogicalExpression|SwitchCase|CatchClause|WhileStatement|ForStatement|ForOfStatement|ForInStatement)$/.test(n.type)) return n.range[0] <= use.range[0] && n.range[1] >= use.range[1];
    }
    return true;
  }

  const ofFunctions = new Map();
  function goneAfter(fn, isOf, depth) {
    if (ofFunctions.has(fn)) return ofFunctions.get(fn);
    ofFunctions.set(fn, NOTHING); // A function that calls itself
    const gone = both(answersIn(fn).filter((a) => !isFixed(a)).map((a) => goneIn(a, () => true, depth + 1)));
    ofFunctions.set(fn, gone);
    return gone;
  }

  let steps = 0;
  function goneIn(node, isOf = () => true, depth = 0) {
    if (!depth) steps = 0;
    const n = unwrap(node);
    if (!n || depth > DEEPEST || ++steps > MOST_STEPS) return NOTHING;
    const of = (part) => goneIn(part, isOf, depth + 1);
    const all = (parts) => both(parts.filter((p) => p && !isFixed(p) && isOf(p)).map(of));
    switch (n.type) {
      case 'Identifier': {
        const writes = lastWrites(n);
        return writes ? all(writes) : NOTHING;
      }
      case 'TemplateLiteral':
        return all(n.expressions);
      case 'BinaryExpression':
        return n.operator === '+' ? all([n.left, n.right]) : EVERYTHING;
      case 'LogicalExpression':
        return n.operator === '&&' ? of(n.right) : all([n.left, n.right]);
      case 'ConditionalExpression':
        return all([n.consequent, n.alternate]);
      case 'AwaitExpression':
        return of(n.argument);
      case 'AssignmentExpression':
        return n.operator === '=' ? of(n.right) : NOTHING;
      case 'MemberExpression':
        return n.computed && !propName(n) ? of(n.object) : NOTHING;
      case 'CallExpression':
        return ofCall(n, of, all, isOf, depth);
      default:
        return NOTHING;
    }
  }

  function ofCall(n, of, all, isOf, depth) {
    const name = calleeName(n) ?? '';
    const on = receiverOf(n);
    const first = staticString(n.arguments[0]);
    if (on && /^(?:replace|replaceAll)$/.test(name) && n.arguments.length === 2) {
      const before = of(on);
      const change = changeOf(n.arguments[0], n.arguments[1], name === 'replaceAll');
      if (change) return new Set([...before, ...takenBy(change)]);
      // path.normalize(name) leaves ".." only at the start, where this takes it away.
      const { pattern } = patternOf(n.arguments[0]) ?? {};
      return /^\^\(.*\\\.\\\..*\)[+*]/.test(pattern ?? '') && calleeName(unwrap(on)) === 'normalize' ? new Set([...before, 'path']) : before;
    }
    if (on && name === 'split') {
      const pattern = patternOf(n.arguments[0])?.pattern ?? '';
      return first === '/' || /^\[?(?:\\?\/|\\\\)+\]?\+?$/.test(pattern) ? new Set([...of(on), 'path']) : of(on);
    }
    if (on && name === 'join' && calleeName(unwrap(on)) === 'split') {
      const from = unwrap(on);
      const change = changeOf(from.arguments[0], n.arguments[0], true);
      return new Set([...of(receiverOf(from)), ...(change ? takenBy(change) : [])]);
    }
    if (/^(?:join|resolve|normalize)$/.test(name) && on?.type !== 'CallExpression' && n.arguments.length) {
      if (first === '/' || (name === 'normalize' && /^\//.test(staticString(unwrap(n.arguments[0])?.left) ?? ''))) return new Set([...all(n.arguments), 'path']);
      if (n.arguments.length > 1 || name === 'normalize') return all(n.arguments);
    }
    if (on && name === 'join') return (first ?? ',').includes('/') ? new Set([...of(on)].filter((w) => w !== 'path')) : of(on);
    if (name === 'String' && !on) return of(n.arguments[0]);
    if (DECODES.test(name)) return NOTHING;
    if (on && KEEPS.test(name)) return of(on);
    const fn = ownFunction(n.callee);
    if (!fn) return NOTHING;
    const own = goneAfter(fn, isOf, depth);
    return own.size ? own : NOTHING;
  }

  return { goneIn };
}

// Where a value stands in a page: between tags, in quotes, or at the start of a link.
function placeInPage(before) {
  const tag = /<[a-zA-Z!/][^<>]*$/.exec(before)?.[0];
  if (/<script\b[^<]*$/i.test(before)) return /"[^"\n]*$/.test(before.slice(before.lastIndexOf('\n') + 1)) ? ['no"', 'no<'] : ["no'", 'no<'];
  if (!tag) return ['no<'];
  const attribute = /([\w-]+)\s*=\s*(["']?)([^"']*)$/.exec(tag);
  if (!attribute) return ['plain'];
  const needs = attribute[2] ? [`no${attribute[2]}`] : ['plain'];
  return /^(?:href|src|action|formaction|data)$/i.test(attribute[1]) && !attribute[3] ? [...needs, 'no:'] : needs;
}

// Whether what is gone is enough for a use. before is the fixed text in front of the value.
export function isEnough(words, use, before = '') {
  if (use === 'path') return words.has('path');
  if (use === 'page') return placeInPage(before).every((w) => words.has(w));
  if (use === 'command') return words.has('plain') || (/'[^'"\s]*$/.test(before) && (words.has("no'") || words.has("sh'")));
  const quote = /(["'])\s*%?$/.exec(before)?.[1];
  return words.has('plain') || Boolean(quote && words.has(`no${quote}`)); // use === 'query'
}

// Quotes in a query that are doubled by hand: right in most databases, but not in all.
export const isHalfway = (words, before = '') => {
  const quote = /(["'])\s*%?$/.exec(before)?.[1];
  return Boolean(quote && words.has(`esc${quote}`));
};
