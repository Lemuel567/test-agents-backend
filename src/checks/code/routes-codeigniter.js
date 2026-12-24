// The addresses of CodeIgniter apps. In version 3, every public method of a controller can be opened, so each has to ask for the login.
// Version 4 has a list of addresses, and a file that says which checks stand in front of them.
import { hasOtherJob } from '../login-names.js';
import { hasRoles, isForAll, isServing } from '../project/php-changes.js';
import { ASKS, FOR_GUESTS, SQL_WRITE } from '../project/php-flow.js';
import { closing } from '../text/reading.js';
import { AUTH } from './about.js';
import { joined } from './paths.js';
import { phpClasses } from './php-classes.js';
import { dialectOf, isCheck, readList, textsIn, tidy, TURNS_AWAY } from './php-lists.js';
import { codeOf, statementsOf } from './text.js';
import { each, valuesOf } from './trees.js';
import { plainOf } from './words.js';

const CONTROLLER = /^(.*\/)?controllers\/((?:[\w.-]+\/)*)([\w.-]+)\.php$/i;
// $this->session->userdata('logged_in'), $this->session->user_id, session()->get('role'), session('user_id')
const KEY = '\\w*(?:user|admin|logged|login|auth|role|level|mail|member|customer|student|staff|teacher|employee|type|id)\\w*';
const KEPT = new RegExp(`(?<!un)(?<!set_)(?:has_)?userdata\\s*[([]\\s*['"]${KEY}|(?:session(?:\\(\\))?->(?:get|has)|\\bsession)\\(\\s*['"]${KEY}|->session->${KEY}\\b(?!\\s*(?:\\(|=(?!=)))|\\bHTTP_AUTHORIZATION\\b`, 'i');
// Whose record it is
const PERSON = /(?<!un)(?<!set_)(?:has_)?userdata\s*[([]\s*['"]\w*(?:id|mail|name|user)['"]|(?:session(?:\(\))?->get|\bsession)\(\s*['"]\w*(?:id|mail|name|user)['"]|->session->\w*(?:id|mail|name)\b|->user\(\)->row|\buser_id\(\)|auth\(\)->(?:id|user)\(/i;
const ROLE = /userdata\s*[([]\s*['"]\w*(?:role|level|type|admin)|session(?:\(\))?->get\(\s*['"]\w*(?:role|level|type|admin)|->session->\w*(?:role|level|admin)|\bis_?admin|\bin_?group\s*\(|\bhas_?(?:role|permission|access)|permission|privilege|\$\w*role\b|super_?(?:only|admin|user)|\[\s*['"]\w*(?:role|level|user_?type)\w*['"]\s*\]/i;
const CALLED = /\b([a-z_]\w*)\s*\(/gi;
const LEAVES = /^\s*\{?\s*(?:[^{};\n]{0,200};\s*){0,2}(?:return\s+)?(?:redirect|show_404|show_error|exit|die|header)\b/;
const ASKS_METHOD = /input->(?:post|method|raw_input_stream)\b|_POST\b|REQUEST_METHOD|form_validation->run\(|getMethod\(|->is\(\s*['"]post|get(?:Post|JSON|RawInput|File)\w*\(|->validate\w*\(/;
const BY_ID = /\bwhere\s*\(|\bget_where\s*\(|\bfind\s*\(|\bwhere\b/i;
const SENT_ID = /(?:input->(?:post|get|get_post|post_get)|uri->segment|get(?:Post|Get|Var)|getSegment)\(\s*(?:['"]\w*id\w*['"]|\d)/i;
const JOINS = /regist|sign_?up|create_?account|daftar/i;
const REST_BASE = /^REST_?Controller$|RestController$/i;
const REST_NAME = /^(\w+)_(get|post|put|patch|delete)$/i;

const CHANGES = /^(insert|update|delete|save|replace|remove|create|add|store|edit|destroy|truncate|empty_?table|drop|hapus|tambah|simpan|ubah)(?:_?(?:batch|string))?(?:_\w+|[A-Z]\w*)?$/;
const DB_CHANGES = /^(insert|update|delete|replace|empty_?table|truncate)(?:_?batch)?$/i;
// $this->cart->insert(…) and the like change no records.
const NOT_DATA = /^\$?(?:this->)?(?:cart|session|cache|email|mail|upload|image\w*|load|lang|output|input|config|form\w*|form_validation|validation|calendar|table|pagination|zip|ftp|security|encrypt\w*|uri|agent|parser|pdf\w*|excel\w*|sheet\w*|spreadsheet\w*|curl|client|logger|log|benchmark|response|request|validator|language|date\w*|time|carbon)$/i;
const KINDS = { __proto__: null, add: 'insert', create: 'insert', store: 'insert', save: 'update', edit: 'update', tambah: 'insert', simpan: 'insert', ubah: 'update', replace: 'insert' };
const CHANGED_TABLE = /^(?:m_|mdl_|mod_|model_)|_?(?:model|mdl|repository|m)$/gi;

/** Whether CodeIgniter turns away addresses with quotes and brackets. Version 3 does so unless somebody changed it, version 4 when it has the setting. */
export function takesFewSigns(project) {
  const signs = project.files.flatMap((f) => (/(^|\/)(?:config|Config)\/(?:config|App)\.php$/.test(f.path) ? [...f.text.matchAll(/(?:\$config\[\s*['"]permitted_uri_chars['"]\s*\]|\$permittedURIChars)\s*=\s*(?:'([^'\n]*)'|"([^"\n]*)")/g)].map((m) => m[1] ?? m[2]) : []));
  return signs.length ? !signs.some((s) => s === '' || /['"(<]/.test(s)) : project.files.some((f) => f.lang === 'php' && /\bextends\s+(?:CI|MX)_Controller\b/.test(f.text));
}

export function codeIgniterRoutes(project, add) {
  const php = phpClasses(project);
  const lists = php.files.filter((f) => dialectOf(f, project) === 'codeigniter');
  const isThree = php.files.some((f) => /\bextends\s+(?:CI|MX)_Controller\b/.test(f.text));
  if (!lists.length && !isThree) return;
  const places = php.files.map((file) => ({ file, m: CONTROLLER.exec(file.path) })).filter((x) => x.m);
  const pages = [...(isThree ? places.flatMap((x) => pagesOf(x)) : []), ...lists.flatMap((file) => listed(file, places))];

  // Whether visitors can make an account by themselves, and whether accounts differ in what they may do
  const signUp = pages.some((p) => JOINS.test(`${p.path} ${p.fn?.name ?? ''}`) && !p.guards.length && !p.gate) || lists.some((f) => /service\(\s*['"]auth['"]\s*\)\s*->\s*routes\(/.test(f.text));
  const withRoles = hasRoles(project);
  const hook = hooksOf(project, php);
  const isTame = takesFewSigns(project);

  for (const p of pages) {
    const { fn, method, path, guards, places: line } = p;
    if (!fn) {
      add(null, { method, path, ...line, guards, isOpen: p.isOpen, central: p.isOpen });
      continue;
    }
    const own = [fn, ...p.calls];
    const text = own.map(codeOf).join('\n');
    const guarded = guards.length > 0 || Boolean(p.gate);
    const isAdminPage = /admin/i.test(path);
    const isEntry = /password_verify|->login\(|\battempt\(/i.test(text) || /log_?in|auth/i.test(fn.name);
    const all = own.flatMap(changesIn);
    const open = all.filter((w) => guarded || !isForAll(w, isEntry, isAdminPage));
    const role = guarded && (guards.some((g) => /admin|role|group|permission/i.test(g)) || p.gate?.role || (!signUp && !withRoles)); // When only staff has a login, everybody who is logged in may do this.
    const person = PERSON.test(withoutQuestions(text));
    add(fn, {
      method, path, ...line, place: { raw: p.raw ?? path, limited: p.limited, isTame }, guards, central: Boolean(hook) || p.isCentral || p.isOpen, isOpen: p.isOpen, isDoubtful: open.length > 0 && !open.some(isServing),
      more: {
        known: true, auth: Boolean(p.gate), role: Boolean(role), owner: person, self: person, writes: open.length > 0, reads: BY_ID.test(text) || /->get\w*\(|\bfindAll\(/.test(text), byForm: false,
        byId: signUp && (fn.params.some((x) => /id|slug|code|no$|num/i.test(x.name)) || SENT_ID.test(codeOf(fn))) && BY_ID.test(text), asksMethod: ASKS_METHOD.test(codeOf(fn)),
      },
    });
  }

  // What stands in front of a page: { gate: { role } or null, calls }. `starts`: what runs before every page of the class
  function aheadOf(fn, cls) {
    const starts = ['__construct', 'initController', '_remap'].map((name) => php.methodOf(cls, name)).filter(Boolean);
    const first = starts.flatMap((s) => [s, ...php.calledBy(s, { self: cls })]);
    const calls = php.calledBy(fn, { self: cls }).filter((f) => !first.includes(f));
    const gates = [...first, ...calls].filter((f) => asksLogin(codeOf(f)) && TURNS_AWAY.test(codeOf(f)));
    const code = codeOf(fn);
    if (asksLogin(code)) gates.push(fn);
    else if (starts.some((s) => asksByName(codeOf(s)))) gates.push(starts[0]); // $this->auth->check_login(), of a library that is not here
    return { gate: gates.length ? { role: gates.some((f) => ROLE.test(codeOf(f))) } : null, calls };
  }

  // Version 3: controllers/admin/Orders.php with function delete($id) is /admin/orders/delete/{id}
  function pagesOf({ file, m }) {
    const out = [];
    const module = /(?:^|\/)modules\/([\w-]+)\/$/.exec(m[1] ?? '')?.[1] ?? '';
    const cls = php.read(file).classes.find((c) => c.name.toLowerCase() === m[3].toLowerCase() && c.bases.length);
    if (!cls || (!module && lists.length && /(?:^|\/)app\/$/i.test(m[1] ?? ''))) return out;
    const isRest = isBuiltOn(cls, REST_BASE);
    const name = m[3].toLowerCase();
    for (const fn of cls.methods) {
      if (!fn.isPublic || fn.name.startsWith('_') || fn.isStatic || /\bis_cli(?:_request)?\s*\(/.test(codeOf(fn))) continue;
      const rest = isRest ? REST_NAME.exec(fn.name) : null;
      if (isRest && !rest) continue;
      const action = rest?.[1] ?? fn.name;
      const path = joined(module === name ? '' : module, m[2], name, /^index$/i.test(action) ? '' : action, ...fn.params.map((p) => `{${p.name.replace(/^\$/, '')}}`));
      out.push({ fn, method: rest?.[2].toUpperCase() ?? 'ALL', path, places: { file: file.path, line: fn.line }, guards: [], isOpen: false, isCentral: isRest && restAsks(m[1] ?? ''), ...aheadOf(fn, cls) });
    }
    return out;
  }
  function isBuiltOn(cls, pattern, depth = 0) {
    return cls.bases.some((b) => pattern.test(b) || (depth < 5 && isBuiltOn(php.find(b, cls.info.file) ?? { bases: [] }, pattern, depth + 1)));
  }
  function restAsks(root) {
    return /\$config\['(?:rest_auth|auth_source)'\]\s*=\s*['"]\w|\$config\['rest_enable_keys'\]\s*=\s*true/i.test(project.byPath.get(`${root}config/rest.php`)?.text ?? '');
  }

  // Version 4: app/Config/Routes.php, and app/Config/Filters.php with the checks
  function listed(file, controllers) {
    const out = [];
    const root = file.path.replace(/Config\/Routes\.php$/, '');
    const filters = filtersIn(root);
    const seen = new Set();
    readList(file, 'codeigniter', { php, project }, (r) => {
      const { fn, cls } = r;
      if (fn) seen.add(fn);
      out.push({ fn: fn ?? null, method: r.method, path: r.path, raw: r.raw, limited: r.limited, places: { file: file.path, line: r.line }, guards: [...filters.of(r.path, r.method), ...r.guards], isOpen: r.isOpen, isCentral: false, ...(fn ? aheadOf(fn, cls) : { gate: null, calls: [] }) });
    });
    const isAuto = /setAutoRoute\(\s*true/i.test(file.text) || /\$autoRoute\s*=\s*true/i.test(project.byPath.get(`${root}Config/Routing.php`)?.text ?? '');
    if (!isAuto) return out;
    // Every public method of a controller has an address of its own as well.
    for (const { file: f, m } of controllers) {
      if (m[1] !== root) continue;
      const cls = php.read(f).classes.find((c) => c.name.toLowerCase() === m[3].toLowerCase() && c.bases.length);
      for (const fn of cls?.methods ?? []) {
        if (!fn.isPublic || /^(?:_|initController$)/.test(fn.name) || seen.has(fn)) continue;
        const verb = /^(get|post|put|patch|delete)([A-Z]\w*)$/.exec(fn.name);
        const action = verb ? verb[2][0].toLowerCase() + verb[2].slice(1) : fn.name;
        const path = joined(m[2].toLowerCase(), m[3].toLowerCase(), action === 'index' ? '' : action, ...fn.params.map((p) => `{${p.name.replace(/^\$/, '')}}`));
        out.push({ fn, method: verb?.[1].toUpperCase() ?? 'ALL', path, places: { file: f.path, line: fn.line }, guards: filters.of(path, 'ALL'), isOpen: false, isCentral: false, ...aheadOf(fn, cls) });
      }
    }
    return out;
  }

  // $globals = ['before' => ['auth' => ['except' => ['login']]]], $filters = ['auth' => ['before' => ['admin/*']]], $methods = ['POST' => ['auth']]
  function filtersIn(root) {
    // A plugin with a list of its own still gets the checks of the app around it.
    const file = project.byPath.get(`${root}Config/Filters.php`) ?? project.files.filter((f) => /(^|\/)Config\/Filters\.php$/.test(f.path)).sort((a, b) => a.path.length - b.path.length)[0];
    const cls = file ? php.read(file).classes[0] : null;
    const all = [];
    const itemsOf = (field) => {
      const s = cls?.info.statements.slice(cls.from, cls.to).find((x) => x.items.some((w) => w.v === field));
      return s ? valuesOf(s, cls.info).find((v) => v.kind === 'group')?.args ?? [] : [];
    };
    const listIn = (seq) => seq?.find((v) => v.kind === 'group')?.args ?? [];
    const keep = (name, more) => { if (isCheck(name, file, php, project) && !/rate|throttle/i.test(name)) all.push({ name, only: null, except: [], method: null, ...more }); };
    for (const when of itemsOf('$globals')) {
      if (when.label !== 'before') continue;
      for (const a of listIn(when)) {
        if (!a.label) for (const name of textsIn(a)) keep(name);
        else keep(a.label, { except: listIn(a).filter((x) => x.label === 'except').flatMap(textsIn) });
      }
    }
    for (const a of itemsOf('$filters')) if (a.label) keep(a.label, { only: listIn(a).filter((x) => x.label === 'before').flatMap(textsIn) });
    for (const a of itemsOf('$methods')) if (a.label) for (const name of textsIn(a)) keep(name, { method: a.label.toUpperCase() });
    return { of: (path, method) => all.filter((f) => (!f.only || f.only.some((p) => fits(p, path))) && !f.except.some((p) => fits(p, path)) && (!f.method || f.method === method)).map((f) => f.name) };
  }
}

// 'admin/*' fits admin/orders, 'plugins/*/webhook' fits plugins/{name}/webhook. Admin itself counts too: better a missed page than a false alarm.
function fits(pattern, path) {
  const [a, b] = [pattern, path].map((x) => tidy(x).replace(/^\/|\/$/g, '').toLowerCase());
  const parts = a.split('*');
  if (parts.length === 1) return a === b;
  if (b === parts[0].replace(/\/$/, '')) return true;
  if (!b.startsWith(parts[0]) || !b.endsWith(parts.at(-1))) return false;
  let at = parts[0].length;
  for (const p of parts.slice(1, -1)) {
    at = b.indexOf(p, at);
    if (at < 0) return false;
    at += p.length;
  }
  return at <= b.length - parts.at(-1).length;
}

// Takes out if (!…) { redirect('login'); }: this names the person, but only to ask for a login.
function withoutQuestions(code) {
  let out = '';
  let from = 0;
  for (const m of code.matchAll(/\bif\s*\(/g)) {
    if (m.index < from) continue;
    const rest = code.slice(m.index, m.index + 1500);
    const end = closing(rest, m[0].length - 1);
    if (end < 0 || !LEAVES.test(rest.slice(end + 1, end + 700))) continue;
    out += code.slice(from, m.index);
    from = m.index + end + 1;
  }
  return out + code.slice(from);
}

const asksByName = (code) => [...code.matchAll(CALLED)].some(([, name]) => ASKS.test(name) && !hasOtherJob(name) && !FOR_GUESTS.test(name) && !/^(?:userdata|is_user|has_userdata)$/i.test(name));
const asksLogin = (code) => AUTH.test(code) || KEPT.test(code) || asksByName(code);

// What a function changes: [{ kind, table, code }]
function changesIn(fn) {
  if (fn.changes) return fn.changes;
  const out = [];
  const { info } = fn;
  for (const s of statementsOf(fn)) {
    each(valuesOf(s, info), (v) => {
      if (v.kind === 'text') {
        const sql = SQL_WRITE.exec(plainOf(v.word));
        if (sql && !(/^update$/i.test(sql[1]) && !/\bset\b/i.test(plainOf(v.word)))) out.push({ kind: sql[1].toLowerCase().split(/\s/)[0], table: sql[2], code: plainOf(v.word) });
        return;
      }
      const at = v.steps.findIndex((x) => x.args && CHANGES.test(x.name));
      if (at < 0) return;
      // $this->orders->delete($id), (new OrderModel())->delete($id), model(OrderModel::class)->delete($id)
      const first = v.kind === 'group' ? v.args[0]?.find((x) => x.kind === 'new')?.name : v.name === 'model' && v.args ? textsIn(v.args[0])[0] : v.name;
      const names = [first ?? '', ...v.steps.slice(0, at).map((x) => x.name)].filter((n) => n !== '$this');
      const step = v.steps[at];
      const isDb = names.some((n) => /^\$?(?:\w*db\d?|\w*builder)$/i.test(n)) || v.steps.slice(0, at).some((x) => x.name === 'table');
      if (!names.length || names.some((n) => NOT_DATA.test(n) && !(isDb && n === 'table')) || (isDb && !DB_CHANGES.test(step.name))) return;
      const word = CHANGES.exec(step.name)[1].toLowerCase();
      const given = isDb ? textsIn(step.args[0])[0] ?? v.steps.slice(0, at).filter((x) => /^(?:table|from)$/.test(x.name)).flatMap((x) => textsIn(x.args?.[0]))[0] : null;
      out.push({ kind: KINDS[word] ?? (/^(?:insert|update)$/.test(word) ? word : 'delete'), table: (given ?? (isDb ? fn.cls?.name ?? '' : names.at(-1))).replace(/^\$|^.*\\/, '').replace(CHANGED_TABLE, ''), code: info.text.slice(v.s, v.e).slice(0, 2000) });
    });
  }
  fn.changes = out;
  return out;
}

// config/hooks.php can put a check in front of every page. Its own code may leave some of them out.
function hooksOf(project, php) {
  const file = project.files.find((f) => /(^|\/)config\/hooks\.php$/.test(f.path) && /\bpost_controller_constructor\b|\bpre_controller\b/.test(f.text));
  for (const [, name] of file?.text.matchAll(/['"]class['"]\s*=>\s*['"](\w+)['"]/g) ?? []) {
    const cls = php.find(name);
    if (cls?.methods.some((m) => asksLogin(codeOf(m)) && TURNS_AWAY.test(codeOf(m)))) return cls;
  }
  return null;
}
