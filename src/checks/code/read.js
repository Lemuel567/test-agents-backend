// Reads Java, Kotlin, C#, Go, Ruby and Python as statements, functions and classes. It is not a full compiler: what it does not know, it passes over.
import { changedFields, globalNames } from './name-lists.js';
import { pythonField, pythonHead, pythonParams, pythonStatements } from './read-python.js';
import { checkDepth, plainOf, wordsOf } from './words.js';

export const FLOW_LANGS = ['java', 'kotlin', 'csharp', 'go', 'ruby'];
const CLOSING = { '(': ')', '[': ']', '{': '}' };
const NOT_A_FUNCTION = { java: /^(if|for|while|switch|catch|synchronized|try|do|else|return|new|throw|yield|assert|super|this|case)$/, csharp: /^(if|for|foreach|while|switch|catch|try|using|lock|fixed|when|where|do|else|return|new|await|throw|yield|checked|unchecked|unsafe|sizeof|typeof|nameof|base|this|case|default)$/ };
const CARRIES_ON = /^(\.|\?\.|&\.|::|!!|,|\)|\]|;|\?:|&&|\|\||\+|-|\*|\/|%|=|\?|:|==|!=)$/;
const RUBY_OPENS = /^(if|unless|while|until|for|case|begin|def|class|module)$/;
const RUBY_MIDDLE = /^(else|elsif|when|in|rescue|ensure)$/;

// { file, lang, statements, functions, classes }. A statement knows its words, and the range of statements in its blocks.
export function readCode(file, lang = file.lang, text = file.text) {
  const words = wordsOf(text, lang);
  const statements = lang === 'python' ? pythonStatements(words, text) : lang === 'ruby' ? rubyStatements(words) : braceStatements(words, lang);
  const info = { file, lang, text, statements, functions: [], classes: [], package: '', imports: [] };
  statements.forEach((s, index) => {
    s.items = trimmed(s.items);
    s.index = index;
    s.line = file.lineAt(s.items[0]?.s ?? s.start);
    s.end = lastOf(s.items)?.e ?? s.start;
  });
  for (const b of statements.blocks) for (let i = b.from; i < b.to; i++) statements[i].inside = b; // Inner blocks come later, and win.
  collect(info);
  restOf(info);
  return info;
}

// A list that grew one by one has room for many more. In a large app, those empty places need more memory than the code.
function trimmed(items) {
  for (const w of items) if (w.items) w.items = trimmed(w.items);
  return items.slice();
}

// Code outside every function: scripts, class bodies in Ruby, and the start file of a C# app.
function restOf(info) {
  const own = new Array(info.statements.length).fill(true);
  for (const fn of info.functions) for (let i = fn.from; i < fn.to; i++) own[i] = false;
  for (const fn of info.functions) own[fn.head.index] = false;
  for (const c of info.classes) {
    const head = info.statements[c.from - 1];
    if (head) own[head.index] = false;
  }
  const list = info.statements.filter((s, i) => own[i] && !/^(package|import|using|require|require_relative|namespace)$/.test(s.items[0]?.v ?? ''));
  if (list.length) info.rest = { name: '', owner: '', cls: null, params: [], type: '', notes: [], line: list[0].line, endLine: list.at(-1).line, info, head: null, inner: false, isRest: true, result: null, from: 0, to: 0, list };
}

function lastOf(items) {
  const last = items.at(-1);
  return last?.t === 'block' ? lastOf(items.slice(0, -1)) ?? last : last;
}

const lineEnds = (w) => !w || w.t !== 'op' || /^(\)|\]|\}|\+\+|--|!!|\*)$/.test(w.v); // After these, a new line starts a new statement.

function newStatement(list, start, level) {
  const s = { items: [], start, level, seq: null };
  list.push(s);
  return s;
}

// --- Java, Kotlin, C# and Go: { } and ; ---
function braceStatements(words, lang) {
  const list = Object.assign([], { blocks: [] });
  const byLine = lang === 'go' || lang === 'kotlin';
  let frame = { s: null, open: [], owner: null, up: null, level: 0, depth: 0 };
  const put = (w) => {
    frame.s ??= newStatement(list, w.s, frame.level);
    (frame.open.at(-1)?.items ?? frame.s.items).push(w);
  };
  const finish = () => {
    frame.s = null;
    frame.open = [];
  };
  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    const before = words[i - 1];
    if (byLine && w.nl && frame.s && !frame.open.length && lineEnds(before) && !(lang === 'kotlin' && /^(\.|\?\.|\?:|&&|\|\||\{)$/.test(w.v) && w.t === 'op') && !(lang === 'kotlin' && /^(as|else)$/.test(w.v)) && !onlyNotes(frame.s.items)) finish();
    if (w.t !== 'op') {
      put(w);
      continue;
    }
    if (w.v === '(' || w.v === '[' || (w.v === '{' && isLiteral(frame, before, w, lang))) {
      const group = { t: 'group', v: w.v, items: [], s: w.s, e: w.e, nl: w.nl, sp: w.sp };
      put(group);
      frame.open.push(group);
      checkDepth(frame.depth + frame.open.length);
    } else if (w.v === '{') {
      frame.s ??= newStatement(list, w.s, frame.level);
      const block = { t: 'block', v: '{', s: w.s, e: w.e, from: list.length, to: list.length, owner: frame.s };
      list.blocks.push(block);
      put(block);
      frame = { s: null, open: [], owner: block, up: frame, level: frame.level + 1, depth: frame.depth + frame.open.length + 1 };
      checkDepth(frame.depth);
    } else if (w.v === ')' || w.v === ']' || w.v === '}') {
      const at = frame.open.findLastIndex((g) => CLOSING[g.v] === w.v);
      if (at >= 0) {
        frame.open[at].e = w.e;
        frame.open.length = at;
      } else if (w.v === '}' && frame.up) {
        frame.owner.to = list.length;
        frame.owner.e = w.e;
        frame = frame.up;
        const next = words[i + 1];
        if (!frame.open.length && !(next?.t === 'op' && CARRIES_ON.test(next.v) && !(byLine && next.nl && !/^\??\./.test(next.v))) && !(lang === 'kotlin' && next?.v === 'else')) finish();
      }
    } else if (w.v === ';') {
      if (!frame.open.length) finish();
      else put(w);
    } else put(w);
  }
  for (let f = frame; f.up; f = f.up) f.owner.to = list.length;
  return list;
}

// { a, b } that holds values, not statements.
function isLiteral(frame, before, w, lang) {
  if (!before) return false;
  if (lang === 'kotlin') return false;
  if (lang === 'go') {
    if (/^(interface|struct)$/.test(before.v)) return !w.sp;
    if (!frame.open.length && /^(func|if|for|switch|select|else)$/.test(frame.s?.items[0]?.v ?? '')) return false; // There, { always begins a block.
    return (before.t === 'op' && /^[{,:([]$/.test(before.v)) || (!w.sp && !w.nl && (before.t === 'id' ? before.v !== 'else' : /^[\]}]$/.test(before.v)));
  }
  if (before.t === 'op' && /^(=|\(|,|\[|\]|\?|:|\{)$/.test(before.v)) return before.v !== '{' && before.v !== ':' ? true : frame.open.at(-1)?.v === '{';
  if (before.v === 'return') return true;
  if (lang !== 'csharp') return false;
  // new User { Name = name }, new Uri(x) { … }
  const items = frame.open.at(-1)?.items ?? frame.s?.items ?? [];
  const at = items.findLastIndex((x) => x.t === 'id' && x.v === 'new');
  return at >= 0 && items.slice(at + 1).every((x) => x.t === 'id' || (x.t === 'group' && x.v !== '{') || /^[.<>,?]$/.test(x.v));
}

const onlyNotes = (items) => items.length > 0 && !noteless(items).length;

// --- Ruby: def … end ---
function rubyStatements(words) {
  const list = Object.assign([], { blocks: [] });
  let frame = { s: null, open: [], owner: null, up: null, level: 0, depth: 0, waits: null };
  const put = (w) => {
    frame.s ??= newStatement(list, w.s, frame.level);
    (frame.open.at(-1)?.items ?? frame.s.items).push(w);
  };
  const finish = () => {
    frame.s = null;
    frame.open = [];
  };
  const enter = (w, close) => {
    frame.s ??= newStatement(list, w.s, frame.level);
    const block = { t: 'block', v: close === '}' ? '{' : w.v, s: w.s, e: w.e, from: list.length, to: list.length, params: [], owner: frame.s };
    list.blocks.push(block);
    put(block);
    frame = { s: null, open: [], owner: block, up: frame, level: frame.level + 1, depth: frame.depth + frame.open.length + 1, close };
    checkDepth(frame.depth);
  };
  const leave = (w, next) => {
    frame.owner.to = list.length;
    frame.owner.e = w.e;
    frame = frame.up;
    if (!frame.open.length && !(next?.t === 'op' && CARRIES_ON.test(next.v) && (!next.nl || /^&?\.$/.test(next.v)))) finish();
  };
  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    const before = words[i - 1];
    const next = words[i + 1];
    if (w.nl && frame.s && !frame.open.length && !frame.waits && lineEnds(before) && before?.t !== 'label' && !/^(and|or|not)$/.test(before?.v ?? '') && !(w.t === 'op' && /^&?\.$/.test(w.v))) finish();
    if (w.nl && frame.waits && !frame.open.length && lineEnds(before)) { // The head of "if", "while" and "def" ends with its line.
      const head = frame.waits;
      frame.waits = null;
      enter(head, 'end');
    }
    const isKey = w.t === 'id' && before?.v !== '.' && before?.v !== '&.' && before?.v !== 'def';
    const first = !frame.s || (!frame.open.length && !frame.s.items.length);
    if (isKey && w.v === 'end') {
      if (frame.waits) frame.waits = null;
      else if (frame.close === 'end') leave(w, next);
      else if (frame.up) { // A bracket was left open.
        while (frame.up && frame.close !== 'end') frame = frame.up;
        if (frame.up) leave(w, next);
      }
      continue;
    }
    if (isKey && RUBY_MIDDLE.test(w.v) && first && frame.close === 'end') {
      put(w);
      if (/^(else|ensure)$/.test(w.v)) finish();
      continue;
    }
    if (isKey && w.v === 'then') {
      if (frame.waits) {
        const head = frame.waits;
        frame.waits = null;
        enter(head, 'end');
      } else finish();
      continue;
    }
    if (isKey && RUBY_OPENS.test(w.v) && next?.v !== '.' && (first || (/^(if|unless|case|begin|while|until)$/.test(w.v) && before && (before.t === 'label' || (before.t === 'op' && !/^[)\]}]$/.test(before.v)) || (before.v === 'return' && w.v !== 'if' && w.v !== 'unless'))) || (w.v === 'def' && before?.t === 'id'))) {
      put(w);
      if (w.v === 'begin') enter(w, 'end');
      else if (w.v === 'def' && isShortDef(words, i)) continue;
      else frame.waits = w;
      continue;
    }
    if (isKey && w.v === 'do') {
      if (frame.waits && /^(while|until|for)$/.test(frame.waits.v)) {
        frame.waits = null;
      }
      enter(w, 'end');
      i = blockParams(words, i, frame.owner);
      continue;
    }
    if (w.t === 'op' && w.v === '{' && before && !w.nl && ((before.t === 'id' && !/^(return|and|or|not|if|unless|puts|when|in)$/.test(before.v)) || before.v === ')')) {
      enter(w, '}');
      i = blockParams(words, i, frame.owner);
      continue;
    }
    if (w.t === 'op' && CLOSING[w.v]) {
      const group = { t: 'group', v: w.v, items: [], s: w.s, e: w.e, nl: w.nl, sp: w.sp };
      put(group);
      frame.open.push(group);
      checkDepth(frame.depth + frame.open.length);
    } else if (w.t === 'op' && /^[)\]}]$/.test(w.v)) {
      const at = frame.open.findLastIndex((g) => CLOSING[g.v] === w.v);
      if (at >= 0) {
        frame.open[at].e = w.e;
        frame.open.length = at;
      } else if (w.v === '}' && frame.close === '}') leave(w, next);
    } else if (w.t === 'op' && w.v === ';' && !frame.open.length) {
      if (frame.waits) {
        const head = frame.waits;
        frame.waits = null;
        enter(head, 'end');
      } else finish();
    } else if (!(w.t === 'op' && w.v === '\\')) put(w);
  }
  for (let f = frame; f.up; f = f.up) f.owner.to = list.length;
  return list;
}

// def name(a) = value, which has no "end".
function isShortDef(words, i) {
  let k = i + 2;
  while (words[k]?.v === '.') k += 2;
  if (words[k]?.v === '(') {
    let depth = 0;
    do {
      if (words[k].v === '(') depth++;
      if (words[k].v === ')') depth--;
      k++;
    } while (k < words.length && depth);
  }
  return words[k]?.v === '=' && words[k].t === 'op' && !words[k].nl && words[k].sp;
}

// do |a, b|
function blockParams(words, i, block) {
  if (words[i + 1]?.v !== '|') return i;
  let k = i + 2;
  for (; k < words.length && words[k].v !== '|'; k++) if (words[k].t === 'id') block.params.push(words[k].v);
  return k;
}

// --- Functions and classes ---
const HEAD = /^(public|private|protected|internal|static|final|abstract|virtual|override|async|sealed|partial|synchronized|native|extern|unsafe|new|readonly|open|suspend|inline|operator|tailrec|default|strictfp|lateinit|const|data|inner|companion|enum|annotation|value|required|volatile|transient)$/;

// Takes @Notes(…), [Notes(…)] and #[Notes(…)] from the start: { notes: [{ name, items, s }], rest }.
export function noted(items) {
  const notes = [];
  let i = 0;
  for (;;) {
    if (items[i]?.v === '#' && items[i + 1]?.v === '[') i++; // PHP
    if (items[i]?.v === '@' && items[i + 1]?.t === 'id' && items[i + 1].v !== 'interface') {
      let k = i + 2;
      let name = items[i + 1].v;
      while ((items[k]?.v === '.' || items[k]?.v === ':') && items[k + 1]?.t === 'id') {
        name = items[k + 1].v;
        k += 2;
      }
      const args = items[k]?.t === 'group' && items[k].v === '(' ? items[k++] : null;
      notes.push({ name, items: args?.items ?? [], s: items[i].s });
      i = k;
    } else if (items[i]?.t === 'group' && items[i].v === '[' && items.length > i + 1) {
      let k = 0;
      const list = items[i].items;
      while (k < list.length) {
        if (list[k].t === 'id') {
          let name = list[k++].v;
          while (/^[.\\]$/.test(list[k]?.v) && list[k + 1]) {
            name = list[k + 1].v;
            k += 2;
          }
          if (list[k]?.v === ':') { // [return: NotNull]
            k++;
            continue;
          }
          notes.push({ name, items: list[k]?.t === 'group' ? list[k++].items : [], s: items[i].s });
        } else k++;
      }
      i++;
    } else return { notes, rest: items.slice(i) };
  }
}
const noteless = (items) => noted(items).rest;

export const written = (info, items) => (items.length ? info.text.slice(items[0].s, items.at(-1).e).replace(/\s+/g, ' ') : '');

function splitAt(items, sign) {
  const out = [[]];
  let angle = 0;
  for (const w of items) {
    if (w.t === 'op' && w.v === '<') angle++;
    if (w.t === 'op' && w.v === '>' && angle) angle--;
    if (w.t === 'op' && w.v === sign && !angle) out.push([]);
    else out.at(-1).push(w);
  }
  return out.filter((x) => x.length);
}

function paramsOf(items, lang) {
  if (lang === 'python') return pythonParams(items);
  const parts = splitAt(items, ',');
  if (lang === 'go') {
    const out = [];
    let type = '';
    for (const p of parts.reverse()) {
      if (p.length > 1) type = p.slice(1).map((w) => (w.t === 'group' ? '[]' : w.v)).join('');
      if (p[0].t === 'id') out.unshift({ name: p[0].v, type, notes: [] });
    }
    return out;
  }
  return parts.map((p) => {
    const { notes, rest } = noted(p);
    if (lang === 'ruby') {
      const w = rest.find((x) => x.t === 'id' || x.t === 'label');
      return { name: w?.v ?? '', type: '', notes: [], isLabel: w?.t === 'label' };
    }
    const before = splitAt(rest, '=')[0] ?? rest;
    if (lang === 'kotlin') {
      const at = before.findIndex((w) => w.v === ':');
      return { name: before[at < 0 ? before.length - 1 : at - 1]?.v ?? '', type: before.slice(at + 1).map((w) => (w.t === 'group' ? '' : w.v)).join(''), notes, isField: before.some((w) => /^va[lr]$/.test(w.v)) };
    }
    const name = before.findLast((w) => w.t === 'id');
    return { name: name?.v ?? '', type: before.filter((w) => w !== name && !/^(final|ref|out|in|params|this)$/.test(w.v)).map((w) => (w.t === 'group' ? '[]' : w.v)).join(''), notes };
  });
}

function collect(info) {
  const { statements, lang } = info;
  const stack = []; // Classes and functions around the statement: { kind, item, to }
  for (let i = 0; i < statements.length; i++) {
    const s = statements[i];
    while (stack.length && i >= stack.at(-1).to) stack.pop();
    const cls = stack.findLast((x) => x.kind === 'class')?.item ?? null;
    const outer = stack.findLast((x) => x.kind === 'function')?.item ?? null;
    const inClass = stack.at(-1)?.kind === 'class';
    const { notes, rest } = lang === 'python' ? { notes: [], rest: s.items } : noted(s.items);
    s.notes = notes;
    if (!stack.length && /^(package|import|using|require|require_relative|namespace)$/.test(rest[0]?.v ?? '')) {
      if (/^(package|namespace)$/.test(rest[0].v)) info.package = rest.slice(1).filter((w) => w.t !== 'block').map((w) => w.v).join('');
      else info.imports.push({ name: rest.slice(1).map((w) => (w.t === 'str' ? plainOf(w) : w.t === 'group' ? w.items.map((x) => (x.t === 'str' ? plainOf(x) : x.v)).join(' ') : w.v)).join(''), line: s.line });
      if (!rest.some((w) => w.t === 'block')) continue;
    }
    const found = lang === 'python' ? pythonHead(rest) : lang === 'php' ? phpHead(rest) : lang === 'ruby' ? rubyHead(rest) : lang === 'go' ? goHead(rest) : lang === 'kotlin' ? kotlinHead(rest) : javaHead(rest, lang, { cls, inClass, outer });
    if (!found) {
      if (inClass && cls) fieldOf(info, cls, rest, notes, s);
      else if (!stack.length && lang === 'python') constantOf(info, rest);
      continue;
    }
    const block = found.block ?? s.items.findLast((w) => w.t === 'block');
    const range = block ? { from: block.from, to: block.to } : { from: i + 1, to: i + 1 };
    if (found.kind === 'class') {
      const item = { name: found.name, kind: found.word, bases: found.bases ?? [], notes, head: s, fields: new Map(), methods: [], line: s.line, info, outer: cls, ...range };
      for (const p of paramsOf(found.params ?? [], lang)) if (p.name) item.fields.set(p.name, { type: p.type, notes: p.notes, line: s.line });
      info.classes.push(item);
      if (lang === 'go' && found.word === 'struct') for (let k = range.from; k < range.to; k++) goField(item, statements[k]);
      stack.push({ kind: 'class', item, to: range.to });
    } else {
      const fn = { name: found.name, owner: found.owner ?? cls?.name ?? '', cls, params: paramsOf(found.params ?? [], lang), type: found.type ?? '', notes, line: s.line, info, head: s, inner: Boolean(outer), isStatic: found.isStatic, isPublic: found.isPublic, result: found.result ?? null, ...range };
      if (found.result && !block) fn.from = fn.to = i; // One value, no block.
      if (lang === 'python' && inClass && /^(self|cls)$/.test(fn.params[0]?.name)) fn.params.shift(); // Nobody who calls it writes this one.
      fn.endLine = info.file.lineAt(block ? Math.max(block.s, block.e - 1) : s.end);
      info.functions.push(fn);
      cls?.methods.push(fn);
      if (found.isProperty) fieldOf(info, cls, rest, notes, s); // public string Name { get; set; }
      stack.push({ kind: 'function', item: fn, to: range.to });
    }
  }
}

const isPlainValue = (items) => /^(str|num|group)$/.test(items?.[0]?.t);

// Python: TABLE = "orders", outside of every function. It is only certain when no other line changes it.
function constantOf(info, items) {
  const own = pythonField(items);
  if (!own?.value) return;
  const constants = (info.constants ??= new Map());
  constants.set(own.name, { ...own, isFixed: !constants.has(own.name) && isPlainValue(own.value) && !(info.globals ??= globalNames(info.text)).has(own.name) });
}

function phpHead(items) {
  const at = items.findIndex((w) => w.t === 'id' && /^(class|interface|trait|function)$/.test(w.v));
  if (at < 0 || items.slice(0, at).some((w) => w.t !== 'id') || items[at + 1]?.t !== 'id') return null;
  const block = items.findLast((w) => w.t === 'block');
  const open = items.findIndex((w, i) => i > at && w.t === 'group' && w.v === '(');
  const isHidden = items.slice(0, at).some((w) => /^(private|protected)$/.test(w.v));
  if (items[at].v === 'function') {
    if (open < 0 || !block) return null;
    const type = items.slice(open + 1).filter((w) => w.t === 'id').map((w) => w.v).at(-1) ?? ''; // function orders(): ?OrderService
    return { kind: 'function', name: items[at + 1].v, params: items[open].items, type, block, isPublic: !isHidden };
  }
  const from = items.findIndex((w) => w.v === 'extends');
  const until = items.findIndex((w) => w.v === 'implements' || w.t === 'block');
  const base = from < 0 ? null : items.slice(from + 1, until < from ? undefined : until).filter((w) => w.t === 'id').at(-1)?.v; // extends \App\Base
  return { kind: 'class', word: items[at].v, name: items[at + 1].v, bases: base ? [base] : [] };
}

function basesOf(items) {
  return splitAt(items, ',').map((p) => p.find((w) => w.t === 'id' && !/^(extends|implements|permits|where)$/.test(w.v))).filter(Boolean).map((w) => w.v);
}

function javaHead(items, lang, { cls, inClass, outer }) {
  const at = items.findIndex((w) => w.t === 'id' && (w.v === 'enum' || !HEAD.test(w.v))); // Only Kotlin writes "enum" in front of "class".
  if (at < 0) return null;
  const first = items[at];
  if (/^(class|interface|enum|record|struct)$/.test(first.v) || (first.v === '@' && items[at + 1]?.v === 'interface')) {
    let k = at + 1;
    if (items[k]?.v === 'struct' || items[k]?.v === 'class') k++;
    const name = items[k]?.v ?? '';
    const params = items.slice(k + 1).find((w) => w.t === 'group' && w.v === '(');
    const words = items.slice(k + 1).filter((w) => w.t !== 'block' && w !== params);
    const from = words.findIndex((w) => /^(extends|implements|:)$/.test(w.v));
    const bases = from < 0 ? [] : words.slice(from).reduce((all, w) => (/^(extends|implements|:)$/.test(w.v) ? [...all, []] : (all.at(-1)?.push(w), all)), []).flatMap(basesOf);
    return { kind: 'class', word: first.v, name, bases, params: first.v === 'record' || params ? params?.items : [] };
  }
  const block = items.findLast((w) => w.t === 'block');
  const arrow = lang === 'csharp' ? items.findIndex((w) => w.t === 'op' && w.v === '=>') : -1;
  if (!block && arrow < 0) return null;
  const open = items.findIndex((w) => w.t === 'group' && w.v === '(');
  const equals = items.findIndex((w) => w.t === 'op' && w.v === '=');
  if (open > 0 && (arrow < 0 || open < arrow) && !(equals >= 0 && equals < open)) {
    let k = open - 1;
    if (items[k]?.v === '>') { // Find<T>(…)
      while (k > 0 && items[k]?.v !== '<') k--;
      if (items[k - 1]?.t === 'id') k--;
    }
    const name = items[k];
    const before = items.slice(at, k);
    const last = before.at(-1);
    if (name?.t !== 'id' || NOT_A_FUNCTION[lang].test(name.v) || before.some((w) => w.t === 'op' && !/^[.<>,?&]$/.test(w.v)) || last?.v === '.' || /^(new|return|await|throw|else|yield)$/.test(last?.v ?? '') || (!before.length && !(inClass && name.v === cls?.name) && !(inClass && !outer))) return null;
    const head = items.slice(0, at).map((w) => w.v);
    return { kind: 'function', name: name.v, type: before.map((w) => (w.t === 'group' ? '[]' : w.v)).join(''), params: items[open].items, block, isStatic: head.includes('static'), isPublic: head.includes('public'), result: arrow >= 0 && !block ? items.slice(arrow + 1) : null };
  }
  if (lang === 'csharp' && inClass && block && open < 0 && equals < 0 && items.length > at + 2) return { kind: 'function', name: items[items.indexOf(block) - 1].v, params: [], block, type: '', isProperty: true, isPublic: false };
  return null;
}

function kotlinHead(items) {
  const at = items.findIndex((w) => w.t === 'id' && /^(class|interface|object|fun)$/.test(w.v));
  if (at < 0 || items.slice(0, at).some((w) => w.t !== 'id' || !HEAD.test(w.v))) return null;
  if (items[at].v !== 'fun') {
    const name = items[at + 1]?.t === 'id' ? items[at + 1].v : 'Companion';
    const params = items.find((w, i) => i > at && w.t === 'group' && w.v === '(');
    const colon = items.findIndex((w, i) => i > at && w.v === ':');
    return { kind: 'class', word: items.slice(0, at).some((w) => w.v === 'enum') ? 'enum' : items[at].v, name, params: params?.items ?? [], bases: colon < 0 ? [] : basesOf(items.slice(colon + 1).filter((w) => w.t !== 'block' && w.t !== 'group')) };
  }
  const open = items.findIndex((w, i) => i > at && w.t === 'group' && w.v === '(');
  const name = items[open - 1];
  if (open < 0 || name?.t !== 'id') return null;
  const block = items.findLast((w) => w.t === 'block');
  const equals = items.findIndex((w, i) => i > open && w.t === 'op' && w.v === '=');
  const type = items.slice(open + 1, equals < 0 ? undefined : equals).filter((w) => w.t === 'id').map((w) => w.v).join('');
  return { kind: 'function', name: name.v, owner: items[open - 2]?.v === '.' && items[open - 3]?.t === 'id' ? items[open - 3].v : undefined, params: items[open].items, type, block: equals >= 0 ? null : block, result: equals >= 0 ? items.slice(equals + 1) : null, isPublic: !items.slice(0, at).some((w) => w.v === 'private') };
}

function goHead(items) {
  if (items[0]?.v === 'type' && items[1]?.t === 'id') return { kind: 'class', word: items[2]?.v === 'struct' ? 'struct' : items[2]?.v ?? '', name: items[1].v, bases: [] };
  if (items[0]?.v !== 'func') return null;
  const receiver = items[1]?.t === 'group' ? items[1] : null;
  const at = receiver ? 2 : 1;
  const block = items.findLast((w) => w.t === 'block');
  if (items[at]?.t !== 'id' || !block) return null;
  const open = items.findIndex((w, i) => i > at && w.t === 'group' && w.v === '(');
  if (open < 0) return null;
  const own = receiver?.items.filter((w) => w.t === 'id') ?? [];
  const found = { kind: 'function', name: items[at].v, params: items[open].items, owner: own.at(-1)?.v ?? '', block, type: items.slice(open + 1).filter((w) => w.t !== 'block').map((w) => (w.t === 'group' ? w.items.map((x) => x.v).join(' ') : w.v)).join('') };
  return found;
}

function goField(cls, s) {
  const ids = s.items.filter((w) => w.t === 'id');
  if (s.items.length < 2 || s.items[0].t !== 'id') return;
  const tag = s.items.findLast((w) => w.t === 'str');
  const end = s.items.findIndex((w) => w.v !== ',' && w.t === 'id' && !cls.fields.has(w.v)) + 1;
  const type = s.items.slice(end).filter((w) => w !== tag).map((w) => (w.t === 'group' ? '[]' : w.v)).join('');
  if (ids[0]) cls.fields.set(ids[0].v, { type, notes: [], tag: tag ? plainOf(tag) : '', line: s.line });
}

function rubyHead(items) {
  const block = items.findLast((w) => w.t === 'block');
  if (/^(class|module)$/.test(items[0]?.v ?? '') && items[1]?.t === 'id') {
    const names = [];
    let k = 1;
    for (; items[k]?.t === 'id' || items[k]?.v === '::'; k++) if (items[k].t === 'id') names.push(items[k].v);
    const base = items[k]?.v === '<' ? items.slice(k + 1).filter((w) => w.t === 'id') : [];
    return { kind: 'class', word: items[0].v, name: names.at(-1), bases: base.length ? [base.map((w) => w.v).join('::')] : [], block };
  }
  const at = items.findIndex((w) => w.t === 'id' && w.v === 'def');
  if (at < 0 || at > 1) return null;
  let k = at + 1;
  let isStatic = false;
  if (items[k + 1]?.v === '.') {
    isStatic = true;
    k += 2;
  }
  const name = items[k]?.v ?? '';
  const group = items[k + 1]?.t === 'group' ? items[k + 1] : null;
  const equals = group || items[k + 1]?.v === '=' ? items.findIndex((w, i) => i > k && w.t === 'op' && w.v === '=') : -1;
  const isShort = equals > 0 && !block;
  return { kind: 'function', name, params: group?.items ?? (isShort ? [] : items.slice(k + 1).filter((w) => w !== block)), block, isStatic, isPublic: true, result: isShort ? items.slice(equals + 1) : null };
}

// private final UserService users; public string Name { get; set; } val name: String
function fieldOf(info, cls, items, notes, s) {
  const { lang } = info;
  if (lang === 'python') {
    const own = pythonField(items);
    const changed = (info.changedFields ??= changedFields(info.text));
    if (own) cls.fields.set(own.name, { ...own, notes, line: s.line, isFixed: isPlainValue(own.value) && !['self', 'cls', cls.name].some((name) => changed.has(`${name}.${own.name}`)) });
    return;
  }
  if (lang === 'ruby' || lang === 'go' || lang === 'php') return;
  const parts = splitAt(items.filter((w) => w.t !== 'block'), '=');
  const left = (parts[0] ?? []).filter((w) => !HEAD.test(w.v) && !/^(va[lr]|event)$/.test(w.v));
  if (left.some((w) => w.t === 'group' && w.v === '(')) return;
  if (lang === 'kotlin') {
    const at = left.findIndex((w) => w.v === ':');
    const name = left[at < 0 ? left.length - 1 : at - 1];
    if (name?.t === 'id' && items.some((w) => /^va[lr]$/.test(w.v))) cls.fields.set(name.v, { type: at < 0 ? '' : left.slice(at + 1).map((w) => w.v).join(''), notes, line: s.line, value: parts[1], isFixed: items.some((w) => w.v === 'val') });
    return;
  }
  const name = left.findLast((w) => w.t === 'id');
  if (left.length > 1 && name) cls.fields.set(name.v, { type: left.filter((w) => w !== name).map((w) => (w.t === 'group' ? '[]' : w.v)).join(''), notes, line: s.line, value: parts[1], isStatic: items.some((w) => w.v === 'static'), isFixed: items.some((w) => /^(final|const|readonly)$/.test(w.v)) });
}
