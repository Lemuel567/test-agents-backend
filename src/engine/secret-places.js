// Places where a password or a key stands in code although no name next to it says so, such as the third value in new mysqli("localhost", "root", "…").
// Each of these functions takes a text and cover(value), and returns the text with the values covered.

// Name of a function → which of its values is secret, counted from 0. [1, 0] means: the second one, or the first one when there is no second. "last" means the last one.
const CALLS = new Map(Object.entries({
  // Databases and mail
  mysqli: 2, mysqli_connect: 2, mysql_connect: 2, mysql_pconnect: 2, mysqli_real_connect: 3, PDO: 2, oci_connect: 1, connect: 2, createConnection: 2, getConnection: 2, Sequelize: 2,
  ftp_login: 2, ldap_bind: 2, imap_open: 2, login: 1, PasswordAuthentication: 1, UsernamePasswordCredentials: 1, NetworkCredential: 1, PlainAuth: 2,
  // Accounts
  create_user: [2, 1], create_superuser: [2, 1], set_password: 0, setPassword: 0, password: 0, make_password: 0, check_password: 0, generate_password_hash: 0, check_password_hash: 1,
  password_hash: 0, password_verify: 0, hashSync: 0, compareSync: 0, bcrypt: 0, HashPassword: [1, 0], CreateAsync: 1, PasswordSignInAsync: 1, md5: 0, sha1: 0, sha2: 0, sha256: 0, crypt: 0,
  createUserWithEmailAndPassword: 'last', signInWithEmailAndPassword: 'last',
  // Keys
  createHmac: 1, createCipheriv: 1, createDecipheriv: 1, SecretKeySpec: 0, SymmetricSecurityKey: 0, HMACSHA256: 0, HMAC256: 0, HMAC384: 0, HMAC512: 0, HmacSHA256: 1, SignedString: 0, signWith: 'last', setSigningKey: 0, hmacShaKeyFor: 0,
  Fernet: 0, cookieParser: 0,
}));
// These names say something only together with what stands before them, such as jwt.sign(…).
const CALLS_ON = [
  [/^(?:jwt|jsonwebtoken|jose)$/i, /^(?:sign|verify|encode|decode)$/, 1], [/^(?:bcrypt|bcryptjs|argon2|Hash)$/i, /^(?:hash|compare|make|hashpw)$/, 0],
  [/^\w*encoder$/i, /^encode$/, 0], [/^(?:AES|DES|TripleDES|Password)$/, /^(?:new|create)$/, 0], [/^(?:AES|DES|TripleDES|Rabbit|RC4)$/, /^(?:encrypt|decrypt)$/, 1],
];
const CALL = /(?<!\w)(?:(\w{2,40})\s{0,3}(?:\.|->|::)\s{0,3})?(\w{3,40})\s{0,3}\(/g;
const LONGEST_CALL = 600;

// The values between the brackets of a call, as { from, to }
function valuesOf(text, start) {
  const values = [];
  let from = start;
  let depth = 0;
  let quote = '';
  const end = Math.min(text.length, start + LONGEST_CALL);
  for (let i = start; i < end; i++) {
    const c = text[i];
    if (quote) {
      if (c === '\\') i++;
      else if (c === quote) quote = '';
      else if (c === '\n' && quote !== '`') return values;
    } else if (c === '"' || c === "'" || c === '`') quote = c;
    else if ('([{'.includes(c)) depth++;
    else if (')]}'.includes(c) && depth) depth--;
    else if (!depth && (c === ',' || c === ')')) {
      values.push({ from, to: i });
      from = i + 1;
      if (c === ')') return values;
    }
  }
  return values;
}

// A text that is a value itself: "…", getenv("PASS") ?: "…", "…".getBytes(), []byte("…"). Not the name in getenv("PASS") or in $_POST["pw"].
const TEXT = /(["'`])((?:(?!\1)[^\\\n]|\\.){3,200})\1/g;
const IS_VALUE = /(?:^|[|?:+&]|\b(?:GetBytes|byte|from|encode|parse|parseHex|b|or|else))\s*\(?\s*$/;
const FIELD = /^(?:password|passwd|pwd|pass|pw|token|secret|sha\d+|utf-?8|hex|base64)$/i;

export function inCalls(text, cover) {
  const spots = [];
  for (const m of text.matchAll(CALL)) {
    const [whole, on = '', name] = m;
    const place = CALLS.get(name) ?? CALLS_ON.find(([what, does]) => what.test(on) && does.test(name))?.[2];
    if (place === undefined) continue;
    const values = valuesOf(text, m.index + whole.length);
    const value = place === 'last' ? values.at(-1) : [place].flat().map((n) => values[n]).find(Boolean);
    if (!value) continue;
    const inside = text.slice(value.from, value.to);
    for (const t of inside.matchAll(TEXT)) {
      // Form::password("password") only names a field.
      if (!IS_VALUE.test(inside.slice(0, t.index)) || (name === 'password' && FIELD.test(t[2]))) continue;
      const from = value.from + t.index + 1;
      spots.push({ from, to: from + t[2].length });
    }
  }
  return replaceAt(text, spots, cover);
}

function replaceAt(text, spots, cover) {
  let out = '';
  let at = 0;
  for (const { from, to } of spots.sort((a, b) => a.from - b.from)) {
    if (from < at) continue;
    out += text.slice(at, from) + cover(text.slice(from, to));
    at = to;
  }
  return out + text.slice(at);
}

// Each of them has the value in its second group, between what stands before and after it.
const BESIDE = [
  // pass: "…", adminPass = "…", DB_PASS = "…", $_POST["pw"] == "…". Not "bypass" or "compass".
  /((?:(?<!by|com|sur|tres|over|under)pass(?:code|phrase|key|wort)?|(?<![a-z])(?:pw|pin(?:[_-]?code)?))\d?["'`]?[\])]?\s{0,20}(?:\?:|[:=]>?|\|\||\?\?|or\b|[!=]==?)\s{0,20}["'`])((?![^"'`\s]{0,40}fail)[^"'`\s]{3,200})(["'`])(?![^\n]{0,80}\bfail)/gi,
  // getenv("DB_PASS", "…")
  /(\(\s{0,5}["'][\w.-]{0,60}(?<!by|com)pass["']\s{0,5},\s{0,5}["'])([^"'\s]{3,200})(["'])/gi,
  // USERS = { "admin": "…1", "guest": "…2" }. Not { "admin": "/admin/start", "guest": "Visitor" }.
  /(?<!\?\s{0,5})(["'](?:admin|administrator|root|superadmin|manager|teacher|student|staff|user|test|demo|guest)\d{0,4}["']\s{0,5}(?::|=>)\s{0,5}["'])((?!\/|https?:)(?=[^"'\s]{0,60}\d)[^"'\s]{3,200}|(?:password|admin|secret|root|letmein|qwerty|welcome)(?=["']))(["'])/gi,
  // The word "password" next to a value without letters or with less than four signs, such as password: "123"
  /((?:password|passwd|pwd)["'`]?\]?\s{0,20}(?:[:=]>?|[!=]==?)\s{0,20}["'`])([^"'`\s]{1,3})(["'`])/gi,
  // A number that opens something: PIN = 1234
  /((?:(?<![A-Za-z])(?:pin|PIN)|(?<![A-Z])Pin)(?:[_-]?(?:code|CODE|Code))?["'`]?\]?\s{0,20}(?:[:=]>?|[!=]==?)\s{0,20}["'`]?)(\d{3,12})(?!\d)()/g,
  // define("DB_PASS", "…")
  /(\bdefine\(\s{0,20}["']\w{0,60}(?:PASS|PW|PWD|SECRET|KEY|TOKEN)\w{0,60}["']\s{0,20},\s{0,20}["'])([^"'\n]{3,200})(["'])/gi,
  // user == "admin" && word == "…1". Not role != "admin" && role != "teacher".
  /([=(]\s{0,5}["'](?:admin|root|administrator)["']\)?\s{0,20}(?:&&|and\b)[^\n"']{1,80}(?:[!=]==?|\.equals\()\s{0,5}["'])((?=[a-z_-]{0,60}[^a-z_\s"'-])[^"'\n]{3,200}|(?:password|secret|letmein|qwerty|welcome)(?=["']))(["'])/gi,
  // "app:…@tcp(127.0.0.1:3306)/shop"
  /(["'`][\w.-]{1,64}:)([^@"'`\s/]{1,200})(@(?:tcp|udp|unix)?\()/g,
  // IDENTIFIED BY '…' and LOGIN PASSWORD '…'
  /(\b(?:identified\s{1,5}(?:with\s{1,5}\S{1,60}\s{1,5})?(?:by|as)|password)\s{1,5}["'])([^"'\n]{1,200})(["'])/gi,
  // <password>…</password> and <property name="connection.password">…</property>
  /(<(?:[\w:.-]{0,60}password|\w{1,40}\s[^<>]{0,100}\b(?:name|key)=["'][\w.-]{0,80}password["'])[^<>]{0,60}>\s{0,10})([^<>\s{}$]{1,200})(\s{0,10}<\/)/gi,
  // <input type="password" value="…">
  /(<input\b[^<>]{0,400}?\btype=["']?password\b[^<>]{0,400}?\bvalue=["'])([^"'<>{}$]{1,200})(["'])/gi,
  /(<input\b[^<>]{0,400}?\bvalue=["'])([^"'<>{}$]{1,200})(["'][^<>]{0,400}?\btype=["']?password\b)/gi,
  // Commands
  /(\b(?:mysql|mysqldump|mysqladmin|mariadb)\b[^\n|;]{0,200}?\s-p)([^\s"'`$]{2,200})()/g,
  /(\bsshpass\s{1,5}-p\s{0,5}["']?)([^\s"'`$]{2,200})()/g,
  /(\bcurl\b[^\n]{0,200}?\s(?:-u|--user)\s{1,5}["']?[\w.@-]{1,64}:)([^\s"'`$]{2,200})()/g,
  /(\b(?:PGPASSWORD|MYSQL_PWD|SSHPASS)=["']?)([^\s"'`$]{2,200})()/g,
];
// "Server=db;User Id=app;Password=…;", "dbname=shop password=…" and "?user=app&password=…", inside of a text. Outside of it, password = … is ordinary code.
const IN_TEXT = /(?<![\w-])((?:password|passwd|pwd|pass)\s{0,3}=\s{0,3})(?![:?@$%{<[])([^;\s"'`<>{}$%&()\\]{1,200})(?!\()/gi;
// Asked for one place after the other, it goes through the text only once.
function quotesOf(text) {
  let i = 0;
  let quote = '';
  return (at) => {
    for (; i < at; i++) {
      const c = text[i];
      if (c === '\\') i++;
      else if (c === '\n') quote = '';
      else if (quote ? c === quote : c === '"' || c === "'" || c === '`') quote = quote ? '' : c;
    }
    return Boolean(quote);
  };
}

export function besideNames(text, cover) {
  const out = BESIDE.reduce((now, re) => now.replace(re, (_, before, value, after) => before + cover(value) + after), text);
  const isInQuotes = quotesOf(out);
  return out.replace(IN_TEXT, (whole, before, value, at) => (isInQuotes(at) ? before + cover(value) : whole));
}

// README files often name an account to try the app with. People write it in many ways: "Password: …", "admin / …", or as a table.
const SAID = /((?<![\w-])(?:password|passwort|passcode|pass|pwd|pw|pin)[\s*_`"')]{0,4}(?:[:=]|→|->)[\s*_`"']{0,6})([^\s|`*"'<>,;()]{3,200})/gi;
const SAID_IS = /((?<![\w-])(?:password|passwort|passcode|pin)\s{1,3}is[\s:]{1,3}[*_`"']{0,3})([^\s|`*"'<>,;()]{3,200})/gi;
const PAIR = /((?<![\w-])(?:admin|administrator|root|user|demo|guest|teacher|student|test|manager|staff|[\w.+-]{1,64}@[\w.-]{1,80})[\s*_`"']{0,4}[/|:][\s*_`"']{0,4})(?![\w.+-]{1,64}@)([^\s|`*"'<>,;()/]{3,200})/gi;
const ABOUT_ACCOUNTS = /password|passwort|passcode|credential|log[ -]?in|sign[ -]?in|account|\bdemo\b|@[\w-]{1,60}\.\w{2,12}[\s*_`"')]{0,4}[/|:]/i;
const LIKE_A_PASSWORD = /(?<![\w./@:#%?&=-])(?!#)(?=[^\s|`*"'<>,;()/.:=]{0,40}[A-Za-z])(?=[^\s|`*"'<>,;()/.:=]{0,40}\d)[^\s|`*"'<>,;()/.:=[\]{}]{5,40}(?![\w./:%?&=])/g;
// Not only small letters: with a digit, a sign or a capital letter in the middle. Or a word that many people take.
const UNUSUAL = /\d|[^\w\s.!?:-]|[a-z][A-Z]|^(?:password|secret|admin|root|letmein|qwerty|welcome|changeme|test|guest|demo)$/;
const KNOWN_WORD = /^(?:sha-?\d+|md5|oauth-?\d*|base-?64|argon2\w*|bcrypt\w*|pbkdf2|scrypt|html5?|css3?|es\d+|utf-?8|http2|web3|php\d*|node\d*|python\d*|java\d*|mysqli?\d*|postgres\w*|sqlite3?|vue\d*|h2|s3|ec2|\d+(?:st|nd|rd|th|px|rem|ms|kb|mb|gb|min|sec|days?|hours?|minutes?|chars?|characters?)|\d+-[a-z]+|(?:step|port|table|figure|day|week|chapter|version|v)\d+)$/i;
const PLAIN_WORD = /^(?:hash\w*|reset\w*|protect\w*|required|optional|must|should|and|or|the|your|you|stored|encrypted|forg\w+|chang\w+|string|varchar|text|field|login|email|username|user|users|page|form|not|never|always|only|secure\w*|at|min\w*|max\w*|valid\w*|confirm\w*|visib\w+|strength|input|same|sent|set|used|checked|wrong|incorrect|correct|too|empty|missing|with|for|from|to|in|on|of|by|be)$/i;

export function inProse(text, cover) {
  let column = -1; // Where a table keeps its passwords
  let near = 0; // How many of the next lines may still be about accounts
  return text.split('\n').map((line) => {
    if (/^\s*\|/.test(line)) {
      const cells = line.split('|');
      const at = cells.findIndex((c) => /^\W*(?:password|passwort|pass|pwd)\W*$/i.test(c));
      if (at >= 0) column = at;
      else if (column >= 0 && cells[column] && /\w/.test(cells[column])) {
        cells[column] = cells[column].replace(/[^\s`*"']+/g, cover);
        return cells.join('|');
      }
    } else column = -1;
    near = ABOUT_ACCOUNTS.test(line) ? 4 : near - 1;
    if (near < 0) return line;
    const put = (_, before, value) => before + (PLAIN_WORD.test(value.replace(/[.!?:]+$/, '')) ? value : cover(value));
    const putUnusual = (whole, before, value) => (UNUSUAL.test(value) || /[*_`"']$/.test(before) ? put(whole, before, value) : whole);
    return line.replace(SAID, put).replace(SAID_IS, putUnusual).replace(PAIR, (whole, before, value) => (UNUSUAL.test(value) ? put(whole, before, value) : whole))
      .replace(LIKE_A_PASSWORD, (word) => (KNOWN_WORD.test(word) ? word : cover(word)));
  }).join('\n');
}
