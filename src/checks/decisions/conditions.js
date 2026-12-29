// Every "if" of a function and what stands behind it, in every language: under which conditions does a piece of code run?
import { closing } from '../text/reading.js';

const known = new WeakMap();

/**
 * Every "if": { condition, at, from, to, isElse }. The code between from and to only runs when the condition is true,
 * or, with isElse, only when it is false.
 */
export function ifsIn(fn) {
  if (!known.has(fn)) known.set(fn, fn.lang === 'python' ? inPython(fn) : fn.lang === 'ruby' ? inRuby(fn) : inBrackets(fn));
  return known.get(fn);
}

/** The conditions that hold at one place of a function, from the outside in. */
export const conditionsAt = (fn, index) => ifsIn(fn).filter((i) => index >= i.from && index < i.to);

const LEAVES = /\b(?:return|throw|raise|abort|exit|die|panic|redirect(?:_to)?|halt)\b|\.(?:Abort\w*|sendError)\s*\(/;

/** Whether the code behind an "if" ends the function. */
export const leaves = (fn, { from, to }) => LEAVES.test(fn.bare.slice(from, to));

function inBrackets(fn) {
  const { bare, text, lang } = fn;
  const out = [];
  const add = (condition, at, start) => {
    const body = bodyFrom(bare, start);
    out.push({ condition, at, from: start, to: body.to });
    const other = /^\s*else\b(?!\s*if\b)\s*/.exec(bare.slice(body.next, body.next + 200));
    if (!other) return;
    const from = body.next + other[0].length;
    out.push({ condition, at, from, to: bodyFrom(bare, from).to, isElse: true });
  };
  if (lang === 'go') {
    // if err := check(); err != nil {
    for (const m of bare.matchAll(/\bif\s+([^{\n]{1,400})\{/g)) add(text.slice(m.index + m[0].indexOf(m[1]), m.index + m[0].length - 1).split(';').at(-1).trim(), m.index, m.index + m[0].length - 1);
    return out;
  }
  for (const m of bare.matchAll(/(?<![\w$.])(?:else)?if\s*(?=\()/g)) {
    const open = m.index + m[0].length;
    const end = closing(bare, open);
    if (end > 0) add(text.slice(open + 1, end).trim(), m.index, end + 1);
  }
  return out;
}

// { … }, or one statement, or PHP's  if (…): … endif;
function bodyFrom(bare, start) {
  const at = start + /^\s*/.exec(bare.slice(start))[0].length;
  if (bare[at] === '{') {
    const end = closing(bare, at);
    const to = end < 0 ? bare.length : end + 1;
    return { to, next: to };
  }
  if (bare[at] === ':') {
    const end = /\b(?:endif|else|elseif)\b/.exec(bare.slice(at));
    const to = end ? at + end.index : bare.length;
    return { to, next: to };
  }
  let depth = 0;
  for (let i = at; i < bare.length; i++) {
    const c = bare[i];
    if ('([{'.includes(c)) depth++;
    else if (')]}'.includes(c)) { if (--depth < 0) return { to: i, next: i }; } else if (depth) continue;
    else if (c === ';') return { to: i + 1, next: i + 1 };
    else if (c === '\n' && !/^\s*(?:[.?:&|+)\]}]|else\b)/.test(bare.slice(i + 1, i + 60)) && !/[,(+:&|?=]\s*$/.test(bare.slice(Math.max(at, i - 8), i))) return { to: i, next: i };
  }
  return { to: bare.length, next: bare.length };
}

const endOfIndent = (text, from, indent) => {
  let i = text.indexOf('\n', from);
  while (i >= 0) {
    const next = text.indexOf('\n', i + 1);
    const line = text.slice(i + 1, next < 0 ? text.length : next);
    if (line.trim() && /^[ \t]*/.exec(line)[0].length <= indent) return i;
    i = next;
  }
  return text.length;
};

function inPython({ bare, text }) {
  const out = [];
  for (const m of bare.matchAll(/^([ \t]*)(?:el)?if\b[ \t]*([^\n]*?):[ \t]*(?=\n|$|[^\s:\]}])/gm)) {
    const head = m.index + m[0].indexOf(m[2], m[1].length);
    const from = m.index + m[0].length;
    const lineEnd = bare.indexOf('\n', from);
    const to = lineEnd === from ? endOfIndent(bare, from, m[1].length) : lineEnd < 0 ? bare.length : lineEnd; // if x: return
    const condition = text.slice(head, head + m[2].length).trim();
    out.push({ condition, at: m.index, from, to });
    const other = new RegExp(`^\\n${m[1]}else[ \\t]*:`).exec(bare.slice(to, to + 200));
    if (other) out.push({ condition, at: m.index, from: to + other[0].length, to: endOfIndent(bare, to + other[0].length, m[1].length), isElse: true });
  }
  return out;
}

function inRuby({ bare, text }) {
  const out = [];
  for (const m of bare.matchAll(/^([ \t]*)(if|elsif|unless)\b[ \t]*([^\n]+)/gm)) {
    const from = m.index + m[0].length;
    out.push({ condition: text.slice(from - m[3].length, from).trim(), at: m.index, from, to: endOfIndent(bare, from, m[1].length), isElse: m[2] === 'unless' });
  }
  // return if params[:role] == "admin"
  for (const m of bare.matchAll(/^([ \t]*)(\S[^\n]*?)[ \t](if|unless)\b[ \t]+([^\n]+)/gm)) {
    if (/^(?:if|elsif|unless|while|when)\b/.test(m[2])) continue;
    const from = m.index + m[1].length;
    const end = m.index + m[0].length;
    out.push({ condition: text.slice(end - m[4].length, end).trim(), at: m.index, from, to: from + m[2].length, isElse: m[3] === 'unless' });
  }
  return out;
}

/** The parts of a condition at its outermost level: { parts, by } with by = 'and', 'or' or null. */
export function partsOf(condition) {
  const code = unwrapped(condition);
  for (const [by, pattern] of [['or', /\|\||\bor\b/y], ['and', /&&|\band\b/y]]) {
    const parts = [];
    let depth = 0;
    let from = 0;
    for (let i = 0; i < code.length; i++) {
      const c = code[i];
      if (c === '"' || c === "'" || c === '`') {
        for (i++; i < code.length && code[i] !== c; i++) if (code[i] === '\\') i++;
      } else if ('([{'.includes(c)) depth++;
      else if (')]}'.includes(c)) depth--;
      else if (!depth) {
        pattern.lastIndex = i;
        const m = pattern.exec(code);
        if (!m) continue;
        parts.push(code.slice(from, i));
        i += m[0].length - 1;
        from = i + 1;
      }
    }
    if (parts.length) return { by, parts: [...parts, code.slice(from)].map(unwrapped) };
  }
  return { by: null, parts: [code] };
}

function unwrapped(code) {
  let e = code.trim();
  while (e.startsWith('(') && closing(e, 0) === e.length - 1) e = e.slice(1, -1).trim();
  return e;
}
