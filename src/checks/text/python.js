// Flaws in Python code. code/python-flow.js follows what visitors send. Here are the checks that look at one line, or at one function.
import { createGuard } from '../guard.js';
import { PERSON_NAME } from '../names.js';
import { isDefaultSecret, looksLikeSecret, SECRET_FIELD, unsignedCookie } from '../secret-shapes.js';
import { wordsIn } from '../code/name-lists.js';
import { followPython } from '../code/python-flow.js';
import { createPythonApp, readPython } from './python-app.js';
import { checkLine } from './python-lines.js';
import { checkMissing } from './python-missing.js';
import { checkParts } from './python-parts.js';
import { checkSlips } from './python-slips.js';
import { mistakesIn } from './python-syntax.js';
import { pythonRoutes } from './python-routes.js';
import { brief, callsIn, SECRET_WORD } from './reading.js';

export default {
  id: 'code-python',
  isEssential: true,
  surface: 'Python code',
  fields: ['security', 'privacy', 'reliability', 'performance', 'quality'],
  notApplicable: 'The app has no Python code.',
  applies: (project) => project.files.some((f) => f.lang === 'python'),

  async run({ project, report, note }) {
    const guard = createGuard();
    const files = new Map();
    const read = [];
    for (const file of project.files) {
      if (file.lang !== 'python') continue;
      const info = guard.run(file.path, () => readPython(file));
      if (!info) continue;
      if (!file.isTest) files.set(file.path, info);
      read.push(info);
    }
    const isNew = needsPython3(project, read);
    const broken = new Set(); // Python does not even start them.
    for (const info of read) if (!info.file.isExample) for (const wrong of guard.run(info.file.path, () => mistakesIn(info, { isNew })) ?? []) {
      broken.add(info);
      report({ rule: 'syntax-error', file: info.file.path, line: wrong.line, certainty: 'confirmed', note: wrong.note });
    }
    const app = createPythonApp(project, files);
    project.pythonRoutes = pythonRoutes(app, project);
    project.pythonFiles = files;
    const isWhole = followPython(project, app, guard, report);
    for (const info of files.values()) {
      guard.run(info.file.path, () => checkFile(info, project, report));
      if (!info.file.isExample) guard.run(info.file.path, () => checkSlips(info, app, project, report));
    }
    checkParts(project, app, guard, report);
    guard.run('Names', () => checkMissing({ project, app, files: [...files.values()].filter((i) => !i.file.isExample), report }, { isNew, isBroken: (i) => broken.has(i) }));
    if (!isWhole) note('The Python code was too large to follow every value in the time there was. Some flaws may be missing.');
    guard.tell(note);
  },
};

// Python 2 still wrote print "Hello". An app with one of these signs needs Python 3, where that is a mistake.
const NEW_PACKAGE = /\b(?:flask\s*[=~>]=\s*(?:2\.[1-9]|[3-9])|django\s*[=~>]=\s*[2-9]|fastapi|uvicorn|pydantic|streamlit|aiohttp|httpx)\b/i;
const NEW_CODE = /(?<![\w"'])[rb]?f["']|^[ \t]*async[ \t]+def\b|^[ \t]*nonlocal\b|^[ \t]*print\([^)\n]*\b(?:end|sep|file|flush)[ \t]*=/m;
const needsPython3 = (project, read) => read.some((i) => NEW_CODE.test(i.file.text)) || project.all.some((f) => /(?:^|\/)(?:requirements[\w.-]*\.txt|Pipfile|pyproject\.toml|setup\.(?:py|cfg))$/.test(f.path) && NEW_PACKAGE.test(f.text));

// The one-time code protects people who are logged in by a cookie. An address for programs, with a key or a signature, does without.
function asksCookies(info, line) {
  const fn = info.functions.find((f) => f.line > line && f.line - line <= f.decorators.length + 8);
  if (!fn) return 'confirmed';
  const text = [...fn.decorators, ...info.lines.slice(fn.start, fn.end).map((l) => l.code)].join('\n');
  if (/request\.(?:user|session|COOKIES)|login_required|permission_required|user_passes_test|staff_member_required|current_user|\blogin\s*\(/.test(text)) return 'confirmed';
  if (/api_?key|_key\b|signature|\bunsign|hmac|bearer|authorization|webhook|token|@authorize/i.test(text) || (/request\.GET\b/.test(text) && !/request\.(?:POST|body|method)|\.(?:save|create|update|delete|add|remove|insert\w*|send\w*)\s*\(/.test(text))) return null;
  return 'potential';
}

function checkFile(info, project, report) {
  const { file, lines, functions } = info;
  const hit = (rule, line, certainty, note, secrets) => report({ rule, file: file.path, line, certainty, note, secrets });

  const isCrypto = /\b(Crypto|Cryptodome|cryptography|pyDes)\b/.test(file.text);
  const isWeb = /\b(flask|django|fastapi|starlette|bottle|sanic|tornado|aiohttp)\b/.test(file.text);
  const isSettings = /(^|\/)(settings|config|base|production|prod)[\w-]*\.py$|\/settings\//.test(file.path) && !/(dev|local|test)[\w-]*\.py$/.test(file.path);

  // --- One line at a time ---
  for (const l of lines) {
    const { code, line } = l;
    const flat = code.trim();
    const assignment = /^([\w.]+(?:\[["'][\w-]+["']\])?)\s*(?::\s*[\w[\], .|]+)?=\s*([\s\S]+)$/.exec(flat);
    if (assignment) {
      const name = /\[["']([\w-]+)["']\]$/.exec(assignment[1])?.[1] ?? assignment[1].split('.').at(-1);
      const literal = /^[rbu]?(["'])([^"'\n]*)\1\s*$/i.exec(assignment[2]);
      if (literal && /^(secret_?key|jwt_?secret(_key)?|app_?secret|session_?secret|token_?secret)$/i.test(name) && literal[2].length > 2 && !/^\$|\{\{/.test(literal[2]) && !file.isExample) hit('hardcoded-secret', line, 'confirmed', `The value of "${name}" is written out`, [literal[2]]);
      else if (literal && SECRET_FIELD.test(name) && looksLikeSecret(literal[2], name)) hit('hardcoded-secret', line, 'likely', `The value of "${name}" is written out`, [literal[2]]);
      if (name === 'DEBUG' && /^True\b/.test(assignment[2]) && isSettings) hit('debug-mode-on', line, 'confirmed', 'DEBUG = True');
      if (name === 'ALLOWED_HOSTS' && /["']\*["']/.test(assignment[2])) hit('any-host-allowed', line, 'confirmed');
      if (/^(CORS_ALLOW_ALL_ORIGINS|CORS_ORIGIN_ALLOW_ALL)$/.test(name) && /^True/.test(assignment[2])) hit(/CORS_ALLOW_CREDENTIALS\s*=\s*True/.test(file.text) ? 'cors-any-site-login' : 'cors-any-site', line, 'confirmed');
      if (/^(SESSION_COOKIE_HTTPONLY|SESSION_COOKIE_SECURE)$/.test(name) && /^False/.test(assignment[2]) && !/dev|local/.test(file.path)) hit('weak-login-cookie', line, 'confirmed', `${name} is switched off`);
      if (name === 'WTF_CSRF_ENABLED' && /^False/.test(assignment[2])) hit('csrf-off', line, 'confirmed');
    }
    for (const c of callsIn(code, /^(os\.environ\.get|os\.getenv|environ\.get|getenv|config|env)$/)) {
      const key = /^["']([\w-]+)["']$/.exec(c.args[0] ?? '')?.[1];
      const fallback = /^(?:default\s*=\s*)?[rbu]?["']([^"']{3,})["']$/i.exec(c.args[1] ?? '')?.[1];
      if (key && fallback && isDefaultSecret(key, fallback)) hit('default-secret', line, 'confirmed', `Used when ${key} is missing`, [fallback]);
    }
    // os.environ.get("JWT_SECRET") or "dev"
    const spare = /(?:environ\.get|getenv)\(\s*["'](\w+)["']\s*\)\s*or\s+[rbu]?(["'])([^"'\n]{3,200})\2/.exec(code);
    if (spare && isDefaultSecret(spare[1], spare[3])) hit('default-secret', line, 'confirmed', `Used when ${spare[1]} is missing`, [spare[3]]);
    if (/\.run\([^)]*\bdebug\s*=\s*True/.test(code) || /\bFastAPI\([^)]*\bdebug\s*=\s*True/.test(code)) hit('debug-mode-on', line, 'confirmed', 'debug=True');
    if (/\b(static_folder|directory)\s*=\s*["']\.?\/?["']|\bsend_from_directory\(\s*["']\.?\/?["']/.test(code)) hit('whole-folder-served', line, 'confirmed');
    if (/^@csrf_exempt\b|\bcsrf_exempt\(/.test(flat)) {
      const sure = asksCookies(info, line);
      if (sure) hit('csrf-off', line, sure, sure === 'confirmed' ? 'csrf_exempt' : 'csrf_exempt. Fine if the login does not matter at this address');
    }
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
      if (/^(?:value\s*=\s*)?(?:(["'])\1|None)$/.test(c.args[1] ?? '')) continue; // The cookie is taken away.
      if (/token|jwt|sess|auth|login/i.test(name) && !/csrf/i.test(name)) {
        const missing = ['httponly', 'secure'].filter((k) => !new RegExp(`\\b${k}\\s*=\\s*(True|\\w*(?!False))`).test(c.inside) || new RegExp(`\\b${k}\\s*=\\s*False`).test(c.inside));
        if (missing.length) hit('weak-login-cookie', line, 'confirmed', `The "${name}" cookie has no ${missing.join(', ')}`);
      } else if (/\bsecure\s*=\s*False\b/.test(c.inside)) hit('cookie-not-secure', line, 'confirmed', name ? `The "${name}" cookie` : undefined);
      const value = (c.args[1] ?? '').replace(/^value\s*=\s*/, '');
      if (!name || /^(["'])\1$|^None$|^$/.test(value)) continue;
      if (/^(user_?)?(password|passwd|pwd)$/i.test(name)) {
        hit('password-in-browser-storage', line, 'confirmed', `The "${name}" cookie holds it`);
        continue;
      }
      const made = /^\w+$/.test(value) ? lines.filter((x) => x.line < line && new RegExp(`^\\s*${value}\\s*=[^=]`).test(x.code)).at(-1)?.code ?? '' : '';
      const why = unsignedCookie(name, `${value} ${made}`);
      const isRead = new RegExp(`cookies(?:\\.get\\(|\\[)\\s*["']${name}["']`, 'i').test(project.codeText);
      if (why) hit('login-cookie-not-signed', line, isRead ? 'likely' : 'potential', why === 'packed' ? `The "${name}" cookie is only packed as text, not signed` : `The "${name}" cookie can be changed in the browser${isRead ? ', and the server believes it' : ''}`);
    }
    if (isCrypto) checkCipher(code, line, hit);
    for (const c of callsIn(code, /^(print|logging\.\w+|logger\.\w+|log\.\w+|app\.logger\.\w+|current_app\.logger\.\w+)$/)) {
      const word = [...(l.bare.slice(c.index, c.end).matchAll(/\b([A-Za-z_][\w.]*)(?:\[["']([\w-]+)["']\])?/g))].map((m) => m[2] ?? m[1].split('.').at(-1)).find((w) => SECRET_WORD.test(w));
      const named = word ?? /\{[^{}]{0,300}?\b(password|passwd|secret|token|otp)\b[^{}]{0,300}\}/i.exec(c.inside)?.[1];
      if (named && !/^(token)$/.test(named)) hit('personal-data-in-logs', line, 'confirmed', `${named} is logged`);
    }
  }

  checkImports(file, lines, hit);
  checkUnreachable(lines, hit);
  // Django: request.session["user_id"] = user.id
  if (/check_password\(|\bpassword\b/.test(file.text) && !/\bcycle_key\(|session\.flush\(|\b(?:auth_)?login\(\s*(?:self\.)?request\b/.test(file.text) && /\bdjango\b/.test(file.text)) {
    const l = lines.find((x) => /\brequest\.session\[\s*["'](?:\w*(?:user|uid|login|logged|auth|admin|account|member|customer)\w*|id)["']\s*\]\s*=(?!=|\s*(?:None\b|False\b|["']{2}\s*$))/i.test(x.code));
    if (l) hit('session-not-renewed', l.line, 'potential', 'Call request.session.cycle_key() first');
  }

  // --- Errors that disappear ---
  for (let i = 0; i < lines.length - 1; i++) {
    if (!/^\s*except\b/.test(lines[i].code)) continue;
    const next = lines[i + 1];
    const after = lines[i + 2];
    const broad = /^\s*except\s*(:|(\(|)\s*(Exception|BaseException)\b)/.test(lines[i].code);
    if (next.indent > lines[i].indent && /^\s*(pass|\.\.\.)\s*$/.test(next.code) && (!after || after.indent <= lines[i].indent) && broad) hit('swallowed-error', lines[i].line, 'confirmed');
  }

  // --- Each function ---
  for (const fn of functions) {
    const { own, code, route } = fn;
    for (const p of fn.params) if (/=\s*(\[\s*\]|\{\s*\}|list\(\)|dict\(\)|set\(\))\s*$/.test(p)) hit('mutable-default', fn.line, 'confirmed', `${brief(p)} in ${fn.name}()`);
    for (const p of fn.params) if (new RegExp(String.raw`=\s*${MAKES_NEW}\s*$`).test(p)) hit('value-set-at-start', fn.line, 'confirmed', `${brief(p)} in ${fn.name}() is worked out once, and not for each call`);
    const values = fn.params.filter((p) => !/^(self|cls|\*)/.test(p));
    if (values.length > 7 && !route) hit('too-many-parameters', fn.line, 'confirmed', `${fn.name}() takes ${values.length} values`);
    const branches = own.filter((l) => /^\s*(if|elif|for|while|except|case)\b/.test(l.bare)).length + (own.map((l) => l.bare).join(' ').match(/\b(and|or)\b/g)?.length ?? 0) + 1;
    if (branches > 20) hit('complex-function', fn.line, 'confirmed', `${fn.name}() has ${branches} paths. Aim for 10 or fewer`);
    const length = (lines[fn.end - 1]?.line ?? fn.line) - fn.line;
    if (length > 150) hit('long-function', fn.line, 'confirmed', `${fn.name}() is about ${length} lines long`);

    for (const l of own) checkLine(l, { hit, code, fn, isWeb, project, route });
    checkLoops(own, hit);
    if (route || fn.params.slice(0, 2).some((p) => /^_?request\b/.test(p))) checkView(own, hit);
  }

  // made = models.DateTimeField(default=timezone.now()): the same moment for every entry
  for (const [i, l] of lines.entries()) {
    const m = new RegExp(String.raw`\b(?:default|insert_default)\s*=\s*(${MAKES_NEW})`).exec(l.bare);
    if (!m) continue;
    const start = /^\s*(\w+)\s*(?::[^=]+)?=\s*(?:[\w.]+\.)?(?:\w*Field|Column|mapped_column|field|Attribute)\(/;
    const name = start.exec(l.bare)?.[1] ?? lines.slice(Math.max(0, i - 8), i).findLast((x) => /\w+\s*(?::[^=]+)?=\s*[\w.]+\(/.test(x.bare))?.bare.match(start)?.[1];
    if (name) hit('value-set-at-start', l.line, 'confirmed', `"${name}" gets the same value in every entry. Leave out the brackets: ${m[1].replace(/\(.*$/, '')}`);
  }

  // Code outside functions
  const outside = lines.filter((l, i) => !functions.some((f) => i > f.start && i < f.end));
  for (const l of outside) checkLine(l, { hit, code: '', fn: null, isWeb, project });
}

// Values that are new each time somebody asks for them
const MAKES_NEW = String.raw`(?:(?:datetime|dt)\.)?(?:datetime\.(?:now|utcnow|today)|date\.today|timezone\.(?:now|localtime|localdate)|time\.time|uuid\.uuid[14]|uuid[14]|secrets\.token_\w+|random\.\w+)\([^()]*\)`;

// Functions that answer visitors: values kept for everybody, and records that may not be there.
// user = db.session.query(User).filter(func.lower(User.name) == name).first()
const BRACKETS = String.raw`\((?:[^()]|\((?:[^()]|\((?:[^()]|\([^()]*\))*\))*\))*\)`;
const FINDS_ONE = new RegExp(String.raw`^\s*(\w+)\s*=\s*(?:await\s+)?([\w.]+(?:${BRACKETS}[\w.]*)*?\.(?:query\.get|session\.get|first|one_or_none|scalar_one_or_none|find_one|objects\.get))\((.*)\)\s*$`, 's');
const OWN_RECORD = /current_user|\bsession\b|\bg\.|request\.user|\buser_?id\b|identity|\buid\b/; // Someone who is logged in exists.
function checkView(lines, hit) {
  const text = lines.map((l) => l.bare).join('\n');
  for (const m of text.matchAll(/^[ \t]*global\s+([\w, \t]+)$/gm)) for (const name of m[1].split(',').map((n) => n.trim())) {
    const set = PERSON_NAME.test(name) && lines.find((l) => new RegExp(`^\\s*${name}\\s*=(?!=)(?!\\s*(?:None\\b|False\\b|0\\b|["']|\\[\\s*\\]|\\{\\s*\\}))`).test(l.bare));
    if (set) hit('shared-between-visitors', set.line, 'likely', `"${name}" is the same for everybody`);
  }
  for (let i = 0; i < lines.length; i++) {
    const { bare, line } = lines[i];
    const m = FINDS_ONE.exec(bare);
    if (!m || OWN_RECORD.test(bare.slice(bare.indexOf('=')))) continue;
    const [, name, call] = m;
    const what = `${call.replace(/\([^()]*(?:\([^()]*\)[^()]*)*\)/g, '()').split('.').slice(-3).join('.')}()`;
    if (/objects\.get$/.test(call)) {
      if (!/\bexcept\b/.test(text)) hit('missing-record', line, 'likely', `${what} stops with an error when nothing is found. Use get_object_or_404()`);
      continue;
    }
    if (/^session\.get$/.test(call) && !m[3].includes(',')) continue; // The session of a visitor, not of the database.
    const next = lines.slice(i + 1).find((l) => new RegExp(`(?<![\\w.])${name}\\b`).test(l.bare));
    const use = next && new RegExp(`(?<![\\w.])${name}\\b(.?)`).exec(next.bare)[1];
    if (use === '.' || use === '[') hit('missing-record', next.line, 'likely', `${what} may find nothing, and "${name}" is used without a check`);
  }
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

// PyCrypto, pycryptodome, cryptography and pyDes.
function checkCipher(code, line, hit) {
  const old = /\b(DES3?|ARC[24]|Blowfish|CAST|XOR)\.new\(|\bpyDes\.(\w+)\(|\balgorithms\.(TripleDES|ARC4|Blowfish|CAST5|SEED|IDEA)\(/.exec(code);
  if (old) hit('weak-encryption', line, 'confirmed', `Uses ${old[1] ?? old[2] ?? old[3]}`);
  else if (/\bMODE_ECB\b|\bmodes\.ECB\(/.test(code)) hit('weak-encryption', line, 'confirmed', 'Uses ECB mode');
  else if (/\bAES\.new\([^,]+,\s*AES\.MODE_\w+\s*,\s*(?:iv\s*=\s*)?b?["']/.test(code)) hit('weak-encryption', line, 'likely', 'The starting value (IV) is the same every time');
}

// Lines that follow a return at the same depth. A lone "yield" there turns a function into a generator.
function checkUnreachable(lines, hit) {
  for (let i = 0; i < lines.length - 1; i++) {
    const next = lines[i + 1];
    if (!/^\s*(return|raise|break|continue)\b/.test(lines[i].code) || next.indent !== lines[i].indent) continue;
    if (!/^\s*(def|class|async\s+def|@|elif|else|except|finally|case|yield)\b/.test(next.code)) hit('unreachable-code', next.line, 'confirmed', `It comes after "${brief(lines[i].code, 30)}"`);
  }
}

function checkImports(file, lines, hit) {
  if (file.name === '__init__.py' || /__all__/.test(file.text)) return;
  const rest = wordsIn(lines.filter((l) => !/^\s*(from\s+[\w.]+\s+)?import\s/.test(l.code)).map((l) => l.code).join('\n'));
  for (const l of lines) {
    const m = /^(?:from\s+([\w.]+)\s+)?import\s+(.+)$/.exec(l.code.trim());
    if (!m || m[1] === '__future__' || m[2].includes('*') || l.indent > 0) continue;
    if (/noqa/.test(file.lines[l.line - 1] ?? '')) continue;
    for (const part of m[2].replace(/[()]/g, '').split(',')) {
      const [, name, alias] = /^\s*([\w.]+)(?:\s+as\s+(\w+))?\s*$/.exec(part) ?? [];
      const used = alias ?? name?.split('.')[0];
      if (used && !rest.has(used)) hit('unused-code', l.line, /signals|models|admin|routes|tasks/.test(part) ? 'potential' : 'confirmed', `"${used}" is never used`);
    }
  }
}
