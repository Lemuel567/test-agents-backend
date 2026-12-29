// Splits PHP files into statements, and finds the functions and methods in them.
import { phpParts } from './php-parts.js';
import { closing, DEEPEST, pieces, splitArguments } from './reading.js';

// Keeps only the PHP parts of a file. Everything else becomes spaces, so positions stay the same.
function phpOnly(text) {
  if (!/<\?(php|=)/i.test(text)) return text.replace(/[^\n]/g, ' ');
  let out = '';
  let at = 0;
  for (const { from, inside, to, isEcho, isClosed } of phpParts(text)) {
    out += text.slice(at, from).replace(/[^\n]/g, ' ');
    out += isEcho ? '  =' : '     ';
    out += text.slice(inside, isClosed ? to - 2 : to) + (isClosed ? '; ' : '');
    at = to;
  }
  return out + text.slice(at).replace(/[^\n]/g, ' ');
}

// "Hello $name", "{$user['name']}", "{$this->input->post('name')}"
export const IN_TEXT = /^(?:\{\$\w+(?:\[(?:['"]?[\w-]+['"]?|['"]{0,2})\]|->\w+(?:\([^(){}"]{0,80}\))?)*\}|(?:\{\s*)?\$\w+(?:\[(?:['"]?[\w-]+['"]?|['"]{0,2})\]|->\w+)*(?:\s*\})?)/;

// Splits code into statements, without comments. `bare` has plain text blanked but keeps variables inside double quotes.
function statements(text) {
  const out = [];
  let i = 0;
  let line = 1;
  let current = null;
  let depth = 0;
  let level = 0;
  let names = 0; // Inside $order->{…}
  const start = () => (current ??= { line, level, strings: NO_TEXTS, ...pieces() });
  const push = (c, bare = c) => {
    if (!current && !c.trim()) return;
    if (depth <= DEEPEST) start().add(c, bare);
    else start();
  };
  // Letters that mean nothing here are taken together, up to the next sign that does.
  const run = (pattern, blank) => {
    pattern.lastIndex = i;
    if (!pattern.test(text)) return false;
    const whole = text.slice(i, pattern.lastIndex);
    i = pattern.lastIndex;
    const plain = current ? whole : whole.trimStart();
    if (plain && depth <= DEEPEST) start().addLetters(plain, blank ? ' '.repeat(plain.length) : plain);
    else if (plain) start();
    return true;
  };
  const finish = (end) => {
    const { code = '', bare = '' } = current?.ready() ?? {};
    if (code.trim()) out.push({ line: current.line, code, bare, strings: current.strings, level: current.level, end });
    current = null;
  };
  while (i < text.length) {
    if (run(PLAIN)) continue;
    const c = text[i];
    const two = text.slice(i, i + 2);
    if (two === '//' || (c === '#' && text[i + 1] !== '[')) {
      const lineEnd = text.indexOf('\n', i);
      i = lineEnd < 0 ? text.length : lineEnd;
      continue;
    }
    if (two === '/*') {
      const close = text.indexOf('*/', i + 2);
      const stop = close < 0 ? text.length : close + 2;
      line += text.slice(i, stop).split('\n').length - 1;
      i = stop;
      continue;
    }
    if (c === '"' || c === "'" || c === '`') {
      const from = start().size;
      const opens = i;
      push(c);
      i++;
      while (i < text.length && text[i] !== c) {
        if (run(IN_QUOTES[c], true)) continue;
        if (text[i] === '\\') {
          push(text.slice(i, i + 2), '  ');
          i += 2;
          continue;
        }
        if (text[i] === '\n') line++;
        const variable = c !== "'" ? IN_TEXT.exec(text.slice(i, i + 160)) : null;
        if (variable) {
          push(variable[0]);
          i += variable[0].length;
        } else {
          push(text[i], text[i] === '\n' ? '\n' : ' ');
          i++;
        }
      }
      push(c);
      i++;
      if (current.strings === NO_TEXTS) current.strings = [];
      current.strings.push({ start: from, end: current.size, quote: c, value: text.slice(opens + 1, Math.max(opens + 1, opens + current.size - from - 1)) });
      continue;
    }
    if (c === '\n') line++;
    if (c === '(' || c === '[') depth++;
    if (c === ')' || c === ']') depth = Math.max(0, depth - 1);
    if (c === ';' && depth === 0) {
      push(c);
      finish(';');
    } else if (c === '{' && /(?:->|::|(?<![\w$])\$)\s*$/.test(current?.lastOf(8) ?? '')) {
      push(c); // $order->{$name} = 1
      names++;
    } else if (c === '}' && names) {
      push(c);
      names--;
    } else if (c === '{') {
      push(c);
      finish('{');
      level++;
      depth = 0;
    } else if (c === '}') {
      finish('}');
      level = Math.max(0, level - 1);
      out.push({ line, code: '}', bare: '}', strings: NO_TEXTS, level, end: '}' });
    } else push(c);
    i++;
  }
  finish('');
  return out;
}
const NO_TEXTS = Object.freeze([]);
const PLAIN = /[^/#"'`\n()[\]{};]+/y;
const IN_QUOTES = { '"': /[^"\\\n${]+/y, "'": /[^'\\\n]+/y, '`': /[^`\\\n${]+/y };

/** Whether this place of a statement stands between quotes inside the text that the statement puts together: "WHERE day = '$year-$month'" */
export function isQuoted(s, at) {
  let single = 0;
  let double = 0;
  for (const q of s.strings) {
    if (q.start >= at) break;
    for (const c of q.value.slice(0, Math.max(0, at - q.start - 1))) if (c === "'") single++; else if (c === '"') double++;
  }
  return single % 2 === 1 || double % 2 === 1;
}

// Where the code goes on behind marks such as #[Route('/orders', methods: ['GET'])]
function afterMarks(bare) {
  let at = 0;
  for (;;) {
    const mark = /^\s*#\[/.exec(bare.slice(at, at + 200));
    const end = mark ? closing(bare, at + mark[0].length - 1) : -1;
    if (end < 0) return at;
    at = end + 1;
  }
}

const namesIn = (params) => splitArguments(params).map((p) => /\$(\w+)/.exec(p)?.[1] ?? '');

// One file: its statements, its code as one text, and its functions with their class, values and range.
export function readPhp(file) {
  const list = statements(phpOnly(file.text));
  const whole = list.map((s) => s.code).join('\n');
  // Each statement as a part of the whole text takes far less memory than a text of its own.
  let at = 0;
  for (const s of list) {
    const isBare = s.bare === s.code;
    s.code = whole.slice(at, at + s.code.length);
    if (isBare) s.bare = s.code;
    at += s.code.length + 1;
  }
  const info = { file, list, whole, functions: new Map(), closures: new Map() };
  const endOf = (i) => {
    const k = list.findIndex((s, at) => at > i && s.code === '}' && s.level === list[i].level);
    return k < 0 ? list.length : k;
  };
  let owner = null;
  for (let i = 0; i < list.length; i++) {
    const { end } = list[i];
    if (owner && i > owner.end) owner = null;
    if (end !== '{') continue;
    const code = list[i].code.slice(afterMarks(list[i].bare));
    const kind = /^\s*(?:(?:final|abstract|readonly)\s+)*(?:class|trait)\s+(\w+)/.exec(code);
    if (kind) owner = { name: kind[1], end: endOf(i) };
    const fn = /^\s*(?:(?:public|private|protected|static|final|abstract)\s+)*function\s*&?\s*(\w+)\s*\(([\s\S]*)\)/.exec(code);
    const closure = fn ? null : /\bfunction\s*&?\s*\(([^()]*)\)[^(){}]*(?:\([^()]*\)[^(){}]*)?\{$/.exec(code);
    if (closure) info.closures.set(i, { info, line: list[i].line, params: namesIn(closure[1]), types: splitArguments(closure[1]).map((p) => /^\s*([\w\\|?]*)\s*&?\$/.exec(p)?.[1] ?? '') });
    if (!fn) continue;
    const params = namesIn(fn[2]);
    // function pay(Order $order): what is handed over is a whole object, not a text.
    const objects = new Set(splitArguments(fn[2]).flatMap((p, k) => (/^\s*(?:(?:public|protected|private|readonly)\s+)*\??\\?[A-Z][\w\\]*\s+&?\$/.test(p) ? [k] : [])));
    info.functions.set(i, { info, objects, name: fn[1], owner: owner?.name ?? null, params, start: i, end: endOf(i) });
  }
  return info;
}

const LABEL = /\s*(?:case\b(?:[^:;]|::)*|default\s*)[:;](?!:)/iy;
const WORD = /\s*(else\s*if|elseif|else|if|foreach|for|while|switch|catch|endif|endforeach|endfor|endwhile|endswitch)\b\s*/iy;
const NO_LEAD = Object.freeze({ at: 0, word: null, isLabel: false, isDefault: false, isColon: false });

/**
 * What stands in front of the command of a statement: "case 1:", "if (…)", "else if (…):".
 * → { at: where the command begins, word: 'if', 'elseif', 'else', 'switch', 'endif', … or null, isLabel, isDefault, isColon: "if (…):" instead of brackets }
 */
export function leadOf(s) {
  if (s.lead) return s.lead;
  const { bare } = s;
  let at = 0;
  let word = null;
  let isLabel = false;
  let isDefault = false;
  let isColon = false;
  for (;;) {
    LABEL.lastIndex = at;
    const m = LABEL.exec(bare);
    if (!m) break;
    isLabel = true;
    isDefault ||= /^\s*default/i.test(m[0]);
    at = LABEL.lastIndex;
  }
  for (;;) {
    WORD.lastIndex = at;
    const m = WORD.exec(bare);
    const is = m?.[1].toLowerCase().replace(/\s+/, '');
    if (!is) break;
    let end = WORD.lastIndex;
    if (is !== 'else' && !is.startsWith('end')) {
      end = bare[end] === '(' ? closing(bare, end) + 1 : 0;
      if (!end) break;
    }
    word ??= is;
    at = end;
    const sign = /^\s*(?::(?!:)|\{)/.exec(bare.slice(at, at + 40));
    if (!sign && !is.startsWith('end')) continue;
    isColon = sign?.[0].endsWith(':') ?? false;
    at += sign?.[0].length ?? 0;
    break;
  }
  s.lead = at || word ? { at, word, isLabel, isDefault, isColon } : NO_LEAD;
  return s.lead;
}

const ASSIGNMENT = /\s*(?:if\s*\(\s*|return\s+)?\$(\w+)((?:\[[^\]]*\])*)\s*(\.|\?\?)?=(?![=>])\s*(?=\S)/y;

/** The variable that a statement fills: { name, field: "['at']" or null, operator: '=', '.=' or '??=', value, written: the value with its texts } */
export function assignmentIn(s) {
  const { at } = leadOf(s);
  for (const from of at ? [0, at] : [0]) {
    ASSIGNMENT.lastIndex = from;
    const m = ASSIGNMENT.exec(s.bare);
    if (!m) continue;
    const start = ASSIGNMENT.lastIndex;
    const opens = from + m[0].indexOf(`$${m[1]}`) + m[1].length + 1;
    return { name: m[1], field: m[2] ? s.code.slice(opens, opens + m[2].length) : null, operator: `${m[3] ?? ''}=`, value: s.bare.slice(start), written: s.code.slice(start) };
  }
  return null;
}

const LIST = /\s*(?:list\s*\(|\[)([^=;[\]()]*)[)\]]\s*=(?![=>])\s*(?=\S)/iy;

/** list($a, $b) = …, [$a, $b] = …: { names, value } */
export function listIn(s) {
  LIST.lastIndex = leadOf(s).at;
  const m = LIST.exec(s.bare);
  return m && { names: [...m[1].matchAll(/\$(\w+)/g)].map((x) => x[1]), value: s.bare.slice(LIST.lastIndex) };
}

// A program for the command line: the person who starts it sees what it prints, and no visitor ever does.
export const isCommand = (file) => /^#!/.test(file.text) || /(^|\/)(?:bin|cli|console|commands?)\/|(^|\/)cli[_-][^/]*$|[_-]cli\.php$/i.test(file.path)
  || /\$argv\b|(?:PHP_SAPI|php_sapi_name\s*\(\s*\))\s*!==?\s*['"]cli['"]|['"]cli['"]\s*!==?\s*(?:PHP_SAPI|php_sapi_name)\b/.test(file.text);
