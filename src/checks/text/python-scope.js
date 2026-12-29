// Which names exist where in a Python file, worked out in the order in which Python runs it. It finds names that were never made or
// imported, and those that a function uses before they get a value.
import { statements } from './python-tree.js';
import { LONGEST } from './reading.js';

const KEYWORDS = new Set('False None True and as assert async await break class continue def del elif else except finally for from global if import in is lambda nonlocal not or pass raise return try while with yield'.split(' '));
export const BUILTINS = new Set(`ArithmeticError AssertionError AttributeError BaseException BaseExceptionGroup BlockingIOError BrokenPipeError BufferError BytesWarning ChildProcessError ConnectionAbortedError ConnectionError ConnectionRefusedError ConnectionResetError DeprecationWarning EOFError Ellipsis EncodingWarning EnvironmentError Exception ExceptionGroup FileExistsError FileNotFoundError FloatingPointError FutureWarning GeneratorExit IOError ImportError ImportWarning IndentationError IndexError InterruptedError IsADirectoryError KeyError KeyboardInterrupt LookupError MemoryError ModuleNotFoundError NameError NotADirectoryError NotImplemented NotImplementedError OSError OverflowError PendingDeprecationWarning PermissionError ProcessLookupError PythonFinalizationError _IncompleteInputError RecursionError ReferenceError ResourceWarning RuntimeError RuntimeWarning StopAsyncIteration StopIteration SyntaxError SyntaxWarning SystemError SystemExit TabError TimeoutError TypeError UnboundLocalError UnicodeDecodeError UnicodeEncodeError UnicodeError UnicodeTranslateError UnicodeWarning UserWarning ValueError Warning WindowsError ZeroDivisionError
  abs aiter all anext any ascii bin bool breakpoint bytearray bytes callable chr classmethod compile complex copyright credits delattr dict dir divmod enumerate eval exec exit filter float format frozenset getattr globals hasattr hash help hex id input int isinstance issubclass iter len license list locals map max memoryview min next object oct open ord pow print property quit range repr reversed round set setattr slice sorted staticmethod str sum super tuple type vars zip
  __build_class__ __debug__ __doc__ __import__ __loader__ __name__ __package__ __spec__ __file__ __path__ __builtins__ __annotations__ __dict__ __cached__ __module__ __qualname__ __class__ __class_getitem__ __firstlineno__
  _ reveal_type get_ipython display`.split(/\s+/));

const WORD = /[A-Za-z_\u0080-\uffff][\w\u0080-\uffff]*/y;
const NUMBER = /(?:0[xXoObB][\da-fA-F_]+|(?:\d[\d_]*(?:\.[\d_]*)?|\.\d[\d_]*)(?:[eE][+-]?\d[\d_]*)?)[jJ]?/y;
const isQuote = (c) => c === '"' || c === "'";
const isSpace = (c) => c === ' ' || c === '\t' || c === '\r' || c === '\f';

// ---- Moving through a line. Texts are blank in it, but the values in f"…{x}…" are still there.
const prefixAt = (t, i) => /[rbfut]{0,2}$/i.exec(t.slice(Math.max(0, i - 2), i))[0];
function endOfText(t, i, to) {
  const quote = t.startsWith(t[i].repeat(3), i) ? t[i].repeat(3) : t[i];
  let k = i + quote.length;
  if (!/f/i.test(prefixAt(t, i))) {
    const end = t.indexOf(quote, k);
    return end < 0 ? to : end + quote.length;
  }
  while (k < to && !t.startsWith(quote, k)) k = t[k] === '{' ? endOfField(t, k, to) : k + 1;
  return Math.min(to, k + quote.length);
}
function endOfField(t, i, to) {
  let level = 0;
  let k = i;
  do {
    if (t[k] === '{') level++;
    else if (t[k] === '}') level--;
    k++;
  } while (k < to && level > 0);
  return k;
}
function closeOf(t, open, to) {
  let depth = 0;
  for (let i = open; i < to; i++) {
    const c = t[i];
    if (isQuote(c)) i = endOfText(t, i, to) - 1;
    else if (c === '(' || c === '[' || c === '{') depth++;
    else if ((c === ')' || c === ']' || c === '}') && --depth === 0) return i;
  }
  return to;
}
// Goes over what stands outside of brackets and texts, and stops where test(i) says so.
function seek(t, from, to, test) {
  for (let i = from; i < to; i++) {
    const c = t[i];
    if (isQuote(c)) i = endOfText(t, i, to) - 1;
    else if (test(i)) return i;
    else if (c === '(' || c === '[' || c === '{') i = closeOf(t, i, to);
  }
  return -1;
}
const isWordAt = (t, i, word) => t.startsWith(word, i) && !/[\w.]/.test(t[i - 1] ?? ' ') && !/\w/.test(t[i + word.length] ?? ' ');
function splitAt(t, from, to, sign) {
  const out = [];
  for (let start = from; ;) {
    const at = seek(t, start, to, (i) => t[i] === sign);
    if (at < 0) return [...out, [start, to]];
    out.push([start, at]);
    start = at + 1;
  }
}
const skip = (t, i) => { while (isSpace(t[i])) i++; return i; };

/**
 * info: a file as readPython() gives it. Gives { names, stars, missing, early, asked, isOpen } or null when it cannot be read:
 * names: Map(name → { line, kind, module, name }) of what the file itself makes or imports; stars: modules of  from x import *
 * missing: names nobody made: { name, line, attribute, fn, cls, isAnnotation, isGuarded }; early: names that a function uses before they get a value
 * asked: [{ name, attribute, line, to }] of  helpers.send  where helpers was imported; from: every  from module import name
 */
export function readScopes(info) {
  const { lines } = info;
  if (lines.some((l) => l.code.length >= LONGEST)) return null;
  const module = scopeOf('module', null);
  const out = { names: module.names, stars: [], missing: [], early: [], asked: [], from: [], isOpen: false };
  const later = [];
  let place = null; // { line, loops, isGuarded, isTried, isOptional }
  let isFuture = false;

  function scopeOf(kind, parent, more) {
    return { kind, parent, names: new Map(), outer: new Set(), used: new Map(), ...more };
  }
  const around = (scope, test) => { let s = scope; while (s && !test(s)) s = s.parent; return s; };
  const homeOf = (scope) => around(scope, (s) => s.kind !== 'group');

  function make(name, scope, about = {}) {
    let home = homeOf(scope);
    if (home.outer.has(name)) home = home.isGlobal?.has(name) ? module : around(home.parent, (s) => s.names.has(name)) ?? module;
    const early = home.kind === 'function' && !home.names.has(name) ? home.used.get(name) : null;
    // In a loop, the value may come from the round before.
    if (early && !early.loops.some((l) => place.loops.includes(l))) out.early.push({ name, line: early.line, made: place.line, from: early.from, fn: home.fn, isAdded: about.isAdded });
    if (!home.names.has(name)) home.names.set(name, { line: place.line, kind: 'value', loops: place.loops, ...about });
    else if (about.kind && home.names.get(name).kind !== about.kind) home.names.get(name).kind = 'value';
  }

  function ask(name, scope, attribute, isAnnotation) {
    let canSeeClass = true;
    for (let s = scope; s; s = s.parent) {
      if (s.kind === 'class' && !canSeeClass) continue;
      const found = s.names.get(name);
      if (found) {
        const home = homeOf(scope);
        if (!isAnnotation && home.kind === 'function' && s !== home && !home.outer.has(name) && !home.names.has(name) && s.kind !== 'group' && !home.used.has(name)) home.used.set(name, { ...place, from: s.kind });
        if (attribute && /^(?:module|import)$/.test(found.kind)) out.asked.push({ name, attribute, line: place.line, to: found });
        return;
      }
      if (s.kind !== 'group') canSeeClass = false;
    }
    if (BUILTINS.has(name)) {
      const home = homeOf(scope);
      if (home.kind === 'function' && !home.outer.has(name) && !home.used.has(name)) home.used.set(name, { ...place, from: 'builtin' });
      return;
    }
    if (place.isTried) return;
    const owner = around(scope, (s) => s.kind === 'class');
    const fn = around(scope, (s) => s.kind === 'function');
    if (fn && !isAnnotation && !fn.used.has(name)) fn.used.set(name, { ...place, from: null });
    out.missing.push({ name, line: place.line, attribute, scope, fn: fn?.fn ?? null, isInClass: Boolean(owner?.names.has(name)), owner: owner?.name ?? null, isAnnotation, isGuarded: place.isGuarded, loops: place.loops });
  }

  // ---- Expressions
  function read(t, from, to, scope, { inCall = false, isAnnotation = false } = {}) {
    for (let i = from; i < to;) {
      const c = t[i];
      if (isQuote(c)) {
        const end = endOfText(t, i, to);
        if (/f/i.test(prefixAt(t, i))) readFields(t, i + 1, end, scope);
        i = end;
      } else if (c === '(' || c === '[' || c === '{') {
        const close = closeOf(t, i, to);
        readGroup(t, i + 1, close, scope, c === '(', isAnnotation);
        i = close + 1;
      } else if ((c >= '0' && c <= '9') || (c === '.' && /\d/.test(t[i + 1] ?? ''))) {
        NUMBER.lastIndex = i;
        i += Math.max(1, NUMBER.exec(t)?.[0].length ?? 1);
      } else {
        WORD.lastIndex = i;
        const word = WORD.exec(t)?.[0];
        if (!word) { i++; continue; }
        const end = i + word.length;
        if (word === 'lambda') i = readLambda(t, end, to, scope);
        else if (KEYWORDS.has(word) || (isQuote(t[end]) && /^[rbfut]{1,2}$/i.test(word))) i = end;
        else {
          let k = i - 1;
          while (k >= from && isSpace(t[k])) k--;
          const next = skip(t, end);
          if (t[k] === '.' && k >= from && t[k - 1] !== '.') i = end; // user.name
          else if (t[next] === ':' && t[next + 1] === '=') {
            make(word, scope);
            i = next + 2;
          } else if (inCall && t[next] === '=' && t[next + 1] !== '=') i = next + 1; // save(name=…)
          else {
            const dot = t[next] === '.' ? skip(t, next + 1) : -1;
            WORD.lastIndex = dot;
            ask(word, scope, dot > 0 ? WORD.exec(t)?.[0] ?? null : null, isAnnotation);
            i = end;
          }
        }
      }
    }
  }
  // f"{user.name!r:>{width}}"
  function readFields(t, from, to, scope) {
    for (let i = from; i < to; i++) {
      if (t[i] !== '{') continue;
      const end = endOfField(t, i, to);
      const stop = seek(t, i + 1, end - 1, (k) => (t[k] === ':' || (t[k] === '!' && t[k + 1] !== '=')));
      const last = stop < 0 ? end - 1 : stop;
      read(t, i + 1, t[last - 1] === '=' && !/[=!<>]/.test(t[last - 2] ?? '') ? last - 1 : last, scope);
      if (stop >= 0) readFields(t, stop, end - 1, scope);
      i = end - 1;
    }
  }
  // (a, b), save(name=x), [n * 2 for n in numbers if n], {k: v for k, v in pairs}
  function readGroup(t, from, to, scope, inCall, isAnnotation) {
    const isFor = (i) => isWordAt(t, i, 'for');
    let at = seek(t, from, to, isFor);
    if (at < 0) return void read(t, from, to, scope, { inCall, isAnnotation });
    const inner = scopeOf('group', scope);
    for (const m of t.slice(from, to).matchAll(/(?<![\w.])([A-Za-z_]\w*)\s*:=/g)) make(m[1], scope); // [name for place in places if (name := nameOf(place))]
    const parts = []; // What stands between the targets
    let start = from;
    while (at >= 0) {
      const word = seek(t, at + 3, to, (i) => isWordAt(t, i, 'in'));
      if (word < 0) break;
      parts.push([start, at]);
      bind(t, at + 3, word, inner, true);
      start = word + 2;
      at = seek(t, start, to, isFor);
    }
    parts.push([start, to]);
    for (const [a, b] of parts) read(t, a, b, inner, { inCall });
  }
  function readLambda(t, from, to, scope) {
    const colon = seek(t, from, to, (i) => t[i] === ':');
    if (colon < 0) return to;
    const inner = scopeOf('lambda', scope);
    for (const [a, b] of splitAt(t, from, colon, ',')) readParameter(t, a, b, inner, scope, false);
    const end = seek(t, colon + 1, to, (i) => t[i] === ',');
    const stop = end < 0 ? to : end;
    const own = place;
    later.push(() => { place = { ...own, isTried: false, isOptional: false }; read(t, colon + 1, stop, inner); });
    return stop;
  }
  // name: str = "x", *args, **more
  function readParameter(t, from, to, inner, scope, canExplain = true) {
    const at = skip(t, from);
    WORD.lastIndex = t[at] === '*' ? skip(t, at + (t[at + 1] === '*' ? 2 : 1)) : at;
    const name = WORD.exec(t)?.[0];
    if (!name) return;
    inner.names.set(name, { line: place.line, kind: 'value', loops: [] });
    const equals = seek(t, from, to, (i) => t[i] === '=' );
    const colon = canExplain ? seek(t, from, equals < 0 ? to : equals, (i) => t[i] === ':') : -1;
    if (colon >= 0) read(t, colon + 1, equals < 0 ? to : equals, scope, { isAnnotation: true });
    if (equals >= 0) read(t, equals + 1, to, scope);
  }

  // Names that get a value: a, (b, c), *rest. In  user.name = …  and  names[i] = …  the first name is only used.
  function bind(t, from, to, scope, isInner = false, about) {
    for (const [a, b] of splitAt(t, from, to, ',')) {
      let i = skip(t, a);
      if (t[i] === '*') i = skip(t, i + 1);
      let end = b;
      while (end > i && isSpace(t[end - 1])) end--;
      if (i >= end) continue;
      if ((t[i] === '(' || t[i] === '[') && closeOf(t, i, end) === end - 1) {
        bind(t, i + 1, end - 1, scope, isInner, about);
        continue;
      }
      WORD.lastIndex = i;
      const word = WORD.exec(t)?.[0];
      if (word && i + word.length === end && !KEYWORDS.has(word)) {
        if (isInner) scope.names.set(word, { line: place.line, kind: 'value', loops: [] });
        else make(word, scope, about);
      } else read(t, i, end, scope);
    }
  }

  // ---- Statements
  function simple(t, scope) {
    const word = /^[a-z]+(?!\w)/.exec(t)?.[0];
    if (t.startsWith('@')) return read(t, 1, t.length, scope);
    if (word === 'import') {
      for (const [a, b] of splitAt(t, 6, t.length, ',')) {
        const m = /^\s*([\w.]+)(?:\s+as\s+(\w+))?\s*$/.exec(t.slice(a, b));
        if (m) make(m[2] ?? m[1].split('.')[0], scope, { kind: 'module', module: m[2] ? m[1] : m[1].split('.')[0], name: null });
      }
      return;
    }
    if (word === 'from' && /\bimport\b/.test(t)) {
      const m = /^from\s*(\.*\s*[\w.]*)\s*import\b\s*\(?([^)]*)/.exec(t);
      const from = m?.[1].replace(/\s/g, '') ?? '';
      if (from === '__future__') isFuture ||= /\bannotations\b/.test(m[2]);
      if (/^\s*\*/.test(m?.[2] ?? '*')) return void out.stars.push(from);
      for (const part of m[2].split(',')) {
        const x = /^\s*(\w+)(?:\s+as\s+(\w+))?\s*$/.exec(part);
        if (!x) continue;
        make(x[2] ?? x[1], scope, { kind: 'import', module: from, name: x[1] });
        if (from !== '__future__') out.from.push({ module: from, name: x[1], line: place.line, isOptional: place.isOptional });
      }
      return;
    }
    if (word === 'global' || word === 'nonlocal') {
      const home = homeOf(scope);
      for (const m of t.slice(word.length).matchAll(/\w+/g)) {
        home.outer.add(m[0]);
        if (word === 'global') {
          (home.isGlobal ??= new Set()).add(m[0]);
          if (!module.names.has(m[0])) module.names.set(m[0], { line: place.line, kind: 'value', loops: [], isPromised: true });
        }
      }
      return;
    }
    if (word && KEYWORDS.has(word)) return read(t, word.length, t.length, scope);
    const alias = /^type\s+(\w+)\s*(?:\[[^=]*\])?\s*=(?!=)/.exec(t);
    if (alias) {
      make(alias[1], scope);
      return;
    }
    assignment(t, scope);
  }
  function assignment(t, scope) {
    let equals = []; // Where a single "=" stands
    let added = -1; // total += 1
    let colon = -1;
    seek(t, 0, t.length, (i) => {
      if (isWordAt(t, i, 'lambda')) return true;
      if (t[i] === ':' && colon < 0 && t[i + 1] !== '=' && !equals.length) colon = i;
      if (t[i] !== '=' || t[i + 1] === '=' || /[=!<>:]/.test(t[i - 1] ?? '')) return t[i] === '=' && /[<>]/.test(t[i - 1] ?? '') && t[i - 1] === t[i - 2] ? ((added = i), true) : false;
      if (/[-+*/%&|^@]/.test(t[i - 1] ?? '')) added = i;
      else equals.push(i);
      return added >= 0;
    });
    if (added >= 0) {
      const target = t.slice(0, added).replace(/[-+*/%&|^@<>]+$/, '');
      read(t, 0, target.length, scope);
      read(t, added + 1, t.length, scope);
      if (/^\s*\w+\s*$/.test(target)) make(target.trim(), scope, { isAdded: true });
      return;
    }
    if (colon >= 0) { // name: str = "x"
      const [at = t.length] = equals;
      if (homeOf(scope).kind !== 'function') read(t, colon + 1, at, scope, { isAnnotation: true });
      if (at < t.length) read(t, at + 1, t.length, scope);
      if (at < t.length || homeOf(scope).kind !== 'module') bind(t, 0, colon, scope);
      else if (/^\s*\w+\s*$/.test(t.slice(0, colon)) && !module.names.has(t.slice(0, colon).trim())) make(t.slice(0, colon).trim(), scope);
      return;
    }
    if (!equals.length) return void read(t, 0, t.length, scope);
    read(t, equals.at(-1) + 1, t.length, scope);
    let start = 0;
    for (const at of equals) {
      bind(t, start, at, scope);
      start = at + 1;
    }
    equals = null;
  }

  function define(s, scope) {
    const t = s.head;
    const m = /^(async\s+)?def\s+([\w\u0080-\uffff]+)\s*/.exec(t);
    if (!m) return;
    const inner = scopeOf('function', scope, { fn: m[2], line: s.line });
    let i = m[0].length;
    if (t[i] === '[') {
      const end = closeOf(t, i, t.length);
      for (const x of t.slice(i + 1, end).matchAll(/(?:^|,)\s*\*{0,2}(\w+)/g)) inner.names.set(x[1], { line: s.line, kind: 'value', loops: [] });
      i = skip(t, end + 1);
    }
    const close = closeOf(t, i, t.length);
    // Type parameters are known in the annotations, too.
    const outer = inner.names.size ? { ...scopeOf('group', scope), names: new Map(inner.names) } : scope;
    for (const [a, b] of splitAt(t, i + 1, close, ',')) readParameter(t, a, b, inner, outer);
    const arrow = t.indexOf('->', close);
    if (arrow >= 0) read(t, arrow + 2, t.length, outer, { isAnnotation: true });
    make(m[2], scope, { kind: 'function' });
    const own = place;
    later.push(() => { place = { ...own, loops: [], isTried: false, isOptional: false }; block(s.body, inner); });
  }
  function defineClass(s, scope) {
    const t = s.head;
    const m = /^class\s+([\w\u0080-\uffff]+)\s*/.exec(t);
    if (!m) return;
    const inner = scopeOf('class', scope, { name: m[1] });
    let i = m[0].length;
    if (t[i] === '[') {
      const end = closeOf(t, i, t.length);
      for (const x of t.slice(i + 1, end).matchAll(/(?:^|,)\s*\*{0,2}(\w+)/g)) inner.names.set(x[1], { line: s.line, kind: 'value', loops: [] });
      i = skip(t, end + 1);
    }
    if (t[i] === '(') read(t, i + 1, closeOf(t, i, t.length), inner.names.size ? { ...scopeOf('group', scope), names: inner.names } : scope, { inCall: true });
    block(s.body, inner);
    make(m[1], scope, { kind: 'class' });
  }
  // case Point(x=0, y=top) | [first, *rest] if first > top
  function pattern(t, scope) {
    const guard = seek(t, 0, t.length, (i) => isWordAt(t, i, 'if'));
    const end = guard < 0 ? t.length : guard;
    for (const m of t.slice(0, end).matchAll(/(?<![\w.])([A-Za-z_]\w*)(\s*(?:\(|\.|=(?!=)|["']))?/g)) {
      if (KEYWORDS.has(m[1]) || m[1] === '_' || /["']$/.test(m[2] ?? '')) continue;
      if (!m[2]) make(m[1], scope);
      else if (!/=$/.test(m[2])) ask(m[1], scope, null, false);
    }
    if (guard >= 0) read(t, guard + 2, t.length, scope);
  }

  const CATCHES = /^except\s*\*?\s*$|\bNameError\b/;
  const MAY_LACK = /^except\s*\*?\s*$|\b(?:ImportError|ModuleNotFoundError|Exception|BaseException)\b/;
  const OLD = /\bversion_info\b|\bPY_?[23]\b|\bpython_version\b|\bhexversion\b|\bTYPE_CHECKING\b|\bis_?py(?:thon)?_?[23]\b/i;
  let loops = 0;
  function block(list, scope) {
    for (const [i, s] of list.entries()) {
      const before = place;
      place = { ...before, line: s.line };
      one(list, i, s, scope);
      place = before;
    }
  }
  function one(list, i, s, scope) {
    const t = s.head;
    if (t.includes(':=')) for (const m of t.matchAll(/(?<![\w.])([A-Za-z_]\w*)\s*:=/g)) make(m[1], scope); // tags(old) if (old := find()) else ()
    const inner = (more) => { const before = place; place = { ...before, ...more }; block(s.body, scope); place = before; };
    switch (s.word) {
      case null: {
        for (const [a, b] of s.text.includes(';') ? splitAt(s.text, 0, s.text.length, ';') : [[0, s.text.length]]) {
          const one1 = s.text.slice(a, b).trim();
          if (one1) simple(one1, scope);
        }
        return;
      }
      case 'def': return define(s, scope);
      case 'class': return defineClass(s, scope);
      case 'for': {
        const start = /^(?:async\s+)?for\b/.exec(t)[0].length;
        const at = seek(t, start, t.length, (k) => isWordAt(t, k, 'in'));
        const loop = { loops: [...place.loops, ++loops] };
        if (at >= 0) read(t, at + 2, t.length, scope);
        place = { ...place, ...loop };
        if (at >= 0) bind(t, start, at, scope);
        return inner(loop);
      }
      case 'while': {
        place = { ...place, loops: [...place.loops, ++loops] };
        read(t, 5, t.length, scope);
        return inner({});
      }
      case 'with': {
        const start = /^(?:async\s+)?with\b/.exec(t)[0].length;
        const first = skip(t, start);
        const isWrapped = t[first] === '(' && closeOf(t, first, t.length) === t.trimEnd().length - 1 && seek(t, first + 1, t.trimEnd().length - 1, (k) => isWordAt(t, k, 'as')) >= 0;
        for (const [a, b] of splitAt(t, isWrapped ? first + 1 : start, isWrapped ? t.trimEnd().length - 1 : t.length, ',')) {
          const as = seek(t, a, b, (k) => isWordAt(t, k, 'as'));
          read(t, a, as < 0 ? b : as, scope);
          if (as >= 0) bind(t, as + 2, b, scope);
        }
        return inner({});
      }
      case 'try': {
        const after = [];
        for (let k = i + 1; k < list.length && /^(?:except|else|finally)$/.test(list[k].word ?? ''); k++) if (list[k].word === 'except') after.push(list[k].head);
        return inner({ isTried: place.isTried || after.some((h) => CATCHES.test(h)), isOptional: place.isOptional || after.some((h) => MAY_LACK.test(h)) });
      }
      case 'except': {
        const as = seek(t, 6, t.length, (k) => isWordAt(t, k, 'as'));
        read(t, 6, as < 0 ? t.length : as, scope);
        const name = as < 0 ? null : t.slice(as + 2).trim();
        const home = homeOf(scope);
        const had = name ? home.names.get(name) : null;
        if (name) make(name, scope);
        inner({});
        // Python forgets the name of the error behind the block.
        if (name && !had && home.names.get(name)?.line === s.line) home.names.delete(name);
        return;
      }
      case 'match': read(t, 5, t.length, scope); return inner({});
      case 'case': pattern(t.slice(4), scope); return inner({});
      case 'if': case 'elif': {
        read(t, s.word.length, t.length, scope);
        return inner({ isGuarded: place.isGuarded || OLD.test(t) });
      }
      default: return inner({});
    }
  }

  place = { line: 1, loops: [], isGuarded: false, isTried: false, isOptional: false };
  block(statements(lines), module);
  for (let i = 0; i < later.length; i++) later[i]();
  out.isOpen = /(?<![\w.])exec\(|\b(?:globals|vars)\(\)\s*(?:\[[^\]]*\]\s*=(?!=)|\.update\()|\blocals\(\)\s*(?:\.update\(|\[[^\]]*\]\s*=(?!=))|\b__builtins__\b|\bbuiltins\.\w+\s*=(?!=)|\bsys\.modules\[\s*__name__\s*\]/.test(info.file.text);
  // Classes and functions further down: only an annotation at the top asks for them too early, and since Python 3.14 that works.
  out.missing = out.missing.filter((m) => !module.names.get(m.name)?.isPromised && !(m.isAnnotation && (isFuture || module.names.has(m.name) || m.scope.kind === 'class')));
  return out;
}
