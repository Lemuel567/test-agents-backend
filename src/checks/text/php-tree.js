// Reads PHP files the way PHP does it, so that names, values and calls can be followed exactly.
import Engine from 'php-parser';
import { checkNesting } from '../guard.js';

const engine = new Engine({ parser: { extractDoc: false, php7: true, suppressErrors: false, version: '8.5' }, ast: { withPositions: true } });
const NOT_CODE = new Set(['loc', 'attrGroups', 'leadingComments', 'trailingComments', 'comments', 'errors', 'raw', 'hooks']);
const LONGEST = 1_500_000;

// Some spellings that PHP knows and the parser does not. Each replacement is as long as before and reads the same values.
const plain = (text) => text
  .replace(/(?<!->|::|\$|\\|\bfunction\s{1,9}&?)\bclone(?=\s*(?:\(|\$|\bnew\b|\bclone\b|\w+::))/gi, '@    ') // clone new Order(), clone($order)
  .replace(/\binstanceof(?=\s*\()/gi, '==        ') // $x instanceof ($type)
  .replace(/\(void\)/gi, '(bool)')
  .replace(/\(([\w\\]+(?:\s*&\s*[\w\\]+)+)\)(?=\s*\|)|(?<=\|\s*)\(([\w\\]+(?:\s*&\s*[\w\\]+)+)\)/g, (all, a, b) => ` ${(a ?? b).replace(/&/g, '|')} `); // (A&B)|null $x
// Where one of these stands, the parser may be wrong and not the file.
const NEW_SPELLING = /\bclone\b|\binstanceof\s*\(|[(,:]\s*\?\s*[,)]|,\s*\.\.\.\s*\)|\(void\)|\|>|\benum\b|\breadonly\b|::new\b|\blist\s*\(.*\blist\s*\(|\}\s*\)\s*\(|\bfinal\b.*\$|\bdefault\s*,|<<<|\bnew\s+\w+\\|\(\w+\s*&\s*\w+\)|#\[|\bdeclare\b|\b__(?:TRAIT|PROPERTY)__\b|\bstatic\s*\$?\w*\)\s*\{|\babstract\b|\b(?:get|set)\s*=>|\{\s*&?(?:get|set)\b|::(?:public|private|protected|static|abstract|final|class|list|print|echo|new|default)\b|\w\s+\\\{/i;

/** { tree } of a PHP file, or { error: { message, line, column } } when PHP cannot read it. null: too large. isUnsure: the parser may not know how this is written. */
export function parsePhp(file) {
  if (file.text.length > LONGEST) return null;
  checkNesting(file.text);
  const read = (text) => {
    try {
      return { tree: engine.parseCode(text, file.path) };
    } catch (err) {
      if (err instanceof RangeError || err.lineNumber === undefined) throw err;
      return { error: { message: String(err.message), line: err.lineNumber, column: err.columnNumber ?? 0 } };
    }
  };
  const first = read(file.text);
  if (first.tree) return first;
  const second = read(plain(file.text));
  if (second.tree) return second;
  const { message, line } = second.error;
  const around = file.lines.slice(Math.max(0, line - 2), line).join('\n');
  return { ...second, isUnsure: !/syntax error/.test(message) || NEW_SPELLING.test(around) };
}

/** Every piece of a PHP file in order: [{ name: 'T_STRING' or the sign itself, text, at, line }] */
export function tokensOf(text) {
  let at = 0;
  let line = 1;
  return engine.tokenGetAll(text).map((t) => {
    const [name, own] = typeof t === 'string' ? [t, t] : t;
    const out = { name, text: own, at, line };
    at += own.length;
    for (let i = own.indexOf('\n'); i >= 0; i = own.indexOf('\n', i + 1)) line++;
    return out;
  });
}

export const isNode = (x) => Boolean(x) && typeof x === 'object' && typeof x.kind === 'string';
export const lineOf = (node) => node?.loc?.start.line ?? 0;

/** What stands directly inside of a part, in the order in which it is written. */
export function partsIn(node) {
  const out = [];
  for (const key of Object.keys(node)) {
    if (NOT_CODE.has(key)) continue;
    const value = node[key];
    if (Array.isArray(value)) for (const x of value) { if (isNode(x)) out.push(x); } else if (isNode(value)) out.push(value);
  }
  return out;
}

/** Goes through a part and everything inside of it. `visit` returns false to leave out what stands inside. */
export function walkPhp(node, visit) {
  if (!isNode(node) || visit(node) === false) return;
  for (const part of partsIn(node)) walkPhp(part, visit);
}

/** @$x, ($x), and what stands behind = in ($x = f()) */
export function innerOf(node) {
  let n = node;
  while (n && (n.kind === 'silent' || (n.kind === 'assign' && n.operator === '='))) n = n.kind === 'silent' ? n.expr : n.right;
  return n;
}

/** The variable at the start of $row['a']['b'] or $order->user->name: its node, or null. */
export function baseOf(node) {
  let n = node;
  while (n && /lookup$/.test(n.kind) && n.kind !== 'staticlookup') n = n.what;
  return n?.kind === 'variable' && typeof n.name === 'string' ? n : null;
}

export const isVariable = (node, name) => node?.kind === 'variable' && (name === undefined ? typeof node.name === 'string' : node.name === name);

/** 'mysqli_query' for mysqli_query(…), in small letters and without a namespace; null for methods and $f(…) */
export const functionName = (call) => (call?.kind === 'call' && call.what?.kind === 'name' ? call.what.name.split('\\').at(-1).toLowerCase() : null);

/** 'prepare' for $db->prepare(…) and DB::prepare(…); null for functions and for ($this->make)(…) */
export function methodName(call) {
  const what = call?.kind === 'call' && !call.what?.parenthesizedExpression ? call.what : null; // ($this->make)($x) calls what the field holds.
  return /^(?:property|nullsafeproperty|static)lookup$/.test(what?.kind) && what.offset?.kind === 'identifier' ? what.offset.name : null;
}

/** The entry of $_POST['name'] or $row["name"]: its name, or null when it is only known later. */
export function entryOf(node) {
  if (node?.kind !== 'offsetlookup') return null;
  const { offset } = node;
  return offset?.kind === 'string' ? offset.value : offset?.kind === 'identifier' || offset?.kind === 'name' ? offset.name : null;
}

/** 'SELECT …' for a text, and for one that is joined from pieces. What is only known later becomes the sign \u0000. null: no text at all. */
export function textIn(node) {
  if (!node) return null;
  switch (node.kind) {
    case 'string': return node.value;
    case 'nowdoc': return node.value;
    case 'encapsed': return node.value.map((p) => (p.expression?.kind === 'string' ? p.expression.value : '\u0000')).join('');
    case 'bin': {
      if (node.type !== '.') return null;
      const sides = [textIn(node.left), textIn(node.right)];
      return sides[0] === null && sides[1] === null ? null : sides.map((x) => x ?? '\u0000').join('');
    }
    default: return null;
  }
}
