// A new password for anybody: the page for a forgotten password changes it, and nothing proves whose account it is.
import { closing, splitArguments } from '../text/reading.js';
import { spacedPath } from '../project/logins.js';
import { sentIn, settingsIn } from './sent.js';
import { asksAdmin, isLoggedIn } from './words.js';

const RESETS = /forg[eo]t|reset|recover|new_?pass|change_?pass|update_?pass/i;
const NEW_PASSWORD = 'password|pass_?word_?hash|hashed_?password|passwd|pwd|pass|encrypted_?password|password_?digest';
// Who the account belongs to, in the words of a form
const PERSON = String.raw`(?:user_?|student_?|staff_?|admin_?|customer_?|login_?|your_?|reset_?)?(?:e_?mail(?:_?(?:address|id))?|user_?name|phone(?:_?(?:number|no))?|mobile(?:_?(?:number|no))?|user_?id|identifier|matric\w{0,12}|reg_?no|roll_?no|index_?(?:no|number))|_?id|login`;
const PERSON_WORD = new RegExp(String.raw`(?<![\w-])(${PERSON})(?![\w-])`, 'gi');
// Something that only the owner of the account can know. A date of birth or a security question is weak, but it is asked for.
const PROOF = /token|\botps?\b|otp_|_otp|(?:^|[^\w.])\$?code\b|\bcode['"]|_code|Code\b|\bpin\b|verif(?!y_?passw)|jwt|signature|\bsigned\b|\bsecret|nonce|expir|answer|question|date_?of_?birth|\bdob\b|\bmother|captcha_ok|can_?reset|reset_?(?:ok|allowed|email|user|id|key|hash)|unique_?(?:str\w*|key|id)|\bkey\b|hash_equals|magic|check_password_reset/i;
const NO_PROOF = /status_?code|error_?code|country_?code|zip_?code|post(?:al)?_?code|\.code\b|\bkeyCode\b|reset_?password|csrf_?\w*token\w*|\w*token\w*csrf|_token\b|csrf\w*/gi;
const KNOWS_OLD = /compare\w*\(|check_?password|password_verify|verify_?password|Hash::check|\.matches\(|CheckPassword|CompareHashAndPassword|(?:current|old|existing|previous)_?-?(?:password|pass\b|pwd|passwd)|(?:password|pass|pwd)_?(?:old|current)|authenticate\w*\(/i;

const HASHES = /(?:hash|crypt|md5|sha\d|make|encode|digest|generate\w*password)\w*\s*\(/i;

// Whether this value is the password that was typed, as it is or as a hash of it
function isTypedPassword(code, sent, depth = 0) {
  const value = code.trim();
  if (!value || depth > 4) return false;
  if (sent.isSent(value)) return true;
  const call = HASHES.exec(value);
  if (call) {
    const open = call.index + call[0].length - 1;
    const end = closing(value, open);
    return splitArguments(value.slice(open + 1, end < 0 ? undefined : end)).some((a) => isTypedPassword(a, sent, depth + 1));
  }
  const name = /^[$@]?(\w+)$/.exec(value)?.[1];
  return Boolean(name) && sent.valuesOf(name).some((v) => v !== value && isTypedPassword(v, sent, depth + 1));
}

export function checkReset(fn, { report }) {
  if (fn.isGuarded || fn.forAdmins || !(fn.routes.length || fn.isPage)) return;
  const says = `${fn.name} ${fn.routes.map((r) => spacedPath(r.path)).join(' ')} ${fn.isPage ? fn.file.path : ''}`.replace(/-/g, '_').replace(/([a-z\d])([A-Z])/g, '$1_$2');
  if (!RESETS.test(says) || asksAdmin(fn.text) || isLoggedIn(fn.text.replace(/\bsession\[?\W{0,3}(?:flash|message|error|success)\w*/gi, ' '))) return;
  if (PROOF.test(fn.text.replace(NO_PROOF, ' ')) || KNOWS_OLD.test(fn.text)) return;
  const sent = sentIn(fn);
  const set = settingsIn(fn, NEW_PASSWORD).find((s) => isTypedPassword(s.value, sent));
  if (!set) return;
  // Whose password it is comes with the request as well: the email address, or the number of the account.
  const who = [...fn.text.matchAll(PERSON_WORD)].find((m) => sent.isSent(m[1]) || /(?:body|query|params|form|args|values|json|data|POST|GET|REQUEST|input|Form|Param\w*|FormValue)\W{0,14}$/.test(fn.text.slice(Math.max(0, m.index - 30), m.index)));
  if (!who) return;
  const route = fn.routes[0];
  report({ rule: 'reset-no-check', file: fn.file.path, line: fn.lineAt(set.index), certainty: 'likely', note: `${route && !route.isPage ? `${route.method} ${route.path} ` : 'This page '}only asks for "${who[1]}" and a new password` });
}
