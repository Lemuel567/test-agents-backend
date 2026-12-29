// Who gets how far in a PHP page: goes through it from top to bottom and works out, for each change,
// whether somebody without a login gets there too.
import { GUARD } from '../code/paths.js';
import { hasOtherJob } from '../login-names.js';
import { assignmentIn } from '../text/php-code.js';
import { callsIn } from '../text/reading.js';

const DEEPEST = 60; // Blocks inside blocks. Nobody writes more by hand.

const FORM = /\$_(?:POST|FILES)\b|php:\/\/input|INPUT_POST|REQUEST_METHOD['"]\s*\]\s*={2,3}\s*['"](?:POST|PUT|DELETE)/i;
export const INPUT = /\$_(?:POST|GET|REQUEST|FILES)\b|php:\/\/input|\bfilter_input(?:_array)?\s*\(/;
// Things that a session also holds for visitors without a login
const OTHER_KEY = /csrf|xsrf|(?:^|_)token|flash|msg|message|error|(?:^|_)err(?:$|_)|success|alert|notice|warning|status|cart|basket|wish|coupon|discount|lang|locale|theme|captcha|otp|(?:^|_)old(?:$|_)|form|step|visit|count|hits?$|redirect|return|url|page|search|filter|sort|timer|attempt|last_|activity|response|result|info$|temp|tmp|currency|quantity|total|product|item|order_?id/i;
const LOGIN_KEY = /^(?:user|admin|member|login|logged|auth)(?!\w*(?:status|msg|message|err|attempt|success|redirect|url|time|count|token|search|page|lang|theme))/i;
const ROLE_KEY = /role|admin|is_?staff|user_?type|usertype|account_?type|user_?level|access_?level|privilege|permission|(?:^|_)(?:type|level)$|super|manager|teacher|doctor|seller|vendor/i;
const KEY = /\$_(SESSION|COOKIE)\s*\[\s*['"]?([\w.-]+)['"]?\s*\](?:\s*\[\s*['"]?([\w.-]+)['"]?\s*\])?/g;
const KEY_BY_CALL = /\bsession(?:::|->)\w+\s*\(\s*['"]([\w.-]+)['"]|\barray_key_exists\s*\(\s*['"]([\w.-]+)['"]\s*,\s*\$_SESSION\b/gi;
const ROLE_FIELD = /\[\s*['"](?:\w*role\w*|is_?admin|user_?type|type|level)['"]\s*\]|->(?:role|is_?admin|user_?type|level)\b/i;
const TOKEN = /HTTP_AUTHORIZATION|PHP_AUTH_USER|\b(?:getallheaders|apache_request_headers|getBearerToken)\s*\(|\bJWT::decode\s*\(/i;
// Whoever gives the right password is that person.
const PASSWORD_CHECK = /\bpassword_verify\s*\(|\bselect\b[\s\S]{1,300}\bwhere\b[\s\S]{0,200}\bpass\w*[`"]?\s*=/i;
const PASSWORDS = /\$\w*(?:pass|pwd)\w*(?!\s*['"\]])/i;
const STORED_PASSWORD = /(?:\[\s*['"]\w*(?:pass|pwd)\w*['"]\s*\]|->\w*(?:pass|pwd)\w*)/i;
// if ($_GET['key'] !== CRON_KEY) exit;
const SENT_KEY = /\$_(?:GET|POST|REQUEST|SERVER)\s*\[\s*['"](?!\w*(?:csrf|xsrf))\w*(?:key|secret|token|signature|pin)['"]\s*\]/i;

// is_logged_in(), isAdmin(), Auth::check()
export const ASKS = /(?:^|::|->)(?:(?:is|has|check|cek|verify|require|ensure|must|force|need|only|assert|validate|confirm|protect)_?\w*(?:log(?:ged)?_?(?:in|on)?|auth\w*|sign(?:ed)?_?in|admin|user|session|access|permission|role|member)\w*|(?:user|admin|auth|session|login|logged|member)\w*_?(?:check|guard|required|only|logged_?in|authenticated|exists)|logged_?in\w*|authenticate|authorize|guard|protect(?:_page)?)$/i;
export const FOR_GUESTS = /guest|anonymous|not_?logged|logged_?out/i;
const TRUE = /^\s*(?:true|1|'1'|"1")\s*$/i;
const NOTHING = /^\s*(?:null|false|0|''|""|'0'|"0"|array\s*\(\s*\)|\[\s*\]|['"](?:guest|anonymous|visitor)['"])\s*;?\s*$/i;

const ENDS = /^\s*(?:exit|die|throw|wp_die|abort|show_404)\b/i;
const SENDS_AWAY = /\bheader\s*\(\s*['"]\s*(?:Location|HTTP\/[\d.]+\s+40[13]|Refresh)|\bhttp_response_code\s*\(\s*(?:30|40)\d|(?<![\w$])(?:redirect\w*|go_?to|wp_redirect)\s*\(|(?:->|::)redirect\w*\s*\(|\blocation\s*(?:\.\s*(?:href|replace|assign)\s*)?[=(]|http-equiv\s*=\s*\\?['"]?refresh/i;

// if (basename($_SERVER['PHP_SELF']) !== 'login.php' && …): a part of many pages asks which of them is open.
const OWN_ADDRESS = /\$_SERVER\s*\[\s*['"](?:PHP_SELF|SCRIPT_NAME|SCRIPT_FILENAME|REQUEST_URI)['"]\s*\]/;
const COMMA = /,/y;
const textIn = (code) => /^\s*(['"])([^'"]+)\1\s*$/.exec(code)?.[2].toLowerCase() ?? null;

export const SQL_WRITE = /\b(delete\s+from|update|insert\s+(?:ignore\s+)?into|replace\s+into|truncate(?:\s+table)?|drop\s+table(?:\s+if\s+exists)?)\s+[`"'[]?(?:\{?\$\w+\}?)?([\w.-]*)[`"'\]]?/i;
const OTHER_WRITE = /(\$\w+(?:->\w+)*->|\b[A-Z]\w*::)(delete|update|insert|save|create|remove|destroy|store|add)(?:[A-Z_]\w*)?\s*\(|(?<![\w>$:])(unlink|rmdir|move_uploaded_file)\s*\(/;
const NOT_DATA = /date|time|format|dom|doc|xml|img|image|pdf|mail|session|form|hash|ctx|zip|cart|log|cache|valid|err|msg|message|template|tpl|view|table|excel|sheet|qr|html|menu|node|element|curl|response|request|router|app(?:->|$)/i;

export const isSelect = (code) => /\bselect\b[\s\S]{1,600}\bfrom\b/i.test(code);
const merge = (a, b) => (a && b ? { role: a.role || b.role } : a ?? b);
const cut = (x, from, to) => ({ code: x.code.slice(from, to), bare: x.bare.slice(from, to) });
const opposite = (answer) => ({ yes: 'no', no: 'yes', maybe: 'maybe' })[answer];

// Splits at an operator that stands outside of all brackets. `code` and `bare` have the same length.
function split(x, operator) {
  const out = [];
  let depth = 0;
  let from = 0;
  for (let i = 0; i < x.bare.length; i++) {
    const c = x.bare[i];
    if (c === '(' || c === '[' || c === '{') depth++;
    else if (c === ')' || c === ']' || c === '}') depth--;
    else if (depth === 0) {
      operator.lastIndex = i;
      const m = operator.exec(x.bare);
      if (!m || (/\w/.test(m[0][0]) && /[\w$]/.test(x.bare[i - 1] ?? ''))) continue;
      out.push({ ...cut(x, from, i), operator: m[0] });
      i += m[0].length - 1;
      from = i + 1;
    }
  }
  out.push(cut(x, from));
  return out;
}

const OR = /\|\||or\b/iy;
const AND = /&&|and\b/iy;
const COMPARE = /===|!==|==|!=|<>|<=>|<=|>=|(?<![-=])>|<(?![?])/y;

// if (…) …, else if (…) …, while (…) …: { word, head, rest }, with the part between the round brackets and what follows
function headOf(s) {
  const m = /^\s*(else\s*if|elseif|if|else|while|foreach|for|switch|try|catch|finally|do|function|class|abstract|final|interface|trait|enum|namespace)\b/i.exec(s.bare);
  if (!m) return null;
  const word = m[1].toLowerCase().replace(/^else\s*if$/, 'elseif');
  let i = m[0].length;
  while (/\s/.test(s.bare[i] ?? '')) i++;
  if (s.bare[i] !== '(' || /^(?:else|try|do|finally)$/.test(word)) return { word, head: null, rest: { ...s, ...cut(s, m[0].length) } };
  let depth = 0;
  for (let k = i; k < s.bare.length; k++) {
    if (s.bare[k] === '(') depth++;
    if (s.bare[k] === ')' && --depth === 0) return { word, head: cut(s, i + 1, k), rest: { ...s, ...cut(s, k + 1) } };
  }
  return { word, head: cut(s, i + 1), rest: { ...s, code: '', bare: '' } };
}

// Turns the statements list[from…to] into blocks inside blocks: { s, word, head, body }
function treeOf(list, from, to) {
  let i = from;
  return block(0, null);

  function block(depth, until) {
    const out = [];
    while (i < to) {
      const s = list[i];
      if (s.code === '}') {
        if (until !== '}') {
          if (until) return out; // An "if (…):" that nobody ended
          i++;
          continue;
        }
        return out;
      }
      if (until === 'end' && (/^\s*end(?:if|while|foreach|for|switch)\b/i.test(s.bare) || isNextPart(s))) return out;
      i++;
      out.push(...node(s, depth));
    }
    return out;
  }

  // else: …
  function isNextPart(s) {
    return s.end !== '{' && /^\s*else/i.test(s.bare) && /^\s*:/.test(headOf(s)?.rest.bare ?? '');
  }

  function node(s, depth) {
    const h = headOf(s);
    if (s.end === '{') {
      const isDeep = depth > DEEPEST;
      const body = isDeep ? [] : block(depth + 1, '}');
      if (isDeep) skip();
      if (list[i]?.code === '}') i++;
      return [{ s, word: h?.word ?? 'other', head: h?.head ?? null, body }];
    }
    if (!h || depth > DEEPEST) return [{ s, word: null, head: null, body: null }];
    // if (…): … endif;
    if (/^\s*:/.test(h.rest.bare)) {
      const first = h.rest.bare.indexOf(':') + 1;
      const rest = { ...h.rest, ...cut(h.rest, first) };
      const body = /^[\s;]*$/.test(rest.bare) ? [] : node(rest, depth + 1);
      body.push(...block(depth + 1, 'end'));
      const out = [{ s, word: h.word, head: h.head, body }];
      if (/^\s*end/i.test(list[i]?.bare ?? '')) i++;
      else if (i < to && isNextPart(list[i])) out.push(...node(list[i++], depth));
      return out;
    }
    return [{ s, word: h.word, head: h.head, body: /^[\s;]*$/.test(h.rest.bare) ? [] : node(h.rest, depth + 1) }];
  }

  function skip() {
    for (let open = 1; i < to; i++) {
      if (list[i].code === '}' && --open === 0) return;
      if (list[i].end === '{') open++;
    }
  }
}

export function createReader(app, infos) {
  // Who puts what into the session: a key that only the admin pages set belongs to admins.
  const setBy = new Map();
  for (const info of infos) for (const m of info.whole.matchAll(/\$_SESSION\s*\[\s*['"]?([\w.-]+)['"]?\s*\]\s*=(?!=)/g)) setBy.set(m[1], [...(setBy.get(m[1]) ?? []), info.file.path]);
  const aboutLogins = new Set(infos.filter((i) => /pass|pwd|login|log_in|signin|auth|token/i.test(i.whole)).map((i) => i.file.path));
  const onlyAdmins = (key) => { const files = setBy.get(key); return Boolean(files) && files.every((p) => /admin/i.test(p)); };
  const summaries = new Map();
  const trees = new Map();

  // Keys that only pages without any login fill, such as the answers of a quiz, do not count.
  function isLoginKey(key, store) {
    if (store === 'COOKIE') return /user|admin|login|logged|auth/i.test(key) && !/csrf|theme|lang|consent/i.test(key);
    if (OTHER_KEY.test(key) && !LOGIN_KEY.test(key)) return false;
    const files = setBy.get(key);
    return !files || files.some((p) => aboutLogins.has(p));
  }

  // Whether some code looks at the login, and at the role: { login, role }
  function about(x, { names, info }) {
    let login = TOKEN.test(x.code) || PASSWORD_CHECK.test(x.code);
    let role = false;
    for (const m of x.code.matchAll(KEY)) {
      const key = m[3] ?? m[2];
      if (!isLoginKey(key, m[1]) && !isLoginKey(m[2], m[1])) continue;
      login = true;
      if (ROLE_KEY.test(key) || onlyAdmins(m[2])) role = true;
    }
    for (const m of x.code.matchAll(KEY_BY_CALL)) {
      if (!isLoginKey(m[1] ?? m[2])) continue;
      login = true;
      if (ROLE_KEY.test(m[1] ?? m[2])) role = true;
    }
    for (const m of x.bare.matchAll(/\$(\w+)/g)) {
      const known = names.get(m[1]);
      if (!known) continue;
      login = true;
      if (known.role || ROLE_KEY.test(m[1])) role = true;
    }
    for (const c of callsIn(x.bare, /./)) {
      const asker = askerOf(c.name, info);
      if (!asker) continue;
      login = true;
      if (asker.role) role = true;
    }
    if (login && ROLE_FIELD.test(x.code)) role = true;
    return { login, role };
  }

  // A function that tells whether somebody is logged in: { role, isForGuests }
  function askerOf(name, info) {
    const own = app.find(name, null, info);
    if (own) return summaryOf(own).asker;
    const word = name.split(/->|::/).at(-1);
    return ASKS.test(name) && !hasOtherJob(word) ? { role: /admin|role|permission/i.test(word), isForGuests: FOR_GUESTS.test(word) } : null;
  }

  // Would somebody without a login get "yes" as the answer here? 'yes', 'no' or 'maybe'
  function strangers(x, scope, depth = 0) {
    if (depth > DEEPEST) return 'maybe';
    const next = (part) => strangers(part, scope, depth + 1);
    const either = split(x, OR);
    if (either.length > 1) {
      const all = either.map(next);
      return all.includes('yes') ? 'yes' : all.every((a) => a === 'no') ? 'no' : 'maybe';
    }
    const both = split(x, AND);
    if (both.length > 1) {
      const all = both.map(next);
      return all.includes('no') ? 'no' : all.every((a) => a === 'yes') ? 'yes' : 'maybe';
    }
    const start = /^\s*/.exec(x.bare)[0].length;
    if (x.bare[start] === '(') {
      const end = x.bare.trimEnd().length;
      let open = 0;
      for (let i = start; i < end; i++) {
        if (x.bare[i] === '(') open++;
        if (x.bare[i] === ')' && --open === 0) {
          if (i === end - 1) return next(cut(x, start + 1, i));
          break;
        }
      }
    }
    if (x.bare[start] === '!' && x.bare[start + 1] !== '=') return opposite(next(cut(x, start + 1)));
    return single(x, scope, next);
  }

  // Does this hold the name of the open page? $_SERVER['PHP_SELF'], or a variable that got its value from there
  function isOwnAddress(code, { seen }) {
    if (OWN_ADDRESS.test(code)) return true;
    const name = /^\s*\$(\w+)\s*$/.exec(code)?.[1];
    return Boolean(name) && [...seen].some((i) => OWN_ADDRESS.test(new RegExp(`\\$${name}\\s*=(?!=)[^;]*`).exec(i.whole)?.[0] ?? ''));
  }
  const isOpen = (name, { entry }) => {
    const path = `/${entry.file.path}`.toLowerCase();
    const full = `/${name.replace(/^\//, '')}`;
    return path.endsWith(full) || path.endsWith(`${full}.php`) || (full.split('/').length > 2 && full.endsWith(path));
  };

  // in_array($current_page, ['login.php', 'help.php']), strpos($_SERVER['REQUEST_URI'], 'login'): true, false, or null for other questions
  function asksForPage(x, scope) {
    const call = scope.entry ? /^\s*(in_array|strpos|stripos|str_contains|strstr)\s*\(/i.exec(x.bare) : null;
    if (!call) return null;
    const [first, second] = split(cut(x, call[0].length, x.bare.lastIndexOf(')')), COMMA);
    if (!second || !isOwnAddress(first.code, scope)) return null;
    if (!/^in_array$/i.test(call[1])) {
      const part = textIn(second.code);
      return part && `/${scope.entry.file.path}`.toLowerCase().includes(part);
    }
    const kept = /^\s*\$(\w+)\s*$/.exec(second.code)?.[1];
    const list = kept ? [...scope.seen].map((i) => new RegExp(`\\$${kept}\\s*=\\s*(?:\\[|array\\s*\\()([^\\])]*)`, 'i').exec(i.whole)?.[1]).find(Boolean) : /^\s*(?:\[|array\s*\()([^\])]*)/i.exec(second.code)?.[1];
    if (!list) return null;
    return [...list.matchAll(/(['"])([^'"]+)\1/g)].some((m) => isOpen(m[2].toLowerCase(), scope));
  }

  // One question without "and", "or" and "not"
  function single(x, scope, next) {
    const sides = split(x, COMPARE);
    if (sides.length === 2) return compared(sides, scope, next);
    const page = asksForPage(x, scope);
    if (page !== null) return page ? 'yes' : 'no';
    if (!about(x, scope).login) return SENT_KEY.test(x.code) && /\bhash_equals\s*\(/.test(x.bare) && !/_SESSION/.test(x.code) ? 'no' : 'maybe';
    if (/^\s*(?:empty|is_null)\s*\(/i.test(x.bare)) return 'yes';
    const plain = /^\s*\$(\w+)\s*$/.exec(x.bare);
    if (plain && scope.names.has(plain[1])) return scope.names.get(plain[1]).answer;
    const call = /^\s*([\w$\\>:-]+)\s*\(/.exec(x.bare);
    if (call && askerOf(call[1], scope.info)?.isForGuests) return 'yes';
    return 'no'; // isset($_SESSION['user']), $user, isLoggedIn()
  }

  function compared([a, b], scope, next) {
    const how = a.operator;
    const [mine, other, isTurned] = about(a, scope).login ? [a, b, false] : [b, a, true];
    const isEqual = /^={2,3}$/.test(how);
    const isDifferent = /^(?:!==?|<>)$/.test(how);
    if (scope.entry && (isEqual || isDifferent)) {
      for (const [p, q] of [[a, b], [b, a]]) {
        const name = isOwnAddress(p.code, scope) ? textIn(q.code) : null;
        if (name) return isOpen(name, scope) === isEqual ? 'yes' : 'no'; // $current_page !== 'login.php'
        const page = /^\s*false\s*$/i.test(q.code) ? asksForPage(p, scope) : null;
        if (page !== null) return page === isDifferent ? 'yes' : 'no'; // strpos($_SERVER['REQUEST_URI'], 'login') === false
      }
    }
    if (!about(mine, scope).login) {
      // if ($password == $row['password']), if ($_GET['key'] !== CRON_KEY)
      const isPassword = [[a, b], [b, a]].some(([p, q]) => PASSWORDS.test(p.code) && !STORED_PASSWORD.test(p.code) && STORED_PASSWORD.test(q.code) && !INPUT.test(q.code));
      const isKey = [[a, b], [b, a]].some(([p, q]) => SENT_KEY.test(p.code) && !INPUT.test(q.code) && !/_SESSION/.test(q.code) && !NOTHING.test(q.code));
      return isPassword || isKey ? (isEqual ? 'no' : isDifferent ? 'yes' : 'maybe') : 'maybe';
    }
    if (isEqual || isDifferent) {
      const base = NOTHING.test(other.code) ? opposite(next(mine)) : TRUE.test(other.code) ? next(mine) : 'no';
      return isEqual ? base : opposite(base);
    }
    return /^</.test(how) !== isTurned ? 'yes' : 'no'; // strlen($_SESSION['login']) < 1
  }

  // What a function does with the login: a page, and { guard, asker }
  function summaryOf(fn) {
    if (summaries.has(fn)) return summaries.get(fn);
    const page = newPage();
    summaries.set(fn, { ...page, guard: null, asker: null }); // Also ends functions that call each other.
    // requireRole($user, 'admin') gets the person handed over.
    const people = ASKS.test(fn.name) ? fn.params.filter((p) => /user|role|session|auth|member|admin/i.test(p)) : [];
    const names = new Map(people.map((p) => [p, { role: ROLE_KEY.test(p), answer: 'no' }]));
    const run = { isOpen: false, answers: [] };
    const end = walk(treeOf(fn.info.list, fn.start + 1, fn.end), null, { names, info: fn.info, page, run, seen: new Set([fn.info]), depth: 0 });
    const { answers } = run;
    const summary = {
      ...page, guard: end.guard && !run.isOpen ? { role: end.guard.role } : null,
      asker: answers.length ? { role: answers.some((a) => a.role), isForGuests: answers[0].isForGuests } : null,
    };
    summaries.set(fn, summary);
    return summary;
  }

  // input: it reads what visitors send. isPost: some of that comes from a form. person: it looks up something of the logged-in person.
  // passwordIn: the file that checks a password.
  const newPage = () => ({ writes: [], reads: [], input: false, isPost: false, person: false, passwordIn: null, setsLogin: false, isUnknown: false });

  function readPage(info) {
    const page = newPage();
    const end = walk(topLevel(info), null, { names: new Map(), info, page, run: { isOpen: false, answers: [] }, seen: new Set([info]), entry: info, depth: 0 });
    return { ...page, guard: end.guard };
  }

  // What runs when the page opens. What stands in functions and classes only runs when somebody calls them.
  function topLevel(info) {
    if (!trees.has(info)) trees.set(info, treeOf(info.list, 0, info.list.length));
    return trees.get(info);
  }

  // Goes through one block. `guard` is set when only people with a login get here. Gives the same for what comes after the block.
  // scope.names: variables that say something about the login → { role, answer }, or null when anybody can set them.
  function walk(nodes, guard, scope) {
    let ends = false;
    for (let i = 0; i < nodes.length; i++) {
      const n = nodes[i];
      if (/^(?:function|class|abstract|final|interface|trait|enum)$/.test(n.word ?? '')) continue;
      if (n.word === 'if') {
        const branches = [n];
        while (/^else(?:if)?$/.test(nodes[i + 1]?.word ?? '')) {
          branches.push(nodes[++i]);
          if (branches.at(-1).word === 'else') break;
        }
        const after = choose(branches, guard, scope);
        guard = after.guard;
        ends ||= after.ends;
      } else if (n.word === 'try') {
        const inside = walk(n.body ?? [], guard, scope);
        let isSafe = /\bJWT::decode|(?:verify|validate|decode|check)\w*(?:token|jwt|session)/i.test(textOf(n));
        while (/^(?:catch|finally)$/.test(nodes[i + 1]?.word ?? '')) {
          const c = nodes[++i];
          const stops = walk(c.body ?? [], guard, scope).ends;
          if (c.word === 'catch' && !stops) isSafe = false;
        }
        guard = isSafe ? merge(inside.guard, { role: false }) : inside.guard;
      } else if (n.word === 'switch') {
        if (n.head) look(n.s, n.head, guard, scope);
        const asked = n.head ? about(n.head, scope) : null;
        let part = [];
        for (const x of [...(n.body ?? []), null]) {
          if (x && !/^\s*(?:case|default)\b/i.test(x.s.bare)) part.push(x);
          else {
            if (part.length) walk(part, asked?.login && !/^\s*default\b/i.test(part[0].s.bare) ? merge(guard, { role: asked.role }) : guard, scope);
            part = x ? [x] : [];
          }
        }
      } else if (n.body) {
        look(n.s, n.head ?? n.s, guard, scope);
        const inside = walk(n.body, guard, scope);
        // A plain block and do { } always run.
        if (n.word === 'do' || /^\s*\{$/.test(n.s.bare)) guard = inside.guard;
      } else {
        const { s } = n;
        // return isset($_SESSION['user_id']);
        const back = /^\s*return\b/.exec(s.bare);
        if (back) answer(cut(s, back[0].length, s.bare.replace(/[;\s]+$/, '').length), guard, scope);
        guard = look(s, s, guard, scope);
        if (back && !guard) scope.run.isOpen = true;
        if (back || ENDS.test(s.bare)) return { guard, ends: true };
        if (SENDS_AWAY.test(s.code)) ends = true;
      }
    }
    return { guard, ends };
  }

  // What a function hands back, and to whom
  function answer(x, guard, scope) {
    if (!x.code.trim()) return;
    const { login, role } = about(x, scope);
    const { answers } = scope.run;
    if (login) answers.push({ role, isForGuests: strangers(x, scope) === 'yes' });
    else if (TRUE.test(x.code) && (guard || scope.forStrangers)) answers.push({ role: Boolean(guard?.role), isForGuests: !guard });
    else if (NOTHING.test(x.code) && scope.forStrangers) answers.push({ role: scope.forStrangers.role, isForGuests: false });
  }

  // if … else if … else …: who can be in each part, and who gets past all of them?
  function choose(branches, guard, scope) {
    let left = 'yes'; // Whether somebody without a login still gets to the next question
    let isPast = false;
    let allEnd = true;
    let person = null;
    for (const b of branches) {
      const reply = b.word === 'else' ? 'yes' : strangers(b.head ?? b.s, scope);
      if (b.head) {
        look(b.s, b.head, guard, scope);
        const { login, role } = about(b.head, scope);
        if (login || reply !== 'maybe') person = merge(person, { role });
      }
      const canBeIn = left !== 'no' && reply !== 'no';
      // if (isset($_GET['delete'])) { … } is something that a link can ask for.
      const byLink = !b.head ? scope.byLink : FORM.test(b.head.code) ? false : /\$_GET\b/.test(b.head.code) ? true : scope.byLink;
      const inside = walk(b.body ?? [], canBeIn ? guard : merge(guard, person ?? { role: false }), { ...scope, byLink, isInside: true, forStrangers: canBeIn && reply === 'yes' && person ? person : null });
      if (!inside.ends) allEnd = false;
      if (canBeIn && !inside.ends && !inside.guard) isPast = true;
      if (reply === 'yes') left = 'no';
      else if (reply === 'maybe' && left === 'yes') left = 'maybe';
    }
    if (branches.at(-1).word !== 'else') {
      allEnd = false;
      if (left !== 'no') isPast = true;
    }
    return { guard: isPast || !(person || guard) ? guard : merge(guard, person ?? { role: false }), ends: allEnd };
  }

  // One statement or question: what it reads and changes. Gives who gets to the next one.
  function look(s, x, guard, scope) {
    const { page, info, names } = scope;
    const { code, bare } = x;
    const set = x === s ? assignmentIn(s) : null;
    // In $query = mysqli_query(…), only the right side says something about the login.
    const { login, role } = about(set?.operator === '=' ? cut(x, bare.indexOf('=') + 1) : x, scope);
    if (INPUT.test(code)) page.input = true;
    if (FORM.test(code)) page.isPost = true;
    if (PASSWORD_CHECK.test(code)) page.passwordIn ??= info;

    // $q->execute([$id, $_SESSION['user_id']]) belongs to the query a few lines above.
    if (login && /\b(?:select|update|delete|insert)\b|execute|bind_?param|bindValue|[!=]==?/i.test(code) && !/^\s*(?:=|echo\b|print\b)/.test(code)) page.person = true;
    if (login && /execute|bind/i.test(code)) for (const w of [...page.writes.slice(-3), ...page.reads.slice(-3)]) if (w.info === info && s.line - w.line < 12 && /\?|:\w/.test(w.code)) w.isOwn = true;
    if (isSelect(code)) page.reads.push({ code, guard, isOwn: login, info, line: s.line });

    const place = { info, line: s.line };
    const byLink = FORM.test(code) ? false : /\$_GET\b/.test(code) ? true : scope.byLink;
    const sql = SQL_WRITE.exec(code);
    if (sql && /['"]/.test(code) && !(/^update$/i.test(sql[1]) && !/\bset\b/i.test(code))) page.writes.push({ kind: sql[1].toLowerCase().split(/\s/)[0], table: sql[2], code, guard, isOwn: login, byLink, ...place });
    let after = guard;
    let isOwnCode = false;
    for (const c of callsIn(bare, /./)) {
      const fn = app.find(c.name, null, info);
      if (fn) {
        isOwnCode = true;
        const does = summaryOf(fn);
        for (const what of ['input', 'isPost', 'person', 'setsLogin']) page[what] ||= does[what];
        if (does.passwordIn) page.passwordIn ??= info;
        if (page.writes.length < 200) page.writes.push(...does.writes.map((w) => ({ ...w, guard: merge(guard, w.guard), isOwn: w.isOwn || login, byLink: w.byLink ?? byLink, ...place })));
        if (page.reads.length < 200) page.reads.push(...does.reads.map((r) => ({ ...r, guard: merge(guard, r.guard), isOwn: r.isOwn || login, ...place })));
        after = merge(after, does.guard);
      } else {
        // require_login(); $auth->requireAdmin();
        const word = c.name.split(/->|::/).at(-1);
        if (/^\s*[\w$\\>:-]+\s*\([^()]*\)\s*;?\s*$/.test(bare) && GUARD.test(word) && ASKS.test(word) && !hasOtherJob(word) && !FOR_GUESTS.test(word)) after = merge(after, { role: /admin|role|permission/i.test(word) });
      }
    }
    const other = !sql && !isOwnCode ? OTHER_WRITE.exec(bare) : null;
    if (other && !NOT_DATA.test(other[1] ?? '')) page.writes.push({ kind: /^(?:delete|remove|destroy|unlink|rmdir)/.test(other[2] ?? other[3]) ? 'delete' : /^(?:update|store)/.test(other[2] ?? '') ? 'update' : 'insert', table: '', code, guard, isOwn: login, byLink, ...place });

    // isset($_SESSION['user']) or die('Log in first');
    const short = /(\|\||\bor\b|&&|\band\b)\s*(?:exit|die|header\s*\(|redirect\w*\s*\()/i.exec(bare);
    if (short) {
      const first = strangers(cut(x, 0, short.index), scope);
      if (first === (/^(?:\|\||or)$/i.test(short[1]) ? 'no' : 'yes')) after = merge(after, { role });
    }

    const key = /^\s*\$_SESSION\s*\[\s*['"]?([\w.-]+)['"]?\s*\][^=]*=(?!=)/.exec(code)?.[1];
    if (key && isLoginKey(key)) {
      page.setsLogin = true;
      // Whoever gets here is logged in from now on: the password was right.
      if (scope.isInside) after = merge(after, { role: false });
    }
    if (set) {
      const from = s.bare.indexOf('=') + 1;
      const value = cut(s, from, s.bare.replace(/[;\s]+$/, '').length);
      if (login && !INPUT.test(value.code)) names.set(set.name, { role, answer: strangers(value, scope) === 'yes' ? 'yes' : 'no' });
      // if ($_SESSION['admin']) { $show = true; } if ($show) { … }
      else if (TRUE.test(value.code) && scope.isInside && names.get(set.name) !== null) names.set(set.name, guard ? { role: guard.role, answer: 'no' } : null);
      else if (set.operator === '=' && !NOTHING.test(value.code)) names.delete(set.name);
    }
    if (/^\s*@?\s*(?:include|require)(?:_once)?\b/.test(code)) after = follow(s, after, scope);
    return after;
  }

  // include 'header.php': its checks count for the rest of the page.
  function follow(s, guard, scope) {
    const { page, info } = scope;
    const part = app.included(info, s);
    if (!part) {
      if (!/vendor\/autoload/.test(s.code) && (/\$\w/.test(s.bare) || GUARD.test(s.code) || /check|header|init|common|config|top|nav/i.test(s.code))) page.isUnknown = true;
      return guard;
    }
    if (scope.seen.has(part) || scope.depth > 5) return guard;
    scope.seen.add(part);
    const run = { isOpen: false, answers: [] };
    const end = walk(topLevel(part), guard, { ...scope, info: part, isInside: false, run, depth: scope.depth + 1 });
    return run.isOpen ? guard : end.guard;
  }

  const textOf = (n) => (n.body ?? []).map((x) => (x.body ? textOf(x) : x.s.code)).join('\n');

  return { readPage };
}
