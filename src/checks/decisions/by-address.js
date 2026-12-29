// if (!req.url.includes('/login') && !req.session.user) …: here the address decides whether anybody asks for the login.
// Visitors write the address themselves and can add to it. So a protected page can look like the login page.
import { brief } from '../text/reading.js';
import { ifsIn, leaves, partsOf } from './conditions.js';
import { isLoggedIn } from './words.js';

// The whole address, with everything that visitors can add to it. The path that the app itself goes by is fine.
const SCRIPT = /\b(?:req|request|ctx|c|context)(?:\.req(?:uest)?)?\.(?:url|originalUrl|nextUrl\.href)\b/;
const WHOLE = {
  javascript: SCRIPT, typescript: SCRIPT,
  php: /\$_SERVER\s*\[\s*['"](?:REQUEST_URI|PHP_SELF)['"]\s*\]|(?:->|::)(?:getRequestUri|getUri|fullUrl)\(\)|\burl\(\)->full\(\)/,
  python: /\brequest\.(?:url\b(?!\.path|_)|full_path\b|get_full_path\(\)|build_absolute_uri\(\))/,
  java: /\.getRequestUR[IL]\(\)/,
  kotlin: /\.(?:getRequestUR[IL]\(\)|requestUR[IL]\b)/,
  csharp: /\bRequest\.(?:RawUrl|Url)\b(?!\.(?:LocalPath|AbsolutePath|Segments))|\.Get(?:DisplayUrl|EncodedUrl|EncodedPathAndQuery)\(\)/,
  go: /\.RequestURI\b|\.URL\.String\(\)/,
  ruby: /\brequest\.(?:fullpath|original_fullpath|original_url|url)\b/,
};
// Only the last part of the address: a visitor can choose it freely.
const LAST_PART = /\bbasename\s*\(|\bPATHINFO_(?:FILENAME|BASENAME)\b|\bend\s*\(\s*explode\b|\barray_pop\s*\(\s*explode\b/;
// What comes behind the question mark is cut off here.
const CUT = /\.pathname\b|\.split\(\s*['"`]\?['"`]|\bparse_url\s*\(|\bstrtok\s*\(|\bexplode\s*\(\s*['"]\?|\burlparse\(|\bnew URL\(/;

const CONTAINS = 'includes|contains|Contains|indexOf|IndexOf|search|match|matches|endsWith|EndsWith|endswith|end_with\\?|include\\?|match\\?|find';
const CONTAINS_CALL = /\b(?:strpos|stripos|str_contains|str_ends_with|strstr|stristr|substr_count|preg_match|strings\.(?:Contains|HasSuffix)|re\.search)\s*\(/;
const NO_AFTER = /^\s*(?:={2,3}\s*(?:false|-\s*1)\b|<\s*0\b)/i;
const YES_AFTER = /^\s*(?:!={1,2}\s*(?:false|-\s*1)\b|>=?\s*(?:0|-\s*1)\b)/i;

const PASSES = /\bnext\(\s*\)|\$next\s*\(|\bnext\(context\)|\.doFilter\s*\(|\.ServeHTTP\s*\(|\bget_response\s*\(|\breturn\s+true\b|\breturn\s*(?:None\s*)?(?:[;}]|$)/im;
const REFUSES = /redirect|\b40[13]\b|sendError|unauthori[sz]ed|forbidden|\babort\b|\bexit\b|\bdie\b|http\.Error\b|\bthrow\b|\braise\b/i;
const LOGIN_NAMES = /\b\$?\w*(?:logged|authenticated|session|jwt|principal|current_?user)\w*\b|\bverify_?token\b|\b(?:user|admin|member|token)\s*(?:={2,3}|!={1,2}|\.|\))|![\w$.]*(?:user|admin|token)\b/i;

const swap = ({ yes, no }) => ({ yes: no, no: yes });
const NEITHER = { yes: false, no: false };

export function checkByAddress(fn, { report }) {
  const whole = WHOLE[fn.lang];
  if (!whole || fn.text.search(whole) < 0) return;
  const names = namesIn(fn, whole);
  for (const i of ifsIn(fn)) {
    const can = answersOf(i.condition, names, whole);
    if (!can.yes && !can.no) continue;
    const body = fn.text.slice(i.from, i.to);
    const rest = withoutTexts(i.condition);
    const passes = PASSES.test(withoutTexts(body)) && !REFUSES.test(body);
    // The visitor makes the condition false (for "else", true), and the check behind it does not run.
    const isSkipped = (i.isElse ? can.yes : can.no) && !passes && leaves(fn, i) && (asksLogin(rest) || asksLogin(body));
    // The visitor makes it true, and gets past the check.
    const isLetIn = (i.isElse ? can.no : can.yes) && passes && (asksLogin(rest) || asksLogin(fn.text.slice(i.to)));
    if (!isSkipped && !isLetIn) continue;
    report({ rule: 'login-check-by-address', file: fn.file.path, line: fn.lineAt(i.at), certainty: 'likely', note: `It depends on ${brief(partAbout(i.condition, names, whole), 70)}` });
    return; // One place is enough for one check.
  }
}

const withoutTexts = (code) => code.replace(/(["'`])(?:\\.|(?!\1)[^\\\n])*\1/g, '$1$1');
const asksLogin = (code) => isLoggedIn(code) || LOGIN_NAMES.test(withoutTexts(code));

// Variables with the address in them, and variables that hold the answer to a question about it: { isAddress, isLast } or { yes, no }
function namesIn(fn, whole) {
  const names = new Map();
  for (const m of fn.text.matchAll(/(?<![\w$.>])(\$?[A-Za-z_]\w*)\s*(?::\s*\w+\s*)?(?::=|=(?![=>~]))\s*([^;\n]{1,300})/g)) {
    const [, name, value] = m;
    if (names.has(name)) continue;
    if (!whole.test(value) && ![...names.keys()].some((n) => mentions(value, n))) continue;
    const answers = answersOf(value, names, whole);
    if (answers.yes || answers.no) names.set(name, answers);
    else if (/^[!(]*\s*(?:new\s|function\b|async\b|\()|=>|[=!]==?|\?/.test(value)) continue;
    else if (whole.test(value)) names.set(name, { isAddress: true, isLast: LAST_PART.test(value), isCut: CUT.test(value) });
    else { // $page = basename($path), $page = strtolower($page)
      const from = [...names].find(([n, x]) => x.isAddress && mentions(value, n));
      if (from) names.set(name, { isAddress: true, isLast: from[1].isLast || LAST_PART.test(value), isCut: from[1].isCut || CUT.test(value) });
    }
  }
  return names;
}

const mentions = (code, name) => new RegExp(`(?<![\\w$.>])${name.replace(/\$/g, '\\$')}(?![\\w$])`).test(code);

function partAbout(condition, names, whole) {
  const { by, parts } = partsOf(condition);
  const about = (p) => whole.test(p) || [...names.keys()].some((n) => mentions(p, n));
  const part = parts.find(about) ?? condition;
  return by && part !== condition ? partAbout(part, names, whole) : part;
}

// Which answers a visitor can bring about by adding something to the address: { yes, no }
function answersOf(condition, names, whole, depth = 0) {
  if (depth > 8) return NEITHER;
  const { by, parts } = partsOf(condition);
  if (by) {
    const all = parts.map((p) => answersOf(p, names, whole, depth + 1));
    return by === 'or' ? { yes: all.some((a) => a.yes), no: all.every((a) => a.no) } : { yes: all.every((a) => a.yes), no: all.some((a) => a.no) };
  }
  const [part] = parts;
  const not = /^\s*(?:!(?!=)|not\b(?!\s+in\b))\s*/.exec(part);
  if (not) return swap(answersOf(part.slice(not[0].length), names, whole, depth + 1));
  const kept = names.get(/^\s*(\$?\w+)\s*$/.exec(part)?.[1]);
  if (kept && !kept.isAddress) return kept;
  return questionIn(part, names, whole);
}

function questionIn(part, names, whole) {
  const found = whole.exec(part);
  const named = found ? null : [...names].find(([n, x]) => x.isAddress && mentions(part, n));
  if (!found && !named) return NEITHER;
  const isPhp = whole === WHOLE.php;
  const isLast = named?.[1].isLast || LAST_PART.test(part);
  // In plain PHP, visitors can also add something behind the name of the file, in front of the question mark.
  if (!isPhp && (named?.[1].isCut || CUT.test(part))) return NEITHER;
  if (isLast) { // basename($_SERVER['PHP_SELF']) === 'login.php', in_array($page, [...])
    const both = { yes: true, no: true };
    return /[=!]==?|\bin_array\s*\(|\bmatch\s*\(/.test(part) ? both : NEITHER;
  }
  const address = (found?.[0] ?? named[0]).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  // req.url.toLowerCase().includes('/login')
  const method = new RegExp(`${address}(?:\\s*\\?*\\.\\s*\\w+\\(\\))*\\s*\\??\\.\\s*(?:${CONTAINS})(?=[\\s(])\\s*\\(?`).exec(part);
  if (method) {
    const rest = part.slice(method.index + method[0].length);
    if (/^\s*\/\^|^\s*['"`]\^/.test(rest)) return NEITHER; // Only when it starts with that
    return answered(rest.slice(rest.indexOf(')') + 1));
  }
  // strpos($_SERVER['REQUEST_URI'], 'login') === false, strings.Contains(r.RequestURI, "/login")
  const call = CONTAINS_CALL.exec(part);
  if (call) return /\(\s*r?['"][/#~]?\^/.test(part.slice(call.index)) ? NEITHER : answered(part.slice(part.lastIndexOf(')') + 1));
  // /\.(css|js)$/.test(req.url)
  if (/^\s*\/(?!\^)(?:\\.|[^/\\\n])+\/\w*\.test\(/.test(part)) return answered('');
  // 'login' in request.url, 'login' not in request.url
  const word = /^\s*[rf]?(['"])[^'"]*\1\s+(not\s+)?in\s/.exec(part);
  if (word) return word[2] ? { yes: false, no: true } : { yes: true, no: false };
  // ['/login', '/register'].some((page) => req.url.includes(page)) is found above, because it holds "req.url.includes(".
  return NEITHER;
}

const answered = (after) => (NO_AFTER.test(after) ? { yes: false, no: true } : !after.trim() || YES_AFTER.test(after) || /^\s*\)*\s*$/.test(after) ? { yes: true, no: false } : NEITHER);
