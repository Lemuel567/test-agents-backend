// Reads Python source as text: lines that belong together, the functions and classes in a file, and what it imports.
import { DEEPEST, LONGEST, pieces, splitArguments } from './reading.js';

// A name for use inside a pattern.
export const plain = (name) => name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// The list of addresses of a large Django app is long, and every one of them counts.
const ADDRESSES = /^[ \t]*urlpatterns\b/;

// Joins lines that belong together (open brackets, triple quotes, backslashes) and drops comments.
export function logicalLines(text) {
  const out = [];
  let i = 0;
  let line = 1;
  let current = null;
  let depth = 0;
  let openText = null; // Where a text begins that nobody closes
  const begin = () => (current ??= { line, ...pieces(ADDRESSES.test(text.slice(text.lastIndexOf('\n', i - 1) + 1, i + 12)) ? 3 * LONGEST : LONGEST) });
  const add = (c, bare = c) => {
    begin();
    if (depth <= DEEPEST) current.add(c, bare);
  };
  // Letters that mean nothing here are taken together, up to the next sign that does.
  const run = (pattern, blank) => {
    pattern.lastIndex = i;
    if (!pattern.test(text)) return false;
    const letters = text.slice(i, pattern.lastIndex);
    i = pattern.lastIndex;
    begin();
    if (depth <= DEEPEST) current.addLetters(letters, blank ? ' '.repeat(letters.length) : letters);
    return true;
  };
  const nextLine = () => { // Inside brackets, the statement goes on.
    add(' ');
    if (current.breaks?.at(-1) !== current.size) (current.breaks ??= []).push(current.size); // Of very long lists, only the beginning is kept.
  };
  const finish = () => {
    const { code = '', bare = '' } = current?.ready() ?? {};
    if (code.trim()) out.push({ line: current.line, indent: code.length - code.trimStart().length, code, bare, ...(current.strings && { strings: current.strings }), ...(current.isCut && { isCut: true }), ...(current.breaks && { breaks: current.breaks }) });
    current = null;
  };
  while (i < text.length) {
    if (run(PLAIN)) continue;
    const c = text[i];
    if (c === '#') {
      const lineEnd = text.indexOf('\n', i);
      i = lineEnd < 0 ? text.length : lineEnd;
      continue;
    }
    if (c === '\\' && /\r?\n/.test(text.slice(i + 1, i + 3).match(/^\r?\n/)?.[0] ?? '')) {
      i += text[i + 1] === '\r' ? 3 : 2;
      line++;
      nextLine();
      continue;
    }
    if (c === '\n') {
      if (depth > 0) nextLine();
      else finish();
      line++;
      i++;
      continue;
    }
    if (c === '"' || c === "'") {
      const prefix = /([rbfuRBFU]{0,2})$/.exec(current?.lastOf(2) ?? '')?.[1] ?? '';
      const isF = /f/i.test(prefix);
      const quote = text.startsWith(c.repeat(3), i) ? c.repeat(3) : c;
      begin();
      const start = current.size;
      const opens = i + quote.length;
      const first = line;
      add(quote);
      i += quote.length;
      while (i < text.length && !text.startsWith(quote, i)) {
        if (run(IN_QUOTES[c], true)) continue;
        if (text[i] === '\\' && !(isF && /[{}]/.test(text[i + 1] ?? ''))) { // Also in r"…", where \" does not end the text either. In f"…", a brace keeps its meaning.
          add(text.slice(i, i + 2), '  ');
          if (text[i + 1] === '\n') line++;
          i += 2;
          continue;
        }
        if (text[i] === '\n') {
          if (quote.length === 1) {
            if (!isF) openText ??= line;
            break;
          }
          line++;
        }
        if (isF && text[i] === '{' && text[i + 1] === '{') { // {{ stands for {
          add('{{', '  ');
          i += 2;
          continue;
        }
        if (isF && text[i] === '{') {
          let level = 0;
          do {
            if (text[i] === '{') level++;
            if (text[i] === '}') level--;
            add(text[i]);
            i++;
          } while (i < text.length && level > 0 && text[i] !== '\n');
          continue;
        }
        add(text[i], ' ');
        i++;
      }
      if (i >= text.length) openText ??= first;
      add(quote);
      i += quote.length;
      (current.strings ??= []).push({ start, end: current.size, isF, value: text.slice(opens, Math.max(opens, opens + current.size - start - 2 * quote.length)) });
      continue;
    }
    if ('([{'.includes(c)) depth++;
    else if (')]}'.includes(c)) depth = Math.max(0, depth - 1);
    add(c);
    i++;
  }
  const unclosed = depth > 0 ? current?.line : null;
  finish();
  return { lines: out, unclosed, openText };
}

// The line in which the letter at `index` stands. A statement can take several lines.
export function lineIn(l, index) {
  let { line } = l;
  for (const b of l.breaks ?? []) if (b <= index) line++;
  for (const s of l.strings ?? []) if (s.start < index && s.end - s.start > 6) line += l.code.slice(s.start, Math.min(s.end, index)).split('\n').length - 1;
  return line;
}
// Whether a place is only text: urlpatterns = [ … ] in the notes at the top of a file
export const isInText = (l, index) => (l.strings ?? []).some((s) => !s.isF && index > s.start && index < s.end);

const PLAIN = /[^#\\\n"'()[\]{}]+/y;
const IN_QUOTES = { '"': /[^"\\\n{]+/y, "'": /[^'\\\n{]+/y };

// Functions and classes, each with the lines that belong to it. A method knows its class as `owner`.
export function functionsIn(lines) {
  const functions = [];
  const classes = [];
  const endOf = (i) => {
    let end = i + 1;
    while (end < lines.length && lines[end].indent > lines[i].indent) end++;
    return end;
  };
  const around = (i) => {
    let k = i - 1;
    while (k >= 0 && lines[k].indent >= lines[i].indent) k--;
    return k;
  };
  for (let i = 0; i < lines.length; i++) {
    const { code, line, indent } = lines[i];
    const kind = /^\s*class\s+(\w+)\s*(?:\(([\s\S]*)\))?\s*:/.exec(code);
    if (kind) classes.push({ name: kind[1], bases: splitArguments(kind[2] ?? ''), methods: new Map(), start: i, end: endOf(i), line, indent });
    const m = /^\s*(async\s+)?def\s+(\w+)\s*\(([\s\S]*)\)\s*(?:->[^:]+)?:/.exec(code);
    if (!m) continue;
    const decorators = [];
    for (let k = i - 1; k >= 0 && lines[k].indent === indent && /^\s*@/.test(lines[k].code); k--) decorators.unshift(lines[k].code.trim());
    const above = around(i);
    const owner = classes.find((c) => c.start === above) ?? null;
    const fn = { name: m[2], async: Boolean(m[1]), params: splitArguments(m[3]), decorators, start: i, end: endOf(i), line, indent, owner, isNested: !owner && above >= 0 && /^\s*(async\s+)?def\s/.test(lines[above].code) };
    functions.push(fn);
    owner?.methods.set(fn.name, fn);
  }
  return { functions, classes };
}

// Every import, also those inside functions: { local, module, name, index, indent }. `name` is null when a whole module is loaded.
export function importsIn(text) {
  const out = [];
  for (const m of text.matchAll(/^([ \t]*)import[ \t]+([\w., \t]+)/gm)) {
    for (const part of m[2].split(',')) {
      const [module, alias] = part.trim().split(/\s+as\s+/);
      if (module) out.push({ local: alias ?? module, module, name: null, index: m.index, indent: m[1].length });
    }
  }
  for (const m of text.matchAll(/^([ \t]*)from[ \t]+(\.*[\w.]*)[ \t]+import[ \t]+(?:\(([^)]*)\)|([^\n#]+))/gm)) {
    for (const part of (m[3] ?? m[4]).replace(/#.*$/gm, '').split(',')) {
      const [name, alias] = part.trim().split(/\s+as\s+/);
      if (/^(\w+|\*)$/.test(name)) out.push({ local: alias ?? name, module: m[2], name, index: m.index, indent: m[1].length });
    }
  }
  return out;
}

// The names of the parameters, without self and cls: "name: str = 'x'" → name
export function parametersOf(fn) {
  const names = fn.params.map((p) => /^\*{0,2}(\w+)/.exec(p)?.[1]).filter(Boolean);
  return fn.owner && /^(self|cls)$/.test(names[0] ?? '') ? names.slice(1) : names;
}
