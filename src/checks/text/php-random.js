// Tokens, passwords and login codes in PHP that come from rand() and its like, also when the number goes through other variables, functions and files first.
import { isCodeName, makesCode } from '../code-names.js';
import { afterCondition } from './php-code.js';
import { assignmentIn } from './php-input.js';
import { callsIn, closing, splitArguments } from './reading.js';

const RANDOM = /(?<![\w$\\>:])\\?(rand|mt_rand|uniqid|lcg_value|str_shuffle|array_rand|shuffle)\s*\(/i;
const HASHES = /(?<![\w$>:])(?:md5|sha1|hash|crc32|base64_encode|bin2hex|dechex|crypt)\s*\(/i;
const TIME = /(?<![\w$>:])\\?(?:time|microtime)\s*\(/i;
const SAFE = /\b(?:random_bytes|random_int|openssl_random_pseudo_bytes|Str::random|hash_hmac)\s*\(/i;
const HAS_SECRET = /secret|salt|_key\b|\bkey\b|pepper|\benv\s*\(/i;
const MAY_MAKE = /\b(?:rand|mt_rand|uniqid|lcg_value|str_shuffle|array_rand|shuffle|microtime|time)\s*\(/i;
const COUNTS = /^(?:strlen|mb_strlen|count|sizeof|isset|empty|in_array|strpos|str_contains|preg_match|is_\w+)$/i;
const NO_CALL = /^(?!\\?(?:if|while|for|foreach|array|list|return|echo|print|isset|empty|function|fn)$)/;
const SETS = /^(?:setcookie|setrawcookie|define)$|(?:->|::)(?:set|put|cookie|setCookie|setAttribute|withCookie)$/;

// report gets { rule, file, line, certainty, note }.
export function checkRandomCodes(infos, app, report) {
  const answers = new Map(); // Function → where the random value that it gives back comes from
  const told = new Set();

  // Where a value gets its random part: { info, line, what } or null. names holds the random variables at this point.
  function sourceOf(text, { names, fn, info, line }) {
    const value = withoutTests(text);
    if (SAFE.test(value)) return null;
    const direct = RANDOM.exec(value);
    if (direct) return { info, line: line + linesIn(value.slice(0, direct.index)), what: `${direct[1].toLowerCase()}()` };
    const isHash = HASHES.exec(value);
    if (isHash && TIME.test(value.slice(isHash.index)) && !HAS_SECRET.test(value)) return { info, line, what: 'the time' };
    for (const m of value.matchAll(/\$(\w+)(?!\w*\s*(?:->|::))/g)) if (names.has(m[1])) return names.get(m[1]);
    for (const call of callsIn(value, NO_CALL)) {
      const target = app.find(call.name, fn, info);
      const from = target && answerOf(target);
      if (from) return from;
    }
    return null;
  }

  // Goes through the statements from one place to another, and calls visit(statement, source, assignment) for each.
  function follow(info, fn, from, to, visit) {
    const names = new Map();
    for (let i = from; i < to; i++) {
      const s = commandOf(info.list[i]);
      if (!fn && info.functions.has(i)) {
        i = info.functions.get(i).end;
        continue;
      }
      const source = (text) => sourceOf(text, { names, fn, info, line: s.line });
      const a = assignmentIn(s);
      const isField = a && /^\s*\$\w+\s*(?:->|\[)/.test(s.bare);
      if (a) {
        const random = source(a.value);
        if (random) names.set(a.name, random);
        else if (a.operator === '=' && !isField) names.delete(a.name);
      } else {
        const mixed = /(?<![\w$>:])\\?shuffle\s*\(\s*\$(\w+)/.exec(s.bare)?.[1];
        const added = /(?<![\w$>:])array_(?:push|unshift)\s*\(\s*\$(\w+)\s*,([\s\S]*)/.exec(s.bare);
        if (mixed) names.set(mixed, { info, line: s.line, what: 'shuffle()' });
        if (added && source(added[2])) names.set(added[1], source(added[2]));
      }
      visit(s, source, a);
    }
  }

  function answerOf(fn) {
    if (answers.has(fn)) return answers.get(fn);
    answers.set(fn, null); // Also stops functions that call themselves.
    let found = null;
    if (MAY_MAKE.test(fn.info.whole)) {
      follow(fn.info, fn, fn.start + 1, fn.end, (s, source) => {
        const back = /^\s*return\b([\s\S]*)$/.exec(s.bare)?.[1];
        if (back) found ??= source(back);
      });
    }
    answers.set(fn, found);
    return found;
  }

  function tell(who, source, info, line) {
    const key = `${source.info.file.path}:${source.line}`;
    if (told.has(key)) return;
    told.add(key);
    const place = source.info !== info ? ` in ${info.file.path}, line ${line}` : line && source.line !== line ? ` in line ${line}` : '';
    report({ rule: 'predictable-token', file: source.info.file.path, line: source.line, certainty: 'likely', note: `${who}${place} comes from ${source.what}` });
  }

  for (const info of infos) {
    for (const fn of info.functions.values()) {
      const source = makesCode(fn.name) ? answerOf(fn) : null;
      if (source) tell(`What ${fn.name}() gives`, source, info, source.info === info ? 0 : info.list[fn.start].line);
    }
    const look = (s, source, a) => {
      for (const [name, value] of namedValues(s, a)) {
        const from = isCodeName(name) ? source(value) : null;
        if (from) tell(`"${name}"`, from, info, s.line);
      }
    };
    follow(info, null, 0, info.list.length, look);
    for (const fn of info.functions.values()) follow(info, fn, fn.start + 1, fn.end, look);
  }
}

// for ($i = 0; $i < 8; $i++) $text .= …: only what comes behind the brackets
function commandOf(s) {
  const at = afterCondition(s.bare);
  return at && s.bare.slice(at).trim() ? { line: s.line + linesIn(s.bare.slice(0, at)), code: s.code.slice(at), bare: s.bare.slice(at) } : s;
}

// What a statement gives a name to: $token = …, $user->token = …, $_SESSION['token'] = …, ['token' => …], setcookie('token', …)
function namedValues(s, a) {
  const found = [];
  const { code, bare } = s;
  const set = /^\s*(?:if\s*\(\s*|return\s+)?(\$\w+(?:(?:->|::\$?)\w+|\[[^\][]*\])*)\s*\.?=(?![=>])\s*/.exec(code);
  if (set) found.push([/(\w+)\W*$/.exec(set[1])?.[1], bare.slice(set[0].length)]);
  else if (a) found.push([a.name, a.value]);
  for (const m of code.matchAll(/(["'])([\w-]{2,60})\1\s*=>\s*/g)) {
    const from = m.index + m[0].length;
    if (isCodeName(m[2])) found.push([m[2], splitArguments(bare.slice(from, endOfList(bare, from)))[0] ?? '']);
  }
  for (const call of callsIn(bare, SETS)) {
    const from = bare.indexOf('(', call.index) + 1;
    const name = /^\s*(["'])([\w-]+)\1/.exec(code.slice(from, from + 80))?.[2];
    if (name) found.push([name, call.args[1] ?? '']);
  }
  return found;
}

// The end of the list that a place stands in
function endOfList(bare, from) {
  let depth = 0;
  for (let i = from; i < bare.length; i++) {
    if ('([{'.includes(bare[i])) depth++;
    else if (')]}'.includes(bare[i]) && --depth < 0) return i;
  }
  return bare.length;
}

const blank = (text) => text.replace(/[^\n]/g, ' ');
// Leaves out what only decides or counts: rand(1, 100) === 1 ? $a : $b, strlen($text)
function withoutTests(text) {
  let out = text.replace(/[^?;=]*(?:[=!]==?|[<>]=?)[^?;=]*\?(?!->|\?)/g, blank);
  for (const call of callsIn(out, COUNTS)) {
    const open = out.indexOf('(', call.index);
    const end = closing(out, open);
    if (end > 0) out = out.slice(0, open + 1) + blank(out.slice(open + 1, end)) + out.slice(end);
  }
  return out;
}

const linesIn = (text) => text.match(/\n/g)?.length ?? 0;
