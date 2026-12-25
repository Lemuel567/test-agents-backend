// Where input does harm in Python code: queries, commands, files, addresses and pages. And what an answer gives away.
import { keepHandOver } from '../hand-over.js';
import { fixedLogins } from './fixed-login.js';
import { brief, callsIn, inOrder, named, splitArguments, SQL, SQL_CASE, sureOfPage, VALUE_SPOT } from './reading.js';

const PASSWORD = /^(user_?|raw_?|plain_?|form_?|new_?)?(password|passwd|pwd|passw|pass)$/i;

// url_has_allowed_host_and_scheme(url), or the app's own is_safe_redirect(url)
const CHECKS_ADDRESS = /url_for|urlparse|startswith|\b\w*(?:allow|safe|valid|local|relative|trusted|same)\w*_?(?:redirect|url|uri|next|host|link|path|origin)\w*\(/i;

export function checkSinks(l, taintOf, isChecked, env) {
  const { hit, code: around, file, usesMongo, constants, fn, isWeb, project, route } = env;
  const { code, bare, line } = l;
  const label = (input) => named(input, file.path);
  const at = (c, i = 0) => {
    // The same argument, taken from the version with plain text blanked.
    const args = splitArguments(bare.slice(bare.indexOf('(', c.index) + 1, c.end - 1));
    return args[i] ?? '';
  };
  const changes = (text) => /[A-Za-z_]\w*/.test(text.replace(/\b[rbuf]?(["'])\s*\1/gi, '').replace(/\b[A-Z][A-Z0-9_]+\b/g, '').replace(/\b(str|format|settings|config|self|os|environ|path|join|dirname|abspath|sys|executable|__file__|BASE_DIR)\b/g, ''));

  // query = params.urlencode(), and then mark_safe('?' + query)
  const isEncoded = (written) => [...written.replace(/(["'])[^"']*\1/g, '').matchAll(/[A-Za-z_]\w*/g)].every(([name]) => new RegExp(`(?<![\\w.])${name}\\s*=\\s*[^\\n]*\\b(?:urlencode|quote|quote_plus|escape|conditional_escape)\\([^\\n]*\\)\\s*(?:\\n|$)`).test(around));

  // Queries built from text.
  for (const s of l.strings ?? []) {
    // text("name = '%s'") is a piece of a query in SQLAlchemy.
    const isPiece = /(?<![\w.])text\(\s*$/.test(bare.slice(0, s.start)) && /\b\w+\s*(?:=|<|>|\blike\b|\bin\b)/i.test(s.value) && /\bfrom\s+sqlalchemy[\w.]*\s+import\b[^\n]*\btext\b/.test(file.text);
    if (!isPiece && (!SQL.test(s.value) || !SQL_CASE.test(s.value))) continue;
    const after = bare.slice(s.end);
    const holes = s.isF ? [...s.value.matchAll(/(?<!\{)(?:\{\{)*\{(?!\{)([^{}]+)\}/g)].map((m) => ({ expression: m[1], before: s.value.slice(0, m.index + m[0].lastIndexOf('{')) })) : [];
    const percent = /^\s*%\s*([\s\S]+)$/.exec(after);
    const format = /^\s*\.format\(/.test(after);
    const plus = /^\s*\+\s*([\s\S]+)$/.exec(after);
    if (percent) for (const e of splitArguments(percent[1].replace(/^\(|\)\s*\)?$/g, ''))) holes.push({ expression: e, before: `${s.value.split(/%\(?\w*\)?[sd]/)[0]}` });
    if (format) for (const e of callsIn(`f${after.trim().replace(/^\./, '.')}`, /^f\.format$/)[0]?.args ?? []) holes.push({ expression: e.replace(/^\w+\s*=/, ''), before: s.value.split(/\{\w*\}/)[0] });
    if (plus) holes.push({ expression: splitArguments(plus[1])[0] ?? plus[1], before: s.value });
    if (!holes.length) continue;
    const bad = holes.map((h) => taintOf(h.expression)).find((input) => input && !isChecked(input));
    if (bad) hit('sql-injection', line, 'likely', `${label(bad)} goes into the query`);
    else {
      const weak = holes.find((h) => VALUE_SPOT.test(h.before) && changes(h.expression) && !/^\s*(int|float)\(/.test(h.expression) && !/^[\s"']*[?%]/.test(h.expression));
      if (weak) hit('sql-string-building', line, /['"]%?\s*$/.test(weak.before) ? 'likely' : 'potential', `${brief(weak.expression)} is joined into the query`);
    }
  }

  for (const c of callsIn(code, /^(os\.system|os\.popen|subprocess\.\w+|commands\.getoutput|run|Popen|check_output|call)$/)) {
    const shell = /^(os\.|commands)/.test(c.name) || /\bshell\s*=\s*True/.test(c.inside) || /getoutput/.test(c.name);
    if (!shell) continue;
    const first = at(c);
    const from = taintOf(first);
    if (from?.by && /^\s*\w+\s*$/.test(first)) hit('ai-can-run-code', line, 'likely', `${label(from)} is run as a command`);
    else if (from && !isChecked(from)) hit('command-injection', line, 'likely', `${label(from)} goes into the command`);
    else if (!from && changes(first) && !constants.has(first.trim())) hit('command-string-building', line, 'potential', `${brief(c.args[0] ?? '')} is run as a command`);
  }
  for (const c of callsIn(code, /\.(execute|executescript|raw)$/)) {
    const from = /^\s*\w+\s*$/.test(at(c)) ? taintOf(at(c)) : null;
    if (from?.by) hit('ai-answer-run', line, 'potential', `${label(from)} is run as a database query. Give it an account that can only read`);
  }
  for (const c of callsIn(code, /^(eval|exec)$/)) {
    const first = at(c);
    const from = taintOf(first) ?? (/\binput\(/.test(first) ? { from: 'input()' } : null);
    if (from) hit(from.by ? 'ai-can-run-code' : 'code-from-input', line, 'likely', `${label(from)} is run as code`);
    else if (changes(first)) hit('code-from-text', line, /\.read(_text)?\(|\bopen\(/.test(first) ? 'potential' : 'likely', `${brief(c.args[0] ?? '')} is run as code`);
  }
  for (const c of callsIn(code, /^(c?[Pp]ickle\.loads?|dill\.loads?|marshal\.loads?|jsonpickle\.decode|shelve\.open)$/)) hit('unsafe-deserialization', line, taintOf(at(c)) ? 'likely' : 'potential', `${c.name}() can run code hidden in the data`);
  for (const c of callsIn(code, /^yaml\.(load|load_all|unsafe_load)$/)) if (!/SafeLoader|BaseLoader/.test(c.inside)) hit('unsafe-deserialization', line, taintOf(at(c)) ? 'likely' : 'potential', `${c.name}() can create any object. Use yaml.safe_load()`);
  for (const c of callsIn(code, /^(render_template_string|Template|jinja2\.Template|env\.from_string)$/)) {
    const from = taintOf(at(c));
    if (from) hit('template-injection', line, 'likely', `${label(from)} becomes part of the template`);
  }
  // return render_template("search.html", q=q), return render(request, "search.html", {"q": q})
  for (const c of callsIn(code, /^(?:render_template|render|render_to_response|(?:\w+\.)?TemplateResponse)$/)) {
    const view = c.args.map((a) => /^\s*(?:name\s*=\s*)?["']([\w./ -]+\.\w+)["']\s*$/.exec(a)?.[1]).find(Boolean);
    if (!view) continue;
    const isBlank = (text) => text.replace(/(["'])(?:[^"'\\\n]|\\.)*\1/g, '""');
    const pairs = c.args.flatMap((a) => {
      const label = /^\s*(\w+)\s*=\s*([\s\S]+)$/.exec(a);
      if (label && !/^(context|name|request|status_code|media_type)$/.test(label[1])) return [[label[1], label[2]]];
      const value = (label?.[2] ?? a).trim();
      const inside = value.startsWith('{') ? value : /^\w+$/.test(value) ? new RegExp(`\\b${value}\\s*=\\s*(\\{[^{}]*\\})`).exec(around)?.[1] : null;
      return inside ? splitArguments(inside.trim().slice(1, -1)).map((p) => /^\s*["'](\w+)["']\s*:\s*([\s\S]+)$/.exec(p)?.slice(1)).filter(Boolean) : [];
    });
    for (const [name, value] of pairs) {
      const from = taintOf(isBlank(value));
      if (from && !isChecked(from)) keepHandOver(project, { views: [view], name, from: label(from), file: file.path, line });
    }
  }
  const pathChecked = () => /secure_filename|basename|safe_join|realpath|commonpath|abspath|is_relative_to|\.\.["'/]/.test(around);
  for (const c of callsIn(code, /^(open|send_file|FileResponse|os\.(remove|unlink|listdir|rename)|shutil\.\w+|io\.open|FileSystemStorage)$/)) {
    const from = taintOf(at(c));
    if (from && !pathChecked() && !isChecked(from)) hit('path-traversal', line, from.by ? 'potential' : 'likely', `${label(from)} is part of the file path`);
  }
  for (const c of callsIn(code, /^(requests|httpx|aiohttp|session|client)\.(get|post|put|patch|delete|head|request)$|^(urllib\.request\.)?urlopen$/)) {
    const index = /\.request$/.test(c.name) && !/urllib/.test(c.name) ? 1 : 0;
    const from = taintOf(at(c, index));
    const written = c.args[index] ?? '';
    if (from && !/^[rbuf]*["']https?:\/\/[^/{"'%]+(?:["']\s*[rbuf]*["'])?\//i.test(written) && !/^[A-Z_]+\s*\+|^f["']\{[A-Z_.a-z]+\}\//.test(written) && !/urlparse|allowed|whitelist|startswith/i.test(around)) hit('ssrf', line, from.by ? 'potential' : 'likely', `${label(from)} decides which address is opened`);
  }
  for (const c of callsIn(code, /^(redirect|HttpResponseRedirect|RedirectResponse|flask\.redirect)$/)) {
    const from = taintOf(at(c));
    if (from && !/request\.(url|full_path|referrer)$/.test(from.from) && !CHECKS_ADDRESS.test(around) && !/^[rbuf]*["']\/[^/{]/i.test(c.args[0] ?? '')) hit('open-redirect', line, 'likely', `${label(from)} decides where visitors are sent`);
  }
  for (const c of callsIn(code, /^(HttpResponse|make_response|HTMLResponse|Markup|mark_safe|Response)$/)) {
    const from = taintOf(at(c));
    if (from && !/application\/json|text\/plain|mimetype/.test(c.inside)) hit('xss-from-input', line, sureOfPage(from.from), `${label(from)} is written into the page`);
    else if (/^(Markup|mark_safe)$/.test(c.name) && changes(at(c)) && !isEncoded(at(c))) hit('html-from-variable', line, 'potential', `${brief(c.args[0] ?? '')} is shown as raw HTML`);
  }
  if (route && /^\s*return\s/.test(code) && !/render_template|jsonify|redirect|make_response|Response/.test(code) && !/fastapi/i.test(file.text)) {
    const text = bare.replace(/^\s*return\s+/, '');
    const markup = (l.strings ?? []).some((s) => /<[a-z!]/i.test(s.value) || s.isF);
    const from = markup && !/^\s*[{[]/.test(text) ? taintOf(text) : null;
    if (from) hit('xss-from-input', line, sureOfPage(from.from), `${label(from)} is written into the page`);
  }
  if (usesMongo) {
    for (const c of callsIn(code, /\.(find|find_one|update_one|update_many|delete_one|delete_many|find_one_and_update|count_documents)$/)) {
      const first = at(c);
      const m = /:\s*((?:self\.)?request\.(?:json|get_json\(\)|data)[^,}]*)/.exec(first);
      const viaName = [...first.matchAll(/["']\s*["']\s*:\s*([\w.]+(?:\[[^\]]*\]|\.get\([^)]*\))?)(?=\s*[,}])/g)].map((x) => taintOf(x[1])).find((t) => t && !isChecked(t) && /json|data/.test(t.from));
      if (m || viaName) hit('nosql-injection', line, 'likely', `${m ? brief(m[1]) : label(viaName)} goes into the search unchecked`);
    }
  }
  for (const c of callsIn(code, /^hashlib\.(md5|sha1|sha256|sha512|new)$/)) {
    if (/passw|passwd|\bpwd\b/i.test(c.inside)) hit('fast-password-hash', line, 'likely', `Uses ${c.name.split('.')[1]}`);
    else if (/md5|sha1/.test(c.name) && !/etag|cache|checksum|gravatar|digest_size|fingerprint|usedforsecurity/i.test(`${code} ${around.slice(0, 400)}`)) hit('weak-hash', line, 'potential', `Uses ${c.name.split('.')[1]}`);
  }
  for (const { value, certainty } of fixedLogins(code)) hit('hardcoded-login', line, certainty, undefined, [value]);
  // Passwords compared or searched as plain text.
  if (fn && !(fn.usesHash ??= /hash|bcrypt|argon|crypt|verify|digest/i.test(around))) {
    const compare = /(?<![\w.])([\w.]+(?:\[["'][\w-]+["']\])?)\s*[!=]=\s*([\w.]+(?:\[["'][\w-]+["']\])?)/.exec(code);
    if (compare) {
      const names = compare.slice(1, 3).map((x) => /\[["']([\w-]+)["']\]$/.exec(x)?.[1] ?? x.split('.').at(-1));
      if (names.every((n) => PASSWORD.test(n)) && compare[1] !== compare[2]) hit('plain-text-password', line, 'likely', brief(compare[0], 60));
    }
    const search = /\.(filter|filter_by|get|find_one)\(([^)]{0,400})\)/.exec(code);
    if (search && /\b(password|passwd|pwd)["']?\s*(=|:)\s*(\w|\[|\.|["'])+/.test(search[2])) hit('plain-text-password', line, 'likely', 'The password from the form is compared directly in the database');
    if (inOrder(code, /select/i, /\bwhere\b/i, /\bpass(word|wd)?\s*=/i) && !project.hashesPasswords) hit('plain-text-password', line, 'likely', 'The password from the form is compared directly in the database');
  }
  if (!project.hashesPasswords && fn && /\b(password|passwd)\s*=\s*(password|passwd|request\.form\[["']password["']\]|data\[["']password["']\])\s*[,)]/.test(code) && /^\s*\w+\s*=\s*(models\.)?[A-Z]\w*\(/.test(code)) hit('plain-text-password', line, 'likely', 'The password is saved as it was typed, and nothing in the app hashes passwords');
  if ((inOrder(code, /\binsert\s+into\s/i, /\bpass(word|wd)?\b/i) || /\bset\s+pass(word|wd)?\s*=/i.test(code)) && fn && !project.hashesPasswords) hit('plain-text-password', line, 'likely', 'The password is saved as it was typed, and nothing in the app hashes passwords');
  if (route && /\.(query\.all|objects\.all)\(\)/.test(code) && !/paginate|\[\s*:|limit/.test(around) && isWeb) hit('load-everything', line, 'likely');
  if (fn) checkAnswers(l, taintOf, isChecked, env, label);
}

const HELD_BACK = /\.(dict|model_dump|validated_data|cleaned_data)\b/;

// What is stored from a request, what comes back to the visitor, and what keeps the server busy.
function checkAnswers(l, taintOf, isChecked, env, label) {
  const { hit, code: around, fn, project, route } = env;
  const { code, bare, line } = l;
  const answers = Boolean(route || fn.answers);

  // User(**request.json) and setattr(user, key, value) for every key that was sent.
  const sure = project.hasPowerFields ? 'likely' : 'potential';
  for (const c of callsIn(bare, /(^|\.)([A-Z]\w*|create|update|values|insert|insert_one|update_one)$/)) {
    const all = c.args.find((a) => /^\*\*/.test(a)) ?? (/insert_one$/.test(c.name) ? c.args[0] : null);
    const input = all && !HELD_BACK.test(all) && !/^(dict|Response|JSONResponse)$/.test(c.name) ? taintOf(all.replace(/^\*\*/, '')) : null;
    if (input && !isChecked(input) && /json|form|POST|data|body/i.test(input.from)) hit('mass-assignment', line, sure, `${label(input)} is passed to ${c.name}() as a whole`);
  }
  const every = /\bsetattr\(\s*\w+\s*,\s*(\w+)\s*,/.exec(bare);
  const key = every && taintOf(every[1]);
  if (key && !isChecked(key) && !HELD_BACK.test(around)) hit('mass-assignment', line, sure, `Every field of ${label(key)} is copied over`);

  // The text of an error, sent to the visitor.
  if (answers && /^\s*(return|raise)\b/.test(code)) {
    if (/traceback\.format_exc\(/.test(code)) hit('error-details-leak', line, 'confirmed', 'The answer holds the full error report');
    const index = fn.own.indexOf(l);
    for (let k = index - 1; k >= 0; k--) {
      if (fn.own[k].indent >= l.indent) continue;
      const caught = /^\s*except\s*(?:\(?\s*(?:Exception|BaseException)\s*\)?)\s+as\s+(\w+)\s*:/.exec(fn.own[k].code)?.[1];
      if (caught && new RegExp(`\\b(?:str|repr)\\(\\s*${caught}\\s*\\)|\\{${caught}(?:![rs])?\\}|%\\s*\\(?${caught}\\b`).test(code)) hit('error-details-leak', line, 'likely', 'The text of any error is sent to the visitor');
      break;
    }
  }

  // Passwords in the answer: {'name': user.name, 'password': user.password}
  const shown = /["'](password|passwd|password_?hash|hashed_password)["']\s*:\s*(\w+)\.\w*pass\w*/i.exec(code);
  if (shown && /^\s*return\b|jsonify|JsonResponse/.test(code) && (answers || /json|dict|serial/i.test(fn.name))) hit('whole-user-sent', line, 'likely', `The answer holds "${shown[1]}"`);

  // file = request.files['photo']; file.save(…)
  const saved = /\b(\w+)\.save\(/.exec(bare)?.[1];
  const upload = saved && taintOf(saved);
  if (upload && /files/i.test(upload.from)) {
    const checksType = /allowed|extension|splitext|mimetype|content_type|endswith|\.suffix|imghdr|filetype|magic\.|rsplit|Image\.open|validat/i.test(around);
    const hasLimit = /MAX_CONTENT_LENGTH|DATA_UPLOAD_MAX|FILE_UPLOAD_MAX/.test(project.codeText);
    if (!checksType || !hasLimit) hit('upload-unrestricted', line, checksType ? 'potential' : 'likely', !checksType && !hasLimit ? 'There is no file type check and no size limit (MAX_CONTENT_LENGTH)' : checksType ? 'There is no size limit (MAX_CONTENT_LENGTH)' : 'The type of the file is never checked');
  }

  // Inside "async def", one call that waits holds up everybody.
  if (fn.async) for (const c of callsIn(code, /^(time\.sleep|requests\.(get|post|put|patch|delete|head|request)|urllib\.request\.urlopen|subprocess\.(run|call|check_output|check_call)|os\.system)$/)) if (!/to_thread|run_in_executor|run_in_threadpool/.test(code)) hit('blocking-call', line, 'confirmed', `${c.name}() inside "async def ${fn.name}"`);
}
