// Splits Java, Kotlin, C#, Go and Ruby code (and the PHP of Laravel's address lists) into words, signs and texts. Values inside a text, as in "id = #{id}", are split as well.
import { TooDeep } from '../guard.js';

const SIGNS = ['?->', '...', '<=>', '===', '||=', '&&=', '??=', '<<=', '**=', '?.', '&.', '!!', '?:', '::', '->', '=>', ':=', '==', '!=', '<=', '>=', '&&', '||', '??', '++', '--', '+=', '-=', '*=', '/=', '%=', '|=', '&=', '^=', '=~', '!~', '<<', '**', '..', '<-'];
const ONLY = { '?->': 'php', '&.': 'ruby', '=~': 'ruby', '!~': 'ruby', '<=>': 'ruby', '===': 'ruby kotlin', '**': 'ruby', '**=': 'ruby', '||=': 'ruby', '&&=': 'ruby', '?:': 'kotlin', '!!': 'kotlin', '<-': 'go', ':=': 'go', '?.': 'kotlin csharp', '??': 'csharp', '??=': 'csharp' };
const WORD = /[A-Za-z_$\u0080-\uffff][\w$\u0080-\uffff]*/y;
const RUBY_WORD = /(?:@@?|\$)?[A-Za-z_\u0080-\uffff][\w\u0080-\uffff]*(?:[?!](?![=~]))?/y;
const NUMBER = /0[xXbB][\da-fA-F_]+[uUlL]*|\d[\d_]*(?:\.\d[\d_]*)?(?:[eE][+-]?\d+)?[a-zA-Z]*/y;
const DEEPEST = 200; // Brackets inside brackets, and texts inside texts.

// The same few thousand names come back all the time. They are kept once, because a large app has half a million words.
const names = new Map();
function kept(name) {
  if (!names.has(name)) names.set(name, name);
  return names.get(name);
}

export function checkDepth(depth) {
  if (depth > DEEPEST) throw new TooDeep();
}

const CLOSER = { '(': ')', '[': ']', '{': '}', '<': '>' };
const RUBY_START = /^(if|unless|when|and|or|not|return|while|until|in|then|do|else|elsif|puts|render|case)$/;

// Every word is { t, v, s, e, nl, sp }: kind, value, start, end, on a new line, after a space. A text also has `parts`: plain text and lists of words.
export function wordsOf(text, lang, start = 0, stop = text.length, inHole = 0) {
  checkDepth(inHole);
  const signs = SIGNS.filter((x) => !ONLY[x] || ONLY[x].split(' ').includes(lang));
  const out = [];
  const waiting = []; // Ruby texts that begin on the next line: <<~SQL
  let i = start;
  let depth = 0;
  let nl = true;
  let sp = true;
  const add = (t, v, end, more) => {
    const w = { t, v: kept(v), s: i, e: end, nl, sp };
    out.push(more ? { ...w, ...more } : w);
    i = end;
    nl = false;
    sp = false;
  };
  const match = (re) => {
    re.lastIndex = i;
    return re.exec(text)?.[0];
  };
  const isValue = (w) => w && (w.t === 'num' || w.t === 'str' || w.t === 'sym' || (w.t === 'id' && !RUBY_START.test(w.v)) || /^[)\]}]$/.test(w.v));

  while (i < stop) {
    const c = text[i];
    const two = text.slice(i, i + 2);
    if (c === '\n') {
      nl = true;
      sp = true;
      i++;
      for (const w of waiting.splice(0)) i = readLater(w, i);
      continue;
    }
    if (c === ' ' || c === '\t' || c === '\r' || c === '\f') {
      sp = true;
      i++;
      continue;
    }
    // Comments
    if (lang === 'ruby') {
      if (c === '#') {
        while (i < stop && text[i] !== '\n') i++;
        continue;
      }
      if (nl && text.startsWith('=begin', i)) {
        const end = text.indexOf('\n=end', i);
        i = end < 0 ? stop : end + 5;
        continue;
      }
      if (nl && text.startsWith('__END__', i)) break;
    } else {
      if (two === '//' || (c === '#' && nl && lang === 'csharp') || (c === '#' && lang === 'php' && text[i + 1] !== '[')) {
        while (i < stop && text[i] !== '\n') i++;
        continue;
      }
      if (two === '/*') {
        const end = text.indexOf('*/', i + 2);
        if (text.slice(i, end < 0 ? stop : end).includes('\n')) nl = true;
        i = end < 0 ? stop : end + 2;
        sp = true;
        continue;
      }
    }
    // Texts
    const before = out.at(-1);
    if (lang === 'csharp' && (c === '$' || c === '@') && /^[$@]{1,3}"/.test(text.slice(i, i + 4))) {
      const lead = /^[$@]+/.exec(text.slice(i, i + 4))[0];
      const raw = text.startsWith('"""', i + lead.length);
      const at = i + lead.length;
      const { end, parts } = readText(at + (raw ? 3 : 1), raw ? '"""' : '"', { holes: lead.includes('$') ? '{' : null, verbatim: lead.includes('@') || raw });
      add('str', c, end, { parts });
      continue;
    }
    if (c === '`' && lang === 'kotlin') { // fun `a name with spaces`()
      const end = text.indexOf('`', i + 1);
      add('id', text.slice(i + 1, end < 0 ? stop : end), end < 0 ? stop : end + 1);
      continue;
    }
    if (c === '"' || (c === "'" && (lang === 'ruby' || lang === 'php')) || c === '`') {
      const triple = lang !== 'ruby' && lang !== 'go' && text.startsWith('"""', i);
      const holes = lang === 'ruby' && c !== "'" ? '#{' : lang === 'kotlin' ? '$' : null;
      const { end, parts } = readText(i + (triple ? 3 : 1), triple ? '"""' : c, { holes, verbatim: triple || (c === '`' && lang === 'go'), lines: lang === 'php' });
      add('str', c, end, { parts });
      continue;
    }
    if (c === "'") { // One character
      const one = /'(?:\\[^\n][^'\n]*|[^'\\\n])'/y;
      const m = match(one);
      if (m) {
        add('str', "'", i + m.length, { parts: [m.slice(1, -1)] });
        continue;
      }
    }
    if (lang === 'ruby') {
      const starts = !isValue(before) || (before.t === 'id' && sp && !/\s/.test(text[i + 1] ?? ' '));
      if (c === '<') {
        const later = /<<[~-]?(["'`]?)([A-Za-z_]\w*)\1/y;
        later.lastIndex = i;
        const m = later.exec(text);
        if (m && (/^<<[~-]/.test(m[0]) || m[1] || /^[A-Z]/.test(m[2])) && (starts || sp)) {
          add('str', m[1] === "'" ? "'" : m[1] || '"', i + m[0].length, { parts: [], later: m[2] });
          waiting.push(out.at(-1));
          continue;
        }
      }
      if (c === '%' && starts) {
        const m = /%([wWiIqQxr]?)([([{<|!/])/y;
        m.lastIndex = i;
        const found = m.exec(text);
        if (found) {
          const { end, parts } = readText(i + found[0].length, CLOSER[found[2]] ?? found[2], { holes: /[wiq]/.test(found[1]) ? null : '#{', open: CLOSER[found[2]] ? found[2] : null });
          if (/[wWiI]/.test(found[1])) add('str', '%w', end, { parts, words: true });
          else add('str', found[1] === 'x' ? '`' : found[1] === 'r' ? '/' : '"', end, { parts });
          continue;
        }
      }
      if (c === '/' && starts) {
        const { end, parts } = readText(i + 1, '/', { holes: '#{', oneLine: true });
        if (end > 0) {
          const flags = /[a-z]*/y;
          flags.lastIndex = end;
          add('str', '/', end + flags.exec(text)[0].length, { parts });
          continue;
        }
      }
      if (c === ':' && two !== '::' && /[A-Za-z_"]/.test(text[i + 1] ?? '') && (!isValue(before) || sp)) {
        const quoted = text[i + 1] === '"' ? readText(i + 2, '"', { holes: '#{' }) : null;
        const name = quoted ? null : /:[A-Za-z_]\w*[?!=]?/y;
        const m = name && match(name);
        add('sym', quoted ? quoted.parts.join('') : m.slice(1), quoted ? quoted.end : i + m.length, {});
        continue;
      }
    }
    if (/\d/.test(c)) {
      add('num', match(NUMBER), i + match(NUMBER).length);
      continue;
    }
    const word = match(lang === 'ruby' ? RUBY_WORD : WORD);
    if (word) {
      const end = i + word.length;
      if (lang === 'ruby' && text[end] === ':' && text[end + 1] !== ':' && !(before?.v === '?')) add('label', word, end + 1);
      else add('id', word, end);
      continue;
    }
    if (lang === 'csharp' && c === '@') { // @class is an ordinary name.
      i++;
      continue;
    }
    if (inHole && c === '}' && depth === 0) return { words: out, end: i };
    if (c === '{') depth++;
    if (c === '}') depth--;
    const sign = signs.find((x) => text.startsWith(x, i)) ?? c;
    add('op', sign, i + sign.length);
  }
  return inHole ? { words: out, end: i } : out;

  // Reads up to the end sign. Returns where the text ends, and its parts.
  function readText(from, endSign, { holes = null, verbatim = false, open = null, oneLine = false, lines = false } = {}) {
    const parts = [];
    let plain = '';
    let k = from;
    let level = 0;
    while (k < stop) {
      if (!level && text.startsWith(endSign, k)) {
        if (verbatim && endSign === '"' && text[k + 1] === '"') { // "" inside @"…"
          plain += '"';
          k += 2;
          continue;
        }
        k += endSign.length;
        while (endSign === '"""' && text[k] === '"') k++;
        parts.push(plain);
        return { end: k, parts };
      }
      const c = text[k];
      if (c === '\n' && oneLine) return { end: -1, parts };
      if (c === '\n' && !verbatim && !lines && lang !== 'ruby') { // Never closed: the rest of the line is all that is lost.
        parts.push(plain);
        return { end: k, parts };
      }
      if (c === '\\' && !verbatim) {
        plain += text.slice(k, k + 2);
        k += 2;
        continue;
      }
      if (open && c === open) level++;
      else if (open && level && c === endSign) level--;
      if (holes && text.startsWith(holes, k)) {
        const braces = holes === '$' ? text[k + 1] === '{' : true;
        if (holes === '{' && text[k + 1] === '{') {
          plain += '{';
          k += 2;
          continue;
        }
        if (holes === '$' && !braces) {
          WORD.lastIndex = k + 1;
          const name = /[A-Za-z_]/.test(text[k + 1] ?? '') ? WORD.exec(text)?.[0] : null;
          if (name) {
            parts.push(plain, [{ t: 'id', v: name, s: k + 1, e: k + 1 + name.length, nl: false, sp: false }]);
            plain = '';
            k += 1 + name.length;
            continue;
          }
        } else {
          const inside = wordsOf(text, lang, k + (holes === '{' ? 1 : 2), stop, inHole + 1);
          parts.push(plain, inside.words);
          plain = '';
          k = inside.end + 1;
          continue;
        }
      }
      plain += c;
      k++;
    }
    parts.push(plain);
    return { end: k, parts };
  }

  // The lines of <<~SQL … SQL.
  function readLater(w, from) {
    const end = new RegExp(`^[ \\t]*${w.later}\\b`, 'gm');
    end.lastIndex = from;
    const m = end.exec(text);
    const close = m ? m.index : stop;
    let k = from;
    let plain = '';
    while (k < close) {
      if (w.v !== "'" && text.startsWith('#{', k)) {
        const inside = wordsOf(text, lang, k + 2, close, inHole + 1);
        w.parts.push(plain, inside.words);
        plain = '';
        k = inside.end + 1;
      } else plain += text[k++];
    }
    w.parts.push(plain);
    return m ? m.index + m[0].length : stop;
  }
}

// The plain text of a text, with a gap for every value inside.
export const plainOf = (w, gap = '\u0001') => w.parts.map((p) => (typeof p === 'string' ? p : gap)).join('');
