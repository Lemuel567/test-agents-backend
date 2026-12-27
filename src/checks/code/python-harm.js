// Where input does harm in Python only: its commands, its packed objects, its templates and what it answers. The rest is in sinks.js.
import { keepHandOver } from '../hand-over.js';
import { brief, sureOfPage } from '../text/reading.js';
import { checkFor, cleansFor } from './names.js';
import { givesData } from './python-texts.js';
import { searchesIn } from './searches.js';
import { codeOf, holds } from './text.js';
import { pathOf, textOf } from './trees.js';
import { plainOf } from './words.js';

const SHELL_ALWAYS = /^(?:os\.(?:system|popen)|(?:commands|subprocess)\.get(?:status)?output|(?:asyncio\.)?create_subprocess_shell)\(\)$|\.exec_command\(\)$/;
const RUNS = /^(?:subprocess\.\w+|run|call|check_call|check_output|Popen)\(\)$/;
const READS_CODE = /^(?:(?:c|_)?[pP]ickle\.loads?|dill\.loads?|cloudpickle\.loads?|marshal\.loads?|jsonpickle\.decode|shelve\.open)\(\)$/;
const READS_FILE_WITH_CODE = /^(?:joblib\.load|(?:pd|pandas)\.read_pickle|(?:c|_)?[pP]ickle\.Unpickler)\(\)$/;
const READS_YAML = /^yaml\.(?:load|load_all|unsafe_load|unsafe_load_all|full_load)\(\)$/;
const ON_PATH = /\.(?:read_text|write_text|read_bytes|write_bytes|unlink|iterdir|rmdir)\(\)$/;
const ON_NEW_PATH = /^(?:(?:pathlib\.)?Path\(\)|\().*\.(?:open|touch|mkdir|glob|rglob|rename)\(\)$/;
// Only asks for a file: visitors can find out what there is on the server.
const LOOKS_FOR = /^os\.(?:path\.(?:exists|lexists|isfile|isdir|getsize|getmtime)|stat|access)\(\)$/;
const LOOKS_ON_PATH = /\.(?:exists|is_file|is_dir|stat)\(\)$/;
const ASKS_XML = /(?:^|\.)(?:xpath|xpath_eval|XPath|ETXPath)\(\)$|^(?:elementpath\.)?(?:iter_)?select\(\)$/;
const ASKS_DIRECTORY = /^(?!re\.).*\.(?:search|search_s|search_st|search_ext|search_ext_s|paged_search)\(\)$/;
const QUOTE = `(?:"'"|'"'|'\\\\''|"\\\\"")`;
const VIEWS = /^(?:flask\.)?(?:render_template|render|render_to_response|render_to_string)\(\)$|(?:^|\.)TemplateResponse\(\)$/;
const PAGES = /^(?:flask\.|markupsafe\.|web\.|responses\.)?(?:HttpResponse|HttpResponseBadRequest|HttpResponseNotFound|HttpResponseForbidden|HttpResponseServerError|make_response|HTMLResponse|Markup|mark_safe|Response)\(\)$/;
const OTHER_KIND = /application\/(?:json|xml|pdf|octet-stream|javascript)|text\/(?:plain|csv|xml|css)|image\/|mimetype/;
const SETS_OTHER_KIND = /(?:content_type|mimetype|media_type|content-type["']\s*\]?)\s*[=:,]\s*[rbu]?["'](?:application\/(?:json|xml|pdf|octet-stream)|text\/(?:plain|csv|xml))/i;
const FINDS = /\.(?:find|find_one|update_one|update_many|delete_one|delete_many|find_one_and_\w+|replace_one|count_documents)\(\)$/;
const STORES = /(?:^|\.)([A-Z]\w*|create|update|values|insert|insert_one|update_one|insert_many)\(\)$/;
const IN_REST = /\brest_framework\.response\b|\bfrom\s+rest_framework\s+import\b[^\n]*\bresponse\b/; // Django REST framework: sent as JSON
const HELD_BACK = /\.(?:dict|model_dump)\b|\b(?:validated|cleaned)_data\b/;
const WRITTEN_FOR_CACHE = /etag|cache|checksum|gravatar|digest_size|fingerprint|usedforsecurity/i;

// Everything that sinks.js knows about one statement comes in here.
export function createPythonHarm({ env, hit, line, bad, upTo, changes, command, path: checkedPath }) {
  const { app, fn, info, inputsIn, checked } = env;
  const shown = (seq) => brief(info.text.slice(seq.s ?? seq[0].s, seq.e ?? seq.at(-1).e));
  const isName = (seq) => seq?.length === 1 && seq[0].kind === 'name' && !seq[0].args;
  const given = (args, name, index = 0) => args.find((a) => a.label === name) ?? (args[index] && !args[index].label ? args[index] : null);

  // code = open("x.py").read(), and then exec(code)
  const comesFromFile = (seq) => {
    const text = isName(seq) && !seq[0].steps.length ? new RegExp(`(?<![\\w.])${seq[0].name}\\s*=(?!=)([^\\n]*)`).exec(env.text)?.[1] ?? '' : shown(seq);
    return /\.read(?:_text)?\(|\bopen\(|\breadlines?\(/.test(text) || (isName(seq) && new RegExp(`\\bopen\\([^\\n]*\\bas\\s+${seq[0].name}\\b`).test(env.text));
  };
  // if not text.startswith("'") or not text.endswith("'") or "'" in text[1:-1]: only one quoted text gets through.
  const isOneText = (seq) => isName(seq) && !seq[0].steps.length && [`\\.startswith\\(\\s*${QUOTE}`, `\\.endswith\\(\\s*${QUOTE}`].every((x) => new RegExp(`(?<![\\w.])${seq[0].name}${x}`).test(env.text))
    && new RegExp(`${QUOTE}\\s+(?:not\\s+)?in\\s+${seq[0].name}\\[\\s*1\\s*:\\s*-1\\s*\\]`).test(env.text);
  // query = params.urlencode(), and then mark_safe("?" + query)
  const isEncoded = (seq) => seq.slice(0, seq.findIndex((x) => x.word && x.op === 'for') >>> 0).every((x) => x.op !== undefined || cleansFor(pathOf(x), 'python').includes('html')
    || (x.kind === 'text' && x.parts.every((p) => typeof p === 'string' || isEncoded(p)) && x.steps.every((step) => (step.args ?? []).every(isEncoded))) || (x.kind === 'group' && x.args.every(isEncoded)) || (x.kind === 'name' && new RegExp(`(?<![\\w.])${x.name}\\s*=\\s*[^\\n]*\\b(?:urlencode|quote|quote_plus|escape|conditional_escape)\\([^\\n]*\\)\\s*(?:\\n|$)`).test(env.text)));

  function call(path, step, v, n) {
    const args = step.args ?? [];
    const [first] = args;
    commands(path, args, v);
    if (/^(?:eval|exec)\(\)$/.test(path) && first) runsCode(first, v);
    if (/^(?:__import__|(?:importlib\.)?import_module)\(\)$/.test(path) && first) {
      const from = bad(first, 'code');
      if (from) hit('code-from-input', line(v), 'likely', `${env.name(from)} decides which code runs`);
    }
    if (READS_CODE.test(path) || READS_YAML.test(path)) readsObjects(path, args, v);
    else if (READS_FILE_WITH_CODE.test(path)) {
      const from = first && bad(first, 'data');
      if (from) hit('unsafe-deserialization', line(v), 'likely', `${path} can run code hidden in the data`);
    }
    if (ON_PATH.test(path) || ON_NEW_PATH.test(path)) checkedPath(upTo(v, n - 1).find((x) => !x.safeFor.has('file') && !checked(x)), v);
    else if (LOOKS_FOR.test(path) && first) looksFor(bad(first, 'file'), v);
    else if (LOOKS_ON_PATH.test(path) && /\bpathlib\b|\bPath\(/.test(info.text)) looksFor(upTo(v, n - 1).find((x) => !x.safeFor.has('file') && !checked(x)), v);
    if (/\.save\(\)$/.test(path)) saves(v, n, args);
    if (/\.extra\(\)$/.test(path)) { // Django: .extra(where=["name = '%s'" % name])
      const from = args.filter((a, k) => (a.label ? !/params/.test(a.label) : k !== 2 && k !== 5)).map((a) => bad(a, 'sql')).find(Boolean);
      if (from) hit('sql-injection', line(v), 'likely', `${env.name(from)} goes into the query`);
    }
    if (ASKS_XML.test(path)) asksFor('xpath-injection', args[/select\(\)$/.test(path) ? 1 : 0], v);
    if (ASKS_DIRECTORY.test(path)) asksFor('ldap-injection', args.find((a) => /^(?:search_filter|filterstr|filter)$/.test(a.label ?? '')) ?? args[/\.(?:search|paged_search)\(\)$/.test(path) ? 1 : 2], v);
    if (VIEWS.test(path)) shows(args, v);
    if (PAGES.test(path)) answers(path, args, v);
    if (/^self\.wfile\.write\(\)$/.test(path) && first) writes(first, v);
    if (/^self\.send_header\(\)$/.test(path) && args[1] && args[0][0]?.kind === 'text' && /^location$/i.test(plainOf(args[0][0].word))) {
      const from = bad(args[1], 'url');
      if (from && !holds(fn, checkFor('url', 'python'))) hit('open-redirect', line(v), 'likely', `${env.name(from)} decides where visitors are sent`);
    }
    if (app.usesMongo && FINDS.test(path) && first) searches(first, v);
    if (/^hashlib\.(?:md5|sha1|sha256|sha512|new)\(\)$/.test(path)) hashes(path, args, v);
    if (STORES.test(path)) stores(path, args, v);
    if (/^setattr\(\)$/.test(path) && args.length === 3) {
      const key = inputsIn(args[1]).find((x) => !checked(x) && !/\.(?:validated|cleaned)_data$/.test(x.from));
      if (key && !holds(fn, HELD_BACK)) hit('mass-assignment', line(v), sureOfFields(), `Every field of ${env.name(key)} is copied over`);
    }
    if (/(?:^|\.)execute(?:script|many)?\(\)$|\.raw\(\)$/.test(path) && isName(first) && !first[0].steps.length) { // The whole question comes from the AI model.
      const from = inputsIn(first).find((x) => x.by && !x.safeFor.has('sql'));
      if (from) hit('ai-answer-run', line(v), 'potential', `${env.name(from)} is run as a database query. Give it an account that can only read`);
    }
  }

  // Told at the end of the function, when nothing worse happens with the file.
  function looksFor(from, v) {
    if (from && !holds(fn, checkFor('file', 'python'))) fn.asked ??= { line: line(v), note: `${env.name(from)} decides which file is looked for` };
  }

  // The question was put together before. When that was in this file, it was told there.
  function asksFor(rule, question, v) {
    if (!question || (question.label && !/filter/.test(question.label)) || !searchesIn(info).some((x) => x.rule === rule)) return;
    const from = bad(question, 'search');
    if (from) hit(rule, line(v), 'likely', `${env.name(from)} becomes part of the question`);
  }

  function commands(path, args, v) {
    const isShell = args.some((a) => a.label === 'shell' && a.length === 1 && a[0].name !== 'False');
    if (!SHELL_ALWAYS.test(path) && !RUNS.test(path)) return;
    if (!SHELL_ALWAYS.test(path) && app.find(v, v.steps.length, fn).length) return; // The app's own run()
    const first = given(args, 'args') ?? args[0];
    if (!first || first.label === 'shell') return;
    const from = inputsIn(first).find((x) => x.by && !x.safeFor.has('shell'));
    if (from && isName(first)) hit('ai-can-run-code', line(v), 'likely', `${env.name(from)} is run as a command`);
    else command(v, [Object.assign([...first], { label: null, s: first.s, e: first.e })], path, isShell || SHELL_ALWAYS.test(path));
  }

  function runsCode(first, v) {
    if (isOneText(first)) return;
    const from = bad(first, 'code') ?? (/\binput\(/.test(shown(first)) ? { from: 'input()' } : null);
    if (from) hit(from.by ? 'ai-can-run-code' : 'code-from-input', line(v), 'likely', `${from.safeFor ? env.name(from) : from.from} is run as code`);
    else if (changes(first) && !(isName(first) && checked({ name: first[0].name }))) hit('code-from-text', line(v), comesFromFile(first) ? 'potential' : 'likely', `${shown(first)} is run as code`);
  }

  // pickle.loads(verify_signed(payload)), also with a name in between: only what the app has signed itself gets that far.
  function isSigned(first) {
    const set = isName(first) ? new RegExp(`\\b${first[0].name}\\s*=\\s*([^\\n]+)`).exec(codeOf(fn))?.[1] : shown(first);
    return /^(?:[\w.]*\.)?\w*(?:verif|unsign|authenticat|check_?sign|valid\w*_sign)\w*\(/i.test(set ?? '') || (/compare_digest\(/.test(codeOf(fn)) && /\braise\b/.test(codeOf(fn)));
  }

  function readsObjects(path, args, v) {
    const isYaml = path.startsWith('yaml');
    if (isYaml && /SafeLoader|BaseLoader/.test(textOf(info, v))) return;
    const name = path.replace(/\(\)$/, '');
    if (!args[0] || env.fixedOf(args[0]) || isSigned(args[0])) return;
    hit('unsafe-deserialization', line(v), bad(args[0], 'data') ? 'likely' : 'potential', isYaml ? `${name}() can create any object. Use yaml.safe_load()` : `${name}() can run code hidden in the data`);
  }

  // file = request.files["photo"], and then file.save(…)
  function saves(v, n, args) {
    const file = upTo(v, n - 1).find((x) => /files/i.test(x.from));
    if (!file) return;
    const name = args[0] && bad(args[0], 'file');
    if (name) checkedPath(name, v);
    const checksType = holds(fn, /allowed|extension|splitext|mimetype|content_type|endswith|\.suffix|imghdr|filetype|magic\.|rsplit|Image\.open|validat/i);
    const hasLimit = /MAX_CONTENT_LENGTH|DATA_UPLOAD_MAX|FILE_UPLOAD_MAX/.test(app.project.codeText);
    if (!checksType || !hasLimit) hit('upload-unrestricted', line(v), checksType ? 'potential' : 'likely', !checksType && !hasLimit ? 'There is no file type check and no size limit (MAX_CONTENT_LENGTH)' : checksType ? 'There is no size limit (MAX_CONTENT_LENGTH)' : 'The type of the file is never checked');
  }

  // render_template("search.html", q=q), render(request, "search.html", {"q": q}): the page decides whether that does harm.
  function shows(args, v) {
    const view = args.map((a) => (a.length === 1 && a[0].kind === 'text' ? /^[\w./ -]+\.\w+$/.exec(plainOf(a[0].word))?.[0] : null)).find(Boolean);
    if (!view) return;
    const keep = (name, list) => {
      const from = list.find((x) => !x.safeFor.has('html') && !checked(x));
      if (from) keepHandOver(app.project, { views: [view], name, from: env.name(from), file: info.file.path, line: line(v) });
    };
    for (const a of args) {
      if (a.label && !/^(?:context|name|request|status_code|media_type|template_name)$/.test(a.label)) keep(a.label, inputsIn(a));
      else for (const [name, slot] of env.entriesOf(a) ?? []) keep(String(name), slot.inputs);
    }
  }

  // Django REST framework only makes pages when it is told to, above the function or in its class.
  function rendersPages() {
    const at = fn.cls?.fields.get('renderer_classes')?.line;
    return /HTMLRenderer/.test(`${fn.own?.decorators.join(' ')} ${at ? info.text.split('\n').slice(at - 1, at + 2).join(' ') : ''}`);
  }

  function answers(path, args, v) {
    const whole = textOf(info, v);
    if (path.startsWith('web.') && !/text\/html/.test(whole)) return; // aiohttp sends plain text unless told otherwise.
    if (path === 'Response()' && IN_REST.test(info.text) && !rendersPages()) return;
    let first = args.find((a) => /^(?:response|content|text|body)$/.test(a.label ?? '')) ?? (args[0]?.label ? null : args[0]);
    if (first?.length === 1 && first[0].kind === 'group' && first[0].name === '(' && first[0].args.length > 1) [first] = first[0].args; // make_response((text, 200, headers))
    if (!first) return;
    const from = givesData(first, env) || OTHER_KIND.test(whole) || holds(fn, SETS_OTHER_KIND) ? null : bad(first, 'html');
    if (from) hit('xss-from-input', line(v), sureOfPage(from.from), `${env.name(from)} is written into the page`);
    else if (/(?:Markup|mark_safe)\(\)$/.test(path) && changes(first) && !isEncoded(first)) hit('html-from-variable', line(v), 'potential', `${shown(first)} is shown as raw HTML`);
  }

  // Python's own web server: self.wfile.write(page.encode())
  function writes(first, v) {
    const from = givesData(first, env) || holds(fn, SETS_OTHER_KIND) ? null : bad(first, 'html');
    if (from) hit('xss-from-input', line(v), holds(fn, /text\/html|<\/?[a-z][a-z\d]*[\s>]/i) ? sureOfPage(from.from) : 'potential', `${env.name(from)} is written into the page`);
  }

  // Mongo: {"name": {"$ne": ""}} can be sent in place of a name.
  function searches(first, v) {
    const isRaw = (x) => /json|data/.test(x.from) && !checked(x);
    const own = first.length === 1 && first[0].kind === 'group' ? first[0].args : [first];
    for (const value of own) {
      if (!isOneValue(value)) continue;
      const from = inputsIn(value).find(isRaw);
      if (!from) continue;
      hit('nosql-injection', line(v), 'likely', `${env.name(from)} goes into the search unchecked`);
      return;
    }
  }
  const isOneValue = (seq) => seq.length === 1 && seq[0].kind === 'name' && !seq[0].args && seq[0].steps.every((x) => x.index || !x.args || /^(?:get|get_json|pop)$/.test(x.name));

  function hashes(path, args, v) {
    const isNew = path === 'hashlib.new()';
    const way = isNew ? String(env.fixedOf(args[0] ?? [])?.value ?? '') : path.slice(8, -2);
    const rest = isNew ? args.slice(1) : args;
    const isPassword = rest.some((a) => /passw|passwd|\bpwd\b/i.test(info.text.slice(a.s, a.e)) || inputsIn(a).some((x) => /passw|\bpwd\b/i.test(x.from)));
    // def hash_password(text), class Password: def _make_hash(self, text). Not def reset_password(email), which makes a code.
    const isMadeForThem = /(?:^|_)(?:hash|encrypt|encod|digest|crypt|make|check|verif|valid|compare|set|store|save|salt)\w*pass(?:word|wd)|pass(?:word|wd)_?(?:hash|encrypt|encod|digest|crypt|check|verif|valid|compar|salt)/i.test(fn.name) || (/pass(?:word|wd)/i.test(fn.cls?.name ?? '') && /hash|encrypt|encod|digest|crypt|check|verif/i.test(fn.name));
    if ((isPassword || isMadeForThem) && way) hit('fast-password-hash', line(v), 'likely', `Uses ${way}`);
    else if (/^(?:md5|sha-?1)$/i.test(way) && !WRITTEN_FOR_CACHE.test(`${textOf(info, v)} ${env.text.slice(0, 600)}`)) hit('weak-hash', line(v), 'potential', `Uses ${way}`);
  }

  // User(**request.json), users.insert_one(request.json)
  function stores(path, args, v) {
    const [, name] = STORES.exec(path);
    if (/^(?:dict|Response|JSONResponse)$/.test(name)) return;
    const all = args.find((a) => a[0]?.op === '**')?.slice(1) ?? (/^insert_(?:one|many)$/.test(name) ? args[0] : null);
    if (!all?.length || HELD_BACK.test(shown(all))) return;
    const from = inputsIn(all).find((x) => x.isAll && !checked(x) && /json|form|POST|data|body/i.test(x.from));
    if (from) hit('mass-assignment', line(v), sureOfFields(), `${env.name(from)} is passed to ${pathOf(v).replace(/\(\)(?=\.|$)/g, '')}() as a whole`);
  }
  const sureOfFields = () => (app.project.hasPowerFields ? 'likely' : 'potential');

  // Flask and Bottle send a text that a view hands back as a page.
  function answered(back) {
    if (!fn.route || /fastapi/i.test(info.file.text)) return;
    const end = back.findIndex((x) => x.op === ',');
    const body = end < 0 ? back : back.slice(0, end);
    if (!body.length || givesData(body, env)) return;
    if (OTHER_KIND.test(info.text.slice(back[0].s, back.at(-1).e ?? back.at(-1).s)) || holds(fn, SETS_OTHER_KIND)) return;
    const from = bad(body, 'html');
    if (from) hit('xss-from-input', line(body.find((x) => x.op === undefined)), sureOfPage(from.from), `${env.name(from)} is written into the page`);
  }

  return { call, answered };
}
