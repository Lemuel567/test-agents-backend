// Flaws in PHP code. php-input.js works out which values a visitor can choose.
import { createGuard } from '../guard.js';
import { keepHandOver } from '../hand-over.js';
import { isDefaultSecret, isWeakCipher, looksLikeSecret, SECRET_FIELD, unsignedCookie } from '../secret-shapes.js';
import { readPhp } from './php-code.js';
import { checkPhpHabits } from './php-habits.js';
import { assignmentIn, createPhpApp, followPhp, passOn } from './php-input.js';
import { brief, callsIn, CODE_WORD, named, SQL, SQL_CASE, sureOfPage, VALUE_SPOT } from './reading.js';

const PASSWORD = /pass(word|wd|_word)?|pwd|passwort|motdepasse/i;
const TIME_LIMIT = 60_000;

export default {
  id: 'code-php',
  isEssential: true,
  surface: 'PHP code',
  fields: ['security', 'privacy', 'reliability', 'quality'],
  notApplicable: 'The app has no PHP code.',
  applies: (project) => project.files.some((f) => f.lang === 'php'),

  async run({ project, report, note }) {
    const guard = createGuard();
    const infos = project.files.filter((f) => f.lang === 'php' && !f.isTest).map((f) => guard.run(f.path, () => readPhp(f))).filter(Boolean);
    const app = createPhpApp(infos);
    project.phpFiles = infos;
    const results = new Map();
    const until = Date.now() + TIME_LIMIT;
    // A file whose functions turn out to receive input is read again, knowing where it came from.
    let waiting = new Set(infos);
    for (let round = 0; waiting.size && round < 8; round++) {
      const changed = new Set();
      for (const info of waiting) if (!round || Date.now() < until) results.set(info, guard.run(info.file.path, () => checkFile(info, app, project, changed)) ?? results.get(info) ?? []);
      waiting = changed;
    }
    for (const hits of results.values()) hits.forEach(report);
    checkForms(infos.map((info) => info.file), report);
    guard.tell(note);
  },
};

function checkFile(info, app, project, changed) {
  const { file, list, whole } = info;
  const hits = [];
  const hit = (rule, line, certainty, note, secrets) => hits.push({ rule, file: file.path, line, certainty, note, secrets });
  const hashes = /password_hash|password_verify|Hash::|bcrypt/i.test(whole) || project.hashesPasswords;
  const usesMongo = /MongoDB\\|mongodb|MongoClient/i.test(whole) || project.ask('php uses MongoDB', (text) => /MongoDB\\Client|MongoDB\\Driver|new\s+MongoClient/.test(text));

  followPhp(info, app, (s, i, tools) => {
    const { taintOf, checked } = tools;
    const { code, bare, line } = s;
    for (const other of passOn(info, app, s, tools)) changed.add(other);

    checkQueries(s, taintOf, checked, hit);

    const html = (expression, written) => {
      const from = taintOf(expression, 'html');
      if (from) hit('xss-from-input', line, sureOfPage(from), `${from} is written into the page`);
      else {
        const field = /\$\w*(?:row|data|result|item|post|comment|user|record|product|fetch)\w*(?:\[['"](\w+)['"]\]|->(\w+))/i.exec(written.replace(new RegExp(`(?:htmlspecialchars|htmlentities|strip_tags|intval|esc_\\w+|number_format|date|e|h)\\([^)]*\\)`, 'g'), ''));
        if (field && /name|title|comment|desc|message|content|text|body|email|address|bio|subject|note|review/i.test(field[1] ?? field[2])) hit('html-from-variable', line, 'potential', `${brief(field[0])} is shown without htmlspecialchars()`);
      }
    };
    const echo = /^\s*(?:echo|print|=)\s*\(?([\s\S]+)$/.exec(bare);
    if (echo && !/header\(\s*['"]content-type:\s*(application\/json|text\/plain)/i.test(whole)) html(echo[1], code);

    // return view('search', ['q' => $q])->with('page', $page), or view('search', compact('q'))
    if (callsIn(bare, /^(?:view|View::make|Inertia::render)$/).length) {
      const views = [/\b(?:view|make|render)\(\s*["']([\w./-]+)["']/.exec(code)?.[1].replace(/\./g, '/')].filter(Boolean); // 'shop.search' is shop/search.blade.php
      const pairs = [...[...code.matchAll(/["'](\w+)["']\s*=>\s*([^,\]]+)/g), ...code.matchAll(/->with\(\s*["'](\w+)["']\s*,\s*([^;]+)\)/g)].map((m) => [m[1], m[2]]), ...[...code.matchAll(/\bcompact\(([^)]*)\)/g)].flatMap((m) => [...m[1].matchAll(/["'](\w+)["']/g)].map((x) => [x[1], `$${x[1]}`]))];
      for (const [name, value] of pairs) {
        const from = taintOf(value.replace(/(["'])[^"'$]*\1/g, '""'), 'html');
        if (from && !checked(value)) keepHandOver(project, { views, name, from, file: file.path, line });
      }
    }

    const include = /^\s*(?:include|require)(?:_once)?\b\s*\(?([\s\S]+)$/.exec(bare);
    if (include) {
      const from = taintOf(include[1], 'file');
      if (from && !checked(include[1])) hit('file-include-input', line, 'likely', `${from} decides which file is run`);
    }
    for (const c of callsIn(bare, /^(exec|shell_exec|system|passthru|popen|proc_open|pcntl_exec)$/)) {
      const from = taintOf(c.inside, 'shell');
      if (from) hit('command-injection', line, 'likely', `${from} goes into the command`);
      else if (/\$\w+/.test(c.inside.replace(/escapeshell\w+\([^)]*\)/g, '')) && !checked(c.inside)) hit('command-string-building', line, 'potential', `${brief(c.inside)} is run as a command`);
    }
    for (const q of s.strings) if (q.quote === '`' && /\$/.test(q.value)) hit(taintOf(q.value, 'shell') ? 'command-injection' : 'command-string-building', line, taintOf(q.value, 'shell') ? 'likely' : 'potential');
    for (const c of callsIn(bare, /^(eval|assert|create_function)$/)) {
      const from = taintOf(c.inside, 'code');
      if (from) hit('code-from-input', line, 'likely', `${from} is run as code`);
      else if (c.name !== 'assert' && /\$/.test(c.inside)) hit('code-from-text', line, 'likely', `${brief(c.inside)} is run as code`);
    }
    for (const c of callsIn(bare, /^unserialize$/)) if (!/allowed_classes/.test(code)) hit('unsafe-deserialization', line, taintOf(c.inside, 'code') ? 'likely' : 'potential', 'unserialize() can run code hidden in the data. Use json_decode()');
    for (const c of callsIn(bare, /^(file_get_contents|fopen|readfile|file|unlink|file_put_contents|show_source|highlight_file|copy|rename|curl_init|get_headers|simplexml_load_file)$/)) {
      const from = taintOf(c.args[0] ?? '', 'file');
      if (!from || checked(c.args[0] ?? '') || /realpath|str_starts_with|\.\.\//.test(whole)) continue;
      if (/^(curl_init|get_headers)$/.test(c.name)) hit('ssrf', line, 'likely', `${from} decides which address is opened`);
      else if (!/^\$_FILES/.test(from)) hit('path-traversal', line, 'likely', `${from} decides which file is opened`);
    }
    for (const c of callsIn(bare, /^mail$/)) {
      const from = c.args[3] && tools.inputsOf(c.args[3], 'mail').find((input) => !(/mail/i.test(input.from) && /FILTER_(?:VALIDATE|SANITIZE)_EMAIL/.test(whole)));
      if (from && !checked(c.args[3])) hit('mail-header-injection', line, 'likely', `${named(from, file.path)} goes into the headers`);
    }
    if (/CURLOPT_URL\s*,/.test(bare)) {
      const from = taintOf(bare.slice(bare.indexOf('CURLOPT_URL') + 12), 'url');
      const literal = /CURLOPT_URL\s*,\s*["']https?:\/\/[^/"'$]+\//i.test(code);
      if (from && !literal) hit('ssrf', line, 'likely', `${from} decides which address is opened`);
    }
    if (/CURLOPT_SSL_VERIFY(PEER|HOST)\s*(,|=>)\s*(false|0)\b/i.test(code) || /['"]verify['"]\s*=>\s*false/i.test(code)) hit('tls-check-off', line, 'confirmed');

    const move = /\bheader\s*\(\s*(["'])location:/i.exec(code);
    if (move) {
      const rest = bare.slice(code.toLowerCase().indexOf('location:'));
      const from = taintOf(rest, 'url');
      if (from && !/location:\s*[^"'$\s.]+\?/i.test(code) && !/PHP_SELF|REQUEST_URI|HTTP_REFERER|HTTP_HOST/.test(from) && !checked(rest)) hit('open-redirect', line, 'likely', `${from} decides where visitors are sent`);
      checkExit(list, i, hit);
    }

    for (const c of callsIn(bare, /^mysql_(connect|query|fetch_\w+|select_db|num_rows|real_escape_string|error|pconnect|result)$/)) hit('removed-function', line, 'confirmed', `${c.name}()`);
    for (const c of callsIn(code, /^(mysqli_connect|mysqli|PDO|mysql_connect|mysqli_real_connect|pg_connect)$/)) checkConnection(c, line, hit);
    if (/\bdisplay_errors['"]?\s*,\s*['"]?(?:1|on|true|E_ALL)/i.test(code)) checkShownErrors(list, i, file, project, hit);
    if (/\b(die|exit|echo|print)\b[\s\S]{0,3000}?(mysqli_error|mysql_error|->error\b|mysqli_connect_error|->connect_error|getMessage\(\)|errorInfo\()/.test(code)) hit('error-details-leak', line, 'confirmed', 'Database errors are shown to visitors');
    if (/^\s*extract\s*\(\s*\$_(GET|POST|REQUEST)/.test(code)) hit('mass-assignment', line, 'confirmed', 'extract() lets visitors set any variable');
    for (const c of callsIn(bare, /(^|::|->)(create|update|fill|insert|forceCreate)$/)) if (!/(?:Request|Response|Http|Validator|Mail\w*|Event|Job|Notification)::/.test(c.name) && /\$request->all\(\)|request\(\)->all\(\)|Input::all\(\)/.test(c.inside)) hit('mass-assignment', line, 'likely', 'The whole request is passed on');
    // Twig: $twig->createTemplate($text), Laravel: Blade::render($text)
    for (const c of callsIn(bare, /->createTemplate$|(?:^|\\)Blade::(?:render|compileString)$/)) {
      const from = taintOf(c.args[0] ?? '', 'code');
      if (from) hit('template-injection', line, 'likely', `${from} becomes part of the template`);
    }
    // Entities in the XML are filled in, also from files on the server.
    for (const c of callsIn(code, /^simplexml_load_(?:string|file)$|->(?:loadXML|load|XML|open)$/)) if (/\bLIBXML_(?:NOENT|DTDLOAD|DTDATTR)\b/.test(c.inside)) hit('xxe', line, taintOf(c.args[0] ?? '', 'code') || /php:\/\/input|\$_(?:POST|FILES|GET)\b/.test(whole) ? 'likely' : 'potential', /LIBXML_\w+/.exec(c.inside)[0]);
    if (/\blibxml_disable_entity_loader\(\s*false\s*\)|setParserProperty\([^()]*SUBST_ENTITIES\s*,\s*true/i.test(code)) hit('xxe', line, 'likely');
    // $users->findOne(['email' => $_POST['email']]): a list sent in place of a name changes the search.
    if (usesMongo) for (const c of callsIn(bare, /->(?:find|findOne|updateOne|updateMany|deleteOne|deleteMany|countDocuments|findOneAnd\w+)$/)) {
      const value = [...c.inside.matchAll(/=>(?!\s*(?:\(\s*(?:string|int|float)\s*\)|strval|\[|new\b))\s*([^,\]]{2,200}\]?)/g)].map((m) => m[1]).find((v) => !/^(?:strval|intval|trim|htmlspecialchars|strtolower|md5|sha1|filter_\w+)\(/.test(v.trim()) && !checked(v) && taintOf(v, 'code'));
      if (value) hit('nosql-injection', line, 'likely', `${taintOf(value, 'code')} goes into the search as it was sent`);
    }
    if (/header\s*\(\s*["']Access-Control-Allow-Origin:/i.test(code)) {
      const isAny = /Allow-Origin:\s*\*/i.test(code);
      const isSame = /Allow-Origin:\s*(?:["']\s*\.\s*|\{?)\$_SERVER\[\s*["']?HTTP_ORIGIN/i.test(code) && !/in_array|allowed|preg_match|parse_url|===?\s*\$_SERVER|HTTP_ORIGIN["']?\]\s*[!=]==?/i.test(whole);
      const withLogin = /Access-Control-Allow-Credentials:\s*true/i.test(whole);
      if (isAny) hit('cors-any-site', line, 'confirmed');
      else if (isSame) hit(withLogin ? 'cors-any-site-login' : 'cors-any-site', line, 'confirmed', 'Every website that asks is allowed');
    }
    if (/\$guarded\s*=\s*(\[\s*\]|array\(\s*\))/.test(code)) hit('mass-assignment', line, 'likely', '$guarded = [] lets every field be filled in');
    for (const c of callsIn(code, /^(md5|sha1|crypt)$/)) if (PASSWORD.test(c.inside)) hit('fast-password-hash', line, 'likely', `Uses ${c.name}()`);
    const fast = /\bhash\s*\(\s*['"](md5|sha1|sha256|sha512)['"]\s*,[^)]*pass/i.exec(code);
    if (fast) hit('fast-password-hash', line, 'likely', `Uses ${fast[1]}`);
    const compare = /(\$\w+(?:\[['"]\w+['"]\]|->\w+)*)\s*(?:===?|!==?)\s*(\$\w+(?:\[['"]\w+['"]\]|->\w+)*)/.exec(code);
    if (compare && !hashes && compare.slice(1, 3).every((x) => /(^\$|['"]|->)(?:user_?|db_?|stored_?|my)?(password|passwd|pwd|pass)\b/i.test(x)) && !/md5|sha1/.test(whole) && compare[1] !== compare[2]) hit('plain-text-password', line, 'likely', brief(compare[0], 60));
    const setCookie = callsIn(code, /^setcookie$/)[0];
    if (setCookie) checkCookie(setCookie, code, line, whole, project, hit);
    for (const c of callsIn(code, /^openssl_encrypt$/)) {
      const kind = /^["']([\w-]+)["']$/.exec(c.args[1] ?? '')?.[1];
      if (kind && isWeakCipher(kind)) hit('weak-encryption', line, 'confirmed', `Uses ${kind}`);
    }
    const old = /\bMCRYPT_(?:3?DES|TRIPLEDES|RC4|RC2|ARCFOUR\w*|BLOWFISH|MODE_ECB)\b/.exec(bare);
    if (old) hit('weak-encryption', line, 'confirmed', `Uses ${old[0]}`);
    for (const c of callsIn(bare, /(^|->|::)(whereRaw|orWhereRaw|orderByRaw|havingRaw|selectRaw|groupByRaw|raw)$/)) {
      const from = taintOf(c.args[0] ?? '', 'sql');
      if (from && !checked(c.args[0])) hit('sql-injection', line, 'likely', `${from} goes into the query`);
    }

    const a = assignmentIn(s);
    if (a) {
      if (CODE_WORD.test(a.name) && /\b(rand|mt_rand|uniqid|lcg_value|str_shuffle)\s*\(/.test(a.value)) hit('predictable-token', line, 'likely', `"$${a.name}" comes from ${/\b(rand|mt_rand|uniqid|lcg_value|str_shuffle)/.exec(a.value)[1]}()`);
      const literal = /^(["'])([^"'$]*)\1\s*;?\s*$/.exec(a.written);
      if (literal && SECRET_FIELD.test(a.name) && looksLikeSecret(literal[2], a.name)) hit('hardcoded-secret', line, 'likely', `The value of "$${a.name}" is written out`, [literal[2]]);
      const from = checked(a.value) ? null : taintOf(a.value, 'html');
      if (from && s.strings.some((q, k) => /<[a-z][^<>]*>/i.test(q.value) && holesOf(s, k).some((h) => taintOf(h.expression, 'html')))) hit('xss-from-input', line, sureOfPage(from), `${from} is joined into HTML`);
    }
  });

  for (const m of whole.matchAll(/define\(\s*['"](\w*(?:PASS(?:WORD)?|SECRET\w*|API_?KEY|TOKEN|_KEY|_SALT))['"]\s*,\s*['"]([^'"]{4,})['"]/g)) {
    if (!looksLikeSecret(m[2], m[1])) continue;
    const index = file.text.indexOf(m[0]);
    hit('hardcoded-secret', index < 0 ? 1 : file.lineAt(index), 'likely', `The value of "${m[1]}" is written out`, [m[2]]);
  }
  checkPhpHabits(info, project, hit);
  // getenv('JWT_SECRET') ?: 'dev', $_ENV['JWT_SECRET'] ?? 'dev', env('JWT_SECRET', 'dev')
  for (const m of whole.matchAll(/(?:\bgetenv\(\s*['"](\w+)['"]\s*\)|\$_(?:ENV|SERVER)\[\s*['"](\w+)['"]\s*\])\s*(?:\?\?|\?:)\s*(['"])([^'"\n]{3,200})\3|\benv\(\s*['"](\w+)['"]\s*,\s*(['"])([^'"\n]{3,200})\6\s*\)/g)) {
    const name = m[1] ?? m[2] ?? m[5];
    const index = file.text.indexOf(m[0]);
    if (isDefaultSecret(name, m[4] ?? m[7])) hit('default-secret', index < 0 ? 1 : file.lineAt(index), 'confirmed', `Used when ${name} is missing`, [m[4] ?? m[7]]);
  }
  if (/move_uploaded_file/.test(whole) && !/pathinfo|mime_content_type|finfo_|getimagesize|in_array|allowed|exif_imagetype/i.test(whole)) hit('upload-unrestricted', file.lineAt(Math.max(0, file.text.indexOf('move_uploaded_file'))), 'likely', 'The type of the file is never checked');
  return hits;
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
    const bad = holes.map((h) => ({ h, from: taintOf(h.expression, 'sql') })).find((x) => x.from && !checked(x.h.expression));
    if (bad) hit('sql-injection', s.line, 'likely', `${bad.from} goes into the query`);
    else {
      const weak = holes.find((h) => VALUE_SPOT.test(h.before) && /\$/.test(h.expression) && !/\b(int|intval|float|md5|sha1|escape|quote|password_hash|hash)\w*\s*\(|\((int|float)\)/i.test(h.expression) && !checked(h.expression) && taintOf(h.expression, 'code') === null);
      if (weak && !/^\s*\{?\$(id|\w+_id|limit|offset|start|count|page|total|table|prefix|wpdb)\b/i.test(weak.expression)) hit('sql-string-building', s.line, 'potential', `${brief(weak.expression)} is joined into the query`);
    }
  }
}

// PHP errors on the page help while an app is made: if (DEBUG) { … }, or case 'development':. Then it depends on the mode that the app is in by itself.
const WHILE_MADE = /(?:^|[^a-z])(?:dev\w*|debug\w*|local\w*|staging|test\w*)(?![a-z])/i;
function checkShownErrors(list, i, file, project, hit) {
  const s = list[i];
  const says = 'display_errors shows PHP errors to every visitor';
  if (WHILE_MADE.test(file.name) || /\bCI_ENV\s+["']?production/.test(project.all.find((f) => f.name === '.htaccess')?.text ?? '')) return;
  const start = list.findLastIndex((x, k) => k < i && x.end === '{' && x.level < s.level);
  const question = start < 0 ? (/^\s*if\b/.test(s.code) ? s.code : '') : list[start].code;
  const isSetTo = (name) => new RegExp(String.raw`\bdefine\s*\(\s*['"]${name}['"]\s*,([^;\n]*)|\bconst\s+${name}\s*=([^;\n]*)`).exec(project.codeText)?.slice(1).find(Boolean) ?? '';
  const name = /\b(?:switch|if|elseif)\s*\(\s*!?\s*(?:defined\s*\(\s*['"]\w+['"]\s*\)\s*&&\s*)?([A-Z]\w{1,40})\b/.exec(question)?.[1];
  const labels = list.slice(start + 1, i + 1).filter((x) => x.level === s.level).flatMap((x) => [...x.code.matchAll(/\bcase\s*(['"])(\w+)\1\s*:|\b(break)\b/g)]);
  const mode = /\bswitch\b/.test(question) ? labels.slice(labels.findLastIndex((m) => m[3]) + 1).map((m) => m[2]) : /={2,3}\s*['"](\w+)/.exec(question)?.slice(1) ?? [];
  if (!mode.some((m) => WHILE_MADE.test(m)) && !WHILE_MADE.test(name ?? question)) return hit('error-details-leak', s.line, 'likely', says);
  const value = name ? isSetTo(name) : '';
  const normal = /(['"])(\w+)\1\s*\)?\s*$/.exec(value)?.[2] ?? /^\s*(true|1)\b/i.exec(value)?.[1];
  if (normal && (mode.length ? mode.includes(normal) : /^(?:true|1)$/i.test(normal))) hit('error-details-leak', s.line, 'likely', `${says}, because ${name} is ${/^(?:true|1)$/i.test(normal) ? 'switched on' : `"${normal}"`} unless somebody changes it`);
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

function checkCookie(c, code, line, whole, project, hit) {
  const name = /^["']([\w-]+)["']$/.exec(c.args[0] ?? '')?.[1] ?? '';
  const value = c.args[1] ?? '';
  if (/token|sess|auth|login|user|remember/i.test(c.args[0] ?? '') && !/httponly/i.test(code) && c.args[6] !== 'true') hit('weak-login-cookie', line, 'confirmed', `${brief(c.args[0])} can be read by scripts`);
  if (/^(["'])\1$|^$|^null$/i.test(value)) return; // The cookie is taken away.
  if (PASSWORD.test(name)) {
    hit('password-in-browser-storage', line, 'confirmed', `The "${name}" cookie holds it`);
    return;
  }
  const variable = /^\$(\w+)$/.exec(value)?.[1];
  const made = variable ? new RegExp(`\\$${variable}\\s*=([^;]+);`).exec(whole)?.[1] ?? '' : '';
  const why = unsignedCookie(name, `${value} ${made}`);
  if (!why) return;
  // Many pages keep a name only to fill in the login form next time.
  const read = `\\$_COOKIE\\[\\s*['"]${name}['"]\\s*\\]`;
  const isBelieved = new RegExp(`\\$_SESSION\\[[^\\]]+\\]\\s*=\\s*${read}|\\bwhere\\b[^;]*${read}|${read}\\s*[!=]==?|[!=]==?\\s*${read}`, 'i').test(project.codeText);
  hit('login-cookie-not-signed', line, isBelieved || why === 'packed' ? 'likely' : 'potential', why === 'packed' ? `The "${name}" cookie is only packed, not signed` : `The "${name}" cookie can be changed in the browser${isBelieved ? ', and the server believes it' : ''}`);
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

