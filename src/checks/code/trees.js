// Turns the words of a statement into values and calls: request.getParameter("id").trim() is one value with two steps.
import { plainOf } from './words.js';

const PLAIN_WORDS = {
  php: /^(return|function|fn|use|if|else|elseif|while|for|foreach|switch|case|default|do|try|catch|finally|static|public|private|protected|as|echo|print|throw|break|continue|abstract|final)$/,
  java: /^(return|await|throw|in|instanceof|if|else|while|for|switch|case|default|do|try|catch|finally|final|static|public|private|protected|synchronized|assert|yield|break|continue|throws)$/,
  kotlin: /^(return|throw|in|is|as|if|else|while|for|when|do|try|catch|finally|va[lr]|fun|private|public|internal|override|by|break|continue|suspend|lateinit)$/,
  csharp: /^(return|await|throw|in|is|as|if|else|while|for|foreach|switch|case|default|do|try|catch|finally|var|const|static|public|private|protected|internal|using|out|ref|not|and|or|when|yield|lock|async|readonly|break|continue)$/,
  go: /^(return|if|else|for|range|switch|case|default|select|go|defer|var|const|func|type|chan|break|continue|fallthrough)$/,
  ruby: /^(return|if|unless|else|elsif|while|until|for|in|case|when|and|or|not|then|do|begin|rescue|ensure|def|class|module|yield|break|next|redo|retry|alias|undef|defined\?)$/,
  python: /^(return|await|async|raise|in|is|not|and|or|if|else|elif|while|for|try|except|finally|with|as|lambda|yield|from|import|global|nonlocal|del|pass|break|continue|assert|def|class)$/,
};
const RUBY_STOP = /^(if|unless|while|until|rescue|and|or|do|then|in)$/;
const NUMBER_TYPE = /^(?:u?int(?:8|16|32|64|ptr)?|Integer|[lL]ong|[sS]hort|[bB]yte|float(?:32|64)?|Float|[dD]ouble|[dD]ecimal|bool|[bB]oolean|BigDecimal|BigInteger|UUID|Guid|uuid\.UUID|DateTime\w*|Date|DateOnly|TimeOnly|TimeSpan|Local(?:Date|Time|DateTime)|ZonedDateTime|OffsetDateTime|Instant|Duration|time\.\w+|char|Character|Int|UInt|ULong|ObjectId|primitive\.ObjectID|Locale|Pageable)\??$/;
export const isNumberType = (type) => NUMBER_TYPE.test(type.replace(/^(?:final|const|\*|Optional<|List<|ActionResult<)+|>+$/g, '').replace(/^.*\.(?=[A-Z])/, ''));

// Puts the words between brackets together, for the values inside a text.
export function grouped(words) {
  const top = [];
  const open = [top];
  for (const w of words) {
    if (w.t === 'op' && /^[([{]$/.test(w.v)) {
      const group = { ...w, t: 'group', items: [] };
      open.at(-1).push(group);
      open.push(group.items);
    } else if (w.t === 'op' && /^[)\]}]$/.test(w.v)) {
      if (open.length > 1) open.pop();
      const group = open.at(-1).at(-1);
      if (group) group.e = w.e;
    } else open.at(-1).push(w);
  }
  return top;
}

// Skips <Type, Other<Type>> after a name. Returns the same place when it is a comparison.
function skipAngles(items, i, lang) {
  if (items[i]?.v !== '<' || items[i].t !== 'op' || lang === 'python') return i;
  let depth = 0;
  for (let k = i; k < items.length && k < i + 60; k++) {
    const w = items[k];
    if (w.t === 'op' && w.v === '<') depth++;
    else if (w.t === 'op' && w.v === '>') {
      if (--depth === 0) {
        const next = items[k + 1];
        return !next || next.t === 'group' || next.t === 'block' || next.t === 'id' || (next.t === 'op' && /^(\.|::|,|>|=|\?|\*|&|\.\.\.|=>|;)$/.test(next.v)) ? k + 1 : i;
      }
    } else if (!(w.t === 'id' || (w.t === 'op' && /^[.,?*&:@]$/.test(w.v)) || (w.t === 'group' && w.v !== '{'))) return i;
  }
  return i;
}

export function argumentsOf(items, lang) {
  const out = [];
  let from = 0;
  const push = (to) => {
    const own = items.slice(from, to);
    from = to + 1;
    if (own.length) out.push(argumentOf(own, lang));
  };
  let isWithin = false; // Python: the commas in "for a, b in" and "lambda a, b:" separate no arguments.
  for (let i = 0; i < items.length; i++) {
    const w = items[i];
    if (lang === 'python') {
      if (w.t === 'id' && /^(for|lambda)$/.test(w.v)) isWithin = true;
      else if (isWithin && ((w.t === 'id' && w.v === 'in') || (w.t === 'op' && w.v === ':'))) isWithin = false;
      if (isWithin) continue;
    }
    const past = w.v === '<' ? skipAngles(items, i, lang) : i;
    if (past > i) i = past - 1;
    else if (items[i].t === 'op' && (items[i].v === ',' || (items[i].v === ';' && items[i].t === 'op'))) push(i);
  }
  push(items.length);
  return out;
}

// name: value, name = value, "name": value, :name => value
function argumentOf(own, lang) {
  let label = null;
  const [a, b] = own;
  if (a.t === 'label') label = a.v;
  else if (b?.t === 'op' && own.length > 2) {
    const name = a.t === 'str' ? plainOf(a) : a.v;
    if (b.v === ':' && lang !== 'java' && (a.t === 'str' || (a.t === 'id' && lang !== 'python'))) label = name; // Python: {name: x} says nothing about the key, and list[a:b] has none.
    else if (b.v === '=' && a.t === 'id' && lang !== 'go' && lang !== 'ruby') label = name;
    else if (b.v === '=>' && (lang === 'ruby' || lang === 'php')) label = name;
  }
  const items = label === null ? own : own.slice(a.t === 'label' ? 1 : 2);
  const seq = parse(items, lang);
  seq.label = label;
  seq.s = own[0].s;
  seq.e = own.at(-1).e;
  return seq;
}

const NONE = Object.freeze([]);
// A list of values with the signs between them: [{ op }, value, { op }, value]
export function parse(items, lang) {
  const seq = [];
  const words = PLAIN_WORDS[lang];
  let i = 0;
  while (i < items.length) {
    const w = items[i];
    if (w.t === 'op') {
      if (w.v === '@' && items[i + 1]?.t === 'id' && lang !== 'python') i++;
      const isPrefix = (w.v === '&' || w.v === '*') && (!seq.length || seq.at(-1).op) && lang === 'go';
      if (!isPrefix) seq.push({ op: w.v, s: w.s, steps: NONE });
      else if (w.v === '&') seq.push({ op: 'ref', s: w.s, steps: NONE });
      i++;
    } else if (w.t === 'label') {
      seq.push({ op: 'label', name: w.v, s: w.s, steps: NONE });
      i++;
    } else if (w.t === 'id' && (words.test(w.v) || w.isKey) && !(lang === 'ruby' && items[i - 1]?.v === '.')) {
      seq.push({ op: w.v, word: true, s: w.s, steps: NONE });
      i++;
    } else i = value(items, i, seq, lang);
  }
  return seq;
}

function value(items, at, seq, lang) {
  let i = at;
  const w = items[i];
  const v = { kind: 'name', name: '', args: null, steps: [], s: w.s, e: w.e };
  const isNew = w.v === 'new' && w.t === 'id' && !/^(ruby|go|kotlin|python)$/.test(lang) && items.length > i + 1;
  if (w.t === 'str') {
    v.kind = 'text';
    v.word = w;
    v.parts = w.parts.map((p) => (typeof p === 'string' ? p : parse(grouped(p), lang)));
    i++;
  } else if (w.t === 'num' || w.t === 'sym') {
    v.kind = w.t;
    v.name = w.v;
    i++;
  } else if (w.t === 'block') {
    v.kind = 'block';
    v.block = w;
    i++;
  } else if (w.t === 'group') {
    const next = items[i + 1];
    const type = (lang === 'java' || lang === 'csharp') && w.v === '(' && w.items.length && w.items.every((x) => (x.t === 'id' && !/^(this|null|true|false)$/.test(x.v)) || (x.t === 'op' && /^[.<>,?]$/.test(x.v)) || (x.t === 'group' && !x.items.length));
    if (type && next && (next.t === 'id' ? !PLAIN_WORDS[lang].test(next.v) || next.v === 'await' : next.t === 'str' || next.t === 'num' || (next.t === 'group' && next.v === '('))) { // (int) x
      if (next.v === 'await') i++;
      const inner = [];
      i = value(items, i + 1, inner, lang);
      Object.assign(v, inner[0], { cast: w.items.map((x) => x.v).join(''), s: w.s });
      seq.push(v);
      return i;
    }
    v.kind = 'group';
    v.name = w.v;
    v.args = argumentsOf(w.items, lang);
    i++;
  } else if (isNew) {
    v.kind = 'new';
    i++;
    const name = [];
    while (items[i]?.t === 'id' || (items[i]?.t === 'op' && (items[i].v === '.' || (lang === 'php' && items[i].v === '\\')))) name.push(items[i++].v);
    v.name = name.join('');
    i = skipAngles(items, i, lang);
    if (items[i]?.v === '?') i++;
    v.args = [];
    while (items[i]?.t === 'group' && (items[i].v !== '(' || !v.called)) { // new String[] { a, b }, new User(a) { Name = b }
      if (items[i].v === '(') v.called = true;
      v.isList ||= items[i].v === '[';
      v.args.push(...argumentsOf(items[i].items, lang));
      v.e = items[i++].e;
    }
    if (items[i]?.t === 'block') {
      v.block = items[i];
      v.e = items[i++].e;
    }
  } else {
    v.name = w.v;
    i++;
    i = called(items, i, v, v, lang, seq);
  }
  // .name(…), ?.name, ::name, [index]. A chain of more than 500 calls is cut in two.
  while (i < items.length && v.steps.length < 500) {
    const x = items[i];
    if (x.t === 'op' && ((lang === 'php' ? /^(->|\?->|::)$/ : /^(\.|\?\.|&\.|::|!!)$/).test(x.v) || (x.v === '!' && lang === 'csharp' && !x.sp && /^[.,[(]$|^$/.test(items[i + 1]?.v ?? '')) || (x.v === '?' && items[i + 1]?.v === '[' && !items[i + 1].sp && lang === 'csharp'))) {
      if (x.v === '!!' || x.v === '!' || x.v === '?') {
        i++;
        continue;
      }
      const next = items[i + 1];
      if (next?.t === 'id' || next?.t === 'label') {
        const step = { name: next.v, args: null, s: next.s };
        v.steps.push(step);
        v.e = next.e;
        i = called(items, i + 2, step, v, lang, seq);
        if (next.t === 'label') { // a ? b.c: d
          seq.push(v, { op: ':', s: next.e, steps: NONE });
          return i;
        }
      } else if (next?.t === 'group') { // Go: x.(string)
        const type = next.items.map((k) => k.v).join('');
        if (type !== 'type') v.steps.push({ name: 'as', type, args: null, s: next.s });
        v.e = next.e;
        i += 2;
      } else i++;
    } else if (x.t === 'group' && x.v === '[' && (!x.sp || lang !== 'ruby') && v.kind !== 'num') {
      v.steps.push({ name: '', index: argumentsOf(x.items, lang), s: x.s });
      v.e = x.e;
      i++;
    } else if (x.t === 'group' && x.v === '(' && (v.steps.length ? v.steps.at(-1).index || v.steps.at(-1).args : v.kind === 'group') && !x.nl && /^(go|kotlin|python)$/.test(lang)) {
      v.steps.push({ name: '()', args: argumentsOf(x.items, lang), s: x.s });
      v.e = x.e;
      i++;
    } else if (x.t === 'group' && x.v === '{' && lang === 'go' && !x.sp) { // User{Name: name}
      v.kind = v.kind === 'name' ? 'new' : v.kind;
      v.args = [...(v.args ?? []), ...argumentsOf(x.items, lang)];
      if (v.steps.length && v.kind === 'new') v.name = [v.name, ...v.steps.splice(0).map((s) => s.name)].join('.');
      v.e = x.e;
      i++;
    } else if (x.t === 'block' && (lang === 'ruby' || lang === 'kotlin')) {
      (v.steps.at(-1) ?? v).block = x;
      v.e = x.e;
      i++;
    } else break;
  }
  seq.push(lang === 'python' && v.kind === 'text' && v.steps[0]?.name === 'join' ? joined(v) : v);
  return i;
}

// Python: "".join(["a", b, "c"]) is "a" + b + "c".
function joined(v) {
  const { args } = v.steps[0];
  const [list] = args ?? [];
  if (args?.length !== 1 || list.length !== 1 || list[0].kind !== 'group' || list[0].steps.length || list[0].name === '{') return v;
  const own = list[0].args;
  if (own.length < 2 || own.length > 100 || v.parts.some((p) => typeof p !== 'string') || own.some((a) => a.label || a.some((x) => x.word || /^\*/.test(x.op ?? '')))) return v;
  const glue = plainOf(v.word) ? { ...v, steps: [], e: v.word.e, paths: null } : null;
  const sum = [];
  for (const a of own) {
    const plus = { op: '+', s: a.s, steps: NONE };
    if (sum.length) sum.push(plus, ...(glue ? [glue, plus] : []));
    if (a.every((x) => x.op === undefined || x.op === '+')) sum.push(...a);
    else sum.push({ kind: 'group', name: '(', args: [a], steps: [], s: a.s, e: a.e });
  }
  return { kind: 'group', name: '(', args: [Object.assign(sum, { label: null, s: own[0].s, e: own.at(-1).e })], steps: v.steps.slice(1), s: v.s, e: v.e };
}

// The brackets after a name. In Ruby they can be left out: redirect_to params[:url]
function called(items, at, target, v, lang, seq) {
  let i = skipAngles(items, at, lang);
  const x = items[i];
  if (x?.t === 'group' && x.v === '(' && !(x.nl && lang !== 'java' && lang !== 'csharp')) {
    target.args = argumentsOf(x.items, lang);
    target.angles = i > at ? items.slice(at + 1, i - 1).map((k) => k.v).join('') : '';
    v.e = x.e;
    return i + 1;
  }
  if (lang !== 'ruby') return at;
  if (!x?.sp || x.nl || (seq.at(-1)?.op === '?' && x.v === ':')) return i;
  const next = items[i + 1];
  const starts = x.t === 'str' || x.t === 'num' || x.t === 'sym' || x.t === 'label' || (x.t === 'id' && !RUBY_STOP.test(x.v) && !/^(else|end|elsif|when)$/.test(x.v)) || (x.t === 'group' && x.v === '[' && /^(puts|p|return|raise|yield|render|system|exec|where|order|select)$/.test(target.name)) || (x.t === 'op' && /^(\*|&|-|::|!|->|\*\*)$/.test(x.v) && next && !next.sp);
  if (!starts || /^(self|nil|true|false|super)$/.test(target.name) || /^@/.test(target.name)) return i;
  let end = i;
  while (end < items.length && end - i <= 500 && !(items[end].t === 'id' && RUBY_STOP.test(items[end].v)) && !(items[end].t === 'block' && items[end].v === 'do')) end++;
  if (end - i > 500) return i; // Not code that somebody wrote.
  target.args = argumentsOf(items.slice(i, end), lang);
  target.bare = true;
  v.e = items[end - 1].e;
  return end;
}

// The values of a statement, read once.
export function valuesOf(s, info) {
  s.seq ??= parse(s.items.slice(noteItems(s)), info.lang);
  return s.seq;
}
const noteItems = (s) => (s.notes?.length ? s.items.findIndex((w) => w.s > s.notes.at(-1).s && w.t === 'id' && !isInNote(s, w)) : 0);
const isInNote = (s, w) => s.notes.some((n) => w.v === n.name && w.s <= n.s + n.name.length + 40 && w.s >= n.s);

// Goes through every value in a list, also those inside brackets and texts.
export function each(seq, visit, outer = null) {
  for (const v of seq) {
    if (v.op !== undefined) continue;
    visit(v, seq, outer);
    for (const a of v.args ?? []) each(a, visit, v);
    if (v.parts) for (const p of v.parts) if (typeof p !== 'string') each(p, visit, v);
    for (const step of v.steps) {
      for (const a of step.args ?? []) each(a, visit, v);
      for (const a of step.index ?? []) each(a, visit, v);
    }
  }
}

// "request.getParameter().trim()": the names of a value, up to step n.
export function pathOf(v, n = v.steps.length) {
  v.paths ??= [];
  if (v.paths[n] !== undefined) return v.paths[n];
  const own = n === 0 ? base(v) : pathOf(v, n - 1) + stepText(v.steps[n - 1]);
  v.paths[n] = own;
  return own;
}
const base = (v) => (v.op !== undefined ? '' : v.kind === 'name' ? v.name + (v.args ? '()' : '') : v.kind === 'new' ? `new ${v.name}()` : v.kind === 'text' ? '""' : v.kind === 'group' ? `${v.name}` : v.name);
const stepText = (s) => (s.index ? '[]' : s.name === 'as' ? '' : `.${s.name}${s.args ? '()' : ''}`);

export const textOf = (info, v) => info.text.slice(v.s, v.e);
