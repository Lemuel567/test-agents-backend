// Who someone is and what they may do: roles, owners and new passwords that come from the browser.
import { FREE_AMOUNT } from '../names.js';
import { checkWhose } from './visitors.js';
import { spacedPath } from '../project/logins.js';
import { brief } from '../text/reading.js';
import { comparisons } from './codes.js';
import { functionsIn } from './functions.js';
import { isSearch, sentIn, settingsIn } from './sent.js';
import { asksAdmin, isLoggedIn } from './words.js';

// --- Roles ---
const ROLE = 'role|roles|role_?id|user_?role|is_?admin|admin|is_?staff|is_?super_?user|is_?super_?admin|user_?type|account_?type|permissions?|privileges?|access_?level|authorities|user_?level';
const MAKES_ACCOUNT = /sign_?up|register|registration|create_?(?:user|account|member|customer|student)|add_?user|new_?user|\busers?\b|account|profile|member/i;
const KNOWS_ADMIN = /['"`]?\b(?:ROLE_)?(?:super_?)?admin(?:istrator)?\b['"`]?|is_?admin|isAdmin|is_superuser|is_staff/i;
const NOT_A_PERSON = /\b(?:message|chat|job|project|team|organi[sz]ation|channel|room|group|workspace|invit|movie|film|cast|actor|casting|position|vacanc|assistant|prompt|completion|conversation|llm|openai|aria|button|element)/i;

export function checkRoles(fn, { project, report }) {
  if (!/role|admin|staff|super_?user|user_?type|account_?type|permission|privilege|access_?level|authorit|user_?level/i.test(fn.text) || !KNOWS_ADMIN.test(project.codeText)) return;
  if (fn.forAdmins || !fn.routes.length || !MAKES_ACCOUNT.test(fn.says) || NOT_A_PERSON.test(fn.says) || asksAdmin(fn.text)) return;
  const sent = sentIn(fn);
  for (const s of settingsIn(fn, ROLE)) {
    if (!sent.isSent(s.value) || /^(?:\[|\{)/.test(s.value) || isLimited(fn, s, project)) continue;
    const isOpen = fn.isOpen || /sign_?up|register|registration/i.test(fn.says);
    return void report({ rule: 'role-from-browser', file: fn.file.path, line: fn.lineAt(s.index), certainty: isOpen ? 'likely' : 'potential', note: `${s.name} = ${brief(s.value)}` });
  }
  if (fn.lang === 'ruby') {
    const m = /\.permit\(([^()]*(?:\([^()]*\)[^()]*)*)\)/.exec(fn.text);
    const role = m && new RegExp(`:(${ROLE})\\b`, 'i').exec(m[1]);
    if (role) report({ rule: 'role-from-browser', file: fn.file.path, line: fn.lineAt(m.index), certainty: fn.isOpen ? 'likely' : 'potential', note: `permit(…, :${role[1]})` });
  }
}

const ADMIN_WORD = /admin|super|owner|manager|staff|root|moderator/i;

// The names that a value has: role and wanted, for user.role = wanted
const namesOf = ({ name, value }) => `(?:${/([A-Za-z_]\w*)\W*$/.exec(value.split(/\|\||\?\?|\bor\b/)[0])?.[1] ?? name}|${name})`;

// The function looks the value up in a list: if (!['packed', 'shipped'].includes(req.body.status)) …
export const isInList = (fn, setting) => new RegExp(`(?:includes|indexOf|in_array|contains|has|include\\?|Contains)\\s*\\(\\s*[$@]?(?:[\\w$]+(?:\\.|->))*${namesOf(setting)}\\b|\\b${namesOf(setting)}\\b\\s+(?:not\\s+)?in\\b|\\b(?:allowed|valid|ALLOWED|VALID)_?(?:roles|status|statuses|states|values|transitions)|ALLOWED|assignable`, 'i').test(fn.text);

// Only some roles are let through: a list without the administrator, or a comparison that refuses.
function isLimited(fn, setting, project) {
  const { name } = setting;
  const n = namesOf(setting);
  if (isInList(fn, setting)) return true;
  for (const c of comparisons(fn)) {
    if (!new RegExp(`\\b${n}$`, 'i').test(`${c.left}`.slice(-300).replace(/["'\])]+$/, '')) && !new RegExp(`\\b${n}$`, 'i').test(`${c.right}`.slice(-300).replace(/["'\])]+$/, ''))) continue;
    if (/\breturn\b|\bthrow\b|\braise\b|\babort|40[03]|=\s*["'](?:user|customer|member|buyer|student)["']/i.test(fn.text.slice(c.index, c.index + 220))) return true;
  }
  for (const m of fn.text.matchAll(new RegExp(`\\b${n}["'\\])]*\\s*(?:===?|!==?)\\s*(["'\`][^"'\`]*["'\`])`, 'gi'))) if (/\breturn\b|\bthrow\b|\braise\b|\babort|40[03]/i.test(fn.text.slice(m.index, m.index + 220))) return true;
  // A list somewhere in the app: role: z.enum(['buyer', 'seller']), 'role' => 'in:buyer,seller'
  for (const m of project.codeText.matchAll(new RegExp(`\\b${name}["'\`]?\\s*(?::|=>|=|\\))\\s*(\\{[^{}]{0,300}\\benum\\s*:[^{}]{0,300}\\}|[^;\\n]{0,160}?(?:enum|valid|isIn|oneOf|in:|Rule::in|choices|Literal\\[|Enum\\()[^;\\n]{0,200})`, 'gi'))) if (/["'\`,:]\w/.test(m[1]) && !ADMIN_WORD.test(m[1])) return true;
  return false;
}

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
