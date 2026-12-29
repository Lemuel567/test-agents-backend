// Who decides which role a new account gets: the app, or the person who signs up.
import { brief } from '../text/reading.js';
import { conditionsAt, ifsIn, leaves, partsOf } from './conditions.js';
import { choiceIn, sentIn, settingsIn } from './sent.js';
import { asksAdmin } from './words.js';

const ROLE = 'role|roles|role_?id|user_?role|is_?admin|admin|is_?staff|is_?super_?user|is_?super_?admin|user_?type|account_?type|permissions?|privileges?|access_?level|authorities|user_?level';
const MAKES_ACCOUNT = /sign_?up|register|registration|create_?(?:user|account|member|customer|student)|add_?user|new_?user|\busers?\b|account|profile|member/i;
const SIGN_UP = /sign_?up|register|registration/i;
const KNOWS_ADMIN = /['"`]?\b(?:ROLE_)?(?:super_?)?admin(?:istrator)?\b['"`]?|is_?admin|isAdmin|is_superuser|is_staff/i;
const NOT_A_PERSON = /\b(?:message|chat|job|project|team|organi[sz]ation|channel|room|group|workspace|invit|movie|film|cast|actor|casting|position|vacanc|assistant|prompt|completion|conversation|llm|openai|aria|button|element)/i;
const IS_ROLE = new RegExp(`^(?:\\w*_)?(?:${ROLE}|type|level)$`, 'i');

export function checkRoles(fn, { project, report }) {
  if (!/role|admin|staff|super_?user|user_?type|account_?type|permission|privilege|access_?level|authorit|user_?level/i.test(fn.text) || !KNOWS_ADMIN.test(project.codeText)) return;
  if (fn.forAdmins || !fn.routes.length || !MAKES_ACCOUNT.test(fn.says) || NOT_A_PERSON.test(fn.says) || asksAdmin(fn.text)) return;
  const sent = sentIn(fn);
  const certainty = fn.isOpen || SIGN_UP.test(fn.says) ? 'likely' : 'potential';
  const hit = (index, note) => report({ rule: 'role-from-browser', file: fn.file.path, line: fn.lineAt(index), certainty, note });
  for (const s of settingsIn(fn, ROLE)) {
    if (/^[[{]/.test(s.value) && !choiceIn(s.value)) continue;
    const wanted = sent.isSent(s.value) ? s : adminFor(fn, s, sent);
    if (!wanted || refusesAdmin(fn, sent) || isLimited(fn, s, project)) continue;
    return void hit(wanted.index, `${s.name} = ${brief(wanted.value, 60)}`);
  }
  if (fn.lang === 'ruby') {
    const m = /\.permit\(([^()]*(?:\([^()]*\)[^()]*)*)\)/.exec(fn.text);
    const role = m && new RegExp(`:(${ROLE})\\b`, 'i').exec(m[1]);
    if (role) hit(m.index, `permit(…, :${role[1]})`);
  }
}

const ADMIN_WORD = /admin|super|owner|manager|staff|root|moderator/i;
// A text or a constant that makes an administrator: 'admin', "ROLE_ADMIN", Role.ADMIN
const ADMIN_TEXT = /^(?:["'`](?:role_)?(?:super_?)?(?:admin|administrator|root|super_?user)["'`]|(?:\w+(?:\.|::))+(?:ROLE_)?(?:SUPER_?)?ADMIN(?:ISTRATOR)?)$/i;
const YES = /^(?:true|1|["'](?:1|true|yes)["'])$/i;
const isSwitch = (name) => /^is_?/i.test(name);

/**
 * role: wanted === 'admin' ? 'admin' : 'student' makes an administrator of everybody who asks for it, although nothing that was sent is stored.
 * Gives the place back, or null when something else has to be true as well.
 */
function adminFor(fn, setting, sent, value = setting.value, index = setting.index, depth = 0) {
  if (depth > 3) return null;
  const isAdmin = ADMIN_TEXT.test(value.trim()) || (isSwitch(setting.name) && YES.test(value.trim()));
  // Under the conditions of the place itself: if (role === 'admin') wanted = 'admin'
  if (isAdmin) {
    const around = conditionsAt(fn, index).filter((c) => !c.isElse && !isLookAtForm(c.condition));
    return around.length && around.every((c) => onlyAsksForRole(c.condition, fn, sent)) ? { index, value: `${value.trim()} if ${around[0].condition}` } : null;
  }
  const choice = choiceIn(value);
  if (choice) {
    const picked = [choice.yes, choice.no].map((v) => v.trim());
    const at = picked.findIndex((v) => ADMIN_TEXT.test(v) || (isSwitch(setting.name) && YES.test(v)));
    if (at >= 0) return onlyAsksForRole(choice.condition, fn, sent) && conditionsAt(fn, index).every((c) => c.isElse || isLookAtForm(c.condition) || onlyAsksForRole(c.condition, fn, sent)) ? { index, value } : null;
    // ['student', 'admin'].includes(role) ? role : 'student'
    return null;
  }
  const name = /^\$?(\w+)$/.exec(value.trim())?.[1];
  if (!name) return null;
  for (const place of sent.placesOf(name)) {
    const found = place.value === value ? null : adminFor(fn, setting, sent, place.value, place.index, depth + 1);
    if (found) return found;
  }
  return null;
}

// if ($_SERVER['REQUEST_METHOD'] === 'POST'), if request.method == "POST", if (isset($_POST['submit']))
const isLookAtForm = (condition) => /REQUEST_METHOD|\bmethod\b|\bisset\s*\(|\bvalid|\bis_valid|!\s*empty|\bsubmit\b/i.test(condition);

const isAboutRole = (code) => IS_ROLE.test(/([A-Za-z_]\w*)["'\])]*$/.exec(code.replace(/\.(?:toLowerCase|toUpperCase|trim|strip|lower|upper|toString)\(\)$/i, '').trim())?.[1] ?? '');

/** Whether a condition asks for nothing but the role that somebody wants: role === 'admin', isAdmin, ROLES.includes(role) */
function onlyAsksForRole(condition, fn, sent, depth = 0) {
  if (depth > 3) return false;
  const { by, parts } = partsOf(condition);
  if (by === 'or') return parts.some((p) => onlyAsksForRole(p, fn, sent, depth + 1));
  return parts.every((part) => {
    const isWanted = (code) => { const c = code.trim(); return isAboutRole(c) && sent.isSent(c); };
    const pair = /^(.+?)\s*(?:===?|!==?|\bis\b)\s*(.+)$/s.exec(part);
    if (pair) return (isWanted(pair[1]) && /^(?:["'`]|true|True|1$|\w+(?:\.|::)\w+$)/.test(pair[2].trim())) || (isWanted(pair[2]) && /^["'`]/.test(pair[1].trim()));
    const list = listAsked(part);
    if (list) return isWanted(list.of);
    if (isWanted(part)) return true;
    const name = /^\$?(\w+)$/.exec(part)?.[1];
    return Boolean(name) && sent.placesOf(name).some((p) => p.value !== part && onlyAsksForRole(p.value, fn, sent, depth + 1));
  });
}

// ['student', 'admin'].includes(role), in_array($role, ['student', 'admin']), role in ("student", "admin"): { list, of }
function listAsked(code) {
  const script = /(\[[^[\]]*\]|[\w.]+)\s*\.\s*(?:includes|indexOf|contains|has|include\?|Contains)\s*\(([^()]*(?:\([^()]*\))?[^()]*)\)/.exec(code);
  if (script) return { list: script[1], of: script[2] };
  const php = /\bin_array\s*\(\s*([^,]+),\s*(\[[^[\]]*\]|array\([^()]*\)|\$?\w+)/i.exec(code);
  if (php) return { list: php[2], of: php[1] };
  const python = /([\w.[\]"'()]+)\s+(?:not\s+)?in\s+(\([^()]*\)|\[[^[\]]*\]|\{[^{}]*\}|[\w.]+)/.exec(code);
  return python && { list: python[2], of: python[1] };
}

// What stands in a list, also in one that has a name: const ROLES = ['student', 'admin']
function wordsIn(list, fn) {
  if (/["'`]/.test(list)) return list;
  const name = list.split('.').at(-1).replace('$', '');
  return new RegExp(`\\b${name}\\s*(?::[^=\\n]{0,60})?=\\s*(?:Object\\.freeze\\(\\s*|new\\s+Set\\(\\s*|frozenset\\(\\s*|array)?([[({][^\\])}]{1,300}[\\])}])`).exec(fn.file.text)?.[1] ?? null;
}

/** Whether the function sends somebody away who asks to be an administrator. */
function refusesAdmin(fn, sent) {
  const isWanted = (code) => isAboutRole(code) && sent.isSent(code.trim());
  return ifsIn(fn).some((i) => {
    if (i.isElse) return false;
    const { parts } = partsOf(i.condition);
    const about = parts.filter((p) => /[A-Za-z_]\w*/g.test(p) && (p.match(/[$\w.]+(?:\[["']\w+["']\])?/g) ?? []).some(isWanted));
    if (!about.length) return false;
    const body = fn.bare.slice(i.from, i.to);
    // if (role === 'admin') role = 'student'
    if (/=\s*["'`]/.test(body) && !leaves(fn, i)) return about.some((p) => /admin/i.test(p)) && !ADMIN_WORD.test(fn.text.slice(i.from, i.to)) && !/\b(?:create|insert|save)\w*\s*\(/i.test(body);
    if (!leaves(fn, i) || /\b(?:create|insert|save|add)\w*\s*\(|\bnew\s+[A-Z]\w*\s*\(/i.test(body)) return false;
    const others = []; // role !== 'student' && role !== 'admin' lets both of them in.
    for (const p of about) {
      const list = listAsked(p);
      if (list) {
        const words = wordsIn(list.list, fn);
        if (!words || !/admin|root|super/i.test(words)) return true;
        continue;
      }
      if (/^(?:!|not\s)|\bempty\s*\(|\.trim\(\)\s*===?\s*["']["']|(?:===?|\bis)\s*(?:null|undefined|None|["']["'])$|\.length\b/.test(p)) continue; // Nothing was sent.
      const not = /(?:!==?)\s*(["'`][^"'`]*["'`])$/.exec(p)?.[1];
      if (not) others.push(not);
      else return true;
    }
    return others.length > 0 && !others.some((o) => /admin|root|super/i.test(o));
  });
}

// The names that a value has: role and wanted, for user.role = wanted
const namesOf = ({ name, value }) => `(?:${/([A-Za-z_]\w*)\W*$/.exec(value.split(/\|\||\?\?|\bor\b/)[0])?.[1] ?? name}|${name})`;

// The function looks the value up in a list: if (!['packed', 'shipped'].includes(req.body.status)) …
export const isInList = (fn, setting) => new RegExp(`(?:includes|indexOf|in_array|contains|has|include\\?|Contains)\\s*\\(\\s*[$@]?(?:[\\w$]+(?:\\.|->))*${namesOf(setting)}\\b|\\b${namesOf(setting)}\\b\\s+(?:not\\s+)?in\\b|\\b(?:allowed|valid|ALLOWED|VALID)_?(?:roles|status|statuses|states|values|transitions)|ALLOWED|assignable`, 'i').test(fn.text);

// Only some roles are let through: a list without the administrator, here or somewhere else in the app.
function isLimited(fn, setting, project) {
  if (isInList(fn, setting)) {
    const lists = fn.text.split(/[;\n]/).map(listAsked).filter((l) => l && isAboutRole(l.of));
    if (!lists.length || lists.some((l) => !/admin|root|super/i.test(wordsIn(l.list, fn) ?? ''))) return true;
  }
  // role: z.enum(['buyer', 'seller']), 'role' => 'in:buyer,seller'
  for (const m of project.codeText.matchAll(new RegExp(`\\b${setting.name}["'\`]?\\s*(?::|=>|=|\\))\\s*(\\{[^{}]{0,300}\\benum\\s*:[^{}]{0,300}\\}|[^;\\n]{0,160}?(?:enum|valid|isIn|oneOf|in:|Rule::in|choices|Literal\\[|Enum\\()[^;\\n]{0,200})`, 'gi'))) if (/["'\`,:]\w/.test(m[1]) && !ADMIN_WORD.test(m[1])) return true;
  return false;
}
