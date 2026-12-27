// Passwords, login tokens and login cookies in Java, Kotlin, C#, Go and Ruby.
import { unsignedCookie } from '../secret-shapes.js';
import { brief, SQL } from '../text/reading.js';
import { shortPath } from './names.js';
import { constantOf } from './paths.js';
import { codeOf, holds, startOf, statementsOf } from './text.js';
import { each, pathOf, textOf, valuesOf } from './trees.js';
import { plainOf } from './words.js';

const PASSWORD = /^(?:get|is|set)?_?(?:user|db|stored|saved|raw|plain|input|entered|given|form|my|login|account|provided|submitted|typed)?_?(?:password|passwd|pwd|pass)(?:_?(?:text|value|input))?$/i;
const SECOND = /confirm|repeat|again|re_?type|re_?enter|2$|new|old|current|verify/i; // Two fields of one form are compared.
const HASHES = /hash|bcrypt|argon|scrypt|pbkdf|crypt|digest|(?<!url)encoder?\w*\.(?:encode|matches)\(|\bencode\w*\(\s*\w*pass|encrypt|md5|sha-?\d|checkpw|(?:verify|check|validate)_?\w*pass\w*\(/i;
// AuthenticateByToken(password), createCode(name + password), sha256("session:" + password): the result is a sign for one login, and nobody can guess a long key.
const IS_SIGN = /^(?!.*(?:pass|pwd)).*(?:token|session|(?<!en|de)code|(?<!as|de)sign(?!ed|in|up|al)|cookie|etag|cache)/i;
const SAYS_SIGN = /\b(?:session|token|reset|verify|activate|cookie)\b/i;
const FAST = {
  java: [/^MessageDigest\.getInstance\(\)$/, /^(?:DigestUtils|Hashing)\.(md5|sha1?|sha256|sha384|sha512)\w*\(\)/i],
  csharp: [/(?:^|\.)(MD5|SHA1|SHA256|SHA384|SHA512)\w*\.(?:Create|HashData)\(\)$|^new (MD5|SHA1|SHA256|SHA384|SHA512)\w*\(\)$/],
  go: [/^(md5|sha1|sha256|sha512)\.(?:New|Sum)\w*\(\)$/],
  ruby: [/^Digest\.(MD5|SHA1|SHA2|SHA256|SHA384|SHA512)\.\w+\(\)$/],
};
FAST.kotlin = FAST.java;
const SLOW = /pbkdf2|iteration|rounds|bcrypt|scrypt|argon|Rfc2898|KeySpec/i;

const LOGIN_COOKIE = /sess|token|jwt|auth|login|remember|\bsid\b/i;
const MAKES_COOKIE = { java: /new Cookie\(\s*NAME\s*,|ResponseCookie\.from\(\s*NAME\s*,/, csharp: /Cookies\.Append\(\s*NAME\s*,|new HttpCookie\(\s*NAME\b/, go: /http\.Cookie\{[^{}]*\bName:\s*NAME\b/, ruby: /cookies(?:\.permanent)?\[\s*NAME\s*\]\s*=/ };
MAKES_COOKIE.kotlin = MAKES_COOKIE.java;
const TOKEN_ENDS = /\bexp\b|[eE]xpir|[nN]otAfter|[lL]ifetime|ValidTo|RegisteredClaims\b.*,|StandardClaims\{[^}]*Exp/;

// The last name of a value: user.getPassword() → getPassword, params[:password] → password, r.FormValue("password") → password
export function lastName(v) {
  if (!v || v.kind === 'text' || v.kind === 'num') return '';
  const step = v.steps.at(-1) ?? v;
  const key = (step.index ?? step.args)?.[0]?.[0];
  if (step.index || /^(?:getParameter|FormValue|PostFormValue|PostForm|formParam|queryParam|input|fetch|Get|get|header)$/.test(step.name)) return key?.kind === 'text' ? plainOf(key.word) : key?.kind === 'sym' ? key.name.replace(/^:/, '') : step.name;
  if (/^(?:trim|toString|to_s|strip|ToString|Trim|toCharArray|getBytes|String|String\(\))$/.test(step.name) && v.steps.length) return lastName({ ...v, steps: v.steps.slice(0, -1) });
  return step.name;
}
const isPassword = (v) => PASSWORD.test(lastName(v)) && !/\.(?:length|size|count|Length|Count)\b/.test(pathOf(v));

export function checkPasswords(app, fn, hit) {
  const { info } = fn;
  const { lang } = info;
  const { project } = app;
  const text = codeOf(fn);
  const line = (v) => info.file.lineAt(v.s);
  // public boolean equals(Object other): two records are compared with each other, nobody logs in.
  const isEquals = /^[eE]quals$/.test(fn.name) && fn.params.length === 1;
  const hashesHere = holds(fn, HASHES);
  const hashesAnywhere = project.hashesPasswords || project.ask('hashes at all', (code) => /md5|sha-?(?:1|256|512)|MessageDigest|PasswordEncoder|HashPassword|hashPassword|passwordHash|password_digest/i.test(code));

  for (const s of statementsOf(fn)) {
    if (!s) continue;
    const seq = valuesOf(s, info);
    compared(seq);
    each(seq, (v) => {
      for (const a of v.args ?? []) compared(a);
      for (let n = 0; n <= v.steps.length; n++) {
        const step = n === 0 ? v : v.steps[n - 1];
        if (!step.args) continue;
        for (const a of n ? step.args : []) compared(a);
        call(shortPath(pathOf(v, n), lang).replace(/::/g, '.'), step, v, n);
      }
      if (v.kind === 'text' && !hashesHere && !hashesAnywhere) stored(v);
    });
    if (!hashesHere && !hashesAnywhere) saved(seq);
  }

  // user.Password == password, password == "admin"
  function compared(seq) {
    seq.forEach((x, k) => {
      if (!/^(==|!=|===|<>)$/.test(x.op ?? '')) return;
      both(seq[k - 1], seq[k + 1]);
    });
  }
  function both(a, b) {
    if (isEquals || !a || !b || a.op !== undefined || b.op !== undefined) return;
    if (isPassword(a) && isPassword(b)) {
      if (!hashesHere && !SECOND.test(lastName(a)) && !SECOND.test(lastName(b)) && textOf(info, a) !== textOf(info, b)) hit('plain-text-password', line(a), 'likely', brief(info.text.slice(Math.min(a.s, b.s), Math.max(a.e, b.e)), 60));
      return;
    }
    const [known, other] = a.kind === 'text' ? [a, b] : [b, a];
    if (known.kind !== 'text' || !isPassword(other) || known.parts.some((p) => typeof p !== 'string')) return;
    const value = plainOf(known.word);
    if (value.length < 3 || /^(null|none|true|false|text|undefined|password)$/i.test(value) || /[\s*]/.test(value)) return;
    hit('hardcoded-login', line(other), holds(fn, /\b(?:user_?name|login|e-?mail|user)\b/i) ? 'confirmed' : 'likely', undefined, [value]);
  }

  function call(path, step, v, n) {
    const { args } = step;
    const first = args[0]?.find((x) => x.op === undefined);
    if (/^(?:equals|equalsIgnoreCase|Equals|contentEquals|eql\?|EqualFold)$/.test(step.name) && n > 0 && args.length === 1) both({ ...v, steps: v.steps.slice(0, n - 1), paths: null, e: (v.steps[n - 2] ?? v).e ?? v.e }, first);
    if (/^(?:Objects\.equals|StringUtils\.equals\w*|strings\.EqualFold|string\.Equals|String\.Equals)\(\)$/.test(path) && args[1]) both(first, args[1].find((x) => x.op === undefined));
    if (/^NoOpPasswordEncoder\.getInstance\(\)$|(?:^|\.)withDefaultPasswordEncoder\(\)$/.test(path)) hit('plain-text-password', line(v), 'confirmed', `${step.name === 'getInstance' ? 'NoOpPasswordEncoder' : 'This encoder'} is made for tests`);
    if (/^(?:find|get|exists|count|read)\w*And(?:Password|Passwd|Pwd|Pass)\w*$/i.test(step.name) && !hashesHere && !project.hashesPasswords) hit('plain-text-password', line(v), 'likely', 'The password from the form is compared directly in the database');
    if (lang === 'ruby' && /^(?:where|find_by|find_by!|exists\?)$/.test(step.name) && args.some((a) => /^password$/.test(a.label ?? '')) && !hashesHere) hit('plain-text-password', line(v), 'likely', 'The password from the form is compared directly in the database');
    fastHash(path, step, v, n);
    readBack(step, v);
    cookies(path, step, v);
    cookieByHelper(step, v, n);
    tokens(path, step, v, n);
    fallback(path, step, v);
  }

  // "select … where name = ? and password = ?" and "insert into users (name, password) …"
  function stored(v) {
    const query = plainOf(v.word, '?');
    if (!SQL.test(query)) return;
    if (/\bwhere\b[\s\S]*\b(?:password|passwd|pwd|pass)\s*=/i.test(query)) hit('plain-text-password', line(v), 'likely', 'The password from the form is compared directly in the database');
    else if (/^\s*insert\s[\s\S]*\b(?:password|passwd|pwd)\b|\bset\b[^;]*\b(?:password|passwd|pwd)\s*=/i.test(query)) hit('plain-text-password', line(v), 'likely', 'The password is saved as it was typed, and nothing in the app hashes passwords');
  }

  // user.setPassword(form.getPassword()), user.Password = model.Password
  function saved(seq) {
    if (!holds(fn, /\b(?:save\w*|persist|insert\w*|SaveChanges\w*|Create|Save|Add\w*|create|update)\b/)) return;
    const at = seq.findIndex((x) => x.op === '=');
    const target = at > 0 ? seq[at - 1] : null;
    const isSet = target?.op === undefined && target?.steps.length && !target.steps.at(-1).args && isPassword(target) && !/^(?:this|self)$/.test(target.name);
    let value = isSet ? seq[at + 1] : null;
    if (!isSet) each(seq, (v) => { const step = v.steps.at(-1); if (/^setPass(?:word|wd)?$/.test(step?.name ?? '') && step.args?.length === 1 && !/^(?:this|super)$/.test(v.name)) value ??= step.args[0].find((x) => x.op === undefined); });
    if (value && value.op === undefined && isPassword(value) && value.kind !== 'text') hit('plain-text-password', line(value), 'likely', 'The password is saved as it was typed, and nothing in the app hashes passwords');
  }

  // md5(password), and the app's own hashIt(password) that uses md5
  function fastHash(path, step, v, n) {
    const fast = FAST[lang].map((re) => re.exec(path)).find(Boolean);
    const someArgument = (is) => (step.args ?? []).some((a) => { let found = false; each(a, (x) => { found ||= is(x); }); return found; });
    if (IS_SIGN.test(step.name) || someArgument((x) => x.kind === 'text' && SAYS_SIGN.test(plainOf(x.word)))) return;
    const isAboutPassword = someArgument(isPassword);
    if (fast) {
      const name = fast[1] ?? fast[2] ?? (step.args[0]?.[0]?.kind === 'text' ? plainOf(step.args[0][0].word) : '');
      if (!/^(md5|sha-?\d*)/i.test(name) || holds(fn, SLOW)) return;
      if (isAboutPassword || fn.params.some((p) => PASSWORD.test(p.name)) || holds(fn, /\b\w*pass\w*(?:[\s)]*\.\s*(?:getBytes|GetBytes|to_s)|\s*\))|\(\s*\w*[pP]ass(?:word|wd)?\s*[,)]/)) hit('fast-password-hash', line(v), 'likely', `Uses ${name}`);
      return;
    }
    if (!isAboutPassword) return;
    const own = ownOf(v, n);
    if (!own || own.endLine - own.line > 40) return;
    const inside = codeOf(own);
    const kind = /\b(md5|sha-?(?:1|224|256|384|512))\b/i.exec(inside)?.[1];
    if (kind && !SLOW.test(inside) && !own.params.some((p) => PASSWORD.test(p.name))) hit('fast-password-hash', line(v), 'likely', `${step.name}() uses ${kind}`);
  }

  // The app's own function behind a call.
  function ownOf(v, n) {
    const found = app.find(v, n, fn, () => '');
    return found.length === 1 ? found[0] : null;
  }

  // Encoder.decode(user.password): then it was never hashed.
  function readBack(step, v) {
    if (!/^(?:decode|decrypt|unprotect|base64_?decode|decodeString)\w*$/i.test(step.name)) return;
    const [arg] = step.args.map((a) => a.find((x) => x.op === undefined)).filter(Boolean);
    if (!arg || !/^(?:\w*_)?(?:encoded|encrypted|stored|db|user|customer|hashed)?_?(?:password|passwd|pwd|pass)$/i.test(lastName(arg)) || !holds(fn, /\b\w*(?:user|customer|member|account|login|e-?mail)/i)) return;
    if (holds(fn, /smtp|key_?store|mail_?(?:server|host)|ldap/i) || (holds(fn, /jdbc|data_?source|connection_?string/i) && !holds(fn, /\bselect\b/i))) return; // The app needs those passwords itself.
    if (new RegExp(`\\b${lastName(arg).replace(/\W/g, '')}\\b\\s*=[^;\\n]*(?:[cC]ookie|[cC]onfig)`).test(text)) return;
    hit('plain-text-password', line(v), 'likely', 'Saved passwords can be turned back into plain text');
  }

  // new Cookie(COOKIE_NAME, value): the name is a constant.
  function named(arg) {
    const last = arg?.length === 1 ? lastName(arg[0]) : '';
    const text = /^[A-Z]\w+$/.test(last) ? constantOf(app, last, fn.cls) : null;
    return typeof text === 'string' ? text : '';
  }

  // --- Cookies, above all those that keep someone logged in ---
  function cookies(path, step, v) {
    const { args } = step;
    openCookies(path, args, v);
    const name = args[0]?.[0]?.kind === 'text' ? plainOf(args[0][0].word) : named(args[0]);
    if (args[1] && /^\s*(?:""|null|nil|string\.Empty)\s*$/.test(textOf(info, args[1]))) return; // The cookie is taken away.
    const weak = (cookie, missing) => { if (missing.length && !(/^token$/i.test(cookie) && /csrf|xsrf/i.test(info.file.text))) hit('weak-login-cookie', line(v), 'confirmed', `The "${cookie}" cookie has no ${missing.join(', ')}`); };
    const without = (list) => list.filter(([, on]) => !on).map(([word]) => word);
    if (/^(?:java|kotlin)$/.test(lang) && /^(?:new )?Cookie\(\)$/.test(path) && LOGIN_COOKIE.test(name) && !/csrf|xsrf/i.test(name)) {
      if (holds(fn, /setMaxAge\(\s*0\s*\)|maxAge\s*=\s*0\b/)) return; // The cookie is taken away.
      weak(name, without([['HttpOnly', holds(fn, /setHttpOnly\((?!\s*false)|isHttpOnly\s*=\s*true/)], ['Secure', holds(fn, /setSecure\((?!\s*false)|\bsecure\s*=\s*true/)]]));
    } else if (/^(?:java|kotlin)$/.test(lang) && /^ResponseCookie\.from\(\)$/.test(path) && LOGIN_COOKIE.test(name)) {
      const whole = textOf(info, v);
      if (!/maxAge\(\s*0/.test(whole)) weak(name, without([['HttpOnly', /httpOnly\((?!\s*false)/.test(whole)], ['Secure', /secure\((?!\s*false)/.test(whole)]]));
    } else if (lang === 'csharp' && /(?:^|\.)Cookies\.Append\(\)$/.test(path) && LOGIN_COOKIE.test(name)) {
      weak(name, args[2] ? without([['HttpOnly', !holds(fn, /HttpOnly\s*=\s*false/) && (holds(fn, /HttpOnly\s*=/) || !holds(fn, /new CookieOptions/))], ['Secure', !holds(fn, /Secure\s*=\s*false/) && (holds(fn, /Secure\s*=/) || !holds(fn, /new CookieOptions/))]]) : ['HttpOnly', 'Secure']);
    } else if (lang === 'go' && /^new http\.Cookie\(\)$/.test(path)) {
      if (/\.AddCookie\(\s*&?\s*$/.test(info.text.slice(Math.max(0, v.s - 40), v.s))) return; // For a request that the app sends itself
      const part = (label) => { const a = args.find((x) => x.label === label); return a ? info.text.slice(a[0]?.s ?? a.s, a.e) : ''; };
      const cookie = /^"([^"]*)"$/.exec(part('Name'))?.[1] ?? '';
      if (!LOGIN_COOKIE.test(cookie) || /csrf/i.test(cookie) || /^(?:""|)$/.test(part('Value')) || /^-/.test(part('MaxAge'))) return;
      weak(cookie, without([['HttpOnly', (part('HttpOnly') || (/\.HttpOnly\s*=\s*(\w+)/.exec(text)?.[1] ?? 'false')) !== 'false'], ['Secure', (part('Secure') || (/\.Secure\s*=\s*(\w+)/.exec(text)?.[1] ?? 'false')) !== 'false']]));
    } else if (lang === 'go' && /^(?:c|ctx|gc)\.SetCookie\(\)$/.test(path) && args.length === 7 && LOGIN_COOKIE.test(name)) {
      if (!/^-|^""/.test(textOf(info, args[2][0] ?? v)) && args[2][0]?.op !== '-') weak(name, without([['HttpOnly', args[6][0]?.name !== 'false'], ['Secure', args[5][0]?.name !== 'false']]));
    }
  }

  // Any cookie with "secure" switched off. Login cookies are reported on their own.
  function openCookies(path, args, v) {
    const isOff = (a) => a?.length === 1 && a[0].kind === 'name' && a[0].name === 'false';
    let name = null;
    if (/\.(?:setSecure|secure)\(\)$/.test(path) && isOff(args[0]) && holds(fn, /[cC]ookie/) && (path.startsWith('ResponseCookie.') || !/^\w*(?:session|config|context)/i.test(path))) {
      const made = path.startsWith('ResponseCookie.') ? v.steps[0].args?.[0]?.[0] : null;
      name = made?.kind === 'text' ? plainOf(made.word) : new RegExp(`\\b${v.name.replace(/\W/g, '')}\\s*=\\s*(?:new\\s+)?[\\w.]*Cookie\\(\\s*"([^"\\n]*)"`).exec(text)?.[1] ?? '';
    } else if (/^new (?:[\w.]+\.)?(?:CookieOptions|HttpCookie)\(\)$|^new http\.Cookie\(\)$/.test(path)) {
      const off = args.find((a) => a.label === 'Secure');
      if (!isOff(off)) return;
      const own = args.find((a) => a.label === 'Name')?.[0];
      name = own?.kind === 'text' ? plainOf(own.word) : /Cookies\.Append\(\s*"([^"\n]*)"/.exec(text)?.[1] ?? '';
    }
    if (name !== null && !LOGIN_COOKIE.test(name)) hit('cookie-not-secure', line(v), 'confirmed', name ? `The "${name}" cookie` : undefined);
  }

  // Utils.setCookie(response, "username", name), where the app's own setCookie() makes a cookie that scripts can read.
  function cookieByHelper(step, v, n) {
    const at = step.args.findIndex((a) => a.length === 1 && a[0].kind === 'text');
    const name = at < 0 ? '' : plainOf(step.args[at][0].word);
    if (!/cookie/i.test(step.name) || !name || !(LOGIN_COOKIE.test(name) || unsignedCookie(name, ''))) return;
    const own = ownOf(v, n);
    const param = own?.params[at]?.name;
    if (!param || !new RegExp(MAKES_COOKIE[lang].source.replaceAll('NAME', param.replace(/\W/g, ''))).test(codeOf(own))) return;
    const value = step.args[at + 1] ? info.text.slice(step.args[at + 1].s, step.args[at + 1].e) : '';
    if (/^\s*(?:""|''|null|nil)?\s*$/.test(value)) return;
    if (unsignedCookie(name, `${value} ${codeOf(own)}`)) hit('login-cookie-not-signed', line(v), 'likely', `The "${name}" cookie can be changed in the browser`);
    else if (LOGIN_COOKIE.test(name) && !/[hH]ttp_?[oO]nly/.test(codeOf(own))) hit('weak-login-cookie', line(v), 'confirmed', `The "${name}" cookie has no HttpOnly`);
  }

  // --- Login tokens ---
  function tokens(path, step, v, n) {
    const whole = () => textOf(info, v);
    if (lang === 'java' || lang === 'kotlin') {
      if (/^Jwts\.builder\(\)$/.test(path) && /\.compact\(\)/.test(whole()) && !holds(fn, TOKEN_ENDS)) hit('jwt-no-expiry', line(v), 'likely', 'The token has no expiration');
      if (/^JWT\.create\(\)$/.test(path) && /\.sign\(/.test(whole()) && !holds(fn, TOKEN_ENDS)) hit('jwt-no-expiry', line(v), 'likely', 'The token has no withExpiresAt()');
      if (/^JWT\.decode\(\)$/.test(path) && !project.ask('checks java tokens', (code) => /JWT\.require\(|\.verify\(/.test(code))) hit('jwt-not-verified', line(v), 'likely', 'JWT.decode() only reads the token. Use JWT.require(…).build().verify()');
      if (/\.(?:parseClaimsJwt|parsePlaintextJwt|parseUnsecuredClaims|unsecured)\(\)$/.test(path)) hit('jwt-not-verified', line(v), 'likely', `${step.name}() accepts tokens without a signature`);
      if (/^JWTParser\.parse\(\)$|^SignedJWT\.parse\(\)$|^PlainJWT\.parse\(\)$/.test(path) && !holds(fn, /\.verify\(|process\(/) && !project.ask('checks nimbus tokens', (code) => /JWSVerifier|JWTProcessor|\.verify\(/.test(code))) hit('jwt-not-verified', line(v), 'likely', 'The signature is never checked');
    } else if (lang === 'csharp') {
      if (/\.(?:ReadJwtToken|ReadToken)\(\)$/.test(path) && !project.ask('checks csharp tokens', (code) => /ValidateToken|AddJwtBearer|TokenValidationParameters/.test(code))) hit('jwt-not-verified', line(v), 'likely', `${step.name}() only reads the token. Use ValidateToken()`);
      const makes = /^new (?:[\w.]+\.)?JwtSecurityToken\(\)$/.test(path) ? step.args.length > 1 : /^new (?:[\w.]+\.)?SecurityTokenDescriptor\(\)$/.test(path);
      if (makes && !holds(fn, /[eE]xpir|[lL]ifetime/)) hit('jwt-no-expiry', line(v), 'likely', 'The token has no "expires"');
    } else if (lang === 'go') {
      if (/\.ParseUnverified\(\)$/.test(path)) hit('jwt-not-verified', line(v), /[vV]alid|[vV]erif(?!ied\b)/.test(text.replace(/ParseUnverified/g, '')) ? 'potential' : 'likely', 'ParseUnverified() does not check the signature');
      if (/^jwt\.New(?:WithClaims)?\(\)$/.test(path) && holds(fn, /\.SignedString\(/) && !holds(fn, TOKEN_ENDS) && !app.infos.some((i) => i.package === info.package && i.lang === 'go' && /ExpiresAt\s*:|"exp"/.test(i.text))) hit('jwt-no-expiry', line(v), 'likely', 'The token has no "exp"');
    } else if (lang === 'ruby') {
      if (/^JWT\.decode\(\)$/.test(path) && step.args[2]?.[0]?.name === 'false') hit('jwt-not-verified', line(v), 'confirmed', 'JWT.decode(…, false) does not check the signature');
      if (/^JWT\.encode\(\)$/.test(path) && !holds(fn, TOKEN_ENDS) && !/\bexp:|:exp\b/.test(info.text)) hit('jwt-no-expiry', line(v), 'likely', 'The token has no "exp"');
    }
  }

  // getenv("JWT_SECRET") with a fixed value for when it is missing
  function fallback(path, step, v) {
    const text2 = (a) => (a?.length === 1 && a[0].kind === 'text' ? plainOf(a[0].word) : null);
    if (!/(?:^|\.)(?:getOrDefault|getProperty|GetValue|fetch|Getenv|getEnv|GetEnv|getenv|envOr\w*|EnvOr\w*|env|Env|lookupEnv|LookupEnv|GetEnvOrDefault|getEnvOrDefault|GetString)\(\)$/.test(path)) return;
    const key = text2(step.args[0]);
    const value = text2(step.args[1]);
    if (key && value) missing(key, value, v);
  }
  function missing(key, value, v) {
    const name = key.replace(/[^A-Za-z\d]+/g, '_');
    if (value.length < 3 || !/SECRET|JWT_?(?:KEY|SECRET)|TOKEN|PASSWORD|PRIVATE|API_?KEY|SIGNING/i.test(name) || /_?URL$|EXPIR|TTL|ISSUER|AUDIENCE|HEADER|PREFIX|ALGO/i.test(name)) return;
    hit('default-secret', line(v), 'confirmed', `Used when ${key} is missing`, [value]);
  }
  // ENV['SECRET'] || 'x', System.getenv("SECRET") ?: "x", config["Jwt:Key"] ?? "x"
  for (const s of statementsOf(fn)) if (s) for (const seq of listsIn(valuesOf(s, info))) seq.forEach((x, k) => {
    if (!/^(\?\?|\?:|\|\|)$/.test(x.op ?? '')) return;
    const [a, b] = [seq[k - 1], seq[k + 1]];
    if (!a || !b || a.op !== undefined || b.kind !== 'text' || !/ENV\b|getenv|GetEnvironmentVariable|[cC]onfig/.test(pathOf(a))) return;
    const step = a.steps.at(-1) ?? a;
    const key = (step.index ?? step.args)?.[0]?.[0];
    if (key?.kind === 'text') missing(plainOf(key.word), plainOf(b.word), a);
  });
  // secret := os.Getenv("JWT_SECRET"); if secret == "" { secret = "x" }
  if (lang === 'go') for (const m of text.matchAll(/\b(\w+)\s*:?=\s*os\.Getenv\("(\w+)"\)[\s\S]{0,80}?if\s+(?:len\(\1\)\s*==\s*0|\1\s*==\s*"")\s*\{\s*\1\s*=\s*"([^"]{3,})"/g)) missing(m[2], m[3], { s: startOf(fn) + m.index });
}

// Every list of values in a statement, also those inside brackets.
function listsIn(seq) {
  const out = [seq];
  each(seq, (v) => {
    for (const a of v.args ?? []) out.push(a);
    for (const step of v.steps) for (const a of [...(step.args ?? []), ...(step.index ?? [])]) out.push(a);
  });
  return out;
}
