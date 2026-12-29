// Shared helpers for languages that are read as text rather than parsed into a tree.
export const SQL = /^\s*\(?\s*(?:select\b[\s\S]*?\bfrom\b|insert\s+(?:ignore\s+)?into\b|update\b[\s\S]*?\bset\b|delete\s+from\b|replace\s+into\b|(?:create|drop|alter|truncate)\s+(?:table|database|user)\b|with\s+\w+\s+as\s*\()/i;
export const SQL_CASE = /\b(?:SELECT|INSERT|UPDATE|DELETE|CREATE|DROP|ALTER|REPLACE|TRUNCATE|WITH)\b|=|\bwhere\b|\bvalues\s*\(|\*/;
// Text just before a value, as in "... WHERE id = " or "... LIKE '%".
export const VALUE_SPOT = /(?:=|<|>|\blike|\bin\s*\(|\bvalues\s*\(|\bbetween|\band|,)\s*['"]?%?\s*$/i;
export const SECRET_WORD = /^(password|passwd|pwd|pass|token|access_?token|refresh_?token|auth_?token|secret|otp|pin|cvv|card_?number|credit_?card|ssn|api_?key|private_?key|jwt)$/i;

// Cookies and headers come from someone's own browser. A page that shows them is hard to use against other people.
export const sureOfPage = (from) => (/\$_COOKIE|\bcookies\b|\bheaders\b|HTTP_(?!REFERER)|user_agent/i.test(from) ? 'potential' : 'likely');

// Blanks out // … and /* … */, and keeps everything else in its place. Texts, and patterns such as /\/*$/, can hold signs that only look like a comment.
const PATTERN = /\/(?:\\.|\[(?:\\.|[^\]\\\n]){0,200}\]|[^/\\[\n]){1,500}\//y;
function blankComments(text, blank) {
  const out = [];
  const single = { '"': 0, "'": 0, '`': 0 }; // Up to there, this sign has no partner.
  let from = 0;
  let i = 0;
  let lastEnd = -2; // Where the last */ of the file is
  while (i < text.length) {
    const c = text[i];
    if (c === '"' || c === "'" || c === '`') {
      const end = i < single[c] ? 0 : endOfText(text, i, c);
      if (end < 0) single[c] = -end;
      i = end > 0 ? end : i + 1;
    } else if (c === '/') {
      const next = text[i + 1];
      if (next === '*' && lastEnd === -2) lastEnd = text.lastIndexOf('*/');
      const close = next === '/' ? text.indexOf('\n', i) : next === '*' && i + 2 <= lastEnd ? text.indexOf('*/', i + 2) : -1;
      if (close >= 0 || next === '/') {
        const end = close < 0 ? text.length : next === '/' ? close : close + 2;
        out.push(text.slice(from, i), blank(text.slice(i, end)));
        from = i = end;
      } else {
        PATTERN.lastIndex = i;
        i = next !== '*' && startsPattern(text, i) && PATTERN.test(text) ? PATTERN.lastIndex : i + 1;
      }
    } else i++;
  }
  out.push(text.slice(from));
  return out.join('');
}

// Where a text ends, or, when it is never closed, minus the place up to which was looked.
function endOfText(text, start, sign, oneLine = sign !== '`') {
  for (let i = start + 1; i < text.length; i++) {
    const c = text[i];
    if (c === sign) return i + 1;
    if (c === '\\' && text[i + 1] !== '\n') i++;
    else if ((c === '\n' || c === '\\') && oneLine) return -i;
  }
  return -text.length;
}

// A / is a pattern after = ( , and such, and a division after a value.
function startsPattern(text, at) {
  let i = at - 1;
  while (i >= 0 && /\s/.test(text[i])) i--;
  return /[=(,:;!&|?{}[]/.test(text[i] ?? '') || (text[i] === 'n' && /\breturn$/.test(text.slice(Math.max(0, i - 6), i + 1)));
}

export function withoutComments(text, lang) {
  const blank = (m) => m.replace(/[^\n]/g, ' ');
  if (lang === 'ruby') return text.replace(/^=begin[\s\S]*?^=end/gm, blank).replace(/(^|\s)#(?!\{).*$/gm, blank);
  if (lang === 'python') return text.replace(/(^|\s)#.*$/gm, blank);
  return blankComments(text, blank);
}

/** Whether these come one after the other, at any distance: inOrder(code, /select/i, /\bwhere\b/i). In one pattern that would take long. */
export function inOrder(text, ...steps) {
  let rest = text;
  for (const step of steps) {
    const m = step.exec(rest);
    if (!m) return false;
    rest = rest.slice(m.index + m[0].length);
  }
  return true;
}

// Finds closing marks: `closer(text, /%>/g)(from)` gives { index, stop } or null. Once there are none left, it stops looking.
export function closer(text, mark) {
  let isOver = false;
  return (from) => {
    if (isOver) return null;
    mark.lastIndex = from;
    const m = mark.exec(text);
    isOver = !m;
    return m && { index: m.index, stop: m.index + m[0].length };
  };
}

// Like text.replace(others, change), but for every /* … */ too. A regular expression for both would search the whole rest of the text
// again for each comment that nobody closes.
export function replaceComments(text, others, change) {
  const starts = new RegExp(String.raw`\/\*|${others.source}`, others.flags);
  const next = closer(text, /\*\//g);
  const out = [];
  let from = 0;
  for (let m = starts.exec(text); m; m = starts.exec(text)) {
    let { lastIndex: stop } = starts;
    if (m[0] === '/*') {
      stop = next(stop)?.stop;
      starts.lastIndex = stop ?? m.index + 1;
      if (!stop) continue;
    }
    out.push(text.slice(from, m.index), change(text.slice(m.index, stop)));
    from = stop;
  }
  out.push(text.slice(from));
  return out.join('');
}

// Replaces everything between two marks, both included. A mark that is never closed stays.
export function replaceParts(text, open, close, change) {
  const next = closer(text, close);
  const out = [];
  let from = 0;
  for (const m of text.matchAll(open)) {
    const end = m.index < from ? null : next(m.index + m[0].length);
    if (!end) continue;
    out.push(text.slice(from, m.index), change(text.slice(m.index, end.stop)));
    from = end.stop;
  }
  out.push(text.slice(from));
  return out.join('');
}

const blank = (part) => part.replace(/[^\n]/g, ' ');
// The notes in templates of Django, Jinja and Twig. The lines stay where they are.
export const withoutNotes = (text) => replaceParts(replaceParts(text, /\{#/g, /#\}/g, blank), /\{%[-+]?\s*comment\b/g, /\bendcomment\s*[-+]?%\}/g, blank);
export const withoutPageNotes = (text) => replaceParts(text, /<!--/g, /-->/g, blank);

// Every text in quotes, once through the code: { index, end, value }. signs: longest first, such as ['"""', '"'].
export function* textsIn(code, signs, { oneLine = false } = {}) {
  const single = {}; // Up to there, this sign has no partner.
  for (let i = 0; i < code.length;) {
    const sign = /["'`]/.test(code[i]) && signs.find((s) => code.startsWith(s, i));
    if (!sign || i < (single[sign] ?? 0)) {
      i++;
      continue;
    }
    const isLong = sign.length > 1;
    const close = isLong ? code.indexOf(sign, i + sign.length) : 0;
    const end = isLong ? (close < 0 ? -code.length : close + sign.length) : endOfText(code, i, sign, oneLine);
    if (end > 0) yield { index: i, end, value: code.slice(i + sign.length, end - sign.length) };
    else single[sign] = -end;
    i = end > 0 ? end : i + sign.length;
  }
}

// Position of the bracket that closes the one at `open`, or -1.
export function closing(text, open) {
  const pairs = { '(': ')', '[': ']', '{': '}' };
  const stack = [];
  for (let i = open; i < text.length; i++) {
    const c = text[i];
    if (c === '"' || c === "'" || c === '`') {
      for (i++; i < text.length && text[i] !== c; i++) if (text[i] === '\\') i++;
    } else if (pairs[c]) stack.push(pairs[c]);
    else if (c === ')' || c === ']' || c === '}') {
      if (stack.pop() !== c) return -1;
      if (!stack.length) return i;
    }
  }
  return -1;
}

// A statement that is longer than this, or has more brackets inside brackets, is data. Only its beginning is read.
export const LONGEST = 20_000;
export const DEEPEST = 60;

// Collects a statement and its bare form piece by piece, up to the longest one. Added letter by letter to a text, each letter would take the memory of thirty.
export function pieces(most = LONGEST) {
  const codes = [];
  const bares = [];
  return {
    size: 0,
    isCut: false,
    add(code, bare) {
      if (this.size > most) {
        this.isCut = true;
        return;
      }
      codes.push(code);
      bares.push(bare);
      this.size += code.length;
    },
    addLetters(code, bare) {
      const room = most + 1 - this.size;
      if (room < code.length) this.isCut = true;
      if (room > 0) this.add(code.slice(0, room), bare.slice(0, room));
    },
    lastOf: (count) => bares.slice(-count).join('').slice(-count),
    ready() {
      const code = codes.join('');
      const bare = bares.join('');
      return { code, bare: bare === code ? code : bare };
    },
  };
}

// Splits "a, f(b, c), d" at the commas that separate arguments.
export function splitArguments(text) {
  const out = [];
  let depth = 0;
  let from = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '"' || c === "'" || c === '`') {
      for (i++; i < text.length && text[i] !== c; i++) if (text[i] === '\\') i++;
    } else if ('([{'.includes(c)) depth++;
    else if (')]}'.includes(c)) depth--;
    else if (c === ',' && depth === 0) {
      out.push(text.slice(from, i).trim());
      from = i + 1;
    }
  }
  const last = text.slice(from).trim();
  if (last) out.push(last);
  return out;
}

// Every call to a function whose full name matches, with its arguments: { name, args, index }.
export function callsIn(text, nameTest) {
  const out = [];
  for (const m of text.matchAll(/(?<![\w$\\])([A-Za-z_$\\][\w$\\]*(?:(?:\.|->|::|\?->)[A-Za-z_]\w*)*)\s*\(/g)) {
    if (!nameTest.test(m[1])) continue;
    const open = m.index + m[0].length - 1;
    const close = closing(text, open);
    const inside = close < 0 ? text.slice(open + 1) : text.slice(open + 1, close);
    let args = null;
    out.push({ name: m[1], inside, index: m.index, end: close < 0 ? text.length : close + 1, get args() { return (args ??= splitArguments(inside)); } });
  }
  return out;
}

// The text of an input for a report, with the place it was sent from when that is somewhere else.
export function named(input, path) {
  const { via, by } = input;
  const from = by ? `${input.from} from ${by}` : input.from;
  if (!via) return from;
  return `${from} (sent ${via.file === path ? 'from' : `by ${via.file},`} line ${via.line})`;
}

export function brief(text, max = 40) {
  const one = text.replace(/\s+/g, ' ').trim();
  return one.length > max ? `${one.slice(0, max - 1)}…` : one;
}

// The text that a literal stands for, or null when it is something else.
export function textOf(arg, lang) {
  const m = /^(?:[rRbuf@$]{0,2})(?:"((?:\\[\s\S]|[^"\\])*)"|'((?:\\[\s\S]|[^'\\])*)'|`((?:\\[\s\S]|[^`\\$])*)`)$/.exec(arg.trim());
  if (!m) return null;
  const inner = m[1] ?? m[2] ?? m[3];
  if (/^[rR]/.test(arg.trim()) || (lang === 'go' && m[3] !== undefined)) return inner;
  if (lang === 'php' && m[2] !== undefined) return inner.replace(/\\(['\\])/g, '$1');
  return inner.replace(/\\([nrt'"`\\/])/g, (_, c) => ({ n: '\n', r: '\r', t: '\t' })[c] ?? c);
}
