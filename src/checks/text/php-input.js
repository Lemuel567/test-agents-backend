// Follows what visitors send through PHP code: into variables, through the app's own functions, and into the files it includes.
import { checkedValues, createBranches } from './php-branches.js';
import { assignmentIn, IN_TEXT, isQuoted, leadOf, listIn } from './php-code.js';
import { BLANK_SOURCE, checksIn, oneOfIn, onlyOthersIn, RAW_INPUT, SOURCE, TO_NUMBER, TO_TEXT, valuesIn } from './php-sources.js';
import { changeBy, takenBy, usesAfter } from '../cleaned.js';
import { brief, callsIn, closing, named, splitArguments, textOf } from './reading.js';

// What a database gives back is not what the visitor sent.
const LOOKS_UP = /^(?:mysqli?_(?:query|fetch\w*|num_rows|result|prepare|stmt_\w+|store_result|use_result)|pg_(?:query\w*|fetch\w*|num_rows|prepare|execute)|sqlsrv_\w+|sqlite_\w+|oci_\w+|odbc_\w+|file_exists|is_file)$|(?:->|::)(?:query|prepare|execute|fetch\w*|find\w*|first\w*|get_where|where\w*|select\w*|count\w*|exists|paginate|pluck|rowCount|num_rows|result\w*|row\w*|getRow\w*|getResult\w*|getOne\w*|get_by\w*|get_(?:row|results|var)|has|is[A-Z_]\w*)$/;
// User::where('name', $name)->first(): the end of a chain of calls that looks something up
const ENDS_LOOKUP = /^(?:get|all|first\w*|find\w*|value|sole|row\w*|result\w*|fetch\w*|execute|exists|count\w*|paginate|pluck|num_rows|get(?:One|Row|Result|Array|Single|Scalar|Query)\w*|save|create|insert\w*|update\w*|delete\w*)$/;
const NUMBER = /^(intval|floatval|abs|count|strlen|sizeof|round|floor|ceil|boolval|is_\w+|isset|empty|md5|sha1|hash|crc32|password_hash|password_verify|date|strtotime|time|bin2hex|random_int|random_bytes|in_array|array_key_exists|filter_var|filter_input|ctype_\w+|preg_match|strcmp|hash_equals|uniqid|number_format)$/;
const SAFE = {
  sql: /(^|->|::)(mysqli_real_escape_string|real_escape_string|escape_string|quote|esc_sql|prepare|pg_escape_\w+|mysql_real_escape_string|addslashes|sqlite_escape_string|escapeString|escape|escape_str|escape_like_str|escapeLikeString|escapeLikeStr)$/,
  html: /^(htmlspecialchars|htmlentities|strip_tags|e|esc|html_escape|esc_html|esc_attr|esc_url|esc_textarea|wp_kses\w*|json_encode|urlencode|rawurlencode|h|nl2br_safe|sanitize_\w+|clean\w*|xss_clean|base64_encode|view|route|url|site_url|base_url|asset|form_\w+|set_value)$|(?:->|::)(?:xss_clean|escape\w*|sanitize\w*|purify|render\w*|generateUrl|make)$/i,
  file: /^(basename|realpath|pathinfo|urlencode|rawurlencode|http_build_query)$/,
  url: /^(urlencode|rawurlencode|http_build_query|route|url|site_url|base_url|path|action|to_route|getUrl|temporaryUrl|temporaryUploadUrl|(?:temporary)?signedRoute|getPermalink)$|(?:->|::)(?:generate\w*|route|action|current|previous|urlFor|path|url|getUrl|temporaryUrl|temporaryUploadUrl|\w*signedRoute|permalink|getPermalink)$/i,
  shell: /^(escapeshellarg|escapeshellcmd)$/,
  mail: /^(str_i?replace|preg_replace|urlencode|rawurlencode|mb_encode_mimeheader|sanitize_\w+)$/i,
};
// These only put a backslash before quotes. That helps in "WHERE name = '$name'", and does nothing in "WHERE id = $id".
const ESCAPES = /(^|->|::)(?:mysqli_real_escape_string|mysql_real_escape_string|mysql_escape_string|real_escape_string|escape_string|sqlite_escape_string|pg_escape_string|escapeString|escape_str|addslashes|esc_sql)$/;
const KEEPS_TEXT = /^(?:l|r)?trim$|^(?:html(?:specialchars|entities)|strip_tags|stripslashes|strto(?:lower|upper)|ucfirst|ucwords|nl2br|strval|urldecode|if)$/;
// What a value can be used for. A value that is safe in a page may still do harm in a query.
export const USES = ['sql', 'html', 'file', 'shell', 'mail', 'code', 'url'];

// One value that can be any of these, or that holds all of them. `parts` keeps them apart.
function together(values) {
  const parts = [...new Set(values.flatMap((v) => v.parts ?? [v]))].slice(0, 8);
  if (parts.length === 1) return parts[0];
  const worst = parts.reduce((a, b) => (b.safeFor.size < a.safeFor.size || (a.isTame && !b.isTame) || (a.isEscaped && !b.isEscaped) ? b : a));
  return { ...worst, parts, safeFor: new Set([...worst.safeFor].filter((use) => parts.every((p) => p.safeFor.has(use)))) };
}
const partsOf = (value) => value.parts ?? [value];
const FIELD = /^\$(?!_)(\w+)(?:\['(\w+)'\])?$/;

// Whether a place stands between the brackets of a call that may change the value or put quotes around it: sprintf("'%s'", $name)
function isInCall(text, at) {
  let depth = 0;
  for (let i = at - 1; i >= 0; i--) {
    if (text[i] === ')') depth++;
    else if (text[i] === '(' && --depth < 0) {
      depth = 0;
      const name = /[\w>:-]+\s*$/.exec(text.slice(Math.max(0, i - 60), i))?.[0].trim();
      if (name && !KEEPS_TEXT.test(name)) return true;
    }
  }
  return false;
}

// Takes out the calls that leave nothing dangerous for a use: preg_replace('/[^a-z0-9]/i', '', $name)
function withoutCleaned(bare, codeAt, use) {
  let text = bare;
  for (const call of callsIn(bare, /^(?:str_i?replace|preg_replace)$/)) {
    const words = wordsAfter(codeAt(call.index).slice(0, call.end - call.index));
    if (usesAfter(words).includes(use) || (use === 'sql' && words.has("no'") && words.has('no"'))) text = `${text.slice(0, call.index)}${' '.repeat(call.end - call.index)}${text.slice(call.end)}`;
  }
  return text;
}

function wordsAfter(written) {
  const m = /^(str_i?replace|preg_replace)\s*\(([\s\S]*)\)\s*$/.exec(written.trim());
  if (!m) return new Set();
  const [what, by, inside] = splitArguments(m[2]);
  const list = (arg) => {
    const all = /^(?:array\s*\(|\[)([\s\S]*)[)\]]$/.exec(arg?.trim() ?? '');
    return (all ? splitArguments(all[1]) : [arg ?? '']).map((x) => textOf(x, 'php'));
  };
  const [from, to] = [list(what), list(by)];
  let words = /^\s*(?:str_i?replace|preg_replace)\s*\(/.test(inside ?? '') ? wordsAfter(inside) : new Set();
  if (to.includes(null)) return words;
  for (const [i, x] of from.entries()) {
    const instead = to.length > 1 ? to[i] ?? '' : to[0];
    const pattern = x !== null && m[1] === 'preg_replace' ? /^\s*([/#~@%|!{])([\s\S]*)[/#~@%|!}]([a-zA-Z]*)$/.exec(x) : null;
    if (x === null || (m[1] === 'preg_replace' && !pattern)) return new Set();
    const change = changeBy(pattern ? { pattern: pattern[2], flags: pattern[3], by: instead } : { text: x, by: instead });
    if (change) words = takenBy(change, words);
  }
  return words;
}

// $this->order_model->get() and $orderModel->get() mean the class Order_model or OrderModel. load->model('Order_model', 'orders') gives it another name.
const plain = (name) => name.replace(/^\$|_/g, '').toLowerCase();
const OTHER_NAME = /->(?:model|library)\(\s*['"](?:\w+\/)*(\w+)['"]\s*,\s*(?:\w+\s*,\s*)?['"](\w+)['"]/g;

// Where the chain of calls begins that goes on at `at`
function startOfChain(text, at) {
  let i = at;
  for (;;) {
    const joint = /(?:\??->|::)\s*$/.exec(text.slice(Math.max(0, i - 40), i));
    if (!joint) return i;
    i -= joint[0].length;
    if (text[i - 1] === ')' || text[i - 1] === ']') {
      let depth = 0;
      while (i > 0) {
        const c = text[--i];
        if (c === ')' || c === ']') depth++;
        else if ((c === '(' || c === '[') && --depth === 0) break;
      }
    }
    i -= /[\w$\\]*$/.exec(text.slice(Math.max(0, i - 100), i))[0].length;
  }
}

// The end of the first part in "$next . '?ok=1'", "$next)" or "$next, 302"
export function endOfPart(bare, from) {
  let depth = 0;
  for (let i = from; i < bare.length; i++) {
    const c = bare[i];
    if (c === '"' || c === "'" || c === '`') for (i++; i < bare.length && bare[i] !== c; i++);
    else if ('([{'.includes(c)) depth++;
    else if (')]}'.includes(c)) { if (--depth < 0) return i; }
    else if (depth === 0 && (c === '.' || c === ',' || c === ';')) return i;
  }
  return bare.length;
}

// "$a ?? $b", "$a ?: $b" and "$isNew ? $a : $b" can all be $a or $b: [[from, to], …]
function choicesIn(bare) {
  const out = [];
  let depth = 0;
  let from = 0;
  for (let i = 0; i < bare.length; i++) {
    const c = bare[i];
    if (c === '"' || c === "'" || c === '`') for (i++; i < bare.length && bare[i] !== c; i++);
    else if ('([{'.includes(c)) depth++;
    else if (')]}'.includes(c)) depth--;
    else if (depth !== 0) continue;
    else if (c === '?' && bare[i + 1] !== '-') {
      const or = /^\?\s*[?:]/.exec(bare.slice(i, i + 12));
      if (or) out.push([from, i]);
      i += (or?.[0].length ?? 1) - 1;
      from = i + 1;
    } else if (c === ':' && bare[i + 1] === ':') i++;
    else if (c === ':') { out.push([from, i]); from = i + 1; }
  }
  return [...out, [from, bare.length]];
}

// "$order === 'asc' ? 'asc' : 'desc'": what stands in front of the question mark only decides, it is no part of the result. Blanked, so positions stay the same.
function withoutTests(text) {
  if (!text.includes('?')) return text;
  let out = text;
  const starts = [0]; // Where the part begins that a question mark would belong to, for every bracket that is open
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    const next = text[i + 1];
    if (c === '"' || c === "'" || c === '`') for (i++; i < text.length && text[i] !== c; i++);
    else if ('([{'.includes(c)) starts.push(i + 1);
    else if (')]}'.includes(c)) { if (starts.length > 1) starts.pop(); }
    else if (c === ',' || c === ';') starts[starts.length - 1] = i + 1;
    else if (c === '=' && next !== '=' && !/[=!<>]/.test(text[i - 1] ?? '')) starts[starts.length - 1] = i + (next === '>' ? 2 : 1);
    else if (c === ':' && next === ':') i++;
    else if (c === ':') starts[starts.length - 1] = i + 1;
    else if (c === '?' && next === '?') { starts[starts.length - 1] = i + 2; i++; }
    else if (c === '?' && !/^\?\s*(?:->|:(?!:))/.test(text.slice(i, i + 12))) {
      const from = starts.at(-1);
      out = out.slice(0, from) + ' '.repeat(i - from) + out.slice(i);
      starts[starts.length - 1] = i + 1;
    }
  }
  return out;
}

// The first part of an address decides where it leads: 'orders.php?id=' . $id stays on this website, $next and 'https://' . $host may not.
function startsOf(bare, code) {
  return choicesIn(bare).flatMap(([from, to]) => {
    const written = code.slice(from, to);
    const text = /^[\s(]*(["'])(?:\s*location:)?([^"'${]*)(\1\s*\.\s*)?/i.exec(written) ?? /^\s*sprintf\(\s*(["'])(?:\s*location:)?([^"'%]*)%s[^"']*(\1\s*,\s*)/i.exec(written);
    if (!text && /^\s*sprintf\(\s*["']/.test(written)) return [];
    if (text && !/^\s*(?:(?:https?:)?\/\/[^/?#]*)?$/i.test(text[2])) return [];
    const at = from + (text?.[0].length ?? 0);
    const end = text && !text[3] ? at + (IN_TEXT.exec(bare.slice(at, at + 160))?.[0].length ?? 0) : endOfPart(bare, at);
    return end > at ? [{ at, text: bare.slice(at, end) }] : [];
  });
}

// The files and functions of the app: who calls whom, what they are given and what they hand back.
export function createPhpApp(infos) {
  const byName = new Map();
  const otherNames = new Map(infos.flatMap((info) => [...info.whole.matchAll(OTHER_NAME)].map((m) => [plain(m[2]), plain(m[1])])));
  for (const info of infos) for (const fn of info.functions.values()) byName.set(fn.name.toLowerCase(), [...(byName.get(fn.name.toLowerCase()) ?? []), fn]);
  const given = new Map(); // Function or file → name of the variable → input.
  const answers = new Map();
  const only = (list) => (list.length === 1 ? list[0] : null);

  function find(call, around, info) {
    const parts = call.split(/\??->|::|\\/);
    const all = byName.get(parts.at(-1).toLowerCase()) ?? [];
    if (!all.length) return null;
    if (!/->|::/.test(call)) {
      const plain = all.filter((f) => !f.owner);
      return only(plain) ?? only(plain.filter((f) => f.info === info));
    }
    const methods = all.filter((f) => f.owner);
    if (/^(\$this|self|static)$/.test(parts.at(-2))) return only(methods.filter((f) => f.owner === around?.owner)) ?? only(methods);
    if (call.includes('::')) return only(methods.filter((f) => f.owner === parts.at(-2)));
    const object = plain(parts.at(-2));
    return only(methods.filter((f) => plain(f.owner) === object)) ?? only(methods.filter((f) => plain(f.owner) === otherNames.get(object))) ?? only(methods);
  }

  // Whether this told us something new about the function or file.
  function give(target, name, input) {
    const names = given.get(target) ?? given.set(target, new Map()).get(target);
    const before = names.get(name);
    if (before && [...before.safeFor].every((use) => input.safeFor.has(use)) && (!before.isTame || input.isTame) && (!before.isEscaped || input.isEscaped)) return false;
    // The more dangerous of the two goes on, with its own name.
    const worse = (before?.isTame && !input.isTame) || (before?.isEscaped && !input.isEscaped) ? input : before;
    names.set(name, before ? { ...worse, safeFor: new Set([...before.safeFor].filter((use) => input.safeFor.has(use))) } : input);
    return true;
  }

  // include 'views/list.php', include __DIR__ . '/../config.php'
  function included(info, s) {
    const path = (/^\s*(?:include|require)(?:_once)?\b/.test(s.code) ? s.strings.map((q) => q.value).join('') : '').replace(/^(\.?\/)+/, '');
    if (!/\.(php|inc|phtml)$/.test(path)) return null;
    const dir = info.file.path.split('/').slice(0, -1);
    const full = [];
    for (const part of [...dir, ...path.split('/')]) if (part === '..') full.pop(); else if (part !== '.') full.push(part);
    const end = path.replace(/^(\.\.\/)+/, '');
    return infos.find((x) => x.file.path === full.join('/')) ?? only(infos.filter((x) => x.file.path === end || x.file.path.endsWith(`/${end}`)));
  }

  // What a function hands back, for each use: the places of its values that come back as they are, and input it reads itself.
  function answerOf(fn) {
    if (answers.has(fn)) return answers.get(fn);
    const answer = Object.fromEntries([...USES, 'escaped'].map((use) => [use, new Set()]));
    answers.set(fn, answer); // Also stops functions that call themselves.
    const start = new Map(fn.params.map((name, index) => [name, { from: `$${name}`, index, safeFor: new Set() }]));
    followPhp(fn.info, app, (s, i, { inputsOf }) => {
      const back = /^\s*return\b([\s\S]*)$/.exec(s.bare.slice(leadOf(s).at))?.[1];
      if (back) for (const use of USES) for (const input of inputsOf(back, use)) {
        if (use === 'sql' && input.isEscaped && input.index !== undefined) answer.escaped.add(input.index);
        else answer[use].add(input.index ?? { from: input.from, safeFor: input.safeFor, isEscaped: input.isEscaped, via: { file: fn.info.file.path, line: s.line } });
      }
    }, { fn, start });
    return answer;
  }

  // The values that a function compares with a list or a pattern itself: is_name_ok($name)
  const ownChecks = new Map();
  function checksGiven(fn) {
    if (!ownChecks.has(fn.info)) ownChecks.set(fn.info, checkedValues(fn.info));
    return fn.params.flatMap((name, place) => (ownChecks.get(fn.info).of(fn.start, name)?.has(`$${name}`) ? [place] : []));
  }
  const checksOf = (info) => (info.checks ??= checkedValues(info, (name, fn) => {
    const target = find(name, fn, info);
    return target ? checksGiven(target) : [];
  }));

  const app = { find, give, included, answerOf, checksOf, given: (target) => given.get(target) ?? [] };
  return app;
}

const OWN_FIELD = /\$request->(?!(?:query|request|cookies|headers|files|server|attributes|session|route|user|input|uri|content)\b)[a-z_]\w*\b(?!\s*(?:\(|->|::))/gi;
const isRequest = (info) => (info.hasRequest ??= /\w*Request\s+\$request\b/.test(info.whole) && !/\bas\s+\$request\b|\$request\s*=(?!=)/.test(info.whole));

const OPERAND = String.raw`(?:\$\w+(?:\[[^\][]*\]|->\w+)*|\b\d+(?:\.\d+)?)`;
const SUM = new RegExp(`${OPERAND}\\s*([*/%+]|-(?!>))\\s*${OPERAND}(?!\\s*(?:\\(|->|::))`, 'g');

// The values that failed a check when a statement or block runs: inside "if (!in_array($sort, $names)) { … }" and in the "else" of the opposite.
function wrongIn(s, failed) {
  const start = /^\s*(else\s*)?(?:if\s*(?=\()|(?=[\s{]))/.exec(s.code);
  if (!start || (!start[1] && !/if\s*$/.test(start[0]))) return [];
  const open = /if\s*$/.test(start[0]) ? start[0].length : -1;
  const close = open < 0 ? -1 : closing(s.code, open);
  const checks = close < 0 ? [] : checksIn(s.code.slice(open + 1, close));
  const others = close < 0 ? null : onlyOthersIn(s.code);
  if (others) checks.push({ names: [others], isFine: false });
  const before = start[1] ? failed.get(s.level) ?? [] : [];
  failed.set(s.level, [...before, ...checks.filter((c) => c.isFine === true).flatMap((c) => c.names)]);
  return [...before, ...checks.filter((c) => c.isFine === false).flatMap((c) => c.names)];
}

// The values that can only be one of some fixed texts when a statement or block runs: if ($sort === 'asc' || $sort === 'desc') { … }
function fixedIn(s) {
  const { word } = leadOf(s);
  if (word !== 'if' && word !== 'elseif') return [];
  const open = s.code.indexOf('(');
  const close = closing(s.code, open);
  return close < 0 ? [] : oneOfIn(s.code.slice(open + 1, close));
}

// A list of everything that was sent: $_POST, $request->all()
const WHOLE = /^\$_[A-Z]+$|\(\)$/;
const FIRST_SUM = new RegExp(`^\\s*\\(*\\s*${SUM.source}`);
// Whether a value can only be a number, or something as harmless: (int) $id, count($list), $price * $count, md5($name)
function isNumber(value, isWhole) {
  if (/^\s*\(*\s*\((?:int|integer|float|double|bool|boolean)\)/i.test(value)) return true;
  const call = callsIn(value, /./)[0];
  if (call && NUMBER.test(call.name) && !/^filter_/.test(call.name) && !value.slice(0, call.index).trim() && /^[\s;]*$/.test(value.slice(call.end))) return true;
  const plain = value.replace(/\[[^\][]*\]/g, '[]');
  const sum = /['"]/.test(plain) ? null : FIRST_SUM.exec(plain);
  return Boolean(sum) && !(sum[1] === '+' && [...sum[0].matchAll(/\$\w+(?!\w*(?:\[|->))/g)].some((m) => isWhole(m[0])));
}

// Goes through the statements of a file in order. `visit` sees each one, together with what is known at that point.
// alone: { fn, start } to follow only one function, with these values.
export function followPhp(info, app, visit, alone = null) {
  const { file, list, functions, closures } = info;
  const checks = app.checksOf(info);
  // What is given to a function or file, together with the names under which it is checked there.
  const startWith = (values, at) => new Map([...values].map(([name, input]) => [name, { ...input, checks: checks.of(at, name) }]));
  let fn = alone?.fn ?? null;
  let tainted = startWith(alone?.start ?? app.given(info), fn?.start ?? -1);
  let s = null;
  let clean = new Set(); // Names that were put together from checked values only.
  let denied = []; // Values that are known to be wrong here: [{ level, names }]
  let fixed = []; // Values that are one of some fixed texts here
  let looksItself = false; // Whether the value that is made right now is checked later on
  let scopes = [fn];
  const failed = new Map(); // Level → the values that are wrong in the "else" of the last "if" there
  const outer = [];
  const ways = {
    save: () => ({ tainted: new Map(tainted), clean: new Set(clean) }),
    load: (copy) => { tainted = new Map(copy.tainted); clean = new Set(copy.clean); },
    join: (copies) => {
      const all = { tainted: new Map(), clean: new Set(copies.flatMap((copy) => [...copy.clean])) };
      for (const name of new Set(copies.flatMap((copy) => [...copy.tainted.keys()]))) {
        const held = copies.filter((copy) => copy.tainted.has(name));
        const open = held.filter((copy) => !copy.clean.has(`$${name}`));
        if (open.length) all.clean.delete(`$${name}`);
        all.tainted.set(name, together((open.length ? open : held).map((copy) => copy.tainted.get(name))));
      }
      // $data['id'] is fine only when it is fine on every way.
      for (const name of all.clean) {
        const [, root, key] = FIELD.exec(name) ?? [];
        if (key && copies.some((copy) => copy.tainted.has(root) && !copy.clean.has(name) && !copy.clean.has(`$${root}`) && !partsOf(copy.tainted.get(root)).every((p) => p.keys && !p.keys.has(key)))) all.clean.delete(name);
      }
      return all;
    },
  };
  let branches = createBranches(list, ways);

  // $_POST and $request->all() are lists. Adding one to another gives a list, not a number.
  const isWhole = (name) => WHOLE.test(name.startsWith('$_') ? name : tainted.get(name.slice(1))?.from ?? '');

  // Every input that is still in the expression, once everything that makes it safe for `use` is taken out.
  const inputsOf = (expression, use, at = -1) => {
    const offset = at >= 0 ? at : s.bare.indexOf(expression);
    const written = offset < 0 ? expression : s.code.slice(offset, offset + expression.length);
    const rest = withoutTests(valuesIn(written).reduce((text, x) => (isChecked(x.name) ? `${text.slice(0, x.at)}${' '.repeat(x.length)}${text.slice(x.at + x.length)}` : text), expression));
    if (use !== 'url') return inputsIn(rest, offset, use);
    return startsOf(rest, written).flatMap((x) => inputsIn(x.text, offset < 0 ? offset : offset + x.at, use));
  };
  const inputsIn = (expression, offset, use) => {
    const direct = [];
    const codeAt = (index) => (offset < 0 ? expression.slice(index) : s.code.slice(offset + index));
    // An address without quotes cannot end a text such as '$id' or '" . $id . "'.
    const isInQuotes = (index) => offset >= 0 && isQuoted(s, offset + index);
    // Whether escaping does not help at this place, because no quotes stand around the value.
    const isLoose = (text, index) => use === 'sql' && offset >= 0 && !isInQuotes(index) && !isInCall(text, index);
    if (/_i?replace\(/.test(expression) && offset >= 0) expression = withoutCleaned(expression, codeAt, use);
    const escaped = [];
    if (use === 'sql') {
      let rest = expression;
      for (const call of callsIn(expression, ESCAPES)) {
        if (!rest.slice(call.index, call.end).trim()) continue; // Inside another one
        if (isLoose(expression, call.index)) escaped.push(...inputsIn(call.inside, offset + call.end - 1 - call.inside.length, use));
        rest = `${rest.slice(0, call.index)}${' '.repeat(call.end - call.index)}${rest.slice(call.end)}`;
      }
      for (const call of app.escapes ? callsIn(rest, app.escapes) : []) {
        const own = isLoose(expression, call.index) ? app.find(call.name, fn, info) : null;
        for (const place of own ? app.answerOf(own).escaped : []) escaped.push(...inputsIn(call.args[place] ?? '', -1, use));
      }
      expression = rest;
    }
    const isHarmless = (name, index) => {
      const input = tainted.get(name);
      return (input?.isTame && isInQuotes(index)) || (use === 'sql' && Boolean(input?.isEscaped) && partsOf(input).every((p) => p.isEscaped) && !isLoose(expression, index));
    };
    const tame = app.isTame || use === 'sql' ? expression.replace(/\{?\$(\w+)\}?/g, (m, name, index) => (isHarmless(name, index) ? ' '.repeat(m.length) : m)) : expression;
    let text = tame.includes('filter_input(') ? tame.replace(/\bfilter_input\(([^()]*)\)/g, (m, inside, index) => {
      const [, kind, , name] = RAW_INPUT.exec(codeAt(index).slice(13, m.length - 1)) ?? [];
      return kind ? `$__${direct.push({ from: `$_${kind}['${name}']`, safeFor: new Set() }) - 1}__`.padEnd(m.length) : m;
    }) : tame;
    text = text.replace(BLANK_SOURCE, (m, index) => {
      const written = codeAt(index);
      const source = SOURCE.exec(written);
      if (source?.index !== 0) return m;
      const isTame = Boolean(app.isTame) && /\buri->/.test(source[0]);
      const isText = TO_TEXT.test(source[0]) || (app.cleansInput && /->input->/.test(source[0]));
      direct.push({ from: brief(source[0], 45), isTame, safeFor: new Set(TO_NUMBER.test(source[0]) || (isTame && isInQuotes(index)) ? USES : isTame ? USES.filter((x) => x !== 'sql') : isText ? ['html'] : []) });
      return `$__${direct.length - 1}__${m.endsWith('(') ? '.(' : ''}`;
    });
    // Laravel: $request->name is the same as $request->input('name'), when $request is the request and not a record that has this name.
    if (text.includes('$request->') && isRequest(info)) text = text.replace(OWN_FIELD, (m) => `$__${direct.push({ from: m, safeFor: new Set() }) - 1}__`);
    for (let round = 0; round < 25; round++) {
      let swap = null;
      let from = null;
      const calls = callsIn(text, /./);
      const end = calls.find((c) => ENDS_LOOKUP.test(c.name) && /->\s*$/.test(text.slice(Math.max(0, c.index - 10), c.index)) && !app.find(c.name, fn, info));
      if (end) from = startOfChain(text, end.index);
      const call = end ?? calls.find((c) => {
        swap = NUMBER.test(c.name) ? null : app.find(c.name, fn, info); // Some apps bring their own password_hash() for old versions of PHP.
        return swap || NUMBER.test(c.name) || LOOKS_UP.test(c.name) || SAFE[use]?.test(c.name);
      });
      if (!call) break;
      const kept = !swap ? ['SAFE'] : [...app.answerOf(swap)[use]].map((x) => (typeof x === 'number' ? call.args[x] ?? '' : `$__${direct.push(x) - 1}__`));
      text = `${text.slice(0, from ?? call.index)} ${kept.join(' , ')} ${text.slice(call.end)}`;
    }
    text = text.replace(/\((int|integer|float|double|bool|boolean)\)\s*\$[\w[\]'">-]+/gi, ' SAFE ');
    // $price * $count is a number. $_POST + $more is not.
    if (/[*/%+]|-(?!>)/.test(text)) for (let round = 0; round < 6; round++) {
      const next = text.replace(SUM, (m, sign) => (sign === '+' && [...m.matchAll(/\$(?:__(\d+)__|\w+)(?!\w*(?:\[|->))/g)].some((x) => (x[1] ? WHOLE.test(direct[x[1]]?.from) : isWhole(x[0]))) ? m : ' 1 '));
      if (next === text) break;
      text = next;
    }
    // $columns[$sort] is something from the list $columns.
    for (let round = 0; round < 4 && text.includes(']'); round++) text = text.replace(/(\$\w+(?:->\w+)*)(?:\[[^\][]*\])+/g, '$1');
    return [...text.matchAll(/\$(?:__(\d+)__|(\w+))/g)].flatMap((m) => {
      if (m[1]) return direct[m[1]] ? [direct[m[1]]] : [];
      const name = `$${m[2]}`;
      const parts = tainted.has(m[2]) ? partsOf(tainted.get(m[2])) : [];
      return parts.length > 1 && !isWrong(name) ? parts.filter((p) => !p.checks?.has(name)) : parts;
    }).filter((t) => !t.safeFor.has(use)).concat(escaped.map((input) => ({ ...input, isEscaped: true })));
  };
  const taintOf = (expression, use) => {
    const input = inputsOf(expression, use)[0];
    return input ? named(input, file.path) : null;
  };
  const isWrong = (name) => denied.some((d) => d.names.includes(name));
  // Whether the function compares this value with a list or a pattern somewhere. Inside "if (!is_numeric($id)) { … }" that says it is wrong.
  const isChecked = (name) => {
    if (fixed.some((d) => d.names.includes(name))) return true;
    if (isWrong(name)) return false;
    if (clean.has(name)) return true;
    const [, root, key] = FIELD.exec(name) ?? [];
    const value = root && tainted.get(root);
    if (!value) return checks.input(name, scopes);
    return partsOf(value).every((p) => (p.checks?.has(name) && !(looksItself && p.checks.made.has(name))) || (key && p.keys && !p.keys.has(key)));
  };
  const checked = (expression) => {
    const offset = s.bare.indexOf(expression);
    return valuesIn(offset < 0 ? expression : s.code.slice(offset, offset + expression.length)).some((x) => isChecked(x.name));
  };
  // The input inside an expression, with everything it is still dangerous for.
  const mixed = (expression) => {
    const perUse = USES.map((use) => inputsOf(expression, use)).map((all) => all.find((x) => !x.isEscaped) ?? all[0]);
    const input = perUse.find(Boolean);
    return input ? { ...input, isEscaped: Boolean(perUse[0]?.isEscaped), safeFor: new Set(USES.filter((use, k) => !perUse[k])) } : null;
  };

  // extract($_POST) makes a variable of every field. Those that nothing else in this function gives a value to must come from there.
  const extracted = (source, i) => {
    const inside = fn ? [] : [...functions.values()];
    const own = [];
    for (let k = fn?.start ?? 0; k < (fn?.end ?? list.length); k++) if (!inside.some((f) => k >= f.start && k <= f.end)) own.push({ ...list[k], k });
    const made = new Set(fn?.params ?? []);
    for (const x of own) {
      const a = assignmentIn(x);
      if (a && !a.field) made.add(a.name);
      for (const name of listIn(x)?.names ?? []) made.add(name);
      for (const m of x.bare.matchAll(/\bas\s+(?:\$(\w+)\s*=>\s*)?&?\$(\w+)|\b(?:global|catch\s*\([^)$]*)\s*\$(\w+)/g)) for (const name of m.slice(1)) if (name) made.add(name);
    }
    // foreach ($_POST as $k => $v) $_POST[$k] = addslashes($v);
    const isEscaped = own.some((x) => x.k < i && /^\s*\$_(?:POST|GET|REQUEST)\[\s*\$\w+\s*\]\s*=(?!=)/.test(x.bare) && callsIn(x.bare, ESCAPES).length > 0);
    const names = new Set(own.filter((x) => x.k > i).flatMap((x) => [...x.code.matchAll(/\$(\w+)(?!\w*\s*(?:->|::))/g)].map((m) => m[1])));
    return [...names].filter((name) => !made.has(name) && !/^(?:this|_[A-Z]+|GLOBALS)$/.test(name)).map((name) => [name, { from: `$_${source}['${name}']`, safeFor: new Set(), isEscaped, checks: checks.of(i, name) }]);
  };

  const from = alone ? alone.fn.start + 1 : 0;
  for (let i = from; i < (alone?.fn.end ?? list.length); i++) {
    s = list[i];
    const next = functions.get(i);
    if (next) {
      outer.push({ fn, tainted, clean, denied, fixed, scopes, branches });
      fn = next;
      tainted = startWith(app.given(next), i);
      clean = new Set();
      denied = [];
      fixed = [];
      scopes = [next, ...scopes];
      branches = createBranches(list, ways);
    }
    if (outer.length && fn?.end === i) ({ fn, tainted, clean, denied, fixed, scopes, branches } = outer.pop());
    while (scopes[0]?.closes === i) scopes = scopes.slice(1);
    if (s.code === '}') {
      denied = denied.filter((d) => d.level < s.level);
      fixed = fixed.filter((d) => d.level < s.level);
    }
    branches.before(s, i, closures.has(i));
    const wrong = wrongIn(s, failed);
    if (wrong.length) denied = [...denied, { level: s.level, names: wrong }];
    const same = fixedIn(s);
    if (same.length) fixed = [...fixed, { level: s.level, names: same }];
    visit(s, i, { taintOf, inputsOf, mixed, checked, isChecked, fn, tainted });

    // Route::get('/orders/{name}', function ($name) { … }): what stands in the address goes in here.
    const closure = closures.get(i);
    if (closure) {
      scopes = [closure, ...scopes];
      for (const name of closure.params) tainted.delete(name);
      for (const [name, input] of startWith(app.given(closure), i)) tainted.set(name, input);
    }
    const source = /^\s*@?extract\s*\(\s*\$_(GET|POST|REQUEST)\s*[,)]/.exec(s.bare)?.[1];
    if (source) for (const [name, input] of extracted(source, i)) tainted.set(name, input);
    const a = assignmentIn(s);
    if (a && !/^_(?:SERVER|GET|POST|REQUEST|COOKIE|FILES|ENV)$/.test(a.name)) {
      // $price = end($parts); if (is_numeric($price)) … else …: the check is about $price, and in the "else" it is wrong.
      looksItself = Boolean(checks.of(i, a.name)?.has(`$${a.name}`));
      const input = mixed(a.value);
      const parts = valuesIn(a.written);
      const isFine = (parts.length > 0 && parts.every((x) => isChecked(x.name))) || isNumber(a.value, isWhole);
      looksItself = false;
      const key = a.field ? /^\[\s*(['"])(\w+)\1\s*\]/.exec(a.field)?.[2] : null;
      const before = tainted.get(a.name);
      if (input) input.checks = checks.of(i, a.name);
      if (a.field) {
        // $data['name'] = …: the other fields stay as they are.
        const name = `$${a.name}['${key}']`;
        if (input && !(isFine && key)) {
          if (key && !before) input.keys = new Set([key]);
          tainted.set(a.name, before ? together([before, input]) : input);
          clean.delete(name);
          clean.delete(`$${a.name}`);
        } else if (key) {
          clean.add(name);
          if (before?.keys?.size === 1 && before.keys.has(key)) tainted.delete(a.name);
        }
      } else {
        const isClean = isFine && (a.operator === '=' || !before || clean.has(`$${a.name}`));
        if (input && a.operator !== '=') {
          // What comes later in an address does not change where it leads.
          if (a.operator === '.=') input.safeFor.add('url');
          tainted.set(a.name, before ? together([before, input]) : input);
        } else if (input) tainted.set(a.name, input);
        else if (a.operator === '=') tainted.delete(a.name);
        if (isClean) clean.add(`$${a.name}`); else if (input || a.operator === '=') clean.delete(`$${a.name}`);
        if (a.operator === '=') for (const name of [...clean]) if (name.startsWith(`$${a.name}[`)) clean.delete(name);
      }
    }
    // list($name, $day) = explode(',', $_GET['q'])
    const several = listIn(s);
    const all = several && mixed(several.value);
    for (const name of several?.names ?? []) {
      clean.delete(`$${name}`);
      if (all) tainted.set(name, { ...all, checks: checks.of(i, name) }); else tainted.delete(name);
    }
    if (wrong.length && s.end !== '{') denied = denied.slice(0, -1);
    if (same.length && s.end !== '{') fixed = fixed.slice(0, -1);
    // foreach ($_POST as $key => $value): the names of the fields come from outside too.
    const each = /^\s*foreach\s*\(\s*(\S[\s\S]*?)\s+as\s+(?:\$(\w+)\s*=>\s*)?&?\$(\w+)/.exec(s.bare);
    const many = each && mixed(each[1]);
    for (const name of each?.slice(2).filter(Boolean) ?? []) {
      clean.delete(`$${name}`);
      if (many) tainted.set(name, { ...many, from: /^\$_[A-Z]+$/.test(many.from) ? `${many.from}[…]` : many.from, checks: checks.of(i, name) }); else tainted.delete(name);
    }
    branches.after(s, i);
  }
}

// Hands input on to the functions and files that a statement calls. Returns the files that now know more.
export function passOn(info, app, s, { mixed, isChecked, fn, tainted }) {
  const changed = new Set();
  const sent = (input) => ({ from: input.from, safeFor: input.safeFor, isTame: input.isTame, isEscaped: input.isEscaped, via: input.via ?? { file: info.file.path, line: s.line } });
  for (const c of callsIn(s.bare, /./)) {
    const target = app.find(c.name, fn, info);
    if (!target) continue;
    c.args.forEach((arg, index) => {
      const input = target.params[index] && !target.objects?.has(index) ? mixed(arg) : null;
      if (input && app.give(target, target.params[index], sent(input))) changed.add(target.info);
    });
  }
  const other = tainted.size ? app.included(info, s) : null;
  if (other && other !== info) for (const [name, input] of tainted) if (!isChecked(`$${name}`) && app.give(other, name, sent(input))) changed.add(other);
  return changed;
}
