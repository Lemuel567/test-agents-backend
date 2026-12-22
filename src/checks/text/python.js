// Python: follows request values through each function, line by line.
import { looksLikeSecret, SECRET_FIELD } from '../secret-shapes.js';
import { brief, callsIn, CODE_WORD, SECRET_WORD, splitArguments, SQL, SQL_CASE, VALUE_SPOT } from './reading.js';

const SOURCE = /\b(?:self\.|flask\.)?request\.(?:args|form|values|json|data|files|cookies|headers|GET|POST|query_params|path_params|get_json|body|stream|META|url|full_path|query_string|user_agent|referrer)\b(?:\[[^\]]*\]|\.get\([^)]*\)|\.getlist\([^)]*\)|\(\)(?:\[[^\]]*\]|\.get\([^)]*\))?)?/;
const ROUTE = /^@[\w.]+\.(route|get|post|put|patch|delete|api_route|websocket)\(\s*(?:[rf]?["']([^"']*)["'])?/;
const CLEAN = /^(int|float|bool|len|abs|round|hash|uuid\.UUID|UUID|escape|html\.escape|bleach\.clean|secure_filename|quote|quote_plus|urllib\.parse\.quote|shlex\.quote|generate_password_hash|check_password_hash|check_password|make_password|hashlib\.\w+|bcrypt\.\w+|safe_join|ObjectId|isinstance|is_safe_url|url_for|date\.fromisoformat|datetime\.\w+)$/;
const PASS = /^(str|repr|json\.loads|loads|os\.path\.join|path\.join|Path|pathlib\.Path|dict|list|tuple|sorted|format|unquote|base64\.b64decode|b64decode|urljoin|request\.[\w.]+|self\.request\.[\w.]+)$/;
const PASSWORD = /^(user_?|raw_?|plain_?|form_?|new_?)?(password|passwd|pwd|passw|pass)$/i;

// Joins lines that belong together (open brackets, triple quotes, backslashes) and drops comments.
export function logicalLines(text) {
  const out = [];
  let i = 0;
  let line = 1;
  let current = null;
  let depth = 0;
  const strings = [];
  const begin = () => (current ??= { line, indent: 0, code: '', bare: '' });
  const add = (c, bare = c) => {
    begin();
    current.code += c;
    current.bare += bare;
  };
  const finish = () => {
    if (current?.code.trim()) {
      current.indent = current.code.length - current.code.trimStart().length;
      out.push(current);
    }
    current = null;
  };
  while (i < text.length) {
    const c = text[i];
    if (c === '#') {
      while (i < text.length && text[i] !== '\n') i++;
      continue;
    }
    if (c === '\\' && /\r?\n/.test(text.slice(i + 1, i + 3).match(/^\r?\n/)?.[0] ?? '')) {
      i += text[i + 1] === '\r' ? 3 : 2;
      line++;
      add(' ');
      continue;
    }
    if (c === '\n') {
      if (depth > 0) add(' ');
      else finish();
      line++;
      i++;
      continue;
    }
    if (c === '"' || c === "'") {
      const prefix = /([rbfuRBFU]{0,2})$/.exec(current?.code ?? '')?.[1] ?? '';
      const isF = /f/i.test(prefix);
      const raw = /r/i.test(prefix);
      const quote = text.startsWith(c.repeat(3), i) ? c.repeat(3) : c;
      begin();
      const start = current.code.length;
      add(quote);
      i += quote.length;
      while (i < text.length && !text.startsWith(quote, i)) {
        if (text[i] === '\\' && !raw) {
          add(text.slice(i, i + 2), '  ');
          if (text[i + 1] === '\n') line++;
          i += 2;
          continue;
        }
        if (text[i] === '\n') {
          if (quote.length === 1) break;
          line++;
        }
        if (isF && text[i] === '{' && text[i + 1] !== '{') {
          let level = 0;
          do {
            if (text[i] === '{') level++;
            if (text[i] === '}') level--;
            add(text[i]);
            i++;
          } while (i < text.length && level > 0 && text[i] !== '\n');
          continue;
        }
        add(text[i], ' ');
        i++;
      }
      add(quote);
      i += quote.length;
      strings.push({ owner: current, start, end: current.code.length, isF });
      (current.strings ??= []).push({ start, end: current.code.length, isF, value: current.code.slice(start + quote.length, -quote.length) });
      continue;
    }
    if ('([{'.includes(c)) depth++;
    else if (')]}'.includes(c)) depth = Math.max(0, depth - 1);
    add(c);
    i++;
  }
  const unclosed = depth > 0 ? current?.line : null;
  finish();
  return { lines: out, unclosed };
}

function functionsIn(lines) {
  const functions = [];
  for (let i = 0; i < lines.length; i++) {
    const m = /^\s*(async\s+)?def\s+(\w+)\s*\(([\s\S]*)\)\s*(?:->[^:]+)?:/.exec(lines[i].code);
    if (!m) continue;
    const decorators = [];
    for (let k = i - 1; k >= 0 && lines[k].indent === lines[i].indent && /^\s*@/.test(lines[k].code); k--) decorators.unshift(lines[k].code.trim());
    let end = i + 1;
    while (end < lines.length && lines[end].indent > lines[i].indent) end++;
    functions.push({ name: m[2], async: Boolean(m[1]), params: splitArguments(m[3]), decorators, start: i, end, line: lines[i].line, indent: lines[i].indent });
  }
  return functions;
}

export default {
  id: 'code-python',
  surface: 'Python code',
  fields: ['security', 'privacy', 'reliability', 'performance', 'quality'],
  notApplicable: 'The app has no Python code.',
  applies: (project) => project.files.some((f) => f.lang === 'python'),

  async run({ project, report }) {
    const usesMongo = /\b(pymongo|flask_pymongo|motor|mongoengine)\b/.test(project.codeText);
    project.pythonRoutes = [];
    for (const file of project.files) if (file.lang === 'python') checkFile(file, project, usesMongo, report);
  },
};

function checkFile(file, project, usesMongo, report) {
  const { lines, unclosed } = logicalLines(file.text);
  const hit = (rule, line, certainty, note, secrets) => report({ rule, file: file.path, line, certainty, note, secrets });
  if (unclosed) hit('syntax-error', unclosed, 'likely', 'A bracket that opens here is never closed');
  const functions = functionsIn(lines);
  if (file.isTest) return;

  const isWeb = /\b(flask|django|fastapi|starlette|bottle|sanic|tornado|aiohttp)\b/.test(file.text);
  const isSettings = /(^|\/)(settings|config|base|production|prod)[\w-]*\.py$|\/settings\//.test(file.path) && !/(dev|local|test)[\w-]*\.py$/.test(file.path);

  // --- One line at a time ---
  const constants = new Map();
  for (const l of lines) {
    const { code, line } = l;
    const flat = code.trim();
    const assignment = /^([\w.]+(?:\[["'][\w-]+["']\])?)\s*(?::\s*[\w[\], .|]+)?=\s*([\s\S]+)$/.exec(flat);
    if (assignment) {
      const name = /\[["']([\w-]+)["']\]$/.exec(assignment[1])?.[1] ?? assignment[1].split('.').at(-1);
      const literal = /^[rbu]?(["'])([^"'\n]*)\1\s*$/i.exec(assignment[2]);
      if (l.indent === 0 && literal) constants.set(name, literal[2]);
      if (literal && /^(secret_?key|jwt_?secret(_key)?|app_?secret|session_?secret|token_?secret)$/i.test(name) && literal[2].length > 2 && !/^\$|\{\{/.test(literal[2]) && !file.isExample) hit('hardcoded-secret', line, 'confirmed', `The value of "${name}" is written out`, [literal[2]]);
      else if (literal && SECRET_FIELD.test(name) && looksLikeSecret(literal[2], name)) hit('hardcoded-secret', line, 'likely', `The value of "${name}" is written out`, [literal[2]]);
      if (CODE_WORD.test(name) && !/name$|type$|length|count/i.test(name) && /\brandom\.(random|randint|randrange|choices?|sample|getrandbits)\(/.test(assignment[2]) && !/SystemRandom|secrets\./.test(assignment[2])) hit('predictable-token', line, 'likely', `"${name}" comes from the random module`);
      if (name === 'DEBUG' && /^True\b/.test(assignment[2]) && isSettings) hit('debug-mode-on', line, 'confirmed', 'DEBUG = True');
      if (name === 'ALLOWED_HOSTS' && /["']\*["']/.test(assignment[2])) hit('any-host-allowed', line, 'confirmed');
      if (/^(CORS_ALLOW_ALL_ORIGINS|CORS_ORIGIN_ALLOW_ALL)$/.test(name) && /^True/.test(assignment[2])) hit(/CORS_ALLOW_CREDENTIALS\s*=\s*True/.test(file.text) ? 'cors-any-site-login' : 'cors-any-site', line, 'confirmed');
      if (/^(SESSION_COOKIE_HTTPONLY|SESSION_COOKIE_SECURE)$/.test(name) && /^False/.test(assignment[2]) && !/dev|local/.test(file.path)) hit('weak-login-cookie', line, 'confirmed', `${name} is switched off`);
      if (name === 'WTF_CSRF_ENABLED' && /^False/.test(assignment[2])) hit('csrf-off', line, 'confirmed');
    }
    for (const c of callsIn(code, /^(os\.environ\.get|os\.getenv|environ\.get|getenv|config|env)$/)) {
      const key = /^["']([\w-]+)["']$/.exec(c.args[0] ?? '')?.[1];
      const fallback = /^(?:default\s*=\s*)?[rbu]?["']([^"']{3,})["']$/i.exec(c.args[1] ?? '')?.[1];
      if (key && fallback && /SECRET|JWT|TOKEN|PASSWORD|PRIVATE|API_?KEY/i.test(key) && !/_URL$|EXPIR/i.test(key)) hit('default-secret', line, 'confirmed', `Used when ${key} is missing`, [fallback]);
    }
    if (/\.run\([^)]*\bdebug\s*=\s*True/.test(code) || /\bFastAPI\([^)]*\bdebug\s*=\s*True/.test(code)) hit('debug-mode-on', line, 'confirmed', 'debug=True');
    if (/\b(static_folder|directory)\s*=\s*["']\.?\/?["']|\bsend_from_directory\(\s*["']\.?\/?["']/.test(code)) hit('whole-folder-served', line, 'confirmed');
    if (/^@csrf_exempt\b|\bcsrf_exempt\(/.test(flat)) hit('csrf-off', line, 'confirmed', 'csrf_exempt');
    if (/\bverify\s*=\s*False\b/.test(code) && /requests\.|httpx|session\.|\.(get|post|put|request)\(/.test(code)) hit('tls-check-off', line, 'confirmed', 'verify=False');
    if (/_create_unverified_context|CERT_NONE\b/.test(code)) hit('tls-check-off', line, 'confirmed');
    if (/verify_signature["']?\s*:\s*False/.test(code) || (/\bjwt\.decode\(/.test(code) && /verify\s*=\s*False/.test(code))) hit('jwt-not-verified', line, 'confirmed');
    if (/\bjwt\.encode\(\s*\{/.test(code) && !/["']exp["']/.test(code)) hit('jwt-no-expiry', line, 'likely', 'The token has no "exp"');
    if (/\bCORS\(\s*\w+\s*\)/.test(code)) hit('cors-any-site', line, 'confirmed', 'CORS() without settings allows every website');
    if (/allow_origins\s*=\s*\[\s*["']\*["']/.test(code)) hit(/allow_credentials\s*=\s*True/.test(code) ? 'cors-any-site-login' : 'cors-any-site', line, 'confirmed');
    if (/resolve_entities\s*=\s*True|feature_external_[gp]es\s*,\s*(True|1)/.test(code)) hit('xxe', line, 'likely');
    if (/\bpdb\.set_trace\(|^\s*breakpoint\(\)/.test(code)) hit('debug-leftovers', line, 'confirmed', 'The app stops here and waits for a debugger');
    if (/\bautoescape\s*=\s*False/.test(code)) hit('html-from-variable', line, 'confirmed', 'Templates no longer clean the values they show');
    if (/^from\s+[\w.]+\s+import\s+\*/.test(flat) && file.name !== '__init__.py') hit('wildcard-import', line, 'confirmed');
    if (/\bis\s+(not\s+)?(["'\d]|\[|\()/.test(l.bare) && !/\bis\s+(not\s+)?\(?\s*(None|True|False)/.test(code)) hit('broken-logic', line, 'confirmed', '"is" checks for the same object. Use == to compare values');
    for (const c of callsIn(code, /^(requests|httpx)\.(get|post|put|patch|delete|head|request)$/)) if (!/\btimeout\s*=/.test(c.inside) && !/\*\*/.test(c.inside) && c.name.startsWith('requests')) hit('request-no-timeout', line, 'confirmed', `${c.name}() has no timeout`);
    for (const c of callsIn(code, /(^|\.)set_cookie$/)) {
      const name = /^(?:key\s*=\s*)?["']([\w-]+)["']$/.exec(c.args[0] ?? '')?.[1] ?? '';
      if (/token|jwt|sess|auth|login/i.test(name) && !/csrf/i.test(name)) {
        const missing = ['httponly', 'secure'].filter((k) => !new RegExp(`\\b${k}\\s*=\\s*(True|\\w*(?!False))`).test(c.inside) || new RegExp(`\\b${k}\\s*=\\s*False`).test(c.inside));
        if (missing.length) hit('weak-login-cookie', line, 'confirmed', `The "${name}" cookie has no ${missing.join(', ')}`);
      }
    }
    for (const c of callsIn(code, /^(print|logging\.\w+|logger\.\w+|log\.\w+|app\.logger\.\w+|current_app\.logger\.\w+)$/)) {
      const word = [...(l.bare.slice(c.index, c.end).matchAll(/\b([A-Za-z_][\w.]*)(?:\[["']([\w-]+)["']\])?/g))].map((m) => m[2] ?? m[1].split('.').at(-1)).find((w) => SECRET_WORD.test(w));
      const named = word ?? /\{[^}]*\b(password|passwd|secret|token|otp)\b[^}]*\}/i.exec(c.inside)?.[1];
      if (named && !/^(token)$/.test(named)) hit('personal-data-in-logs', line, 'confirmed', `${named} is logged`);
    }
  }

  checkImports(file, lines, hit);

  // --- Errors that disappear ---
  for (let i = 0; i < lines.length - 1; i++) {
    if (!/^\s*except\b/.test(lines[i].code)) continue;
    const next = lines[i + 1];
    const after = lines[i + 2];
    const broad = /^\s*except\s*(:|(\(|)\s*(Exception|BaseException)\b)/.test(lines[i].code);
    if (next.indent > lines[i].indent && /^\s*(pass|\.\.\.)\s*$/.test(next.code) && (!after || after.indent <= lines[i].indent) && broad) hit('swallowed-error', lines[i].line, 'confirmed');
  }

  // --- Each function, following values from the request ---
  for (const fn of functions) {
    const body = lines.slice(fn.start + 1, fn.end);
    const code = body.map((l) => l.code).join('\n');
    const inner = functions.filter((f) => f.start > fn.start && f.end <= fn.end);
    const own = body.filter((l) => !inner.some((f) => l.line >= f.line && l.line < (lines[f.end]?.line ?? Infinity)));
    const route = fn.decorators.map((d) => ROUTE.exec(d)).find(Boolean);

    for (const p of fn.params) if (/=\s*(\[\s*\]|\{\s*\}|list\(\)|dict\(\)|set\(\))\s*$/.test(p)) hit('mutable-default', fn.line, 'confirmed', `${brief(p)} in ${fn.name}()`);
    const values = fn.params.filter((p) => !/^(self|cls|\*)/.test(p));
    if (values.length > 7 && !route) hit('too-many-parameters', fn.line, 'confirmed', `${fn.name}() takes ${values.length} values`);
    const branches = own.filter((l) => /^\s*(if|elif|for|while|except|case)\b/.test(l.bare)).length + (own.map((l) => l.bare).join(' ').match(/\b(and|or)\b/g)?.length ?? 0) + 1;
    if (branches > 20) hit('complex-function', fn.line, 'confirmed', `${fn.name}() has ${branches} paths. Aim for 10 or fewer`);
    const length = (lines[fn.end - 1]?.line ?? fn.line) - fn.line;
    if (length > 150) hit('long-function', fn.line, 'confirmed', `${fn.name}() is about ${length} lines long`);

    const tainted = new Map();
    if (route) {
      for (const p of fn.params) {
        const [, name, type = ''] = /^(\w+)\s*(?::\s*([^=]+))?/.exec(p) ?? [];
        const inPath = new RegExp(`[<{](?:(\\w+):)?${name}[>}:]`).exec(route[2] ?? '');
        if (!name || /^(request|req|response|db|session|current_user|user|background_tasks|self)$/.test(name) || /Depends\(|Security\(/.test(p)) continue;
        if (/\b(int|float|bool|UUID|date|datetime|Session|Request|Response|BackgroundTasks)\b/.test(type) || /^(int|float|uuid)$/.test(inPath?.[1] ?? '')) continue;
        if (inPath || /\.(get|post|put|patch|delete)\(/.test(fn.decorators.join(' '))) tainted.set(name, name);
      }
      project.pythonRoutes.push(describeRoute(file, fn, route, code));
    }

    let written = '';
    const taintOf = (expression) => {
      const text = simplify(expression, tainted);
      const direct = SOURCE.exec(text);
      if (direct) return brief((SOURCE.exec(written) ?? direct)[0], 50); // From the line as written, so field names show.
      for (const [name, from] of tainted) if (new RegExp(`(?<![\\w."'])${name}\\b(?!\\s*=[^=])`).test(text)) return from;
      return null;
    };
    const guarded = (name) => new RegExp(`\\b${name}\\s+(not\\s+)?in\\s+[\\w[(]|\\.(match|fullmatch)\\([^)]*\\b${name}\\b|\\b${name}\\.(isdigit|isalnum|isnumeric|isdecimal)\\(`).test(code);

    for (const l of own) {
      written = l.code;
      const assignment = /^\s*([\w, ]+?)\s*(?::\s*[\w[\], .|]+)?(\+?=)(?!=)\s*([\s\S]+)$/.exec(l.bare);
      checkSinks(l, taintOf, guarded, { hit, code, file, usesMongo, constants, fn, isWeb, project, route });
      if (assignment) {
        const from = taintOf(assignment[3]);
        for (const name of assignment[1].split(',').map((n) => n.trim()).filter((n) => /^\w+$/.test(n))) {
          if (from && !guarded(name)) tainted.set(name, from);
          else if (assignment[2] === '=') tainted.delete(name);
        }
      }
      const loop = /^\s*(?:async\s+)?for\s+(\w+)\s+in\s+([\s\S]+):\s*$/.exec(l.bare);
      const each = loop && taintOf(loop[2]);
      if (each) tainted.set(loop[1], each);
    }

    checkLoops(own, hit);
  }

  // Code outside functions: only the checks that need no request.
  const outside = lines.filter((l, i) => !functions.some((f) => i > f.start && i < f.end));
  const none = () => null;
  for (const l of outside) checkSinks(l, none, () => false, { hit, code: '', file, usesMongo, constants, fn: null, isWeb, project });
}

// Removes calls that make a value safe, and arguments of calls whose result says nothing about the value.
function simplify(expression, tainted) {
  let text = expression;
  for (let round = 0; round < 6; round++) {
    let changed = false;
    for (const c of callsIn(text, /./)) {
      const base = c.name.split('.')[0];
      if (CLEAN.test(c.name) || /(^|\.)(isdigit|startswith|endswith|count|index|find)$/.test(c.name)) {
        text = `${text.slice(0, c.index)} SAFE ${text.slice(c.end)}`;
        changed = true;
        break;
      }
      const passes = PASS.test(c.name) || tainted.has(base) || SOURCE.test(c.name) || /(^|\.)format$/.test(c.name) || c.args.length === 0;
      if (!passes && c.inside.trim()) {
        text = `${text.slice(0, c.index)}${tainted.has(base) ? c.name : ' CALL'} ${text.slice(c.end)}`;
        changed = true;
        break;
      }
    }
    if (!changed) break;
  }
  return text;
}

function checkSinks(l, taintOf, guarded, env) {
  const { hit, code: around, file, usesMongo, constants, fn, isWeb, project, route } = env;
  const { code, bare, line } = l;
  const at = (c, i = 0) => {
    // The same argument, taken from the version with plain text blanked.
    const args = splitArguments(bare.slice(bare.indexOf('(', c.index) + 1, c.end - 1));
    return args[i] ?? '';
  };
  const changes = (text) => /[A-Za-z_]\w*/.test(text.replace(/\b[rbuf]?(["'])\s*\1/gi, '').replace(/\b[A-Z][A-Z0-9_]+\b/g, '').replace(/\b(str|format|settings|config|self|os|environ|path|join|dirname|abspath|sys|executable|__file__|BASE_DIR)\b/g, ''));

  // Queries built from text.
  for (const s of l.strings ?? []) {
    if (!SQL.test(s.value) || !SQL_CASE.test(s.value)) continue;
    const after = bare.slice(s.end);
    const holes = s.isF ? [...s.value.matchAll(/\{([^{}]+)\}/g)].map((m) => ({ expression: m[1], before: s.value.slice(0, m.index) })) : [];
    const percent = /^\s*%\s*([\s\S]+)$/.exec(after);
    const format = /^\s*\.format\(/.test(after);
    const plus = /^\s*\+\s*([\s\S]+)$/.exec(after);
    if (percent) for (const e of splitArguments(percent[1].replace(/^\(|\)\s*\)?$/g, ''))) holes.push({ expression: e, before: `${s.value.split(/%\(?\w*\)?[sd]/)[0]}` });
    if (format) for (const e of callsIn(`f${after.trim().replace(/^\./, '.')}`, /^f\.format$/)[0]?.args ?? []) holes.push({ expression: e.replace(/^\w+\s*=/, ''), before: s.value.split(/\{\w*\}/)[0] });
    if (plus) holes.push({ expression: splitArguments(plus[1])[0] ?? plus[1], before: s.value });
    if (!holes.length) continue;
    const bad = holes.map((h) => ({ h, from: taintOf(h.expression) })).find((x) => x.from && !guarded(x.from.split(/[.[]/)[0]));
    if (bad) hit('sql-injection', line, 'likely', `${bad.from} goes into the query`);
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
    if (from && !guarded(from.split(/[.[]/)[0])) hit('command-injection', line, 'likely', `${from} goes into the command`);
    else if (!from && changes(first) && !constants.has(first.trim())) hit('command-string-building', line, 'potential', `${brief(c.args[0] ?? '')} is run as a command`);
  }
  for (const c of callsIn(code, /^(eval|exec)$/)) {
    const first = at(c);
    const from = taintOf(first) ?? (/\binput\(/.test(first) ? 'input()' : null);
    if (from) hit('code-from-input', line, 'likely', `${from} is run as code`);
    else if (changes(first)) hit('code-from-text', line, /\.read(_text)?\(|\bopen\(/.test(first) ? 'potential' : 'likely', `${brief(c.args[0] ?? '')} is run as code`);
  }
  for (const c of callsIn(code, /^(c?[Pp]ickle\.loads?|dill\.loads?|marshal\.loads?|jsonpickle\.decode|shelve\.open)$/)) hit('unsafe-deserialization', line, taintOf(at(c)) ? 'likely' : 'potential', `${c.name}() can run code hidden in the data`);
  for (const c of callsIn(code, /^yaml\.(load|load_all|unsafe_load)$/)) if (!/SafeLoader|BaseLoader/.test(c.inside)) hit('unsafe-deserialization', line, taintOf(at(c)) ? 'likely' : 'potential', `${c.name}() can create any object. Use yaml.safe_load()`);
  for (const c of callsIn(code, /^(render_template_string|Template|jinja2\.Template|env\.from_string)$/)) {
    const from = taintOf(at(c));
    if (from) hit('template-injection', line, 'likely', `${from} becomes part of the template`);
  }
  const pathChecked = /secure_filename|basename|safe_join|realpath|commonpath|abspath|is_relative_to|\.\.["'/]/.test(around);
  for (const c of callsIn(code, /^(open|send_file|FileResponse|os\.(remove|unlink|listdir|rename)|shutil\.\w+|io\.open|FileSystemStorage)$/)) {
    const from = taintOf(at(c));
    if (from && !pathChecked && !guarded(from.split(/[.[]/)[0])) hit('path-traversal', line, 'likely', `${from} is part of the file path`);
  }
  for (const c of callsIn(code, /^(requests|httpx|aiohttp|session|client)\.(get|post|put|patch|delete|head|request)$|^(urllib\.request\.)?urlopen$/)) {
    const index = /\.request$/.test(c.name) && !/urllib/.test(c.name) ? 1 : 0;
    const from = taintOf(at(c, index));
    const written = c.args[index] ?? '';
    if (from && !/^[rbuf]*["']https?:\/\/[^/{"'%]+\//i.test(written) && !/^[A-Z_]+\s*\+|^f["']\{[A-Z_.a-z]+\}\//.test(written) && !/urlparse|allowed|whitelist|startswith/i.test(around)) hit('ssrf', line, 'likely', `${from} decides which address is opened`);
  }
  for (const c of callsIn(code, /^(redirect|HttpResponseRedirect|RedirectResponse|flask\.redirect)$/)) {
    const from = taintOf(at(c));
    if (from && !/request\.(url|full_path|referrer)$/.test(from) && !/url_has_allowed_host|is_safe_url|url_for|urlparse|startswith/.test(around) && !/^[rbuf]*["']\/[^/{]/i.test(c.args[0] ?? '')) hit('open-redirect', line, 'likely', `${from} decides where visitors are sent`);
  }
  for (const c of callsIn(code, /^(HttpResponse|make_response|HTMLResponse|Markup|mark_safe|Response)$/)) {
    const from = taintOf(at(c));
    if (from && !/application\/json|text\/plain|mimetype/.test(c.inside)) hit('xss-from-input', line, 'likely', `${from} is written into the page`);
    else if (/^(Markup|mark_safe)$/.test(c.name) && changes(at(c))) hit('html-from-variable', line, 'potential', `${brief(c.args[0] ?? '')} is shown as raw HTML`);
  }
  if (route && /^\s*return\s/.test(code) && !/render_template|jsonify|redirect|make_response|Response/.test(code) && !/fastapi/i.test(file.text)) {
    const text = bare.replace(/^\s*return\s+/, '');
    const markup = (l.strings ?? []).some((s) => /<[a-z!]/i.test(s.value) || s.isF);
    const from = markup && !/^\s*[{[]/.test(text) ? taintOf(text) : null;
    if (from) hit('xss-from-input', line, 'likely', `${from} is written into the page`);
  }
  if (usesMongo) {
    for (const c of callsIn(code, /\.(find|find_one|update_one|update_many|delete_one|delete_many|find_one_and_update|count_documents)$/)) {
      const first = at(c);
      const m = /:\s*((?:self\.)?request\.(?:json|get_json\(\)|data)[^,}]*)/.exec(first);
      const viaName = [...first.matchAll(/["']\s*["']\s*:\s*(\w+)(?=\s*[,}])/g)].map((x) => taintOf(x[1])).find((t) => t && /json|data/.test(t));
      if (m || viaName) hit('nosql-injection', line, 'likely', `${brief(m?.[1] ?? viaName)} goes into the search unchecked`);
    }
  }
  for (const c of callsIn(code, /^hashlib\.(md5|sha1|sha256|sha512|new)$/)) {
    if (/passw|passwd|\bpwd\b/i.test(c.inside)) hit('fast-password-hash', line, 'likely', `Uses ${c.name.split('.')[1]}`);
    else if (/md5|sha1/.test(c.name) && !/etag|cache|checksum|gravatar|digest_size|fingerprint|usedforsecurity/i.test(`${code} ${around.slice(0, 400)}`)) hit('weak-hash', line, 'potential', `Uses ${c.name.split('.')[1]}`);
  }
  // Passwords compared or searched as plain text.
  if (fn && !/hash|bcrypt|argon|crypt|verify|digest/i.test(around)) {
    const compare = /([\w.]+(?:\[["'][\w-]+["']\])?)\s*[!=]=\s*([\w.]+(?:\[["'][\w-]+["']\])?)/.exec(code);
    if (compare) {
      const names = compare.slice(1, 3).map((x) => /\[["']([\w-]+)["']\]$/.exec(x)?.[1] ?? x.split('.').at(-1));
      if (names.every((n) => PASSWORD.test(n)) && compare[1] !== compare[2]) hit('plain-text-password', line, 'likely', brief(compare[0], 60));
    }
    const search = /\.(filter|filter_by|get|find_one)\(([^)]*)\)/.exec(code);
    if (search && /\b(password|passwd|pwd)["']?\s*(=|:)\s*(\w|\[|\.|["'])+/.test(search[2])) hit('plain-text-password', line, 'likely', 'The password from the form is compared directly in the database');
    if (/select[\s\S]*\bwhere\b[\s\S]*\bpass(word|wd)?\s*=/i.test(code) && !project.hashesPasswords) hit('plain-text-password', line, 'likely', 'The password from the form is compared directly in the database');
  }
  if (!project.hashesPasswords && fn && /\b(password|passwd)\s*=\s*(password|passwd|request\.form\[["']password["']\]|data\[["']password["']\])\s*[,)]/.test(code) && /^\s*\w+\s*=\s*(models\.)?[A-Z]\w*\(/.test(code)) hit('plain-text-password', line, 'likely', 'The password is saved as it was typed, and nothing in the app hashes passwords');
  if (route && /\.(query\.all|objects\.all)\(\)/.test(code) && !/paginate|\[\s*:|limit/.test(around) && isWeb) hit('load-everything', line, 'likely');
}

function checkLoops(lines, hit) {
  for (let i = 0; i < lines.length; i++) {
    if (!/^\s*(async\s+)?for\s+\w+(\s*,\s*\w+)*\s+in\b/.test(lines[i].bare) || /range\(\s*\d/.test(lines[i].bare)) continue;
    for (let k = i + 1; k < lines.length && lines[k].indent > lines[i].indent; k++) {
      if (/\.objects\.(get|filter)\(|\.query\.(get|filter|filter_by)\(|session\.(query|execute|get)\(|cursor\.execute\(|\.find_one\(/.test(lines[k].bare)) {
        hit('query-in-loop', lines[k].line, 'likely', 'One query runs for every item');
        break;
      }
    }
  }
}

function checkImports(file, lines, hit) {
  if (file.name === '__init__.py' || /__all__/.test(file.text)) return;
  const rest = lines.filter((l) => !/^\s*(from\s+[\w.]+\s+)?import\s/.test(l.code)).map((l) => l.code).join('\n');
  for (const l of lines) {
    const m = /^(?:from\s+([\w.]+)\s+)?import\s+(.+)$/.exec(l.code.trim());
    if (!m || m[1] === '__future__' || m[2].includes('*') || l.indent > 0) continue;
    if (/noqa/.test(file.lines[l.line - 1] ?? '')) continue;
    for (const part of m[2].replace(/[()]/g, '').split(',')) {
      const [, name, alias] = /^\s*([\w.]+)(?:\s+as\s+(\w+))?\s*$/.exec(part) ?? [];
      const used = alias ?? name?.split('.')[0];
      if (used && !new RegExp(`(?<![\\w])${used}\\b`).test(rest)) hit('unused-code', l.line, /signals|models|admin|routes|tasks/.test(part) ? 'potential' : 'confirmed', `"${used}" is never used`);
    }
  }
}

function describeRoute(file, fn, route, code) {
  const decorators = fn.decorators.join('\n');
  const declared = /methods\s*=\s*[[(]([^\])]*)/.exec(decorators)?.[1];
  const methods = declared ? [...declared.matchAll(/["'](\w+)["']/g)].map((m) => m[1].toUpperCase()) : [route[1] === 'route' ? 'GET' : route[1].toUpperCase()];
  const guards = fn.decorators.filter((d) => /login|auth(?!or)|token|jwt|permission|role|admin|protected|secured/i.test(d) && !ROUTE.test(d)).map((d) => brief(d, 50));
  if (/Depends\([^)]*(user|auth|token|admin|current)/i.test(fn.params.join(','))) guards.push('Depends(…)');
  if (/dependencies\s*=\s*\[[^\]]*(user|auth|token|admin)/i.test(decorators)) guards.push('dependencies');
  return {
    file: file.path, line: fn.line, methods, path: route[2] || '/', guards,
    handler: {
      auth: /\bcurrent_user\b|\bsession\s*(\[|\.get)|\bg\.(user|current)|get_jwt|verify_token|get_current|request\.user|Authorization|check_auth/i.test(code) || /\bcurrent_user\b|CurrentUser/.test(fn.params.join(',')),
      role: /role|is_admin|is_superuser|permission/i.test(code),
      owner: /current_user|user_id|owner|author|g\.user|get_jwt_identity|session\[/.test(code),
      byId: /\.(get|get_or_404|filter|filter_by|find_one|execute)\([^)]*\b(\w*id|pk)\b/i.test(code),
      writes: /\.(add|delete|commit|save|update|insert_one|update_one|delete_one|insert_many|remove)\(|\b(INSERT\s+INTO|UPDATE\s+\w+\s+SET|DELETE\s+FROM)\b/i.test(code),
    },
  };
}
