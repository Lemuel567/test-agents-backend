// PHP: follows form values and link values through each file, statement by statement.
import { looksLikeSecret, SECRET_FIELD } from '../secret-shapes.js';
import { brief, callsIn, CODE_WORD, SQL, SQL_CASE, VALUE_SPOT } from './reading.js';

const SOURCE = /\$_(GET|POST|REQUEST|COOKIE|FILES)\b(?:\s*\[\s*['"]?[\w-]+['"]?\s*\])*|\$_SERVER\s*\[\s*['"](?:PHP_SELF|REQUEST_URI|QUERY_STRING|HTTP_\w+|PATH_INFO)['"]\s*\]|(?:\$request|request\(\))->(?:input|get|query|post|all|cookie)\(\s*(?:['"][\w.-]*['"])?|php:\/\/input|\bInput::(?:get|all)\(\s*(?:['"][\w.-]*['"])?/;
const NUMBER = /^(intval|floatval|abs|count|strlen|sizeof|round|floor|ceil|boolval|is_\w+|isset|empty|md5|sha1|hash|crc32|password_hash|password_verify|date|strtotime|time|bin2hex|random_int|random_bytes|in_array|array_key_exists|filter_var|filter_input|ctype_\w+|preg_match|strcmp|hash_equals|uniqid|number_format)$/;
const FOR_SQL = /(^|->|::)(mysqli_real_escape_string|real_escape_string|escape_string|quote|esc_sql|prepare|pg_escape_\w+|mysql_real_escape_string|addslashes|sqlite_escape_string|escapeString)$/;
const FOR_HTML = /^(htmlspecialchars|htmlentities|strip_tags|e|esc_html|esc_attr|esc_url|esc_textarea|wp_kses\w*|json_encode|urlencode|rawurlencode|h|nl2br_safe|sanitize_\w+|clean\w*|xss_clean)$/i;
const FOR_FILE = /^(basename|realpath|pathinfo|preg_replace)$/;
const FOR_SHELL = /^(escapeshellarg|escapeshellcmd)$/;
const PASSWORD = /pass(word|wd|_word)?|pwd|passwort|motdepasse/i;

// Keeps only the PHP parts of a file. Everything else becomes spaces, so positions stay the same.
export function phpOnly(text) {
  if (!/<\?(php|=)/i.test(text)) return text.replace(/[^\n]/g, ' ');
  let out = '';
  let at = 0;
  for (const m of text.matchAll(/<\?(?:php\b|=)([\s\S]*?)(?:\?>|$(?![\s\S]))/gi)) {
    out += text.slice(at, m.index).replace(/[^\n]/g, ' ');
    const isEcho = m[0].startsWith('<?=');
    const open = isEcho ? 3 : 5;
    const closes = m[0].endsWith('?>');
    out += isEcho ? '  =' : '     ';
    out += m[0].slice(open, closes ? -2 : undefined) + (closes ? '; ' : '');
    at = m.index + m[0].length;
  }
  return out + text.slice(at).replace(/[^\n]/g, ' ');
}

// Splits code into statements, without comments. `bare` has plain text blanked but keeps variables inside double quotes.
export function statements(text) {
  const out = [];
  let i = 0;
  let line = 1;
  let current = null;
  let depth = 0;
  let level = 0;
  const start = () => (current ??= { line, code: '', bare: '', strings: [], level });
  const push = (c, bare = c) => {
    if (!current && /\s/.test(c)) return;
    start();
    current.code += c;
    current.bare += bare;
  };
  const finish = (end) => {
    if (current?.code.trim()) out.push({ ...current, end });
    current = null;
  };
  while (i < text.length) {
    const c = text[i];
    const two = text.slice(i, i + 2);
    if (two === '//' || (c === '#' && text[i + 1] !== '[')) {
      while (i < text.length && text[i] !== '\n') i++;
      continue;
    }
    if (two === '/*') {
      const close = text.indexOf('*/', i + 2);
      const stop = close < 0 ? text.length : close + 2;
      line += text.slice(i, stop).split('\n').length - 1;
      i = stop;
      continue;
    }
    if (c === '"' || c === "'" || c === '`') {
      start();
      const from = current.code.length;
      push(c);
      i++;
      while (i < text.length && text[i] !== c) {
        if (text[i] === '\\') {
          push(text.slice(i, i + 2), '  ');
          i += 2;
          continue;
        }
        if (text[i] === '\n') line++;
        const variable = c !== "'" ? /^(\{\s*)?\$\w+(?:\[['"]?[\w-]*['"]?\]|->\w+)*(\s*\})?/.exec(text.slice(i, i + 80)) : null;
        if (variable) {
          push(variable[0]);
          i += variable[0].length;
        } else {
          push(text[i], text[i] === '\n' ? '\n' : ' ');
          i++;
        }
      }
      push(c);
      i++;
      current.strings.push({ start: from, end: current.code.length, quote: c, value: current.code.slice(from + 1, -1) });
      continue;
    }
    if (c === '\n') line++;
    if (c === '(' || c === '[') depth++;
    if (c === ')' || c === ']') depth = Math.max(0, depth - 1);
    if (c === ';' && depth === 0) {
      push(c);
      finish(';');
    } else if (c === '{') {
      push(c);
      finish('{');
      level++;
      depth = 0;
    } else if (c === '}') {
      finish('}');
      level = Math.max(0, level - 1);
      out.push({ line, code: '}', bare: '}', strings: [], level, end: '}' });
    } else push(c);
    i++;
  }
  finish('');
  return out;
}

export default {
  id: 'code-php',
  surface: 'PHP code',
  fields: ['security', 'privacy', 'reliability', 'quality'],
  notApplicable: 'The app has no PHP code.',
  applies: (project) => project.files.some((f) => f.lang === 'php'),

  async run({ project, report }) {
    const files = project.files.filter((f) => f.lang === 'php' && !f.isTest);
    for (const file of files) checkFile(file, project, report);
    checkForms(files, report);
  },
};

function checkFile(file, project, report) {
  const hit = (rule, line, certainty, note, secrets) => report({ rule, file: file.path, line, certainty, note, secrets });
  const list = statements(phpOnly(file.text));
  const whole = list.map((s) => s.code).join('\n');
  let tainted = new Map();
  const saved = [];
  let hashes = /password_hash|password_verify|Hash::|bcrypt/i.test(whole);
  hashes ||= project.hashesPasswords;

  // Where a value comes from, when nothing on the way makes it safe for `use`.
  const taintOf = (expression, use, written = expression) => {
    let text = expression;
    for (let round = 0; round < 10; round++) {
      const safe = callsIn(text, /./).find((c) => NUMBER.test(c.name) || (use === 'sql' && FOR_SQL.test(c.name)) || (use === 'html' && FOR_HTML.test(c.name)) || (use === 'file' && FOR_FILE.test(c.name)) || (use === 'shell' && FOR_SHELL.test(c.name)));
      if (!safe) break;
      text = `${text.slice(0, safe.index)} SAFE ${text.slice(safe.end)}`;
    }
    text = text.replace(/\((int|integer|float|double|bool|boolean)\)\s*\$[\w[\]'">-]+/gi, ' SAFE ');
    const direct = SOURCE.exec(text);
    if (direct) return brief((SOURCE.exec(written) ?? direct)[0], 45);
    for (const m of text.matchAll(/\$(\w+)/g)) {
      const t = tainted.get(m[1]);
      if (t && !t.safeFor.has(use)) return t.from;
    }
    return null;
  };
  const checked = (expression) => [...expression.matchAll(/\$(\w+)(?:\[['"](\w+)['"]\])?/g)].some((m) => {
    const v = m[2] ? `\\$${m[1]}\\[['"]${m[2]}['"]\\]` : `\\$${m[1]}\\b`;
    return new RegExp(`(in_array|is_numeric|ctype_\\w+|array_key_exists|preg_match)\\([^;]*${v}|switch\\s*\\(\\s*${v}`).test(whole);
  });

  for (let i = 0; i < list.length; i++) {
    const s = list[i];
    const { code, bare, line } = s;
    if (/^\s*(?:(?:public|private|protected|static|final|abstract)\s+)*function\b/.test(code) && s.end === '{') {
      saved.push({ level: s.level, tainted });
      tainted = new Map();
    }
    if (code === '}' && saved.length && s.level === saved.at(-1).level) tainted = saved.pop().tainted;

    checkQueries(s, taintOf, checked, hit);

    const html = (expression, written) => {
      const from = taintOf(expression, 'html', code);
      if (from) hit('xss-from-input', line, 'likely', `${from} is written into the page`);
      else {
        const field = /\$\w*(?:row|data|result|item|post|comment|user|record|product|fetch)\w*(?:\[['"](\w+)['"]\]|->(\w+))/i.exec(written.replace(new RegExp(`(?:htmlspecialchars|htmlentities|strip_tags|intval|esc_\\w+|number_format|date|e|h)\\([^)]*\\)`, 'g'), ''));
        if (field && /name|title|comment|desc|message|content|text|body|email|address|bio|subject|note|review/i.test(field[1] ?? field[2])) hit('html-from-variable', line, 'potential', `${brief(field[0])} is shown without htmlspecialchars()`);
      }
    };
    const echo = /^\s*(?:echo|print|=)\s*\(?([\s\S]+)$/.exec(bare);
    if (echo && !/header\(\s*['"]content-type:\s*(application\/json|text\/plain)/i.test(whole)) html(echo[1], code);

    const include = /^\s*(?:include|require)(?:_once)?\b\s*\(?([\s\S]+)$/.exec(bare);
    if (include) {
      const from = taintOf(include[1], 'file', code);
      if (from && !checked(include[1])) hit('file-include-input', line, 'likely', `${from} decides which file is run`);
    }
    for (const c of callsIn(bare, /^(exec|shell_exec|system|passthru|popen|proc_open|pcntl_exec)$/)) {
      const from = taintOf(c.inside, 'shell', code);
      if (from) hit('command-injection', line, 'likely', `${from} goes into the command`);
      else if (/\$\w+/.test(c.inside.replace(/escapeshell\w+\([^)]*\)/g, '')) && !checked(c.inside)) hit('command-string-building', line, 'potential', `${brief(c.inside)} is run as a command`);
    }
    for (const q of s.strings) if (q.quote === '`' && /\$/.test(q.value)) hit(taintOf(q.value, 'shell') ? 'command-injection' : 'command-string-building', line, taintOf(q.value, 'shell') ? 'likely' : 'potential');
    for (const c of callsIn(bare, /^(eval|assert|create_function)$/)) {
      const from = taintOf(c.inside, 'code', code);
      if (from) hit('code-from-input', line, 'likely', `${from} is run as code`);
      else if (c.name !== 'assert' && /\$/.test(c.inside)) hit('code-from-text', line, 'likely', `${brief(c.inside)} is run as code`);
    }
    for (const c of callsIn(bare, /^unserialize$/)) if (!/allowed_classes/.test(code)) hit('unsafe-deserialization', line, taintOf(c.inside, 'code', code) ? 'likely' : 'potential', 'unserialize() can run code hidden in the data. Use json_decode()');
    for (const c of callsIn(bare, /^(file_get_contents|fopen|readfile|file|unlink|file_put_contents|show_source|highlight_file|copy|rename|curl_init|get_headers|simplexml_load_file)$/)) {
      const from = taintOf(c.args[0] ?? '', 'file', code);
      if (!from || checked(c.args[0] ?? '') || /realpath|str_starts_with|\.\.\//.test(whole)) continue;
      if (/^(curl_init|get_headers)$/.test(c.name)) hit('ssrf', line, 'likely', `${from} decides which address is opened`);
      else if (!/^\$_FILES/.test(from)) hit('path-traversal', line, 'likely', `${from} decides which file is opened`);
    }
    if (/CURLOPT_URL\s*,/.test(bare)) {
      const from = taintOf(bare.slice(bare.indexOf('CURLOPT_URL') + 12), 'url', code);
      const literal = /CURLOPT_URL\s*,\s*["']https?:\/\/[^/"'$]+\//i.test(code);
      if (from && !literal) hit('ssrf', line, 'likely', `${from} decides which address is opened`);
    }
    if (/CURLOPT_SSL_VERIFY(PEER|HOST)\s*(,|=>)\s*(false|0)\b/i.test(code) || /['"]verify['"]\s*=>\s*false/i.test(code)) hit('tls-check-off', line, 'confirmed');

    const move = /\bheader\s*\(\s*(["'])location:/i.exec(code);
    if (move) {
      const rest = bare.slice(code.toLowerCase().indexOf('location:'));
      const from = taintOf(rest, 'url', code);
      if (from && !/location:\s*[^"'$\s.]+\?/i.test(code) && !/PHP_SELF|REQUEST_URI|HTTP_REFERER|HTTP_HOST/.test(from) && !checked(rest)) hit('open-redirect', line, 'likely', `${from} decides where visitors are sent`);
      checkExit(list, i, hit);
    }

    for (const c of callsIn(bare, /^mysql_(connect|query|fetch_\w+|select_db|num_rows|real_escape_string|error|pconnect|result)$/)) hit('removed-function', line, 'confirmed', `${c.name}()`);
    for (const c of callsIn(code, /^(mysqli_connect|mysqli|PDO|mysql_connect|mysqli_real_connect|pg_connect)$/)) checkConnection(c, line, hit);
    if (/\b(display_errors)['"]?\s*,\s*['"]?(1|on|true|E_ALL)/i.test(code)) hit('error-details-leak', line, 'likely', 'display_errors shows PHP errors to every visitor');
    if (/\b(die|exit|echo|print)\b[\s\S]*(mysqli_error|mysql_error|->error\b|mysqli_connect_error|->connect_error|getMessage\(\)|errorInfo\()/.test(code)) hit('error-details-leak', line, 'confirmed', 'Database errors are shown to visitors');
    if (/^\s*extract\s*\(\s*\$_(GET|POST|REQUEST)/.test(code)) hit('mass-assignment', line, 'confirmed', 'extract() lets visitors set any variable');
    for (const c of callsIn(bare, /(^|::|->)(create|update|fill|insert|forceCreate)$/)) if (/\$request->all\(\)|request\(\)->all\(\)|Input::all\(\)/.test(c.inside)) hit('mass-assignment', line, 'likely', 'The whole request is passed on');
    if (/\$guarded\s*=\s*(\[\s*\]|array\(\s*\))/.test(code)) hit('mass-assignment', line, 'likely', '$guarded = [] lets every field be filled in');
    for (const c of callsIn(code, /^(md5|sha1|crypt)$/)) if (PASSWORD.test(c.inside)) hit('fast-password-hash', line, 'likely', `Uses ${c.name}()`);
    const fast = /\bhash\s*\(\s*['"](md5|sha1|sha256|sha512)['"]\s*,[^)]*pass/i.exec(code);
    if (fast) hit('fast-password-hash', line, 'likely', `Uses ${fast[1]}`);
    const compare = /(\$\w+(?:\[['"]\w+['"]\]|->\w+)*)\s*(?:===?|!==?)\s*(\$\w+(?:\[['"]\w+['"]\]|->\w+)*)/.exec(code);
    if (compare && !hashes && compare.slice(1, 3).every((x) => /(^\$|['"]|->)(?:user_?|db_?|stored_?|my)?(password|passwd|pwd|pass)\b/i.test(x)) && !/md5|sha1/.test(whole) && compare[1] !== compare[2]) hit('plain-text-password', line, 'likely', brief(compare[0], 60));
    const setCookie = callsIn(code, /^setcookie$/)[0];
    if (setCookie && /token|sess|auth|login|user|remember/i.test(setCookie.args[0] ?? '') && !/httponly/i.test(code) && setCookie.args[6] !== 'true') hit('weak-login-cookie', line, 'confirmed', `${brief(setCookie.args[0])} can be read by scripts`);

    const assignment = /^\s*(?:if\s*\(\s*|return\s+)?\$(\w+)(?:\[[^\]]*\])?\s*(\.?=)(?![=>])\s*([\s\S]+)$/.exec(bare);
    if (assignment) {
      const [, name, operator, value] = assignment;
      const real = code.slice(code.length - value.length);
      if (CODE_WORD.test(name) && /\b(rand|mt_rand|uniqid|lcg_value|str_shuffle)\s*\(/.test(value)) hit('predictable-token', line, 'likely', `"$${name}" comes from ${/\b(rand|mt_rand|uniqid|lcg_value|str_shuffle)/.exec(value)[1]}()`);
      const literal = /^(["'])([^"'$]*)\1\s*;?\s*$/.exec(real);
      if (literal && SECRET_FIELD.test(name) && looksLikeSecret(literal[2], name)) hit('hardcoded-secret', line, 'likely', `The value of "$${name}" is written out`, [literal[2]]);
      const uses = ['sql', 'html', 'file', 'shell', 'code', 'url'];
      const safeFor = new Set(uses.filter((u) => !taintOf(value, u, code)));
      const from = checked(value) ? null : uses.map((u) => taintOf(value, u, code)).find(Boolean);
      const inHtml = s.strings.some((q, k) => /<[a-z][^>]*>/i.test(q.value) && holesOf(s, k).some((h) => taintOf(h.expression, 'html', h.expression)));
      if (from && inHtml) hit('xss-from-input', line, 'likely', `${from} is joined into HTML`);
      if (from) tainted.set(name, { from, safeFor });
      else if (operator === '=') tainted.delete(name);
    }
    const each = /^\s*foreach\s*\(\s*([\s\S]+?)\s+as\s+(?:\$\w+\s*=>\s*)?\$(\w+)/.exec(bare);
    if (each && taintOf(each[1], 'sql', code)) tainted.set(each[2], { from: taintOf(each[1], 'sql', code), safeFor: new Set() });
  }

  for (const m of whole.matchAll(/define\(\s*['"](\w*(?:PASS(?:WORD)?|SECRET\w*|API_?KEY|TOKEN|_KEY|_SALT))['"]\s*,\s*['"]([^'"]{4,})['"]/g)) {
    if (!looksLikeSecret(m[2], m[1])) continue;
    const index = file.text.indexOf(m[0]);
    hit('hardcoded-secret', index < 0 ? 1 : file.lineAt(index), 'likely', `The value of "${m[1]}" is written out`, [m[2]]);
  }
  if (/move_uploaded_file/.test(whole) && !/pathinfo|mime_content_type|finfo_|getimagesize|in_array|allowed|exif_imagetype/i.test(whole)) hit('upload-unrestricted', file.lineAt(Math.max(0, file.text.indexOf('move_uploaded_file'))), 'likely', 'The type of the file is never checked');
}

// The values inside a text or joined to it with dots: { expression, before }.
function holesOf(s, k) {
  const q = s.strings[k];
  const holes = [];
  if (q.quote !== "'") for (const m of q.value.matchAll(/\{?\$\w+(?:\[['"]?[\w-]*['"]?\]|->\w+(?:\(\))?)*\}?/g)) holes.push({ expression: m[0], before: q.value.slice(0, m.index) });
  const ahead = /(\$\w+(?:\[[^\]]*\]|->\w+)*)\s*\.\s*$/.exec(s.bare.slice(0, q.start));
  if (ahead) holes.push({ expression: ahead[1], before: '' });
  let before = q.value;
  let at = q.end;
  for (let n = k; n < s.strings.length; n++) {
    const next = s.strings[n + 1];
    const between = s.bare.slice(at, next?.start ?? s.bare.length);
    if (!/^\s*\./.test(between)) break;
    const expression = between.replace(/^\s*\.\s*|\s*\.\s*$/g, '').replace(/[;)]\s*$/, '');
    if (/\$|\(/.test(expression)) holes.push({ expression, before });
    if (!next || !/\.\s*$/.test(between)) break;
    if (next.quote !== "'") for (const m of next.value.matchAll(/\{?\$\w+(?:\[['"]?[\w-]*['"]?\]|->\w+)*\}?/g)) holes.push({ expression: m[0], before: next.value.slice(0, m.index) });
    before = next.value;
    at = next.end;
  }
  return holes;
}

function checkQueries(s, taintOf, checked, hit) {
  for (let k = 0; k < s.strings.length; k++) {
    const q = s.strings[k];
    if (!SQL.test(q.value) || !SQL_CASE.test(q.value)) continue;
    const holes = holesOf(s, k);
    if (!holes.length) continue;
    const bad = holes.map((h) => ({ h, from: taintOf(h.expression, 'sql', h.expression) })).find((x) => x.from && !checked(x.h.expression));
    if (bad) hit('sql-injection', s.line, 'likely', `${bad.from} goes into the query`);
    else {
      const weak = holes.find((h) => VALUE_SPOT.test(h.before) && /\$/.test(h.expression) && !/\b(int|intval|float|md5|sha1|escape|quote|password_hash|hash)\w*\s*\(|\((int|float)\)/i.test(h.expression) && !checked(h.expression) && taintOf(h.expression, 'code') === null);
      if (weak && !/^\s*\{?\$(id|\w+_id|limit|offset|start|count|page|total|table|prefix|wpdb)\b/i.test(weak.expression)) hit('sql-string-building', s.line, 'potential', `${brief(weak.expression)} is joined into the query`);
    }
  }
}

// A login check that sends people away but lets the rest of the page run.
function checkExit(list, i, hit) {
  const s = list[i];
  let k = i + 1;
  while (list[k] && /^\s*(\$|session_|setcookie|echo)/.test(list[k].code) && list[k].level === s.level) k++;
  if (/^\s*(exit|die|return)\b/.test(list[k]?.code ?? '') || /\b(exit|die)\b/.test(s.code)) return;
  const opener = [...list.slice(0, i)].reverse().find((x) => x.end === '{' && x.level < s.level) ?? (/^\s*if\b/.test(s.code) ? s : null);
  if (opener && /\$_SESSION|\$_COOKIE|is_logged|logged_in|auth/i.test(opener.code) && /!|empty|==\s*(false|null|''|"")|isset/.test(opener.code) && !/^\s*if\s*\(\s*isset\(\s*\$_SESSION/.test(opener.code)) hit('redirect-without-exit', s.line, 'confirmed');
}

function checkConnection(c, line, hit) {
  const text = (x) => /^(["'])([^"'$]*)\1$/.exec(x ?? '')?.[2];
  const user = text(c.args[1]);
  const password = text(c.args[2]);
  if (user === undefined || password === undefined) return;
  if (password === '') {
    if (user === 'root') hit('db-no-password', line, 'confirmed');
  } else hit('hardcoded-secret', line, 'confirmed', 'The database password is written out', [password]);
}

// Forms that change data in an app with logins, and no sign of a one-time token anywhere.
function checkForms(files, report) {
  const all = files.map((f) => f.text).join('\n');
  if (!/\$_SESSION/.test(all) || /csrf|xsrf|_token|nonce|samesite|Illuminate\\|Symfony\\|CodeIgniter|wp_/i.test(all)) return;
  const target = files.find((f) => /\$_POST/.test(f.text) && /\b(INSERT\s+INTO|UPDATE\s+\w+\s+SET|DELETE\s+FROM)\b/i.test(f.text));
  if (target) report({ rule: 'csrf-off', file: target.path, line: target.lineAt(target.text.indexOf('$_POST')), certainty: 'likely', note: 'No form in the app carries a one-time code' });
}

