// Accounts that program code makes: User.create({ username: 'admin', password: 'admin123' })
import { callsIn, closing, splitArguments } from '../text/reading.js';
import { isGuessed, isKnownNumber, passwordOf, POWER, rankOf, textOf } from './easy.js';

const FINDS = 200; // places in one file that are looked at
const IS = String.raw`(?::(?!:)|=>|=(?![=>~]))`;
const TEXT = String.raw`(?:[bBuU@$]|\[\]byte\()?(?:"(?:\\.|[^"\\\n]){1,80}"|'(?:\\.|[^'\\\n]){1,80}')`;
const WHOSE = '(?:user|admin|login|account|default|initial|first|seed|demo|test|super(?:user|admin)?|root|plain|encrypted|hashed)';
const NAMES = String.raw`\w{0,20}?(?:user_?name|login|e_?mail(?:_?address)?|nick_?name|name|phone)`;
// password: 'admin', "password" => Hash::make('admin'), $password = 'admin', password=hash("admin")
const FIELD = new RegExp(String.raw`(?<![\w.>-])["'\x60$:]?((?:${WHOSE}_?)?(?:pass(?:word|wd|code)?|pwd|kata_?sandi)(?:_?(?:hash|digest))?)["'\x60]?\s*${IS}[ \t]*(?=[\w"'\x60[@$])`, 'gi');
// admin.set_password('admin'), $user->setPassword($hasher->hash($user, 'admin')), user.password = 'admin'
const MEMBER = /(?<![\w$.>])\$?(\w{1,40})(?:\.|->)(?:set_?password|password|(?:set_?)?password_?hash)[ \t]*(?:=(?![=>~])|\()[ \t]*/gi;
const PERSON = /user|admin|account|member|customer|student|teacher|staff|employee|person|owner|manager|root|demo|guest|doctor|patient|^u\d?$/i;
const NAME_FIELD = new RegExp(String.raw`(?<![\w-])["'\x60$:]?(${NAMES})["'\x60]?\s*${IS}\s*(${TEXT})`, 'gi');
const NAME_SETTER = new RegExp(String.raw`(?:\.|->)(?:set_?)?(${NAMES})\s*(?:=(?![=>~])|\()\s*(${TEXT})`, 'gi');
const LABEL = /^(?:your|enter|the|please|choose|e\.g|string|text|required)\b|^(?:user ?name|login|e-?mail(?: ?address)?|name|full ?name|first ?name|last ?name|phone(?: number)?)\b.{0,30}$|[.!?:]$|[{}<>%]|^xsd:/i;
const WORD_FOR_IT = /^pass(?:word|wort|code|wd)?$/i;
// { host: 'localhost', username: 'root', password: 'root' } opens a database, and login({ … }) or { auth: { … } } uses an account.
const CONNECTS = new RegExp(String.raw`["'$]?\b(?:host(?:_?name)?|database|db_?\w*|dialect|driver|server(?:_?name)?|port|connection\w*|vhost|brokers?|endpoint|datasource|jdbc\w*|ssid|keystore\w*|dsn)\b["']?\s*${IS}`, 'i');
const USES = /(?:connect\w*|pool|transport\w*|mongoclient|mailer|redis|sequelize|knex|datasource|auth|credentials?|examples?|login|log_?in|sign_?in\w*|authenticate|\/(?:login|sign-?in|auth|token|session)[\w/-]*["'`]\s*,)["']?\s*(?::|=>|=)?\s*(?:JSON\.stringify)?[([{\s]*$/i;
const HAS_POWER = new RegExp(String.raw`\b(?:is_?admin|is_?superuser|is_?staff)["']?\s*${IS}\s*(?:true|1)\b|\broles?["']?\s*(?:${IS}|\()\s*[[({]*\s*(?:["'\x60][\w ]*|\w+\.)(?:admin|owner|manager|super)`, 'i');

// The value that begins here, up to the comma, the closing bracket or the end of the line behind it
function valueAt(text, from) {
  let depth = 0;
  const most = Math.min(text.length, from + 300);
  for (let i = from; i < most; i++) {
    const c = text[i];
    if (c === '"' || c === "'" || c === '`') {
      for (i++; i < most && text[i] !== c; i++) if (text[i] === '\\') i++;
    } else if ('([{'.includes(c)) depth++;
    else if (')]}'.includes(c)) {
      if (depth-- === 0) return text.slice(from, i);
    } else if (depth === 0 && (c === ',' || c === ';' || c === '\n')) return text.slice(from, i);
  }
  return text.slice(from, most);
}

// What stands in the brackets that open here
function insideOf(text, open) {
  const end = closing(text.slice(open, open + 300), 0);
  return end < 0 ? '' : text.slice(open + 1, open + end);
}

// The object, list or call around a place, or else the lines around it
function around(text, at) {
  let depth = 0;
  for (let i = at - 1; i >= Math.max(0, at - 3000); i--) {
    if (')]}'.includes(text[i])) depth++;
    else if ('([{'.includes(text[i]) && depth-- === 0) {
      const end = closing(text.slice(i, i + 6000), 0);
      if (end > 0) return { start: i, text: text.slice(i, i + end + 1) };
      break;
    }
  }
  const start = Math.max(0, at - 300);
  return { start, text: text.slice(start, at + 300) };
}

function namesIn(text, pattern = NAME_FIELD) {
  const named = [];
  for (const [, field, value] of text.matchAll(pattern)) {
    const name = textOf(value);
    if (name && !LABEL.test(name) && name.split(/\s+/).length < 5 && name.toLowerCase() !== field.toLowerCase()) named.push({ name, rank: rankOf(field) });
  }
  return named.sort((a, b) => a.rank - b.rank).map((n) => n.name);
}

function* some(text, pattern) {
  let n = 0;
  for (const m of text.matchAll(pattern)) {
    if (n++ === FINDS) return;
    yield m;
  }
}

/** Objects and lists with a name and a password in them, also in JSON. */
export function accountsInObjects(text, add, { isJson = false } = {}) {
  for (const m of some(text, FIELD)) {
    if (isJson && m[0][0] !== '"') continue;
    const password = passwordOf(valueAt(text, m.index + m[0].length));
    if (!password || /\bwhere\b[^;]{0,200}$/i.test(text.slice(Math.max(0, m.index - 220), m.index))) continue;
    const group = around(text, m.index);
    if (CONNECTS.test(group.text) || USES.test(text.slice(Math.max(0, group.start - 80), group.start))) continue;
    const names = namesIn(group.text);
    // { password: 'Password' } can be a label. The name of an account shows that it is none.
    if (!names.length || ((WORD_FOR_IT.test(password) || password.toLowerCase() === m[1].toLowerCase()) && !names.some((n) => /@|^\w*(?:admin|root|test|demo|user|system)\w*$/i.test(n)))) continue;
    add(m.index, names, password, HAS_POWER.test(group.text));
  }
}

/** Every other way in which code gives an account its password. */
export function accountsInCalls(text, add) {
  for (const m of some(text, MEMBER)) {
    if (!PERSON.test(m[1])) continue;
    const password = splitArguments(m[0].trimEnd().endsWith('(') ? insideOf(text, m.index + m[0].lastIndexOf('(')) : valueAt(text, m.index + m[0].length)).map(passwordOf).find(Boolean);
    if (!password) continue;
    const own = new RegExp(String.raw`(?<![\w$])\$?${m[1]}(?:(?:\.|->)\w{1,30}\s*(?:=(?![=>~])|\()|\s*:?=(?![=>~]))[^;\n]{0,300}`, 'g');
    const lines = (text.slice(Math.max(0, m.index - 700), m.index + 700).match(own) ?? []).join('\n');
    const names = [...namesIn(lines, NAME_SETTER), ...namesIn(lines)];
    add(m.index, names.length ? names : [m[1]], password, HAS_POWER.test(lines));
  }
  // bcrypt.hash('admin123', 10): nobody protects a fixed text for another reason than to give it to an account.
  for (const call of callsIn(text, /(?:^|[.:>\\])(?:hash(?:Sync|_?pass\w*|_?pw)?|make|make_password|\w*password_?hash|encode|create|bcrypt|GenerateFromPassword|HashPassword\w*)$/i)) {
    if (!/pass|pwd|crypt|argon|scrypt|Hash(?:::|\.)make$/i.test(call.name) || /dummy|fake|timing/i.test(text.slice(Math.max(0, call.index - 100), call.index))) continue;
    const password = passwordOf(`${call.name}(${call.inside.slice(0, 300)})`);
    if (!password) continue;
    const group = around(text, call.index);
    add(call.index, namesIn(group.text), password, HAS_POWER.test(group.text) || /["'`][\w.]{0,20}admin/i.test(text.slice(Math.max(0, call.index - 300), call.index + 300)));
  }
  // User.objects.create_superuser('admin', 'admin@example.com', 'admin')
  for (const call of callsIn(text, /(?:^|\.)create_?superuser$/i)) {
    const given = call.args.map((a) => ({ key: /^(\w+)\s*=(?!=)/.exec(a)?.[1], text: textOf(a.replace(/^\w+\s*=(?!=)\s*/, '')) }));
    const inOrder = given.filter((g) => !g.key);
    const password = given.find((g) => g.key === 'password') ?? inOrder[2] ?? inOrder[1];
    add(call.index, given.filter((g) => g.text && g !== password).map((g) => g.text), password?.text, true);
  }
  // Spring: withUser("admin").password("{noop}admin"), User.withUsername("user").password(encoder.encode("password"))
  for (const m of some(text, new RegExp(String.raw`\b(?:withUser|withUsername|username|email)\(\s*(${TEXT})\s*\)([^;"']{0,200}?)\.password\(`, 'g'))) {
    const statement = text.slice(m.index, m.index + 500).split(';')[0];
    const open = m.index + m[0].length - 1;
    add(open, [textOf(m[1])].filter(Boolean), passwordOf(insideOf(text, open)), /(?:roles?|authorities)\([^)]{0,80}ADMIN/i.test(statement));
  }
  // ASP.NET: userManager.CreateAsync(admin, "Admin123!")
  for (const m of some(text, new RegExp(String.raw`\.CreateAsync\(\s*(\w{1,40})\s*,\s*(${TEXT})\s*\)`, 'g'))) {
    const names = namesIn(text.slice(Math.max(0, m.index - 900), m.index));
    add(m.index, names.length ? names : [m[1]], textOf(m[2]), false);
  }
  // new User("admin", "admin123", "ADMIN"). Two plain words in a row could also be a first and a last name, and a number an age.
  for (const call of callsIn(text, /^(?:\w+\.)?(?:App|Web)?(?:User|Admin|Account|Customer|Employee|Student|Member|Staff)(?:Entity|Model|Dto)?$/)) {
    const given = call.args.map(passwordOf);
    const at = given.findIndex((t, i) => {
      const before = given.slice(0, i).filter(Boolean);
      if (!t || !before.length || t.includes('@') || !isGuessed(t, before)) return false;
      return /^\d+$/.test(t) ? isKnownNumber(t) : /\d|pass|secret|qwerty|letmein|changeme|welcome/i.test(t) || t === given[i - 1];
    });
    if (at > 0) add(call.index, given.slice(0, at).filter(Boolean), given[at], given.some((t, i) => t && i !== at && POWER.test(t)) || /\bROLE_ADMIN\b|\bRole\.ADMIN\b/i.test(call.inside));
  }
}
