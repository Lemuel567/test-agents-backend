// Sign-ins in Python that let everybody in, or that refuse the right password.
import { ASKED, named, text } from './python-about.js';
import { plain } from './python-code.js';
import { inside } from './python-tree.js';
import { brief, callsIn, SQL } from './reading.js';

const GIVES = /(?<![\w.])session\[\s*["'](?!\w*(?:csrf|flash|theme|lang|next|cart))[^\]\n]{1,40}\]\s*=(?!=)|(?<![\w.])login_user\(|(?<![\w.])(?:auth\.|auth_)?login\(\s*(?:self\.)?request\b|\bcreate_access_token\(|\bjwt\.encode\(|\brequest\.session\[[^\]\n]{1,40}\]\s*=(?!=)/;
const COMPARES = /check_password_hash\(|\bcheckpw\(|\.verify\(|\bcheck_password\(|\bauthenticate\(|\bverify_password\(|compare_digest\(|(?:==|!=)\s*[\w.[\]"']*passw|passw\w*["'\])]*\s*(?:==|!=)|\bpassw\w*\s*(?:=|LIKE)\s*(?:\?|%s|:\w|['{])/i;

const OPEN = {
  title: 'The sign-in lets everybody in', why: 'The question that should protect the login is always answered with "yes". Whoever knows a name, or types anything at all, gets into an account.',
  fix: 'Load the account, and compare the password with the stored hash. Try it with a wrong password, too.',
  example: 'user = User.query.filter_by(email=email).first()\nif user and check_password_hash(user.password, password):\n    session["user_id"] = user.id',
};
/** For a condition that is always true: what it means when it stands in front of a login. Gives [rule, more], or null. */
export const opensLogin = (fn) => (fn && GIVES.test(fn.code) && !COMPARES.test(fn.code) ? ['login-without-password', OPEN] : null);

const NEW_HASH = /(?:^|\.)(?:generate_password_hash|make_password)$/;
const HASHER = /(?:^|\.)(?:\w*(?:pwd|passw|crypt|hasher|argon2|context|ctx|ph)\w*)\.hash$/i;
// What people typed, and what is stored
const TYPED = new RegExp(`^(?:${ASKED}|(?:form|self|login_form)\\.password\\.data|(?:typed|raw|plain|entered|given|provided|input|submitted|candidate|login|user)_?(?:password|pwd|pw)|(?:password|pwd|pw)(?:_?(?:candidate|input|typed|attempt|entered|provided|given|raw|plain))?|(?:data|body|payload|credentials|form|form_data|request|req|user_in|login_data|creds)(?:\\.\\w*passw\\w*|\\[\\s*["']\\w*passw\\w*["']\\s*\\]|\\.get\\([^()]*passw[^()]*\\)))$`, 'i');
const STORED = /^(?:(?!(?:form|data|body|payload|credentials|request|req|user_in|login_data|creds|args|params|self\.form)\b)[A-Za-z_][\w.]*(?:\[[^\]]*\])*\.\w*(?:passw|pwd|hash)\w*|(?!(?:form|data|body|payload|credentials|request|req|args)\b)\w+\[(?:\d+|\s*["']\w*(?:passw|pwd|hash)\w*["']\s*)\]|(?:stored|saved|db)_?\w*|\w*_?hash(?:ed)?(?:_?(?:password|pwd|pw))?|(?:password|pwd|pw)_?hash(?:ed)?)$/i;
const NEVER = {
  title: 'The right password is refused', severity: 'high', fix: 'Let the library compare: first the stored hash, then what people typed. Then log in once with the right password, and once with a wrong one.',
  example: 'if user and check_password_hash(user.password, request.form["password"]): …',
};

export function checkSignIn({ fn, info, app, project, hit, isDjango, body }) {
  if (!/passw|pwd|hash|\bpw\b/i.test(fn.code)) return;
  const typed = new Set();
  const hashed = new Map(); // hashed = generate_password_hash(…)
  const undone = (value) => value.trim().replace(/^str\(([^()]*(?:\([^()]*\))?[^()]*)\)$/, '$1').replace(/(?:\.(?:encode|decode|strip)\([^()]*\))+$/, '');
  const isTyped = (value) => { const v = undone(value); return TYPED.test(v) || typed.has(v); };
  const isNewHash = (value) => {
    const v = undone(value);
    if (hashed.has(v)) return true;
    const c = callsIn(v, /./)[0];
    if (!c || c.index > 0 || v.slice(c.end).trim()) return false;
    if (NEW_HASH.test(c.name) || HASHER.test(c.name)) return true;
    if (/(?:^|\.)hashpw$/.test(c.name)) return /gensalt\(/.test(c.args[1] ?? '') || /gensalt\(/.test(new RegExp(`^[ \\t]*${plain(c.args[1] ?? '-')}[ \\t]*=([^\\n]+)`, 'm').exec(fn.code)?.[1] ?? '');
    const target = app.resolve(info, fn, c.name);
    return Boolean(target && target.fn !== fn && /^[ \t]*return[ \t]+(?:\w+\.)*(?:generate_password_hash|make_password|\w*(?:pwd|crypt)\w*\.hash)\(|^[ \t]*return[ \t]+(?:\w+\.)*hashpw\([^\n]*gensalt\(/m.test(target.fn.code));
  };
  const never = (line, note, why) => hit('login-never-works', line, 'confirmed', note, { ...NEVER, why });
  for (const l of fn.own) {
    checkOrder(l);
    checkEquals(l);
    checkSearch(l);
    const made = /^\s*(\w+)\s*(?::[^=]+)?=(?!=)\s*([\s\S]+)$/.exec(l.code);
    if (!made) continue;
    const [, name, value] = made;
    const isNew = isNewHash(value);
    typed.delete(name);
    hashed.delete(name);
    if (isNew) hashed.set(name, l.line);
    else if (new RegExp(`^${ASKED}`).test(value.trim()) || /\.password\.data\s*$/.test(value)) typed.add(name);
  }
  if (isDjango) checkDjango();
  checkUnused();

  // check_password_hash(stored, typed), bcrypt.checkpw(typed, stored), pwd_context.verify(typed, stored)
  function checkOrder(l) {
    for (const c of callsIn(l.code, /(?:^|\.)(?:check_password_hash|checkpw|verify|check_password)$/)) {
      if (c.args.length !== 2) continue;
      const kind = c.name.split('.').at(-1);
      const isArgon = /PasswordHasher/.test(info.file.text);
      if (kind === 'verify' && !/passlib|CryptContext|PasswordHasher/.test(info.file.text) && !project.ask('hashes with passlib', (code) => /passlib|CryptContext/.test(code))) continue;
      if (kind === 'check_password' && !(c.name === 'check_password' && info.imports.get('check_password') === undefined && /django\.contrib\.auth\.hashers/.test(info.file.text))) continue;
      const hashFirst = kind === 'check_password_hash' || (kind === 'verify' && isArgon);
      const [a, b] = c.args.map((x) => x.replace(/^\w+\s*=(?!=)\s*/, ''));
      if (c.args.some((x) => /^\w+\s*=(?!=)/.test(x))) continue;
      const [stored, given] = hashFirst ? [a, b] : [b, a];
      const isWrong = isTyped(stored) && !STORED.test(undone(stored)) && STORED.test(undone(given)) && !isTyped(given);
      if (isWrong) never(l.line, `${kind}() wants ${hashFirst ? 'the stored hash first, and then what people typed' : 'what people typed first, and then the stored hash'}`, 'The two values are handed over the wrong way round. The library then compares nonsense, and nobody can log in.');
    }
  }
  // user.password == generate_password_hash(typed)
  function checkEquals(l) {
    for (const m of l.code.matchAll(/([\w.]+(?:\[[^\]]*\]|\((?:[^()]|\((?:[^()]|\([^()]*\))*\))*\)|\.\w+)*)\s*[!=]=\s*([\w.]+(?:\[[^\]]*\]|\((?:[^()]|\((?:[^()]|\([^()]*\))*\))*\)|\.\w+)*)/g)) {
      const [a, b] = [m[1], m[2]];
      if ((isNewHash(a) && (STORED.test(undone(b)) || /passw|hash/i.test(b))) || (isNewHash(b) && (STORED.test(undone(a)) || /passw|hash/i.test(a)))) never(l.line, 'It compares a new hash with the stored one, and those two are never the same', 'Each time a password is hashed, the result is different, on purpose. So nobody can log in this way.');
    }
  }
  // User.query.filter_by(password=hashed), and SELECT … WHERE password = ? with a new hash
  function checkSearch(l) {
    const why = 'Each time a password is hashed, the result is different, on purpose. No account has this new hash, so nobody can log in.';
    for (const c of callsIn(l.code, /(?:^|\.)(?:filter_by|filter|get|find_one|execute|get_or_none)$/)) {
      if (/execute$/.test(c.name)) {
        const sql = text(c.args[0]) ?? '';
        if (!SQL.test(sql) || !/^\s*select\b/i.test(sql) || !/passw|pwd|hash/i.test(sql.split(/\bwhere\b/i)[1] ?? '')) continue;
        if (/[([]/.test(c.args[1]?.[0] ?? '') && c.args[1].slice(1, -1).split(',').some((x) => isNewHash(x))) never(l.line, 'It looks for an account with a new hash, and no account has that one', why);
        continue;
      }
      const given = c.args.map((a) => /^(\w+)\s*=(?!=)\s*([\s\S]+)$/.exec(a) ?? /^\{[\s\S]*["'](\w*passw\w*)["']\s*:\s*([^,}]+)/.exec(a) ?? /\.(\w+)\s*==\s*([\s\S]+)$/.exec(a)).find((m) => m && /passw|pwd|hash/i.test(m[1]));
      if (given && isNewHash(given[2])) never(l.line, 'It looks for an account with a new hash, and no account has that one', why);
    }
  }
  // User.objects.create(password=typed): Django then compares a hash with the plain password.
  function checkDjango() {
    if (!/\bUser\b|get_user_model/.test(info.file.text) || /set_password|make_password/.test(fn.code) || !project.ask('Django logs people in', (code) => /\bauthenticate\(|LoginView|contrib\.auth\.urls|AuthenticationForm|check_password\(|TokenObtainPair|obtain_auth_token/.test(code))) return;
    for (const l of fn.own) for (const c of callsIn(l.code, /^(?:\w*User|get_user_model\(\))(?:\.objects\.(?:create|get_or_create))?$/)) {
      const given = named(c.args, 'password');
      if (given === null || isNewHash(given) || /make_password|hash|set_unusable/i.test(given)) continue;
      if (!/create$/.test(c.name) && !/\.save\(|bulk_create/.test(fn.code)) continue;
      hit('login-never-works', l.line, 'confirmed', 'The password is stored the way it was typed. Django compares it with a hash, so it never fits', {
        ...NEVER, title: 'Nobody can log in with the password they chose', why: 'Django only accepts passwords that it hashed itself. create() stores this one as plain text: the login refuses it, and everybody who can read the database knows it.',
        fix: 'Use create_user(), which hashes the password.', example: 'User.objects.create_user(username=name, password=password)',
      });
    }
  }
  // password = request.form["password"], and nothing ever looks at it
  function checkUnused() {
    if (!GIVES.test(fn.code) || COMPARES.test(fn.code)) return;
    for (const [i, l] of fn.own.entries()) {
      const name = /^\s*(\w*(?:passw|pwd)\w*)\s*(?::[^=]+)?=(?!=)/i.exec(l.bare)?.[1];
      if (!name || !typed.has(name) || !/log_?in|sign_?in|auth/i.test(`${fn.name} ${fn.route?.[2] ?? ''}`)) continue;
      const uses = fn.own.filter((x, k) => k !== i && new RegExp(`(?<![\\w.])${name}\\b`).test(x.bare));
      // "if not password" only asks whether something was typed.
      if (uses.some((x) => !new RegExp(`^\\s*(?:if|elif)\\b[^\\n]*\\bnot\\s+${name}\\b|^\\s*(?:print|logging\\.\\w+|logger\\.\\w+)\\(`).test(x.bare))) continue;
      const gives = [...inside(body)].find((s) => GIVES.test(s.code));
      hit('login-without-password', gives?.line ?? l.line, 'confirmed', `Line ${l.line} reads the password, but nothing compares "${brief(name)}" with the stored one`, { ...OPEN, why: 'The page asks for a password, but the code never looks whether it is right. Whoever knows somebody\'s name gets into the account.' });
      return;
    }
  }
}
