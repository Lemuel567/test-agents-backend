// Flaws in PHP code. php-input.js works out which values a visitor can choose.
import { until } from '../../engine/time.js';
import { textsFrom } from '../code/address-parts.js';
import { readApp } from '../code/index.js';
import { takesFewSigns } from '../code/routes-codeigniter.js';
import { createGuard } from '../guard.js';
import { keepHandOver } from '../hand-over.js';
import { isDefaultSecret, isWeakCipher, looksLikeSecret, SECRET_FIELD, unsignedCookie } from '../secret-shapes.js';
import { fixedLogins } from './fixed-login.js';
import { assignmentIn, isQuoted, leadOf, readPhp } from './php-code.js';
import { checkPhpHabits } from './php-habits.js';
import { createPhpApp, endOfPart, followPhp, passOn, USES } from './php-input.js';
import { findMissingFiles } from './php-loads.js';
import { checkSessionCookie, createStarts } from './php-start.js';
import { passesWholeForms, wholeFormInto } from './php-models.js';
import { checkRandomCodes } from './php-random.js';
import { brief, callsIn, closing, named, SQL, SQL_CASE, sureOfPage, VALUE_SPOT } from './reading.js';

const PASSWORD = /pass(word|wd|_word)?|pwd|passwort|motdepasse/i;
const TAG = /<[a-z][^<>]*>/i;
// Nobody can put these into a link that somebody else opens.
const NOT_IN_LINK = /\$_(?:SERVER|COOKIE|FILES)\b|->(?:cookies?|headers|server|getCookie|getHeaderLine)\b|referer|getUri|\buri->/i;
const IN_MAIL = /(?:^|\/)(?:e?-?mails?|newsletters?)\//i; // Mail programs run no scripts, but show links and pictures.
const SENDS_PAGE = /^(?:Response|response|write)$|^\\?(?:[\w\\]+\\)(?:Html)?Response$|^HtmlResponse$|->(?:set_output|append_output)$|(?:^\$|->)(?:\w*[rR]esponse|resp?|reply|answer|output)(?:\(\))?->(?:setContent|setBody|appendBody)$/;
const SENDS_DATA = /content-?_?type['"]?\s*(?:,|=>|:|\()\s*['"]?\s*(?:application\/json|text\/plain|text\/csv|application\/pdf)|->setJSON\(|JsonResponse/i;
const TIME_LIMIT = 60_000;
const IS_MIGRATION = /(?:^|\/)migrations?\//i; // They change the own database once, when a new version is installed.
// getFingerprint() { return hash('sha256', $user['password']); } only tells whether the stored password changed.
const isFingerprint = (file, line) => /fingerprint|checksum|etag|version|revision/i.test([...file.lines.slice(Math.max(0, line - 40), line).join('\n').matchAll(/\bfunction\s+&?(\w+)/g)].at(-1)?.[1] ?? '');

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
    app.isTame = takesFewSigns(project);
    // function clean($text) { return mysqli_real_escape_string($db, trim($text)); }
    const escaping = [...new Set(infos.filter((info) => /escape_?str|addslashes|esc_sql/i.test(info.whole)).flatMap((info) => [...info.functions.values()]).filter((fn) => guard.run(fn.info.file.path, () => app.answerOf(fn).escaped.size)).map((fn) => fn.name.toLowerCase()))];
    app.escapes = escaping.length ? new RegExp(`(?:^|->|::)(?:${escaping.join('|')})$`, 'i') : null;
    app.cleansInput = project.ask('CodeIgniter cleans what visitors send', (text) => /\$config\['global_xss_filtering'\]\s*=\s*TRUE\b/i.test(text));
    guard.run(infos[0]?.file.path, () => fromAddresses(project, infos, app));
    const results = new Map();
    const end = until(TIME_LIMIT);
    // A file whose functions turn out to receive input is read again, knowing where it came from.
    let waiting = new Set(infos);
    for (let round = 0; waiting.size && round < 8; round++) {
      const changed = new Set();
      for (const info of waiting) if (!round || Date.now() < end) results.set(info, guard.run(info.file.path, () => checkFile(info, app, project, changed)) ?? results.get(info) ?? []);
      waiting = changed;
    }
    for (const hits of results.values()) hits.forEach(report);
    guard.run(infos[0]?.file.path, () => checkRandomCodes(infos, app, report));
    guard.run(infos[0]?.file.path, () => checkSessionCookie(infos, project, report));
    guard.run(infos[0]?.file.path, () => findMissingFiles(infos, project, report));
    const checkStart = createStarts(app, project);
    for (const info of infos) guard.run(info.file.path, () => checkStart(info, (rule, line, certainty, about) => report({ rule, file: info.file.path, line, certainty, note: about })));
    checkForms(infos.map((info) => info.file), report);
    guard.tell(note);
  },
};

// delete($id) for /orders/delete/{id}: the function gets what somebody typed into the address.
function fromAddresses(project, infos, app) {
  const byPath = new Map(infos.map((info) => [info.file.path, info]));
  for (const { of: fn, place, path } of readApp(project).routes) {
    const info = place && fn && byPath.get(fn.info.file.path);
    if (!info) continue;
    const isClosure = !fn.name;
    const target = isClosure ? [...info.closures.values()].find((c) => c.line >= fn.head.line) : [...info.functions.values()].find((f) => f.name === fn.name && f.owner === (fn.cls?.name ?? null));
    if (!target) continue;
    const params = isClosure ? target.params.map((name, i) => ({ name, type: target.types[i] })) : fn.params;
    const safeFor = USES.filter((use) => place.isTame && use !== 'sql');
    for (const name of textsFrom(params, place)) app.give(target, name, { from: `$${name} from the address ${brief(path, 60)}`, safeFor: new Set(safeFor), isTame: Boolean(place.isTame) });
  }
}

// Everything that was sent, as it was sent: $_POST, $this->request->getPost(), $request->except('_token')
const REQUEST = String.raw`(?:\$(?:this->)?request|\brequest\(\)|\$this->getRequest\(\))`;
const WHOLE_FORM = new RegExp(String.raw`^\s*(?:\(array\)\s*)?(?:array_merge\(\s*|\[\s*\.\.\.)?(?:\$_(?:POST|REQUEST)\b(?:\[[^\][]*\])?|${REQUEST}->(?:getPost|getVar|getRawInput|getParsedBody|getData|post|input|all|toArray)\(\s*\)|${REQUEST}->getJSON\(\s*true\s*\)|${REQUEST}->except\([^()]*\)|${REQUEST}->(?:request|getPayload\(\))->all\(\s*\)|\$this->input->post\(\s*\)|\bInput::(?:all|except)\([^()]*\))\s*(?:[,;)\]]|$)`);
// $db->table('users')->insert(…), DB::table('users')->where(…)->update(…)
const WRITES_ROW = /(?:^|->)(?:insert|insertGetId|insertOrIgnore|update|updateOrInsert|upsert|replace|ignore|insertOne|import)$/;

// Whether a statement writes a whole form into a table: every field that somebody adds to it is saved as well.
// Models are left out. They have a list of the fields that may be filled in.
function savesWholeForm(bare, list, i) {
  const isWhole = (value = '') => {
    if (WHOLE_FORM.test(value)) return true;
    const name = /^\s*(\$\w+)\s*$/.exec(value)?.[1];
    // $data = $this->request->getPost();  …  ->insert($data)
    for (let k = i - 1; name && k >= Math.max(0, i - 40) && !/\bfunction\b/.test(list[k].bare); k--) {
      const set = assignmentIn(list[k]);
      if (set?.operator === '=' && `$${set.name}` === name && !/^\s*\$\w+\s*\[/.test(list[k].bare)) return WHOLE_FORM.test(set.value);
    }
    return false;
  };
  return callsIn(bare, WRITES_ROW).some((c) => {
    const before = bare.slice(0, c.index);
    const name = c.name.split('->').at(-1);
    if (name === 'insertOne') return isWhole(c.args[0]);
    if (name === 'import') return c.args.length === 1 && /R::(?:dispense|load)/.test(list.slice(Math.max(0, i - 6), i + 1).map((s) => s.code).join('\n')) && isWhole(c.args[0]);
    // $wpdb->insert('orders', $data), $connection->update('users', $data, …)
    if (/^\s*(?:["']|\$\w+->prefix\b)/.test(c.args[0] ?? '') || /->db->\w+$|^\$wpdb->/.test(c.name)) return isWhole(c.args[1]);
    const isTable = /^\$\w*builder->/i.test(c.name) || (/->\s*$/.test(before.slice(-20)) && /(?:->|::)table\(/.test(before));
    return isTable && c.args.some(isWhole);
  });
}

// Names of fields and forms that hold a web address, so that file_get_contents() opens another website
const NAMED_ADDRESS = /(?:^|[^a-z])(?:\w*_)?(?:url|uri|link|href|website|web_?site|site|feed|endpoint|webhook|remote|web_?address|img_?url|image_?url)s?(?![a-z])/i;
const TEXT_FIELD = /name|title|comment|desc|message|content|text|body|email|address|bio|subject|note|review/i;

// $row[1] after $row = mysqli_fetch_array($result): whether this column holds text that people typed. The query stands a few lines above.
function isStoredText(list, i, name, at) {
  const near = list.slice(Math.max(0, i - 40), i + 1);
  if (!near.some((s) => new RegExp(`\\${name}\\s*=\\s*[^;]*(?:\\b|_)fetch(?:_array|_row|Row|_num|Array)?\\s*\\(`).test(s.bare))) return false;
  const query = near.flatMap((s) => s.strings.map((q) => q.value)).findLast((text) => /^\s*select\b[\s\S]*?\bfrom\b/i.test(text));
  const columns = query ? /^\s*select\s+(?:distinct\s+)?([\s\S]{1,2000}?)\s+from\b/i.exec(query)[1] : '*';
  if (columns.includes('*')) return at > 0 && !/count\s*\(/i.test(columns); // The first column is nearly always the number of the row.
  return TEXT_FIELD.test(columns.split(',')[at] ?? '') && !/\b(?:count|sum|max|min|avg)\s*\(/i.test(columns.split(',')[at]);
}

// Looking for ".." in what was sent, or at the folder that a path ends up in. The page's own paths, such as include('../config.php'), say nothing.
const KEEPS_INSIDE = /\brealpath\s*\(|\bstr_starts_with\s*\(|\b(?:strn?i?(?:case)?(?:pos|cmp|str)|str_contains|substr_count|preg_\w+|str_i?replace|in_array|explode|mb_strpos)\s*\([^;]{0,200}\.\./;

// Whether the function or page around statement i keeps paths inside one folder, itself or through a function that it calls.
function keepsInside(info, app, fn) {
  const text = (from) => (from.keptText ??= info.list.filter((s, k) => (from === info ? ![...info.functions.values()].some((f) => k >= f.start && k <= f.end) : k >= from.start && k <= from.end)).map((s) => s.code).join('\n'));
  const own = text(fn ?? info);
  if (KEEPS_INSIDE.test(own)) return true;
  return callsIn(own, /./).some((c) => {
    const other = app.find(c.name, fn, info);
    return other && other !== fn && KEEPS_INSIDE.test(other.info.list.slice(other.start, other.end + 1).map((s) => s.code).join('\n'));
  });
}

function checkFile(info, app, project, changed) {
  const { file, list, whole } = info;
  const hits = [];
  const hit = (rule, line, certainty, note, secrets, example) => hits.push({ rule, file: file.path, line, certainty, note, secrets, example });
  const isProgram = isCommand(file);
  const hashes = /password_hash|password_verify|Hash::|bcrypt/i.test(whole) || project.hashesPasswords;
  const usesMongo = /MongoDB\\|mongodb|MongoClient/i.test(whole) || project.ask('php uses MongoDB', (text) => /MongoDB\\Client|MongoDB\\Driver|new\s+MongoClient/.test(text));

  followPhp(info, app, (s, i, tools) => {
    const { taintOf, checked } = tools;
    const { code, bare, line } = s;
    for (const other of passOn(info, app, s, tools)) changed.add(other);

    checkQueries(s, tools, file.path, hit);

    const html = (expression, written) => {
      const from = taintOf(expression, 'html');
      if (from) hit('xss-from-input', line, IN_MAIL.test(file.path) ? 'potential' : sureOfPage(from), `${from} is written into the ${IN_MAIL.test(file.path) ? 'e-mail' : 'page'}`);
      else {
        const plain = written.replace(new RegExp(`(?:htmlspecialchars|htmlentities|strip_tags|intval|esc_\\w+|number_format|date|e|h)\\([^)]*\\)`, 'g'), '');
        const field = /\$\w*(?:row|data|result|item|post|comment|user|record|product|fetch)\w*(?:\[['"](\w+)['"]\]|->(\w+))/i.exec(plain);
        if (field && TEXT_FIELD.test(field[1] ?? field[2])) hit('html-from-variable', line, 'potential', `${brief(field[0])} is shown without htmlspecialchars()`);
        else {
          // while ($row = mysqli_fetch_array($result)) echo $row[1];
          const cell = /(\$\w+)\[(\d+)\]/.exec(plain);
          if (cell && isStoredText(list, i, cell[1], Number(cell[2]))) hit('html-from-variable', line, 'potential', `${cell[0]} comes from the database and is shown without htmlspecialchars()`);
        }
      }
    };
    const start = leadOf(s).at;
    const echo = /^\s*(?:(?:echo|print|die|exit|printf|print_r|var_dump)\b|=(?![=>]))\s*\(?([\s\S]+)$/.exec(bare.slice(start));
    if (echo && !/header\(\s*['"]content-type:\s*(application\/json|text\/plain)/i.test(whole)) html(echo[1], code.slice(start));

    // new Response("<p>$q</p>"), $response->getBody()->write("Hello $name"), $this->output->set_output($q), return "<p>$q</p>"
    const sent = /^\s*(?:\w+\s+){0,3}function\b/.test(bare) ? [] : [...callsIn(bare, SENDS_PAGE).filter((c) => c.name !== 'write' || /getBody\(\)\s*->\s*write/.test(code)).map((c) => c.args[0] ?? ''), ...(/^\s*return\b/.test(bare) && s.strings.some((q) => TAG.test(q.value)) ? [bare] : [])];
    const shown = sent.map((value) => taintOf(value, 'html')).find(Boolean);
    if (shown && !SENDS_DATA.test(list.slice(Math.max(0, i - 12), i + 6).map((x) => x.code).join('\n'))) hit('xss-from-input', line, sureOfPage(shown), `${shown} is written into the page`);

    // return view('search', ['q' => $q])->with('page', $page), or view('search', compact('q'))
    if (callsIn(bare, /^(?:view|View::make|Inertia::render)$/).length) {
      const views = [/\b(?:view|make|render)\(\s*["']([\w./-]+)["']/.exec(code)?.[1].replace(/\./g, '/')].filter(Boolean); // 'shop.search' is shop/search.blade.php
      const pairs = [...[...code.matchAll(/["'](\w+)["']\s*=>\s*([^,\]]+)/g), ...code.matchAll(/->with\(\s*["'](\w+)["']\s*,\s*([^;]{1,400})\)/g)].map((m) => [m[1], m[2]]), ...[...code.matchAll(/\bcompact\(([^()]{0,400})\)/g)].flatMap((m) => [...m[1].matchAll(/["'](\w+)["']/g)].map((x) => [x[1], `$${x[1]}`]))];
      for (const [name, value] of pairs) {
        const from = taintOf(value.replace(/(["'])[^"'$]*\1/g, '""'), 'html');
        if (from) keepHandOver(project, { views, name, from, file: file.path, line });
      }
    }

    const include = /^\s*(?:include|require)(?:_once)?\b\s*\(?([\s\S]+)$/.exec(bare.slice(start));
    if (include) {
      const from = taintOf(include[1], 'file');
      if (from) hit('file-include-input', line, 'likely', `${from} decides which file is run`);
    }
    for (const c of callsIn(bare, /^(exec|shell_exec|system|passthru|popen|proc_open|pcntl_exec)$/)) {
      const command = c.name === 'pcntl_exec' ? c.inside : c.args[0] ?? ''; // exec($command, $lines, $code): the others only take the answer.
      const from = taintOf(command, 'shell');
      if (from) hit('command-injection', line, 'likely', `${from} goes into the command`);
      else if (/\$\w+/.test(command.replace(/escapeshell(?:arg|cmd)\([^)]{0,400}\)/g, '')) && !checked(command)) hit('command-string-building', line, 'potential', `${brief(command)} is run as a command`);
    }
    for (const q of s.strings) if (q.quote === '`' && /\$/.test(q.value)) hit(taintOf(q.value, 'shell') ? 'command-injection' : 'command-string-building', line, taintOf(q.value, 'shell') ? 'likely' : 'potential');
    for (const c of callsIn(bare, /^(eval|assert|create_function)$/)) {
      const from = taintOf(c.inside, 'code');
      if (from) hit('code-from-input', line, 'likely', `${from} is run as code`);
      else if (c.name !== 'assert' && /\$/.test(c.inside)) hit('code-from-text', line, 'likely', `${brief(c.inside)} is run as code`);
    }
    for (const c of callsIn(bare, /^\\?unserialize$/)) if (!/allowed_classes/.test(code) && !/\bfunction\s+&?\s*$/.test(bare.slice(0, c.index)) && !(IS_MIGRATION.test(file.path) && !taintOf(c.inside, 'code'))) hit('unsafe-deserialization', line, taintOf(c.inside, 'code') ? 'likely' : 'potential', 'unserialize() can run code hidden in the data. Use json_decode()');
    for (const c of callsIn(bare, /^(file_get_contents|fopen|readfile|file|unlink|file_put_contents|show_source|highlight_file|copy|rename|curl_init|get_headers|simplexml_load_file)$/)) {
      const from = taintOf(c.args[0] ?? '', 'file');
      if (!from) continue;
      if (/^(curl_init|get_headers)$/.test(c.name)) hit('ssrf', line, 'likely', `${from} decides which address is opened`);
      else if (!/^\$_FILES/.test(from) && !keepsInside(info, app, tools.fn)) {
        hit('path-traversal', line, 'likely', `${from} decides which file is opened`);
        // These also open web addresses: file_get_contents($_POST['url'])
        if (/^(?:file_get_contents|fopen|readfile|file|copy|simplexml_load_file)$/.test(c.name) && /^\s*\(?\s*(?:trim\(\s*)?\$/.test(c.args[0]) && NAMED_ADDRESS.test(`${from} ${c.args[0]}`)) hit('ssrf', line, 'likely', `${from} decides which address is opened`);
      }
    }
    // return response()->download($path), new BinaryFileResponse($path), force_download($path, null)
    for (const c of callsIn(bare, /^(?:download|force_download)$|(?:^|\\)BinaryFileResponse$|^\$this->(?:file|response->download)$/)) {
      if (c.name === 'download' && !/(?:response|response\(\))\s*->\s*download\s*\(/.test(code)) continue;
      const from = taintOf(c.args[0] ?? '', 'file');
      if (from && !keepsInside(info, app, tools.fn)) hit('path-traversal', line, 'likely', `${from} decides which file is opened`);
    }
    for (const c of callsIn(bare, /^mail$/)) {
      const from = c.args[3] && tools.inputsOf(c.args[3], 'mail').find((input) => !(/mail/i.test(input.from) && /FILTER_(?:VALIDATE|SANITIZE)_EMAIL/.test(whole)));
      if (from) hit('mail-header-injection', line, 'likely', `${named(from, file.path)} goes into the headers`);
    }
    if (/CURLOPT_URL\s*,/.test(bare)) {
      const from = taintOf(bare.slice(bare.indexOf('CURLOPT_URL') + 11).replace(/^\s*(?:,|=>)\s*/, ''), 'url');
      const literal = /CURLOPT_URL\s*,\s*["']https?:\/\/[^/"'$]+\//i.test(code);
      if (from && !literal) hit('ssrf', line, 'likely', `${from} decides which address is opened`);
    }
    if (/CURLOPT_SSL_VERIFY(PEER|HOST)\s*(,|=>)\s*(false|0)\b/i.test(code) || /['"]verify['"]\s*=>\s*false/i.test(code)) hit('tls-check-off', line, 'confirmed');

    if (/\bheader\s*\(\s*(["'])location:/i.test(code)) {
      const target = callsIn(bare, /^header$/)[0]?.args[0] ?? '';
      const from = taintOf(target, 'url');
      if (from && !NOT_IN_LINK.test(from)) hit('open-redirect', line, 'likely', `${from} decides where visitors are sent`);
      checkExit(list, i, hit);
    }

    // redirect($next), redirect()->to($next), $this->redirect($next), new RedirectResponse($next). With "/orders/" in front, it stays on this website.
    for (const c of callsIn(bare, /^(?:redirect|to|away|withHeader)$|(?:^|\\)(?:RedirectResponse|Redirect::(?:to|away))$|^\$(?:this|response)->(?:redirect|withRedirect)$|^\$response->withHeader$/)) {
      const isHeader = /withHeader$/.test(c.name);
      if ((/^(?:to|away)$/.test(c.name) && !/redirect\(\)\s*->\s*(?:to|away)\s*\(/.test(code)) || (isHeader && !/['"]Location['"]/i.test(code))) continue;
      const target = c.args[isHeader ? 1 : 0] ?? '';
      const from = taintOf(target, 'url');
      if (from && !NOT_IN_LINK.test(from)) hit('open-redirect', line, 'likely', `${from} decides where visitors are sent`);
    }

    for (const c of callsIn(bare, /^mysql_(connect|query|fetch_\w+|select_db|num_rows|real_escape_string|error|pconnect|result)$/)) hit('removed-function', line, 'confirmed', `${c.name}()`);
    for (const c of callsIn(code, /^(mysqli_connect|mysqli|PDO|mysql_connect|mysqli_real_connect|pg_connect)$/)) checkConnection(c, line, hit);
    if (!isProgram && /\bdisplay_errors['"]?\s*,\s*['"]?(?:1|on|true|E_ALL)/i.test(code)) checkShownErrors(list, i, file, project, hit);
    if (!isProgram && /\b(die|exit|echo|print)\b[\s\S]{0,3000}?(mysqli_error|mysql_error|->error\b(?!\s*\()|mysqli_connect_error|->connect_error|getMessage\(\)|errorInfo\()/.test(code)) hit('error-details-leak', line, 'confirmed', 'Database errors are shown to visitors');
    if (/^\s*extract\s*\(\s*\$_(GET|POST|REQUEST)/.test(code)) hit('mass-assignment', line, 'confirmed', 'extract() lets visitors set any variable');
    for (const c of callsIn(bare, /(^|::|->)(create|update|fill|insert|forceCreate|forceFill)$/)) if (!/(?:Request|Response|Http|Validator|Mail\w*|Event|Job|Notification)::/.test(c.name) && /\$request->all\(\)|request\(\)->all\(\)|Input::all\(\)/.test(c.inside)) {
      const flaw = wholeFormInto(project, c.name, bare.slice(0, c.index), list.slice(Math.max(0, i - 60), i + 1).map((s) => s.code).join('\n'));
      if (flaw) hit('mass-assignment', line, flaw.certainty, flaw.note);
    }
    if (savesWholeForm(bare, list, i)) hit('mass-assignment', line, 'likely', 'The whole form is passed on');
    // foreach ($_POST as $name => $value) $user->$name = $value;
    const own = /^\s*(?:foreach\s*\(\s*(\$\w+)\s+as\s+\$(\w+)[^()]*\)\s*)?(\$\w+->\s*\{?|\$\{?)\$(\w+)\s*\}?\s*=(?![=>])/.exec(bare);
    const chosenBy = own && (own[2] === own[4] ? own[1] : tools.tainted.get(own[4])?.from);
    if (/^\$_(?:GET|POST|REQUEST)\b/.test(chosenBy ?? '') && !checked(`$${own[4]}`)) hit('mass-assignment', line, 'likely', `Visitors choose which ${own[3].includes('->') ? 'fields' : 'variables'} are set`);
    if (/\$protectFields\s*=\s*false\b/.test(code)) hit('mass-assignment', line, 'likely', '$protectFields = false lets every field be filled in');
    if (/\$_accessible\s*=\s*(?:\[|array\()\s*['"]\*['"]\s*=>\s*true\b/.test(code)) hit('mass-assignment', line, 'potential', '\'*\' => true lets every field be filled in');
    // Twig: $twig->createTemplate($text), Laravel: Blade::render($text)
    for (const c of callsIn(bare, /->createTemplate$|(?:^|\\)Blade::(?:render|compileString)$/)) {
      const from = taintOf(c.args[0] ?? '', 'code');
      if (from) hit('template-injection', line, 'likely', `${from} becomes part of the template`);
    }
    // new Twig_Loader_String() takes every name of a template as the template itself. Smarty does so with "string:" in front.
    for (const c of callsIn(code, /->(?:render|display|fetch)$/)) {
      if (!(/Twig_Loader_String/.test(file.text) || /^\s*["'](?:string|eval):/.test(c.args[0] ?? ''))) continue;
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
    if (/\$guarded\s*=\s*(\[\s*\]|array\(\s*\))/.test(code)) hit('mass-assignment', line, passesWholeForms(project, whole) ? 'likely' : 'potential', '$guarded = [] lets every field be filled in');
    for (const c of callsIn(code, /^(md5|sha1|crypt)$/)) if (PASSWORD.test(c.inside)) hit('fast-password-hash', line, 'likely', `Uses ${c.name}()`);
    const fast = /\bhash\s*\(\s*['"](md5|sha1|sha256|sha512)['"]\s*,[^)]*pass/i.exec(code);
    if (fast && !isFingerprint(file, line)) hit('fast-password-hash', line, 'likely', `Uses ${fast[1]}`);
    const compare = /(\$\w+(?:\[['"]\w+['"]\]|->\w+)*)\s*(?:===?|!==?)\s*(\$\w+(?:\[['"]\w+['"]\]|->\w+)*)/.exec(code);
    if (compare && !hashes && compare.slice(1, 3).every((x) => /(^\$|['"]|->)(?:user_?|db_?|stored_?|my)?(password|passwd|pwd|pass)\b/i.test(x)) && !/md5|sha1/.test(whole) && compare[1] !== compare[2]) hit('plain-text-password', line, 'likely', brief(compare[0], 60));
    for (const { value, certainty } of fixedLogins(code)) hit('hardcoded-login', line, certainty, undefined, [value]);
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
      if (from) hit('sql-injection', line, 'likely', `${from} goes into the query`);
    }

    // $_SESSION[$_POST['name']] = …
    const entry = /^\s*\$_SESSION\s*(?=\[)/.exec(bare);
    if (entry) {
      const end = closing(bare, entry[0].length);
      const key = bare.slice(entry[0].length + 1, Math.max(0, end));
      const from = end > 0 && /^\s*=(?!=)/.test(bare.slice(end + 1)) ? taintOf(key, 'code') : null;
      if (from && !checked(key)) hit('session-entry-from-input', line, 'likely', `${from} decides which entry is written`);
    }
    const a = assignmentIn(s);
    if (a) {
      const literal = /^(["'])([^"'$]*)\1\s*;?\s*$/.exec(a.written);
      if (literal && SECRET_FIELD.test(a.name) && looksLikeSecret(literal[2], a.name)) hit('hardcoded-secret', line, 'likely', `The value of "$${a.name}" is written out`, [literal[2]]);
      const from = taintOf(a.value, 'html');
      if (from && s.strings.some((q, k) => TAG.test(q.value) && holesOf(s, k).some((h) => taintOf(h.expression, 'html')))) hit('xss-from-input', line, sureOfPage(from), `${from} is joined into HTML`);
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

const HOLE = /\{\$\w+(?:\[(?:['"]?[\w-]+['"]?|['"]{0,2})\]|->\w+(?:\([^(){}"]{0,80}\))?)*\}|\{?\$\w+(?:\[(?:['"]?[\w-]+['"]?|['"]{0,2})\]|->\w+(?:\(\))?)*\}?/g;

// The values inside a text or joined to it with dots: { expression, before, at }.
function holesOf(s, k) {
  const q = s.strings[k];
  const holes = [];
  const inside = (x) => { if (x.quote !== "'") for (const m of x.value.matchAll(HOLE)) holes.push({ expression: m[0], before: x.value.slice(0, m.index), at: x.start + 1 + m.index }); };
  inside(q);
  const ahead = /(\$\w+(?:\[[^\]]*\]|->\w+)*)\s*\.\s*$/.exec(s.bare.slice(0, q.start));
  if (ahead) holes.push({ expression: ahead[1], before: '', at: ahead.index });
  let before = q.value;
  let at = q.end;
  let n = k + 1;
  for (;;) {
    const dot = /^\s*\.(?!=)\s*/.exec(s.bare.slice(at, at + 200));
    if (!dot) return holes;
    at += dot[0].length;
    while (s.strings[n]?.start < at) n++;
    const next = s.strings[n]?.start === at ? s.strings[n] : null;
    const end = next?.end ?? endOfPart(s.bare, at);
    if (next) {
      inside(next);
      before = next.value;
    } else if (/\$|\(/.test(s.bare.slice(at, end))) holes.push({ expression: s.bare.slice(at, end).trim(), before, at });
    at = end;
  }
}

// ->where("name = '$name'"), ->andWhere('o.name = ' . $name): a part of a query, built from texts
const CONDITION = /->\s*(?:where|and_?where|or_?where|having|and_?having|or_?having)\s*\(\s*$/i;
const COMPARES = /=|<|>|\blike\b|\bin\s*\(/i;

function checkQueries(s, { inputsOf, taintOf, checked }, path, hit) {
  for (let k = 0; k < s.strings.length; k++) {
    const q = s.strings[k];
    const isPart = COMPARES.test(q.value) && CONDITION.test(s.bare.slice(Math.max(0, q.start - 60), q.start));
    if (!isPart && (!SQL.test(q.value) || !SQL_CASE.test(q.value))) continue;
    const holes = holesOf(s, k);
    if (!holes.length) continue;
    // A value without quotes and brackets does no harm where it stands between quotes.
    const inputIn = (h) => inputsOf(h.expression, 'sql', h.at).filter((input) => !((input.isTame || input.isEscaped) && isQuoted(s, h.at))).sort((a, b) => Boolean(a.isEscaped) - Boolean(b.isEscaped))[0];
    const all = holes.map((h) => ({ h, input: inputIn(h) })).filter((x) => x.input);
    const bad = all.find((x) => !x.input.isEscaped) ?? all[0];
    if (bad) hit('sql-injection', s.line, 'likely', `${named(bad.input, path)} goes into the query${bad.input.isEscaped ? '. It is escaped, but that only helps between quotes, and there are none' : ''}`);
    else if (!isPart && !/(?:^|\/)migrations?\//i.test(path)) {
      const weak = holes.find((h) => VALUE_SPOT.test(h.before) && /\$/.test(h.expression) && !/\b(int|intval|float|md5|sha1|escape|quote|password_hash|hash|implode|join|str_repeat|count|prefix\w*)\w*\s*\(|\((int|float|double|integer|bool)\)/i.test(h.expression) && !checked(h.expression) && taintOf(h.expression, 'code') === null);
      if (weak && !/^\s*\{?\$(id|\w+_id|limit|offset|start|count|page|total|table|prefix|wpdb)\b/i.test(weak.expression)) hit('sql-string-building', s.line, 'potential', `${brief(s.code.slice(weak.at, weak.at + weak.expression.length))} is joined into the query`);
    }
  }
}

// A program for the command line: the person who starts it sees what it prints, and no visitor ever does.
const isCommand = (file) => /^#!/.test(file.text) || /(^|\/)(?:bin|cli|console|commands?)\/|(^|\/)cli[_-][^/]*$|[_-]cli\.php$/i.test(file.path)
  || /\$argv\b|(?:PHP_SAPI|php_sapi_name\s*\(\s*\))\s*!==?\s*['"]cli['"]|['"]cli['"]\s*!==?\s*(?:PHP_SAPI|php_sapi_name)\b/.test(file.text);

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
  if (!mode.some((m) => WHILE_MADE.test(m)) && !WHILE_MADE.test(name ?? question)) return hit('error-details-leak', s.line, 'likely', says, undefined, "ini_set('display_errors', '0');\nini_set('log_errors', '1');");
  const value = name ? isSetTo(name) : '';
  const normal = /(['"])(\w+)\1\s*\)?\s*$/.exec(value)?.[2] ?? /^\s*(true|1)\b/i.exec(value)?.[1];
  if (normal && (mode.length ? mode.includes(normal) : /^(?:true|1)$/i.test(normal))) hit('error-details-leak', s.line, 'likely', `${says}, because ${name} is ${/^(?:true|1)$/i.test(normal) ? 'switched on' : `"${normal}"`} unless somebody changes it`, undefined, `define('${name}', ${mode.length ? "'production'" : 'false'});`);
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
  const isOpen = c.args[5] === 'false' || /["']secure["']\s*=>\s*false\b/i.test(code);
  if (/^(?:(["'])\1|null)$/i.test(value) || /time\(\)\s*-/.test(c.args[2] ?? '')) return; // The cookie is taken away.
  if (/token|sess|auth|login|user|remember/i.test(c.args[0] ?? '') && !/httponly/i.test(code) && c.args[6] !== 'true') hit('weak-login-cookie', line, 'confirmed', `${brief(c.args[0])} can be read by scripts`);
  else if (isOpen) hit('cookie-not-secure', line, 'confirmed', name ? `The "${name}" cookie` : undefined);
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

