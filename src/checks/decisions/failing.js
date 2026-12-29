// Safety checks that let people in when something goes wrong: an error that is only written down, or a refusal without "return".
import { closing } from '../text/reading.js';

// Checks that answer yes or no, by their name: isValidToken, verify_signature, hasPermission, canActivate
const YES_NO = /^_?(?:is|has|can|may|check|verify|validate|authori[sz]e|authenticate|allow|ensure|preHandle|confirm|valid|allowed|authori[sz]ed|authenticated|permitted)(?=[A-Z_?!]|$)|(?:_valid|Valid|_allowed|Allowed|_authorized|Authorized)\??$/;
const ABOUT_SAFETY = /token|auth|login|logged|session|admin|role|permission|perm\b|access|allowed|activate|signature|\bsig|jwt|otp|code|password|captcha|csrf|owner|credential|api_?key|webhook|hmac|prehandle|user/i;
// "Yes" is the careful answer here: isExpired, isBlocked, needsLogin
const YES_IS_SAFE = /expire|invalid|block|black|den(?:y|ied)|revok|\block|ban(?:ned)?\b|_?limit|exceed|spam|_bot|fail|error|require|need|missing|guest|anonymous|public|empty|taken|exist|used|duplicate|unique|available|deactivat|disabled|supported|installed|loaded|online|enabled|configured|expiring|old|stale|format|email|username|length|strength/i;

// Checks that only look whether someone is logged in, and are meant to go on when nobody is.
const SOFT = /optional|maybe|soft|guest|public|attach|load|populate|current|extract|identify|deserial|parse|context|inject|(?:^|_)(?:get|set|read|try|if|with|add|fill|refresh|log|show|local)(?:_|$)|visitor|check_?user$|user_?info|decode_?(?:token|user)?$|language|locale/i;
const GUARDS = /protect|require|ensure|auth|verify|guard|restrict|is_?(?:logged|admin|user)|login|check_?(?:token|jwt|session|admin|role|login)|only|private|secure|jwt|token|session/i;
const PROVES = /\bjwt\b|jwtVerify|verify\w*\s*\(|\bdecode\w*\s*\(|parseClaimsJws|parseSignedClaims|validateToken|ValidateToken|\.Parse(?:WithClaims)?\(|getSession\(|authenticate\w*\s*\(|loads\(|check_?token|introspect/i;

const spaced = (name) => name.replace(/([a-z\d])([A-Z])/g, '$1_$2');

export function checkFailing(fn, { project, report, handlersAsk }) {
  const hit = (index, note, certainty = 'likely') => report({ rule: 'check-fails-open', file: fn.file.path, line: fn.lineAt(index), certainty, note });
  const blocks = failures(fn);
  if (blocks.length && YES_NO.test(fn.name) && ABOUT_SAFETY.test(spaced(fn.name) + (/activate|preHandle/i.test(fn.name) ? '' : ` ${spaced(fn.owner)}`)) && !YES_IS_SAFE.test(spaced(fn.name))) {
    for (const b of blocks) {
      const yes = saysYes(b.text, fn.lang);
      if (yes >= 0) return void hit(b.from + yes, `${fn.name} answers "yes" when the check itself fails`);
    }
  }
  if (fn.routes.length || fn.text.length > 6000) return;
  if (fn.lang === 'ruby') return checkRuby(fn, blocks, project, handlersAsk, hit);
  const isSoft = SOFT.test(spaced(fn.name)) || SOFT.test(spaced(fn.owner));
  const name = `${spaced(fn.name)} ${spaced(fn.owner)}`;
  if (isSoft) return;
  const kind = GUARD_KINDS.find((k) => k.langs.test(fn.lang) && k.is(fn, project));
  // const check = (req, res, next) => { … jwt.verify(…) … }: what it does tells more than its name.
  if (!kind || !(GUARDS.test(`${name} ${fn.file.name}`) || (/script$/.test(fn.lang) && /\bjwt\.verify\(|\bjwtVerify\(/.test(fn.bare)))) return;
  const { bare } = fn;
  const goesOn = [...bare.matchAll(kind.goesOn)].map((m) => m.index);
  if (!goesOn.length) return;
  const rejects = kind.rejects.test(bare);
  if (PROVES.test(bare)) for (const b of blocks) {
    const inside = goesOn.find((i) => i >= b.from && i < b.to && !kind.leaves.test(bare.slice(b.from, i)));
    // Nothing in the block leaves the function, and the code behind it goes on without looking.
    const after = kind.leaves.test(bare.slice(b.from, b.to)) || kind.answers.test(bare.slice(b.from, b.to)) ? undefined : goesOn.find((i) => i >= b.to && !/\bif\b|\bunless\b|\?\s*$/.test(bare.slice(b.to, i)));
    const at = inside ?? after;
    if (at === undefined) continue;
    // Some apps let everyone through here, and ask in each address whether someone is logged in.
    if (handlersAsk && !rejects) continue;
    return void hit(inside ?? b.from, inside === undefined ? 'the error is noted, and the request goes on' : 'the request goes on after an error', rejects || !handlersAsk ? 'likely' : 'potential');
  }
  if (kind.callback) for (const m of bare.matchAll(kind.callback)) {
    const open = m.index + m[0].length - 1;
    const end = closing(bare, open);
    if (end < 0) continue;
    const inside = bare.slice(open + 1, end);
    const next = goesOn.find((i) => i > open && i < end);
    if (next === undefined) continue;
    const error = m[1] ?? m[3];
    const uses = new RegExp(`\\b${error}\\b`).test(inside);
    const user = m[2] ?? m[4];
    if (user && new RegExp(`!\\s*${user}\\b|\\bif\\s*\\(\\s*${user}\\b`).test(inside)) continue;
    const refusal = new RegExp(`\\bif\\s*\\(\\s*${error}\\b[^)]*\\)\\s*`).exec(inside);
    if (uses && !refusal) continue;
    if (refusal) {
      const at = refusal.index + refusal[0].length;
      const stop = inside[at] === '{' ? closing(inside, at) : inside.indexOf(';', at);
      const part = inside.slice(at, stop < 0 ? undefined : stop + 1);
      if (kind.leaves.test(part) || /^\s*else\b/.test(inside.slice(stop + 1)) || (handlersAsk && !rejects)) continue;
    } else if (handlersAsk && !rejects) continue;
    return void hit(m.index, refusal ? 'the error is noted, and the request goes on' : `nobody looks at ${error}`);
  }
  // A refusal without "return": the answer is sent, and the request is carried out all the same.
  if (kind.refusal) for (const m of bare.matchAll(kind.refusal)) {
    const start = Math.max(bare.lastIndexOf(';', m.index), bare.lastIndexOf('{', m.index), bare.lastIndexOf('\n', m.index)) + 1;
    if (/\breturn\b|=>|\bthrow\b/.test(bare.slice(start, m.index))) continue;
    let i = endOfStatement(bare, m.index);
    let isOut = false;
    for (;;) {
      const rest = /^\s*/.exec(bare.slice(i))[0].length;
      i += rest;
      if (bare[i] === '}' && !isOut) { isOut = true; i++; continue; }
      break;
    }
    const rest = bare.slice(i);
    if (/^(?:return|throw|else|break|\}|$)/.test(rest) || (!isOut && !/\bif\b[^{;]*$/.test(bare.slice(start - 1 < 0 ? 0 : Math.max(0, start - 200), m.index)))) continue;
    if (goesOn.some((at) => at >= i && !/\belse\b/.test(bare.slice(i, at)) && closesNothing(bare.slice(i, at)))) return void hit(m.index, 'there is no "return" after the refusal, so the request goes on');
  }
}

// before_action :authenticate_user, where the rescue only writes the error down
function checkRuby(fn, blocks, project, handlersAsk, hit) {
  const name = fn.name.replace(/\W+$/, '');
  if (!name || SOFT.test(name) || !GUARDS.test(name) || !PROVES.test(fn.bare) || !new RegExp(`\\bbefore_action\\b[^\\n]{0,300}:${name}\\b`).test(project.codeText)) return;
  const block = blocks.find((b) => !/\b(?:render|head|redirect_to|raise|request_http_\w+|return|unauthorized|forbidden|not_authorized|deny_access)\b/i.test(b.text));
  if (block && !handlersAsk && !/\b(?:unless|if)\b[^\n]{0,200}current_user|current_user\.(?:nil|blank|present)\?|authenticate_user!/.test(project.codeText)) hit(block.from, 'the error is noted, and the request goes on');
}

// Whether a piece of code stays on the same level: it does not leave the block it began in.
function closesNothing(code) {
  let depth = 0;
  for (const c of code) {
    if (c === '{') depth++;
    else if (c === '}' && --depth < 0) return false;
  }
  return depth === 0;
}

function endOfStatement(bare, from) {
  let depth = 0;
  for (let i = from; i < bare.length; i++) {
    const c = bare[i];
    if ('([{'.includes(c)) depth++;
    else if (')]}'.includes(c)) { if (--depth < 0) return i; } else if (!depth && c === ';') return i + 1;
    else if (!depth && c === '\n' && !/^\s*\./.test(bare.slice(i + 1, i + 40))) return i + 1;
  }
  return bare.length;
}

const GUARD_KINDS = [
  { // Express, Koa and others: (req, res, next) => …
    langs: /^(?:javascript|typescript)$/,
    is: (fn) => fn.params.length >= 2 && /^\s*_?next\b/.test(fn.params.at(-1)),
    goesOn: /(?<![\w$.])next\s*\(\s*\)/g,
    leaves: /\breturn\b|\bthrow\b|\bnext\s*\(\s*[^\s)]/,
    answers: /\bres\s*\.|\breply\s*\.|\bctx\s*\.\s*(?:status|throw|body|redirect)/,
    rejects: /40[13]|\bnext\s*\(\s*[^\s)]|\bthrow\b|redirect\s*\(/,
    callback: /\bverify\w*\s*\([^{}]{0,300}?\(\s*(\w+)\s*(?::\s*[\w.| ]+)?(?:,\s*(\w+)\s*(?::\s*[\w.| ]+)?)?\s*\)\s*=>\s*\{|\bverify\w*\s*\([^{}]{0,300}?function\s*\w*\s*\(\s*(\w+)\s*(?::[^,(){}]+)?,\s*(\w+)\s*(?::[^,(){}]+)?\)\s*\{/g,
    refusal: /\bres\s*\.\s*(?:status\s*\(\s*40[13]\s*\)|sendStatus\s*\(\s*40[13]\s*\))/g,
  },
  { // @login_required
    langs: /^python$/,
    is: (fn) => /\bdef\s+\w+\s*\([^)]*\*\w+/.test(fn.text) && fn.params.length === 1,
    goesOn: /\breturn\s+(?:await\s+)?\w+\s*\(\s*(?:\w+\s*,\s*)*\*args/g,
    leaves: /\breturn\b|\braise\b|\babort\s*\(/,
    answers: /\babort\s*\(/,
    rejects: /40[13]|\babort\s*\(|\braise\b|redirect\s*\(/,
  },
  { // A filter in front of every address
    langs: /^(?:java|kotlin)$/,
    is: (fn, project) => /^(?:doFilter\w*|filter)$/.test(fn.name) && !/springframework\.security|spring-boot-starter-security|spring-security/.test(`${project.codeText}${project.packageText}`),
    goesOn: /\b(?:chain|filterChain|\w*[cC]hain)\s*\.\s*(?:doFilter|filter)\s*\(/g,
    leaves: /\breturn\b|\bthrow\b/,
    answers: /sendError|setStatus|sendRedirect|\bthrow\b/,
    rejects: /sendError|setStatus|sendRedirect|40[13]|UNAUTHORIZED|FORBIDDEN/,
  },
  { // app.UseMiddleware<TokenCheck>()
    langs: /^csharp$/,
    is: (fn, project) => /^Invoke(?:Async)?$/.test(fn.name) && !/\[Authorize|RequireAuthorization|AuthorizationPolicy/.test(project.codeText),
    goesOn: /\b_?next\s*(?:\.\s*Invoke\s*)?\(/g,
    leaves: /\breturn\b|\bthrow\b/,
    answers: /StatusCode\s*=|Redirect\s*\(/,
    rejects: /StatusCode\s*=|40[13]|Unauthorized/,
  },
  { // func Auth(next http.Handler) http.Handler
    langs: /^go$/,
    is: (fn) => /http\.Handler(?:Func)?\b|gin\.(?:HandlerFunc|Context)|echo\.(?:MiddlewareFunc|HandlerFunc)|fiber\.Ctx/.test(fn.text),
    goesOn: /\bnext\s*(?:\.\s*ServeHTTP\s*)?\(|\bc\.Next\s*\(\s*\)/g,
    leaves: /\breturn\b|\bpanic\s*\(|\bAbort\w*\s*\(/,
    answers: /\bAbort\w*\s*\(/,
    rejects: /StatusUnauthorized|StatusForbidden|40[13]|Abort|Redirect/,
    refusal: /\bhttp\.(?:Error|Redirect)\s*\([^;\n]*(?:40[13]|StatusUnauthorized|StatusForbidden)/g,
  },
  { // public function handle($request, Closure $next)
    langs: /^php$/,
    is: (fn) => fn.name === 'handle' && /\$next\b/.test(fn.text),
    goesOn: /\breturn\s+\$next\s*\(/g,
    leaves: /\breturn\b|\bthrow\b|\babort\s*\(/,
    answers: /\babort\s*\(/,
    rejects: /40[13]|abort\s*\(|redirect/,
  },
];

// The parts of a function that run when something went wrong: { from, to, text }
function failures(fn) {
  const { bare, lang } = fn;
  const out = [];
  // The text of a function can end before its last brackets.
  const add = (from, to) => { const end = to < 0 ? bare.length : to; if (end > from) out.push({ from, to: end, text: bare.slice(from, end) }); };
  if (lang === 'python') {
    for (const m of bare.matchAll(/^([ \t]*)except\b[^\n]*:[ \t]*/gm)) add(m.index + m[0].length, endOfIndent(bare, m.index + m[0].length, m[1].length));
  } else if (lang === 'ruby') {
    for (const m of bare.matchAll(/^([ \t]*)rescue\b[^\n]*/gm)) {
      const from = m.index + m[0].length;
      const end = /^[ \t]*(?:end|ensure|else|rescue)\b/m.exec(bare.slice(from));
      add(from, end ? from + end.index : bare.length);
    }
  } else {
    if (lang === 'go') for (const m of bare.matchAll(/\bif\s+(?:[^{;\n]{0,300};\s*)?(?:err\w*\s*!=\s*nil|!\s*(?:ok|valid|token\.Valid))[^{\n]{0,300}\{/g)) add(m.index + m[0].length, closing(bare, m.index + m[0].length - 1));
    for (const m of bare.matchAll(/\bcatch\b\s*(?:\((?:[^()]|\([^()]*\))*\)\s*)?(?:when\s*\((?:[^()]|\([^()]*\))*\)\s*)?\{|\.catch\s*\(\s*(?:async\s*)?(?:\([^()]*\)|\w+)\s*=>\s*\{/g)) add(m.index + m[0].length, closing(bare, m.index + m[0].length - 1));
  }
  return out;
}

function endOfIndent(text, from, indent) {
  let i = text.indexOf('\n', from);
  if (i < 0) return text.length;
  for (;;) {
    const next = text.indexOf('\n', i + 1);
    const line = text.slice(i + 1, next < 0 ? text.length : next);
    if (line.trim() && /^[ \t]*/.exec(line)[0].length <= indent) return i;
    if (next < 0) return text.length;
    i = next;
  }
}

// Where a block answers "yes", or -1. A block that can also say no is not counted.
function saysYes(block, lang) {
  if (lang === 'ruby') return /^[ \t]*true[ \t]*$/m.test(block) && !/\bfalse\b|\braise\b/.test(block) ? block.search(/\btrue\b/) : -1;
  if (/\breturn\s+(?:false|False|null|None|nil)\b|\bthrow\b|\braise\b|\bif\b/.test(block)) return -1;
  if (lang === 'kotlin' && /(?:^|[\n;{])\s*true\s*\}?\s*$/.test(block)) return block.search(/\btrue\b/);
  return block.search(/\breturn\s+(?:true|True)\b/);
}
