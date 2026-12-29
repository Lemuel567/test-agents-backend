// Secret codes for a new password or a login: who gets to see them, whether they can be left out, and how long they are.
import { isLimited } from '../project/logins.js';
import { brief, closing } from '../text/reading.js';
import { around, isSearch, sentIn } from './sent.js';
import { ABOUT_CODES, ABOUT_NEW_PASSWORD, isCodeName, isPlainCodeName, ONLY_AT_HOME, wordsOf } from './words.js';

const MAY_HAVE_CODE = /otp|code|token|pin\b|_pin|Pin\b|password|link|url/i;

export function checkCodes(fn, { project, report }) {
  if (!MAY_HAVE_CODE.test(fn.text)) return;
  checkAnswers(fn, project, report);
  checkLength(fn, report);
  checkEmpty(fn, report);
}

// --- Codes in the answer ---

// Made here, in a way that nobody can know: crypto.randomInt(…), secrets.token_hex(), Str::random(), jwt.sign(…)
const MADE = /random|\brand\b|\brand\(|mt_rand|nanoid|uuid|Guid\.New|\bsecrets\.|token_?(?:hex|urlsafe|bytes)|generate_?\w*(?:otp|code|token|pin|password)|make_?token|createHash|bin2hex|\.sign\(|create_?\w*token|customAlphabet|totp|hotp|\bmd5|\bsha\d|hexdigest/i;

const ANSWERS = {
  script: /\b(?:res|response|reply|rep|ctx|c|h|resp)\b(?:\s*\.\s*\w+\((?:[^()]|\([^()]*\))*\)){0,3}\s*\.\s*(?:json|send|jsonp|end|render|redirect|write|html|text|response|view)\s*\(|\b(?:Response|NextResponse)\s*\.\s*(?:json|redirect)\s*\(|\bnew\s+(?:Next)?Response\s*\(|\bctx\.body\s*=|\b(?:sendResponse|successResponse|sendSuccess|apiResponse|ok|success)\s*\(\s*res\b|\bnew\s+(?:Api|Success)?Response\s*\(/g,
  python: /\breturn\b|\b(?:jsonify|JsonResponse|Response|HttpResponse|make_response|flash|messages\.\w+)\s*\(/g,
  php: /\becho\b|\bprint\b|\bprint_r\s*\(|\bvar_dump\s*\(|\breturn\b|\bdie\s*\(|\bexit\s*\(|(?:->|\b)json\s*\(|->with\s*\(/g,
  java: /\breturn\b|\.addAttribute\s*\(|\.addFlashAttribute\s*\(|\.addObject\s*\(|getWriter\(\)\s*\.\s*\w+\s*\(|\brespond\w*\s*\(/g,
  csharp: /\breturn\b|\bViewBag\.\w+\s*=|\b(?:ViewData|TempData)\[[^\]]*\]\s*=|\.Write(?:Async|AsJsonAsync)?\s*\(/g,
  go: /\.\s*(?:JSON|IndentedJSON|String|HTML|SendString|XML)\s*\(|\.Encode\s*\(|\bfmt\.Fprint\w*\s*\(\s*w\b|\bw\.Write\s*\(|\b(?:writeJSON|respondJSON|respondWithJSON|WriteJSON|render\.JSON)\s*\(/g,
  ruby: /\brender\b|\bredirect_to\b|\bflash(?:\.now)?\[[^\]]*\]\s*=|\bnotice:/g,
};
ANSWERS.javascript = ANSWERS.script;
ANSWERS.typescript = ANSWERS.script;
ANSWERS.kotlin = ANSWERS.java;

// Functions through which a value reaches the answer unchanged. After any other function it may be something else.
const PASSES_ON = /^(?:|htmlspecialchars|htmlentities|urlencode|rawurlencode|nl2br|addslashes|e|esc_\w+|escape|encodeURI(?:Component)?|quote|json|jsonp|send|end|render|redirect|write|html|text|response|view|String|Number|parseInt|JSON|stringify|jsonify|JsonResponse|Response|HttpResponse|HTTPResponse|NextResponse|make_response|dict|str|int|flash|json_encode|array|compact|with|withJson|print_r|var_dump|die|exit|Map|of|ofEntries|entry|ok|Ok|body|success|Success|ResponseEntity|status|Json|Content|Created|CreatedAtAction|Accepted|View|JSON|IndentedJSON|SendString|XML|HTML|H|Encode|Write\w*|Fprint\w*|Sprint\w*|Itoa|toString|format|valueOf|respond\w*|mapOf|to|put|addAttribute|addFlashAttribute|addObject|println|print|sendResponse|successResponse|sendSuccess|apiResponse|[A-Z]\w*)$/;

const NAME = /(?<![\w$])(?:[$@]?[A-Za-z_][\w$]*(?:\??\.|->|::))*([$@]?[A-Za-z_][\w$]*)(?:\s*\(\s*\))?/g;

function checkAnswers(fn, project, report) {
  const pattern = ANSWERS[fn.lang];
  if (!pattern || fn.forAdmins) return; // An admin may pass an invitation on.
  const { bare, text } = fn;
  const isAbout = ABOUT_CODES.test(fn.says);
  const isScript = /^(?:javascript|typescript)$/.test(fn.lang);
  const isNest = isScript && !fn.routes.length;
  const sent = sentIn(fn);

  // A name on its own, and not a field, a function or one side of a comparison. In PHP, a point joins two texts.
  const NOT_BEHIND = fn.lang === 'php' ? /(?:[=!]==?|!|[\w\])]\[)\s*$/ : /(?:[=!]==?|!|typeof\s|\.|[\w\])]\[)\s*$/;
  const isValue = (at, length) => {
    const after = bare.slice(at + length, at + length + 12);
    const before = bare.slice(Math.max(0, at - 12), at);
    if (/^\s*(?::(?!:)|=>|=(?!=)|\()/.test(after) && !/^\s*:\s*$/.test(before) && !/\?\s*$|=>\s*$/.test(before)) return false;
    return !/^\s*(?:[=!]==?|\?(?![.?:])|&&|>(?!\s*[;)])|<|["'`])/.test(after) && !NOT_BEHIND.test(before);
  };

  // The first secret code between two places: { name, last, at }. $message = "Your code is $otp" carries one on.
  function codeBetween(from, to, depth = 0) {
    for (const v of bare.slice(from, to).matchAll(NAME)) {
      const at = from + v.index;
      const last = v[1].replace(/^get([A-Z])/, '$1').replace(/^[$@]/, '');
      if (/^[A-Z\d]+(?:_[A-Z\d]+)+$/.test(last)) continue; // UserMessage.INVALID_OTP is a text.
      if (fn.lang === 'ruby' && /_(?:url|path)$/.test(last) && !new RegExp(`\\b${last}\\s*=(?!=)`).test(bare)) continue; // Rails makes login_path for every address.
      const isNamed = isCodeName(last);
      if (!isNamed && !(isAbout && isPlainCodeName(last))) {
        if (depth > 1 || !isAbout || /[.>:]/.test(v[0]) || !isValue(at, v[0].length) || !reachesAnswer(bare, at, from)) continue;
        for (const p of sent.placesOf(last)) {
          const start = bare.indexOf('=', p.index) + 1;
          const found = p.index < at && codeBetween(start, endOfAnswer(bare, start, ''), depth + 1);
          if (found) return found;
        }
        continue;
      }
      if (!isValue(at, v[0].length) || !reachesAnswer(bare, at, from)) continue;
      if (sent.isSent(v[0].trim())) continue; // The visitor sent it: nothing new.
      if (new RegExp(`(?:csrf|xsrf|nonce|form_?token)[^;\\n]{0,40}[=,]\\s*\\$?${last}\\b`, 'i').test(text)) continue; // It protects a form.
      const values = sent.valuesOf(last);
      const isMade = values.some((x) => MADE.test(x));
      if (!isNamed && !isMade) continue;
      // After the right code from the message, a second one may be handed out for the last step.
      const isKind = wordsOf(last).some((w) => /^(?:token|link|url|key)$/.test(w));
      if (isKind && (CHECKS_CODE.test(fn.says) || comparesCode(fn) || SAVES_PASSWORD.test(text)) && !/forg[eo]t|request|send/i.test(fn.says)) continue;
      if (/\.sign\(|create_?\w*token/i.test(values.join(' ')) && !isNamed && !/forg[eo]t|reset|recover|magic/i.test(fn.says)) continue; // A login token
      return { name: v[0].trim(), last, isMade: isMade || values.some((x) => MADE.test(sent.valuesOf(/(\w+)\W*$/.exec(x)?.[1]).join(' '))) };
    }
    return null;
  }

  const seen = new Set();
  const spots = [...bare.matchAll(pattern)];
  // What a NestJS service gives back goes to the visitor as it is.
  if (isScript && (fn.routes.length || (isNest && isAbout && project.hasPackage('@nestjs/common')))) spots.push(...bare.matchAll(/\breturn\s*(?=\{)/g));
  for (const m of spots) {
    if (/^return/.test(m[0]) && !fn.routes.length && !isNest) continue; // What a function gives back is not an answer yet.
    const from = m.index + m[0].length;
    const end = endOfAnswer(bare, from, m[0]);
    const lineStart = text.lastIndexOf('\n', Math.max(0, m.index - 220));
    if (ONLY_AT_HOME.test(bare.slice(Math.max(0, lineStart), end)) || /["'](?:dev|development|local|test|testing|debug)["']/.test(text.slice(Math.max(0, lineStart), end))) continue;
    // One by one, because a value in front can be harmless: { message, resetToken }
    const code = codeBetween(/[=(]\s*$/.test(m[0]) ? from : m.index + m[0].trimEnd().length, end);
    if (!code) continue;
    const at = bare.indexOf(code.name, from - 1);
    const line = fn.lineAt(at >= 0 && at < end ? at : m.index);
    if (seen.has(line)) continue;
    seen.add(line);
    const forLogin = ABOUT_NEW_PASSWORD.test(`${fn.says} ${code.last}`) || /otp|magic|login|2fa|mfa/i.test(code.last);
    report({ rule: 'code-in-answer', file: fn.file.path, line, certainty: !fn.routes.length || !forLogin ? 'potential' : code.isMade ? 'confirmed' : 'likely', note: `${brief(code.name)} is part of the answer` });
  }
}

// The last step of a reset. Whoever gets here had the right code.
const SAVES_PASSWORD = /(?:\.|->|["'\s{,(])(?:password|password_?hash|hashed_?password)["']?\s*(?::|=>|=(?!=))|(?<![a-z])set_?password\s*\(/i;
const CHECKS_CODE = /\b(?:verify|check|validate|confirm)(?:_|\b)|verification$/i;

function endOfAnswer(bare, from, head) {
  if (/\(\s*(?:res|w)?\s*$/.test(head) || head.trimEnd().endsWith('(')) {
    const open = bare.lastIndexOf('(', from);
    const close = closing(bare, open);
    return close < 0 ? Math.min(bare.length, from + 600) : close;
  }
  // Up to the end of the statement.
  let depth = 0;
  for (let i = from; i < Math.min(bare.length, from + 2000); i++) {
    const c = bare[i];
    if ('([{'.includes(c)) depth++;
    else if (')]}'.includes(c)) { if (--depth < 0) return i; } else if (!depth && (c === ';' || (c === '\n' && !/^\s*[.?:+&|)}\]]/.test(bare.slice(i + 1, i + 40)) && !/[,(+:\\]\s*$/.test(bare.slice(from, i)) && bare.slice(from, i).trim()))) return i;
  }
  return Math.min(bare.length, from + 2000);
}

function reachesAnswer(bare, at, from) {
  for (const a of around(bare, at)) {
    if (a.at < from - 1) break;
    if (a.call !== undefined && !PASSES_ON.test(a.call)) return false;
    if (a.key && /^(?:where|headers)$/.test(a.key)) return false;
  }
  return true;
}

// --- Codes of four digits ---
const SMALL = '(?:9_?000|8_?999|9_?999|10_?000|1_?000|900|999)';
const SHORT = [
  new RegExp(`\\b(?:random\\w*|rand\\w*|mt_rand|Next|GetInt32|nextInt|Intn|Int63n|NewInt|IntN)\\s*\\(\\s*(?:rand\\.Reader\\s*,\\s*)?(?:0\\s*,\\s*|(?:1_?000|100)\\s*(?:,|\\.\\.\\.?)\\s*)?${SMALL}\\s*\\)`, 'g'),
  new RegExp(`Math\\.random\\(\\)\\s*\\*\\s*(?:${SMALL}|\\(\\s*9_?999\\s*-\\s*1_?000(?:\\s*\\+\\s*1)?\\s*\\))(?!\\d)`, 'g'),
  /\brand\s*\(?\s*1_?000\s*\.\.\.?\s*(?:9_?999|10_?000)/g,
  /\b(?:otpGenerator|otp_generator|generateOTP|generateOtp|generate_otp|customAlphabet|Str::random|str_random|get_random_string)\b[\w.]*\s*\(\s*(?:["'][\d]+["']\s*,\s*)?[34]\s*[,)]/g,
  /random\.(?:choices|sample)\(\s*(?:string\.digits|["']0123456789["'])\s*,\s*k?\s*=?\s*[34]\s*\)/g,
  /["']%0[34]d["']|ToString\(\s*["']D[34]["']\s*\)/g,
];

function checkLength(fn, report) {
  if (!/rand|Next|NewInt|IntN|otp|D4|%04d/i.test(fn.text)) return;
  for (const pattern of SHORT) for (const m of fn.text.matchAll(pattern)) {
    const start = Math.max(fn.text.lastIndexOf(';', m.index), fn.text.lastIndexOf('\n', m.index - 1), m.index - 200, 0);
    const head = fn.text.slice(start, m.index);
    const name = /([\w$]+)["']?\s*(?::\s*\w+\s*)?(?::=|=(?!=)|:|=>)(?:[^=]|=(?!=))*$/.exec(head)?.[1] ?? (/\breturn\b|=>/.test(head) || !/[=:]/.test(head) ? fn.name : '');
    const isCode = isCodeName(name) || (isPlainCodeName(name) && ABOUT_CODES.test(fn.says)) || (name === fn.name && /otp|pin|(?:verification|reset|login)_?code/i.test(fn.says));
    if (!isCode || /order|invoice|room|ref|id\b/i.test(name)) continue;
    report({ rule: 'short-code', file: fn.file.path, line: fn.lineAt(m.index), certainty: 'likely', note: `${name} has 4 digits or fewer` });
    return;
  }
}

// --- Codes that can be left out ---
const LEFT = /((?:await\s+)?[$@]?[A-Za-z_][\w$]*(?:\??(?:\.|->|::)[A-Za-z_]\w*|\[[^[\]]{1,60}\]|\([^()]*\)|\((?=[^()]*\()(?:[^()]|\([^()]*\)){0,80}\))*)\s*$/;
const RIGHT = /^\s*([$@]?[A-Za-z_][\w$]*(?:\??(?:\.|->|::)[A-Za-z_]\w*(?:\([^()]*\))?|\[[^[\]]{1,60}\]|\((?:[^()]|\([^()]*\)){0,80}\))*)/;
// Who has the stored code. A record of the code itself only exists when a code was made.
const HAS_ACCOUNT = /user|account|customer|member|admin|student|person|patient|client|employee|session|driver|vendor|seller|doctor|teacher|owner|profile/i;

// Every comparison of two values: { left, right, sign, index }
export function comparisons(fn) {
  if (fn.compared) return fn.compared;
  fn.compared = [];
  for (const m of fn.bare.matchAll(/(?<![=!<>])(===|!==|==|!=)(?!=)/g)) {
    const left = LEFT.exec(fn.text.slice(Math.max(0, m.index - 200), m.index));
    const right = RIGHT.exec(fn.text.slice(m.index + m[0].length, m.index + 200));
    if (left && right) fn.compared.push({ left: left[1], right: right[1], sign: m[1], index: m.index });
  }
  for (const m of fn.bare.matchAll(/\bObjects\.equals\s*\(/g)) {
    const open = m.index + m[0].length - 1;
    const end = closing(fn.text, open);
    const [left, right] = end < 0 ? [] : fn.text.slice(open + 1, end).split(',').map((x) => x.trim());
    if (left && right) fn.compared.push({ left, right, sign: 'equals', index: m.index });
  }
  return fn.compared;
}

export const lastName = (code) => /([A-Za-z_][\w$]*)\W*$/.exec(code.replace(/\([^()]*\)\s*$/, '').replace(/^get(?=[A-Z])/, ''))?.[1]?.replace(/^get(?=[A-Z])/, '') ?? '';

// Whether the function compares a code that was sent with the one that is stored.
export function comparesCode(fn) {
  const sent = sentIn(fn);
  return comparisons(fn).some(({ left, right }) => (isCodeName(lastName(left)) || isCodeName(lastName(right)) || (ABOUT_CODES.test(fn.says) && (isPlainCodeName(lastName(left)) || isPlainCodeName(lastName(right))))) && (sent.isSent(left) || sent.isSent(right)));
}

// Whether the function looks at a value before it uses it: if (!otp), otp && …, empty($otp), if not otp
function isLookedAt(fn, code) {
  const name = lastName(code);
  if (!name || name.length < 2) return true;
  // From the beginning of  req.body.otp  or  $user->otp  on
  const n = `(?<![\\w$.\\[\\]'">-])(?:[\\w$.\\[\\]'">-]*[.>'"$])?${name.replace(/\$/g, '\\$')}(?:['"]\\]|\\(\\))?`;
  return new RegExp(`!\\s*${n}\\b(?!\\s*[=(.])|\\bnot\\s+${n}\\b|\\b${n}\\s*(?:===?|!==?|is(?:\\s+not)?)\\s*(?:null|undefined|None|nil|["'][ ]*["'])|${n}\\s*(?:&&|\\band\\b)|(?:&&|\\|\\||\\band\\b|\\bor\\b)\\s*!?${n}\\s*(?:&&|\\|\\||\\)|:)|(?:typeof|empty\\(|isset\\(|len\\(|is_string\\(|strlen\\(|IsNullOrEmpty\\(|IsNullOrWhiteSpace\\(|isBlank\\(|isEmpty\\(|hasText\\(|isNotBlank\\()\\s*${n}|${n}\\??\\.(?:length|trim|isEmpty|isBlank|isNullOrBlank|isNullOrEmpty|present\\?|blank\\?|nil\\?|toString|match|test|Length)|\\b(?:if|unless)\\s*\\(?\\s*${n}\\s*(?:\\)|:|\\{|$)|["'\`]${name}["'\`]\\s*=>\\s*\\[?\\s*["'][^"']*required|\\b(?:body|check|param)\\(\\s*["'\`]${name}|required\\w*\\([^)]*["'\`:]${name}|missing|Missing`, 'm').test(fn.text);
}

function checkEmpty(fn, report) {
  if (fn.routes.some((r) => r.validated)) return;
  const sent = sentIn(fn);
  // PHP's == has a finding of its own, and === with a missing value is rare there.
  if (fn.lang !== 'php') for (const { left, right, sign, index } of comparisons(fn)) {
    const [stored, given] = sent.isSent(right) ? [left, right] : sent.isSent(left) ? [right, left] : [];
    if (!stored || sent.isSent(stored)) continue;
    const what = lastName(stored);
    if (!(isCodeName(what) || (ABOUT_CODES.test(fn.says) && isPlainCodeName(what)))) continue;
    if (!/\.|->|\[/.test(stored) || !HAS_ACCOUNT.test(stored.slice(0, stored.lastIndexOf(what)))) continue;
    const from = sent.look(given);
    if (from.inAddress || from.bySchema || from.isText) continue;
    if (/^(?:java|kotlin)$/.test(fn.lang) && sign !== 'equals') continue;
    if (fn.lang === 'python' && !canBeMissingInPython(fn, sent, given)) continue;
    if (fn.lang === 'go' && /binding:"[^"]*required|validate:"[^"]*required/.test(fn.file.text)) continue;
    if (fn.lang === 'csharp' && /\[Required\]|ModelState\.IsValid/.test(fn.file.text)) continue;
    if (isLookedAt(fn, given) || isLookedAt(fn, stored)) continue;
    return void report({ rule: 'empty-code-accepted', file: fn.file.path, line: fn.lineAt(index), certainty: fn.routes.length ? 'likely' : 'potential', note: `${brief(stored)} is compared with ${brief(given)}, and neither is checked for being empty` });
  }
  // User.findOne({ resetToken: req.body.token }): with nothing sent, that finds the first person without a token.
  for (const m of fn.text.matchAll(/(?<![\w$])["'`:]?([A-Za-z_][\w$]*)["'`]?\s*(?::(?![:=])|=>|=(?![=>~])|,(?=\s*\$))\s*/g)) {
    if (!isCodeName(m[1]) || !isSearch(fn.bare, m.index + 1)) continue;
    const rest = fn.text.slice(m.index + m[0].length, m.index + m[0].length + 200);
    const value = /^(?:[$@]?[A-Za-z_][\w$]*(?:\??(?:\.|->|::)[A-Za-z_]\w*(?:\([^()]*\))?|\[[^[\]]{1,60}\])*)/.exec(rest)?.[0];
    if (!value) continue;
    const from = sent.look(value);
    if (!from || from.inAddress || from.bySchema || from.isText) continue;
    if (fn.lang === 'python' && !canBeMissingInPython(fn, sent, value)) continue;
    if (/^(?:go|java|kotlin|csharp)$/.test(fn.lang)) continue;
    const call = around(fn.bare, m.index + 1).find((a) => a.call !== undefined);
    const query = call ? fn.text.slice(call.at, Math.max(call.at, closing(fn.text, call.at)) + 160) : rest;
    if (/expir|valid_?until|\bexp\b|\$gt|gte?\b|__gt|[><]\s*(?:now|Date|time)/i.test(query)) continue;
    if (isLookedAt(fn, value)) continue;
    return void report({ rule: 'empty-code-accepted', file: fn.file.path, line: fn.lineAt(m.index), certainty: fn.routes.length ? 'likely' : 'potential', note: `accounts are searched by ${m[1]} = ${brief(value)}, which can be empty` });
  }
}

// request.form['otp'] stops with an error when nothing was sent, and request.json.get('otp') does not.
function canBeMissingInPython(fn, sent, code) {
  const from = [code, ...sent.valuesOf(lastName(code))];
  return from.some((c) => /\.get\(\s*["'][^"']*["']\s*\)/.test(c));
}

// --- Codes that can be tried again and again ---
export function checkCodeLimit(fns, { project, report }) {
  const fn = fns.find((f) => f.isOpen && ABOUT_CODES.test(f.says) && f.routes.some((r) => /^(?:POST|PUT|PATCH|ALL)$/.test(r.method)) && !/attempt|tries|too_?many/i.test(f.text) && comparesShortCode(f));
  if (fn && !isLimited(project)) report({ rule: 'code-no-limit', file: fn.file.path, line: fn.lineAt(0), certainty: 'likely', note: fn.routes[0].isPage ? null : `${fn.routes[0].method} ${fn.routes[0].path}` });
}

function comparesShortCode(fn) {
  const sent = sentIn(fn);
  const isShort = (code) => wordsOf(lastName(code)).some((w) => /^(?:otp|pin|code|passcode)$/.test(w));
  const isNothing = (code) => /^(?:null|undefined|None|nil|true|false|True|False)$/.test(code);
  return comparisons(fn).some(({ left, right }) => (isShort(left) && sent.isSent(left) && !isNothing(right)) || (isShort(right) && sent.isSent(right) && !isNothing(left)))
    || [...fn.text.matchAll(/(?<![\w$])["'`:]?(\w*(?:otp|code|pin))["'`]?\s*(?::(?![:=])|=>|=(?![=>~]))\s*([$@]?[\w$][\w$.\->[\]'"()]*)/gi)].some((m) => isShort(m[1]) && isSearch(fn.bare, m.index + 1) && sent.isSent(m[2]));
}
