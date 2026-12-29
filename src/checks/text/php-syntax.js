// Says in plain words why PHP refuses a file.
import { lineOf, tokensOf, walkPhp } from './php-tree.js';
import { brief } from './reading.js';

const NOT_READ = new Set(['T_WHITESPACE', 'T_COMMENT', 'T_DOC_COMMENT']);
const CLOSES = { '(': ')', '[': ']', '{': '}' };
const OPENS = { ')': '(', ']': '[', '}': '{' };
// Blade, Twig and other templates become PHP later.
const BECOMES_PHP = /\.(?:blade|twig|stub|tpl|latte|dist|tmpl)\.|\.(?:stub|tpl|tmpl)$/i;

export const isTemplate = (file) => BECOMES_PHP.test(file.name) || /\{%[-~]?\s*\w+|<%=?\s/.test(file.text.slice(0, 20_000));

/** { line, note } for a file that PHP cannot read, or null. parsed: what parsePhp() gave. */
export function phpMistake(file, parsed) {
  if (!parsed || parsed.isUnsure || isTemplate(file)) return null;
  if (parsed.error) return explain(file, parsed.error);
  return nameWithoutSign(parsed.tree) ?? lastLine(file);
}

// name = "Ama";
function nameWithoutSign(tree) {
  let found = null;
  walkPhp(tree, (n) => {
    if (n.kind === 'assign' && n.left?.kind === 'name') found ??= { line: lineOf(n), note: `The $ in front of "${n.left.name}" is missing` };
    return !found;
  });
  return found;
}

// The parser is content with a file that ends in the middle of a line. PHP is not.
function lastLine(file) {
  const end = file.text.trimEnd();
  if (/(?:[;}]|\?>|\*\/)$/.test(end) || !/<\?(?:php\b|=)/i.test(file.text) || end.lastIndexOf('?>') > end.lastIndexOf('<?')) return null;
  const list = tokensOf(file.text).filter((t) => !NOT_READ.has(t.name));
  const last = list.at(-1);
  if (!last || /^(?:[;}:]|T_CLOSE_TAG|T_INLINE_HTML|T_OPEN_TAG|T_HALT_COMPILER)$/.test(last.name)) return null;
  if (list.some((t) => t.name === 'T_HALT_COMPILER')) return null;
  const text = last.text.trim();
  if (/^["']/.test(text) && (text.length < 2 || text.at(-1) !== text[0])) return { line: last.line, note: 'The text that begins here has no closing quote' };
  return { line: last.line, note: 'The semicolon at the end of the line is missing' };
}

function explain(file, { message, line, column }) {
  const all = tokensOf(file.text);
  const lineStart = file.text.split('\n', line - 1).reduce((sum, l) => sum + l.length + 1, 0);
  const at = lineStart + column;
  const isAtEnd = !/unexpected/.test(message);
  const list = all.filter((t) => !NOT_READ.has(t.name));
  let k = isAtEnd ? list.length : list.findIndex((t) => t.at >= at && t.at + t.text.length > at);
  if (k < 0) k = list.findIndex((t) => t.at + t.text.length > at);
  if (k < 0) k = list.length;
  const now = list[k];
  const before = list[k - 1];
  const tell = (note, where = now ?? before) => ({ line: where?.line ?? line, note });

  // --- A text that goes on for lines, because its last quote is missing
  const long = list.slice(0, k + 1).findLast((t) => t.name === 'T_CONSTANT_ENCAPSED_STRING' && /;[ \t]*\r?\n|\$\w+\s*=/.test(t.text) && t.text.includes('\n'));
  if (long && k - list.indexOf(long) <= 3) return tell('The text that begins here has no closing quote', long);
  const quote = openQuote(list, k);
  if (quote) return tell('The text that begins here has no closing quote', quote);

  // --- Brackets
  const open = openBrackets(list, k);
  const own = open.at(-1);
  if (isAtEnd) return own ? tell(`The "${own.text}" that opens here is never closed`, wrongBrace(file, list) ?? own) : tell('The file ends in the middle of the code');
  const sign = now?.text.trim();
  if (sign in OPENS && own && own.text !== OPENS[sign]) return tell(own.text === '{' ? `There is one "${sign}" too many` : `A closing "${CLOSES[own.text]}" is missing before this "${sign}"`);
  if (sign in OPENS && !own) return tell(`There is one "${sign}" too many`);
  if (own && own.text !== '{' && /^[;{]$/.test(sign)) return tell(`A closing "${CLOSES[own.text]}" is missing`, before);
  if (sign === '=' && own && own.text !== '{' && /T_(?:CONSTANT|STRING|LNUMBER)/.test(before?.name)) return tell('Between a name and its value, a list needs => instead of =');
  // class A { … public function b() …: the block in front of it was never closed
  if (/^T_(?:PUBLIC|PRIVATE|PROTECTED)$/.test(now?.name) && !/expecting '\{'/.test(message)) return tell('Before this line, a closing "}" is missing', wrongBrace(file, list) ?? now);
  if (/expecting '\{'/.test(message)) return tell('An opening "{" is missing at the end of this line', before);

  // --- The end of the line before
  const isNewLine = before && now.line > before.line + before.text.split('\n').length - 1;
  if (isNewLine && !/^[,.([{=]$/.test(before.text) && !/^T_(?:OPEN_TAG|OBJECT_OPERATOR|DOUBLE_ARROW)/.test(before.name)) {
    if (own && own.text !== '{') return tell(/^[)\]]$/.test(sign) ? `Something is wrong before this "${sign}"` : 'A comma is missing at the end of this line', before);
    return tell('The semicolon at the end of the line is missing', before);
  }
  if (/^els(?:if|eif)$/i.test(before?.text ?? '') || /^elsif$/i.test(sign)) return tell('PHP writes "elseif" or "else if"');
  if (before?.name === 'T_STRING' && now.name === 'T_STRING') return tell(`PHP does not know the word "${brief(before.text, 30)}"`, before);
  if (/^T_(?:VARIABLE|CONSTANT_ENCAPSED_STRING|LNUMBER|DNUMBER)$/.test(before?.name) && /^(?:T_(?:VARIABLE|CONSTANT_ENCAPSED_STRING|LNUMBER|DNUMBER|STRING)|")$/.test(now.name)) return tell(`Between "${brief(before.text, 30)}" and "${brief(sign, 30)}", a dot, a comma or a semicolon is missing`);
  return tell(`PHP does not expect "${brief(sign || 'this', 40)}" here`);
}

// "Hello; … ": the text only ends at the next ", many lines further down.
function openQuote(list, k) {
  let opened = null;
  for (const t of list.slice(0, k + 1)) if (t.name === '"') opened = opened ? null : t; else if (opened && t.name === 'T_ENCAPSED_AND_WHITESPACE' && /;[ \t]*\r?\n/.test(t.text)) return opened;
  return null;
}

function openBrackets(list, to) {
  const open = [];
  for (const t of list.slice(0, to)) {
    const sign = t.name === 'T_CURLY_OPEN' || t.name === 'T_DOLLAR_OPEN_CURLY_BRACES' ? '{' : t.name.length === 1 ? t.name : null;
    if (sign in CLOSES) open.push({ ...t, text: sign });
    else if (sign in OPENS && open.at(-1)?.text === OPENS[sign]) open.pop();
  }
  return open;
}

// The "{" whose partner stands at another depth than its own line: most likely the one that was forgotten.
function wrongBrace(file, list) {
  const depthOf = (line) => /^[ \t]*/.exec(file.lines[line - 1] ?? '')[0].replace(/\t/g, '    ').length;
  const isFirst = (t) => !(file.lines[t.line - 1] ?? '').slice(0, t.at - file.text.lastIndexOf('\n', t.at) - 1).trim();
  const open = [];
  for (const t of list) {
    if (t.name === '{' || t.name === 'T_CURLY_OPEN' || t.name === 'T_DOLLAR_OPEN_CURLY_BRACES') open.push(t);
    else if (t.name === '}') {
      const own = open.pop();
      if (own?.name === '{' && own.line !== t.line && isFirst(t) && depthOf(t.line) < depthOf(own.line)) return own;
    }
  }
  return null;
}
