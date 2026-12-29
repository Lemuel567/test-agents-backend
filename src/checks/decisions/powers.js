// Who someone is: owners and new passwords that come from the browser.
import { FREE_AMOUNT } from '../names.js';
import { checkWhose } from './visitors.js';
import { spacedPath } from '../project/logins.js';
import { brief } from '../text/reading.js';
import { functionsIn } from './functions.js';
import { isSearch, sentIn, settingsIn } from './sent.js';
import { asksAdmin, isLoggedIn } from './words.js';

// --- Acting as someone else ---
const OWNER = 'user|user_?id|owner|owner_?id|author|author_?id|created_?by|customer|customer_?id|sender|sender_?id|sent_?by|account_?id|posted_?by|uid|buyer|buyer_?id|student_?id|patient_?id';
// Here someone may name another person: adding a member, giving a task away, sending money.
const FOR_OTHERS = /member|invit|assign|share|team|follow|friend|transfer|\bto_|recipient|block|report|mention|participant|grant|permission|role|admin|webhook|hook|import|sync|seed|internal|cron|register|sign_?up|log_?in|auth|token|device/i;
const FROM_HEADER = /\bheaders?\b|getHeader|\.header\(|GetHeader|Header\.Get|request\.META|\$_SERVER\[\s*["']HTTP_/i;
const GATEWAY = /x-?forwarded-?(?:user|email|groups|preferred)|oauth2[-_]?proxy|x-auth-request|x-goog-authenticated|cf-access|x-ms-client-principal|x-amzn-oidc|api[-_ ]?gateway|cloud\.gateway|traefik|envoy|istio|\bkong\b|krakend|auth_request|ocelot/i;

// Another server may stand in front, check the login and add this header itself.
const hasGateway = (project) => project.ask('gateway', (text) => GATEWAY.test(text) || project.files.some((f) => /^(?:yaml|config|docker)$/.test(f.lang) && GATEWAY.test(f.text)));
const behindGateway = (code, project) => FROM_HEADER.test(code) && hasGateway(project);

// userId = GetUserId(User, userId): the function gets what was sent together with the person who is logged in, so it can compare them.
const PERSON_GIVEN = String.raw`(?:User|HttpContext(?:\.User)?|[pP]rincipal|authentication|currentUser|(?:req|request|ctx|context|session)\.user|Auth::user\(\)|auth\(\)->user\(\))`;
function goesWithPerson(text, value) {
  const name = /^\$?\w+(?=$|\s*\?\?|!|\.Value\b)/.exec(value.trim())?.[0].replace('$', '\\$');
  if (!name) return false;
  const own = `(?<![\\w.$])${name}(?!\\w)`;
  return new RegExp(`\\w\\((?:[^();]{0,120},)?\\s*(?:${PERSON_GIVEN}\\s*,(?:[^();]{0,120},)?\\s*${own}|${own}\\s*,(?:[^();]{0,120},)?\\s*${PERSON_GIVEN})\\s*[,)]`).test(text);
}

export function checkIdentity(fn, { project, report }) {
  if (!fn.routes.length || fn.forAdmins) return;
  const sent = sentIn(fn);
  const isAsked = isLoggedIn(fn.text) || asksAdmin(fn.text);
  // if (req.headers['x-role'] === 'admin'), $_COOKIE['role'] == 'admin', if (!req.body.isAdmin)
  for (const m of fn.text.matchAll(/(?:\b(?:req|request|ctx\.request|c\.req|ctx)\.(?:headers|cookies|body|query|get|header|cookies\.get|COOKIES|META|args|form|json|GET|POST|values)(?:\.get)?\s*(?:\.|\[\s*["']|\(\s*["'])|\$_(?:COOKIE|POST|GET|REQUEST)\[\s*["']|\bcookies\[\s*[:"']|\bparams\[\s*:|\.(?:getHeader|GetHeader|Header\.Get)\(\s*")([\w-]*(?:role|is_?admin|admin|is_?staff|user_?type)[\w-]*)["']?\s*[\])]?/gi)) {
    if (/passw|secret|key|token|code|csrf/i.test(m[1])) continue;
    const before = fn.text.slice(Math.max(0, m.index - 40), m.index);
    const after = fn.text.slice(m.index + m[0].length, m.index + m[0].length + 24);
    const isDecided = /\b(?:if|unless|elsif|elif)\s*\(?\s*(?:not\s+|!)?\s*$|&&\s*!?\s*$|\|\|\s*!?\s*$|\band\s+$|\bor\s+$/.test(before) || /^\s*(?:===?|!==?)\s*["'`]?(?:\w*admin|true|1|super|staff)/i.test(after);
    if (!isDecided || isAsked || isSearch(fn.bare, m.index)) continue;
    return void report({ rule: 'identity-from-browser', file: fn.file.path, line: fn.lineAt(m.index), certainty: behindGateway(m[0], project) ? 'potential' : 'likely', note: `${brief(m[0].includes('(') ? m[0] : m[0].replace(/\)$/, ''), 60)} decides what someone may do` });
  }
  if (isAsked && !/\.create|insert|new\s+\w|save|objects\.create/i.test(fn.text)) return;
  // const userId = req.headers['x-user-id'], $_COOKIE['user_id']
  if (!isAsked) for (const m of fn.text.matchAll(/(?:\b(?:req|request|ctx\.request|c\.req|ctx)\.(?:headers|cookies|get|header|cookies\.get|COOKIES|META)(?:\.get)?\s*(?:\.|\[\s*["']|\(\s*["'])|\$_COOKIE\[\s*["']|\$_SERVER\[\s*["']HTTP_|\bcookies\[\s*[:"']|\.(?:getHeader|GetHeader|Header\.Get)\(\s*")((?:x-)?[\w-]*)["']?\s*[\])]?/gi)) {
    if (!/^(?:x-|http_x_)?(?:current-|auth-)?(?:user|account|member|customer|employee)s?(?:[-_]?(?:id|name|email|role))?$|^uid$|^(?:x-)?role$/i.test(m[1]) || /agent/i.test(m[1])) continue;
    return void report({ rule: 'identity-from-browser', file: fn.file.path, line: fn.lineAt(m.index), certainty: behindGateway(m[0], project) ? 'potential' : 'likely', note: `${brief(m[0], 60)} says who is asking` });
  }
  if (!fn.isGuarded || FOR_OTHERS.test(fn.says) || FREE_AMOUNT.test(fn.says) || asksAdmin(fn.text)) return;
  for (const s of settingsIn(fn, OWNER)) {
    const from = sent.look(s.value);
    if (!from || from.inAddress || s.kind === 'member' && /\b(?:req|request|session|res)\W*$/.test(fn.text.slice(Math.max(0, s.index - 12), s.index))) continue;
    if (goesWithPerson(fn.text, s.value)) continue;
    if (!/create|insert|save|new\s|build|add|make/i.test(fn.text) || !fn.routes.some((r) => /^(?:POST|ALL)$/.test(r.method))) continue;
    if (/^(?:user|owner|author|customer|sender|buyer)$/i.test(s.name) && !/id\b|user|owner|author|customer|sender|buyer/i.test(s.value)) continue;
    if (/^[^,;{}]{0,120},\s*["']?(?:password|passwd|pwd|pass)\b/.test(fn.text.slice(s.index, s.index + 200))) continue; // createConnection({ user: …, password: … })
    return void report({ rule: 'identity-from-browser', file: fn.file.path, line: fn.lineAt(s.index), certainty: isLoggedIn(fn.text) ? 'potential' : 'likely', note: `${s.name} = ${brief(s.value)}, although people are logged in here` });
  }
  checkWhose(fn, { report });
}

// --- New passwords ---
const NEW_PASSWORD = 'password|pass_?word_?hash|hashed_?password|passwd|pwd|encrypted_?password|password_?digest';
const CHANGES = /(?:change|update|edit|set|new|modify)_?(?:my_?|user_?|own_?)?(?:password|passwd|pwd)|(?:password|passwd|pwd)s?_?(?:change|update|edit)?(?:\b|_)/i;
const OTHER_WAY = /forg[eo]t|reset|recover|invit|activat|first|initial|sign_?up|regist|token|verify|otp|admin|create|set_?up|install|seed|log_?in/i;
// AddPasswordAsync only works for people who have no password yet.
const KNOWS_OLD = /\bsudo|require_sudo|re_?auth|confirm_?password|password[._]confirm|recent_?login|RequirePassword|AddPasswordAsync|compare\w*\(|check_?password|password_verify|verify_?password|Hash::check|\.matches\(|CheckPassword|CompareHashAndPassword|ChangePasswordAsync|authenticate\w*\(|(?:current|old|existing|previous|present)_?-?(?:password|pass\b|pwd|passwd)|(?:password|pass|pwd)_?(?:old|current)|isMatch|is_?valid_?password|valid_?password|VerifyHashedPassword|verify\(|PasswordChangeForm|update_with_password|updatePassword\(|reauth|validPassword|checkpw/i;

// Somewhere else, only a comparison of passwords counts. A function that checks a login token does not ask for the old password.
const COMPARES = /\bcompare(?:Sync)?\s*\(|argon2\w*\.verify\(|\b(?:verify|authenticate)\w*\([^()]*passw|(?:compare|verify|check|match)_?(?:the_?|old_?|current_?)?passw|password_verify|Hash::check|CompareHashAndPassword|VerifyHashedPassword|checkpw|\bis_?(?:right|correct|same|current|matching|old)_?passw|\bre_?auth|recent_?login|fresh_?login|fresh\s*=\s*True|\bsudo|password[._]confirm|RequirePassword/i;

// Whether the old password is asked for around the function itself.
function asksElsewhere(fn, project) {
  // The steps in front of it: router.put('/password', requireLogin, checkOldPassword, change)
  const steps = fn.routes.map((r) => `${r.guards.join(' ')} ${project.byPath.get(r.file)?.lines.slice(r.line - 1, r.line + 5).join('\n').split(/=>|\bfunction\b|;|\)\s*\{/)[0] ?? ''}`).join('\n');
  // The functions of the app that it uses: const user = await askAgain(req)
  const names = new Set([...Array.from(fn.text.matchAll(/\b(\w{3,60})\s*\(/g), (m) => m[1]), ...(steps.match(/\b\w{3,60}\b/g) ?? [])]);
  return COMPARES.test(`${steps}\n${fn.text}`) || functionsIn(project).some((f) => f !== fn && names.has(f.name) && COMPARES.test(f.text));
}

export function checkPasswordChange(fn, { project, report }) {
  if (!fn.isGuarded || fn.forAdmins || !fn.routes.some((r) => /^(?:POST|PUT|PATCH|ALL)$/.test(r.method))) return;
  const says = `${fn.name} ${fn.routes.map((r) => spacedPath(r.path)).join(' ')}`.replace(/-/g, '_').replace(/([a-z\d])([A-Z])/g, '$1_$2');
  if (!CHANGES.test(says) || OTHER_WAY.test(says) || KNOWS_OLD.test(fn.text) || asksAdmin(fn.text)) return;
  const at = settingsIn(fn, NEW_PASSWORD)[0]?.index ?? fn.text.search(/set_?password\s*\(|setPassword\s*\(|update\s*\(|save\s*\(/i);
  if (at < 0 || asksElsewhere(fn, project)) return;
  report({ rule: 'password-change-no-check', file: fn.file.path, line: fn.lineAt(at), certainty: 'likely', note: fn.routes[0].isPage ? null : `${fn.routes[0].method} ${fn.routes[0].path}` });
}
