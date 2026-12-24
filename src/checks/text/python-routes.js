// The addresses a Python app answers, and which checks stand in front of each: Flask, FastAPI, Django and connexion.
import { hasOtherJob } from '../login-names.js';
import { cloudAddresses } from '../project/cloud-functions.js';
import { ROUTE } from './python-app.js';
import { brief, callsIn, splitArguments } from './reading.js';

const GUARD = /login|auth(?!or(?!i[sz]))|token|jwt|permission|role|admin|protected|secured|passes_test|staff|current|user/i;
// What FastAPI asks first: Depends(get_current_user), Security(verify_token)
const ASKS_LOGIN = /user|auth(?!or(?!i[sz]))|token|admin|current|jwt|login|role|permission|api_?key|principal|identity/i;
const asksLogin = (code) => [...(code ?? '').matchAll(/\b(?:Depends|Security)\(\s*([\w.]+)/g)].some(([, name]) => ASKS_LOGIN.test(name) && !hasOtherJob(name));
const OPEN = /AllowAny|allow_unauthenticated|public/i;
const WRITES = /\.(add|add_all|delete|commit|save|update|bulk_create|get_or_create|update_or_create|insert_one|update_one|delete_one|insert_many|remove)\(|objects\.create\(|\b(INSERT\s+INTO|UPDATE\s+\w+\s+SET|DELETE\s+FROM)\b/i;
// What Django's ready-made views do: [name, methods]
const READY_VIEWS = [
  [/^(CreateView|UpdateView|DeleteView|FormView)$/, ['GET', 'POST']],
  [/^(ListView|DetailView|TemplateView|RedirectView)$/, ['GET']],
  [/^ReadOnlyModelViewSet$/, ['GET']],
  [/^ModelViewSet$/, ['GET', 'POST', 'PUT', 'PATCH', 'DELETE']],
  [/^ListAPIView$|^RetrieveAPIView$/, ['GET']],
  [/^CreateAPIView$/, ['POST']],
  [/^ListCreateAPIView$/, ['GET', 'POST']],
  [/^UpdateAPIView$/, ['PUT', 'PATCH']],
  [/^DestroyAPIView$/, ['DELETE']],
  [/^RetrieveUpdateAPIView$/, ['GET', 'PUT', 'PATCH']],
  [/^RetrieveDestroyAPIView$/, ['GET', 'DELETE']],
  [/^RetrieveUpdateDestroyAPIView$/, ['GET', 'PUT', 'PATCH', 'DELETE']],
];
const VIEWSET_METHODS = { list: 'GET', retrieve: 'GET', create: 'POST', update: 'PUT', partial_update: 'PATCH', destroy: 'DELETE' };

const text = (value) => /^[rbuf]{0,2}(["'])([\s\S]*)\1$/i.exec(value?.trim() ?? '')?.[2] ?? null;
const named = (args, key) => args.find((a) => new RegExp(`^${key}\\s*=`).test(a))?.replace(/^\w+\s*=\s*/, '') ?? null;

export function pythonRoutes(app, project) {
  const out = [];
  const add = (info, fn, more) => {
    const list = [...(fn.methods?.values?.() ?? [fn])];
    for (const f of list) f.answers = true;
    out.push({ file: info.path, line: fn.line, ...more, handler: withCalls(app, info, list, more.handler) });
  };
  byDecorator(app, project, add);
  byDjango(app, project, add);
  byDescription(app, project, add);
  byCloud(app, project, add);
  return out;
}

// What a function does, as far as its text says.
function describe(code, params = '') {
  // A signed link, or a key that belongs to the record, says who may do this.
  const signed = /\bunsign\w*\(|BadSignature|SignatureExpired|\bsigning\.loads\(|\bcompare_digest\(|\b(?:api|ping|access|share|secret)_?key\s*=(?!=)\s*\w*key\b|\bfor_api_key\(/.test(code);
  return {
    auth: signed || /\bcurrent_user\b|\bsession\s*(\[|\.get\(\s*["'])|\bg\.(user|current)|get_jwt|verify_token|get_current|request\.user|is_authenticated|Authorization|check_auth|HTTP_401|PermissionDenied|\b401\b/i.test(code) || /\bcurrent_user\b|CurrentUser/.test(params),
    role: /role|is_admin|is_staff|is_superuser|permission/i.test(code),
    owner: signed || /current_user|user_id|owner|author|g\.user|request\.(?:user|profile|account|member|tenant|team|workspace|customer|org(?:anization)?)\b|get_jwt_identity|session\[/.test(code),
    byId: /\.(get|get_or_404|filter|filter_by|find_one|execute)\([^)]{0,300}?\b(\w*id|pk)\b|get_object_or_404\([^)]{0,300}?\b(\w*id|pk)\b/i.test(code),
    writes: WRITES.test(code), asksMethod: /\brequest\.method\b/.test(code),
    reads: /\.(query|all|filter\w*|execute|select|find\w*|get|get_\w+(?=\()|list_\w+(?=\()|fetch\w*|objects|scalars?)\b|_or_404\(|\b(service|repo\w*|crud|db|dao|manager)\b/i.test(code),
  };
}

// Asking for the session or answering 401, in a function that the handler calls. Words such as "token" can mean anything there.
const ASKS = /\bcurrent_user\b|\bsession\s*(?:\[|\.get\(\s*["'])|\bg\.(?:user|current)|get_jwt|request\.user\b|is_authenticated|\babort\(\s*401|HTTP_401|status_code\s*=\s*401|Unauthori[sz]ed|login_required/i;

// In a function further on, seen.add(x) and data.update(y) are only work in memory.
const CHANGES = /\b(?:\w*session|db|database|conn\w*|\w*repo(?:sitory)?|uow)\.(?:add|add_all|delete|merge|update|save|insert\w*|remove)\(|\.(?:commit|save|bulk_create|bulk_update|get_or_create|update_or_create|insert_one|insert_many|update_one|update_many|delete_one|delete_many|replace_one|put_item|delete_item|update_item|put_object|upload_file\w*|write_text|write_bytes)\(|\bobjects\.create\(|\)\s*\.(?:delete|update)\(|\bos\.(?:remove|unlink|rename)\(|\bshutil\.(?:rmtree|move|copy\w*)\(|\b(?:INSERT\s+INTO|UPDATE\s+\w+\s+SET|DELETE\s+FROM)\b/i;

// The app's own functions that a handler calls: what they change counts as changed by it.
function withCalls(app, info, functions, handler) {
  const all = { ...handler };
  const seen = new Set(functions);
  let list = functions.map((fn) => ({ info, fn }));
  for (let step = 0; step < 3 && list.length; step++) {
    const next = [];
    for (const at of list) {
      for (const name of namesCalled(at.fn)) {
        const to = seen.size < 60 ? app.resolve(at.info, at.fn, name) : null;
        if (!to || seen.has(to.fn)) continue;
        seen.add(to.fn);
        next.push(to);
      }
    }
    for (const { fn } of next) {
      const more = describe(fn.code);
      all.writes ||= CHANGES.test(fn.code);
      for (const key of ['reads', 'byId']) all[key] ||= more[key];
      if (!ASKS.test(fn.code)) continue;
      all.auth = true;
      all.owner = true;
      all.role ||= more.role;
    }
    list = next;
  }
  return all;
}
// OrderService().place(data) also counts as OrderService.place.
const namesCalled = (fn) => (fn.calls ??= [...new Set(fn.own.flatMap((l) => callsIn(l.bare, /./).flatMap((c) => {
  const next = /^\s*\.\s*(\w+)\s*\(/.exec(l.bare.slice(c.end, c.end + 80))?.[1];
  return next ? [c.name, `${c.name}.${next}`] : [c.name];
})))].slice(0, 60));

// --- Flask and FastAPI: @app.route('/x'), routers and blueprints ---
function byDecorator({ files }, project, add) {
  const constant = (expression) => {
    const own = text(expression);
    if (own !== null || !expression) return own ?? '';
    const name = expression.split('.').at(-1);
    return (/^\w+$/.test(name) && new RegExp(`\\b${name}\\s*(?::\\s*\\w+\\s*)?=\\s*["'](/[^"']*)["']`).exec(project.codeText)?.[1]) || '';
  };
  const checksIn = (args) => (asksLogin(named(args, 'dependencies')) ? ['dependencies'] : []);
  // CurrentUser = Annotated[User, Depends(get_current_user)]
  const aliases = new Set([...files.values()].flatMap((info) => info.lines.map((l) => /^(\w+)\s*(?::\s*TypeAlias\s*)?=\s*Annotated\[(.*)/.exec(l.code)).filter((m) => m && asksLogin(m[2])).map((m) => m[1])));

  // Where the object behind a name was made, also when other files pass it on.
  const homeOf = (info, expression, depth = 0) => {
    const parts = expression.trim().split('.');
    for (let n = parts.length; n > 0 && depth < 5; n--) {
      const target = info.imports.get(parts.slice(0, n).join('.'));
      const next = target && files.get(target.path);
      if (next) return homeOf(next, [target.name, ...parts.slice(n)].filter(Boolean).join('.'), depth + 1);
    }
    return `${info.path}#${parts.at(-1)}`;
  };

  const routers = new Map(); // "file#name" → { prefix, guards }
  const mounts = new Map(); // "file#name" → [{ by, prefix, guards }]
  for (const info of files.values()) {
    for (const l of info.lines) {
      const made = /^\s*(\w+)\s*(?::\s*\w+\s*)?=\s*(?:\w+\.)?(APIRouter|Blueprint)\(/.exec(l.code);
      if (made) {
        const { args } = callsIn(l.code, /(^|\.)(APIRouter|Blueprint)$/)[0];
        routers.set(`${info.path}#${made[1]}`, { prefix: constant(named(args, 'prefix') ?? named(args, 'url_prefix')), guards: checksIn(args) });
      }
      if (!/include_router|register_blueprint/.test(l.code)) continue;
      for (const c of callsIn(l.code, /\.(include_router|register_blueprint)$/)) {
        const key = homeOf(info, c.args[0] ?? '');
        if (!mounts.has(key)) mounts.set(key, []);
        mounts.get(key).push({ by: `${info.path}#${c.name.split('.').at(-2)}`, prefix: constant(named(c.args, 'prefix') ?? named(c.args, 'url_prefix')), guards: checksIn(c.args) });
      }
    }
    // @bp.before_request: a check that runs before everything on this blueprint.
    for (const fn of info.functions) {
      const on = fn.decorators.map((d) => /^@(\w+)\.before_request\b/.exec(d)?.[1]).find(Boolean);
      const key = `${info.path}#${on}`;
      if (on && routers.has(key) && /login|session|token|auth|current_user|g\.user/i.test(fn.code)) routers.get(key).guards.push('before_request');
    }
  }
  const placesOf = (key, seen = []) => {
    const own = routers.get(key) ?? { prefix: '', guards: [] };
    const found = seen.includes(key) ? [] : mounts.get(key) ?? [];
    if (!found.length) return [own];
    return found.slice(0, 4).flatMap((m) => placesOf(m.by, [...seen, key]).map((up) => ({ prefix: `${up.prefix}/${m.prefix}/${own.prefix}`, guards: [...up.guards, ...m.guards, ...own.guards] })));
  };

  for (const info of files.values()) {
    for (const fn of info.functions) {
      if (!fn.route) continue;
      const decorators = fn.decorators.join('\n');
      const declared = /methods\s*=\s*[[(]([^\])]*)/.exec(decorators)?.[1];
      const methods = declared ? [...declared.matchAll(/["'](\w+)["']/g)].map((m) => m[1].toUpperCase()) : [fn.route[1] === 'route' ? 'GET' : fn.route[1].toUpperCase()];
      const guards = fn.decorators.filter((d) => /login|auth(?!or(?!i[sz]))|token|jwt|permission|role|admin|protected|secured/i.test(d) && !ROUTE.test(d) && !hasOtherJob(/^@([\w.]*)/.exec(d)?.[1] ?? '') && !/\boptional\s*=\s*True\b/.test(d)).map((d) => brief(d, 50));
      if (asksLogin(fn.params.join(',')) || fn.params.some((p) => aliases.has(/^\w+\s*:\s*(\w+)/.exec(p)?.[1]))) guards.push('Depends(…)');
      if (asksLogin(/\bdependencies\s*=\s*\[([\s\S]*)/.exec(decorators)?.[1])) guards.push('dependencies');
      const router = /^@([\w.]+)\.\w+\(/.exec(fn.decorators.find((d) => ROUTE.test(d)))?.[1] ?? '';
      const at = `${info.path}#${router}`;
      for (const place of placesOf(routers.has(at) || mounts.has(at) ? at : homeOf(info, router))) {
        add(info, fn, { methods, path: `${place.prefix}/${fn.route[2] ?? ''}`, guards: [...place.guards, ...guards], handler: describe(fn.code, fn.params.join(',')) });
      }
    }
  }
}

// --- Django: urlpatterns = [path('orders/<int:pk>/', views.order)] ---
function byDjango({ files, find, inFile, classNamed }, project, add) {
  const lists = [...files.values()].filter((info) => info.lines.some((l) => /^\s*(urlpatterns\b|router\.register\()/.test(l.code)));
  if (!lists.length) return;
  const everyApi = /DEFAULT_PERMISSION_CLASSES["']?\s*:\s*[[(][^\])]*IsAuthenticated(?!OrReadOnly)/.test(project.codeText);
  const mounts = new Map();
  const found = []; // { info, pattern, view, wrappers }
  for (const info of lists) {
    const viewsets = [];
    for (const l of info.lines) {
      for (const c of callsIn(l.code, /^\w+\.register$/)) if (text(c.args[0]) !== null && c.args[1]) viewsets.push({ router: c.name.split('.')[0], pattern: text(c.args[0]), view: c.args[1] });
    }
    for (const l of info.lines) {
      if (!/^\s*urlpatterns\b/.test(l.code)) continue;
      for (const c of callsIn(l.code, /^(path|re_path|url)$/)) {
        const pattern = text(c.args[0]);
        const view = c.args[1] ?? '';
        if (pattern === null || !view || /admin\.site\.urls/.test(view)) continue;
        const included = callsIn(view, /^include$/)[0];
        if (!included) {
          found.push({ info, pattern, view });
          continue;
        }
        const what = included.args[0]?.replace(/^\(/, '') ?? '';
        const router = /^(\w+)\.urls$/.exec(what)?.[1];
        const own = viewsets.filter((v) => v.router === router);
        if (own.length) for (const v of own) found.push({ info, pattern: `${pattern}${v.pattern}/`, view: v.view, isSet: true });
        else {
          const module = text(splitArguments(what)[0]) ?? null;
          const target = module ? find({ dir: '' }, module) ?? find(info.file, module) : info.imports.get(what);
          if (target) mounts.set(target.path, [...(mounts.get(target.path) ?? []), { by: info.path, pattern }]);
        }
      }
    }
    if (viewsets.length && info.lines.some((l) => /^\s*urlpatterns\s*\+?=.*\b\w+\.urls\b(?!["'])/.test(l.code) && !/include\(/.test(l.code))) for (const v of viewsets) found.push({ info, pattern: `${v.pattern}/`, view: v.view, isSet: true });
  }
  const prefixes = (path, seen = []) => {
    const list = seen.includes(path) ? [] : mounts.get(path) ?? [];
    return list.length ? list.slice(0, 4).flatMap((m) => prefixes(m.by, [...seen, path]).map((up) => up + m.pattern)) : [''];
  };

  for (const { info, pattern, view: written, isSet } of found) {
    let view = written;
    const guards = [];
    for (let outer = /^([\w.]+)\(([\s\S]*)\)$/.exec(view); outer; outer = /^([\w.]+)\(([\s\S]*)\)$/.exec(view)) { // login_required(views.x)
      if (/\.as_view$/.test(outer[1])) {
        view = outer[1].replace(/\.as_view$/, '');
        break;
      }
      if (GUARD.test(outer[1])) guards.push(outer[1]);
      view = splitArguments(outer[2]).at(-1) ?? '';
    }
    const parts = view.split('.');
    const target = parts.length > 1 ? info.imports.get(parts.slice(0, -1).join('.')) : null;
    const fn = target ? inFile(target.path, [target.name, parts.at(-1)].filter(Boolean)) : inFile(info.path, parts);
    const cls = classNamed(info, view);
    const values = [...pattern.matchAll(/<(?:(\w{1,60}):)?(\w{1,60})>|\(\?P<(\w{1,60})>([^)]{0,200})\)/g)].map((m) => ({ name: m[2] ?? m[3], isNumber: /^(int|uuid)$/.test(m[1] ?? '') || /^(\\d|\[0-9\])[+*{}\d,]*$/.test(m[4] ?? '') }));
    const paths = prefixes(info.path).map((p) => (p + pattern).replace(/\(\?P<(\w{1,60})>[^)]{0,200}\)/g, '<$1>').replace(/[\^$]/g, ''));
    const enter = (f) => values.forEach((v) => !v.isNumber && f.params.some((p) => new RegExp(`^${v.name}\\b`).test(p)) && f.entry.set(v.name, { from: v.name }));
    if (cls) {
      const all = lineage(cls, classNamed);
      for (const { cls: c } of all) for (const f of c.methods.values()) enter(f);
      const own = ofClass(all, cls, { isSet, hasId: values.length > 0 || isSet, everyApi });
      for (const path of paths) {
        for (const { methods, detail, open } of own.sets) add(cls.info, cls.cls, { methods, path: detail ? `${path}<id>` : path, guards: open ? [] : [...guards, ...own.guards], handler: { ...own.handler, byId: detail || (!isSet && own.handler.byId) }, open: own.open });
      }
    } else if (fn) {
      enter(fn.fn);
      const text2 = fn.fn.decorators.join('\n');
      const asked = /(?:require_http_methods|api_view)\(\s*[[(]([^\])]*)/.exec(text2)?.[1];
      const posts = /require_POST/.test(text2) || /method\s*==\s*["']POST["']|request\.POST/.test(fn.fn.code);
      const methods = asked ? [...asked.matchAll(/["'](\w+)["']/g)].map((m) => m[1].toUpperCase()) : posts ? (/require_POST/.test(text2) ? ['POST'] : ['GET', 'POST']) : ['GET'];
      const handler = describe(fn.fn.code);
      if (!asked && !posts && handler.writes) methods.splice(0, 1, 'ALL'); // It changes data whichever way it is called.
      const own = fn.fn.decorators.filter((d) => /login_required|permission|passes_test|staff|auth(?!or(?!i[sz]))|token|jwt|admin|role/i.test(d));
      for (const path of paths) add(fn.info, fn.fn, { methods, path, guards: own.some((d) => OPEN.test(d)) ? [] : [...guards, ...own.map((d) => brief(d, 50))], handler, open: own.some((d) => OPEN.test(d)) });
    }
  }
}

// A class with the classes of the app it is built on.
function lineage(start, classNamed) {
  const all = [start];
  for (let i = 0; i < all.length && all.length < 12; i++) {
    for (const base of all[i].cls.bases) {
      const parent = classNamed(all[i].info, base);
      if (parent && !all.some((x) => x.cls === parent.cls)) all.push(parent);
    }
  }
  return all;
}

function ofClass(all, start, { isSet, hasId, everyApi }) {
  const bases = all.flatMap((x) => x.cls.bases.map((b) => b.split('.').at(-1)));
  const body = all.map(({ info, cls }) => info.lines.slice(cls.start, cls.end).map((l) => l.code).join('\n')).join('\n');
  const above = (() => {
    const { info, cls } = start;
    const out = [];
    for (let k = cls.start - 1; k >= 0 && info.lines[k].indent === cls.indent && /^\s*@/.test(info.lines[k].code); k--) out.push(info.lines[k].code.trim());
    return out;
  })();
  const ready = READY_VIEWS.filter(([re]) => bases.some((b) => re.test(b))).flatMap(([, methods]) => methods);
  const defined = all.flatMap(({ cls }) => [...cls.methods.keys()]);
  const methods = [...new Set([...ready, ...defined.filter((m) => /^(get|post|put|patch|delete)$/.test(m)).map((m) => m.toUpperCase()), ...(isSet ? defined.filter((m) => VIEWSET_METHODS[m]).map((m) => VIEWSET_METHODS[m]) : [])])];
  if (!methods.length) methods.push('GET');

  const permission = /permission_classes\s*=\s*[[(]([^\])]*)/.exec(body)?.[1] ?? null;
  const open = permission !== null && OPEN.test(permission);
  const guards = [
    ...bases.filter((b) => /LoginRequired|PermissionRequired|UserPassesTest|Staff|Superuser|(Auth|Login)\w*Mixin/.test(b)),
    ...above.filter((d) => /login_required|permission|passes_test|staff/i.test(d)).map((d) => brief(d, 50)),
    ...(permission && !open ? [brief(permission, 40)] : []),
    ...(permission === null && everyApi && bases.some((b) => /API|ViewSet/.test(b)) ? ['DEFAULT_PERMISSION_CLASSES'] : []),
    ...(/method_decorator\(\s*login_required[\s\S]{0,60}def (dispatch|get|post)\b/.test(body) ? ['login_required'] : []),
  ];
  const readOnly = permission && /OrReadOnly/.test(permission);
  const handler = describe(body);
  handler.byId ||= hasId && bases.some((b) => /Detail|Retrieve|Update|Destroy|Delete|ModelViewSet/.test(b));
  handler.writes ||= bases.some((b) => /Create|Update|Destroy|Delete|^ModelViewSet$/.test(b));
  handler.role ||= bases.some((b) => /PermissionRequired|UserPassesTest|Staff|Superuser/.test(b)) || /IsAdmin|DjangoModelPermissions/.test(permission ?? '');
  const split = (list, detail) => (readOnly ? [{ methods: list.filter((m) => m === 'GET'), detail, open: true }, { methods: list.filter((m) => m !== 'GET'), detail }] : [{ methods: list, detail }]);
  const sets = isSet
    ? [...split(methods.filter((m) => /^(GET|POST)$/.test(m)), false), ...split(methods.filter((m) => m !== 'POST'), true)]
    : split(methods, false);
  return { guards, handler, open, sets: sets.filter((s) => s.methods.length) };
}

// --- AWS Lambda: serverless.yml or a SAM template names the function behind every address ---
function byCloud({ inFile }, project, add) {
  for (const { to, name, method, path, guards } of cloudAddresses(project)) {
    const found = inFile(`${to}.py`, [name]) ?? inFile(`${to}/__init__.py`, [name]);
    if (found) add(found.info, found.fn, { methods: [method], path, guards, handler: describe(found.fn.code) });
  }
}

// --- connexion: an API description names the function behind every address ---
function byDescription({ find, inFile }, project, add) {
  for (const file of project.all) {
    if (!/^(yaml|json)$/.test(file.lang) || !/operationId/.test(file.text) || !/openapi|swagger/i.test(file.text.slice(0, 2000))) continue;
    let path = null;
    let block = null;
    const finish = () => {
      const operation = block && /^[ \t]*["']?operationId["']?\s*:\s*["']?([\w.]+)/m.exec(block.text)?.[1];
      const owner = block && /x-(?:openapi|swagger)-router-controller["']?\s*:\s*["']?([\w.]+)/.exec(block.text)?.[1];
      const parts = operation ? `${owner ? `${owner}.` : ''}${operation}`.split('.') : [];
      for (let n = parts.length - 1; n > 0; n--) {
        const target = find({ dir: '' }, parts.slice(0, n).join('.'));
        const found = target && inFile(target.path, parts.slice(n));
        if (!found) continue;
        for (const m of block.path.matchAll(/\{(\w+)\}/g)) if (found.fn.params.some((p) => new RegExp(`^${m[1]}\\b`).test(p))) found.fn.entry.set(m[1], { from: m[1] });
        add(found.info, found.fn, { methods: [block.method], path: block.path, guards: /^[ \t]*["']?security["']?\s*:(?!\s*\[\s*\])/m.test(block.text) ? ['security'] : [], handler: describe(found.fn.code) });
        break;
      }
      block = null;
    };
    for (const l of file.lines) {
      const p = /^\s*["']?(\/[^"'\s:]*)["']?\s*:\s*\{?\s*$/.exec(l);
      const m = /^\s*["']?(get|post|put|patch|delete)["']?\s*:\s*\{?\s*$/.exec(l);
      if (p || m) finish();
      if (p) path = p[1];
      else if (m && path) block = { path, method: m[1].toUpperCase(), text: '' };
      else if (block) block.text += `${l}\n`;
    }
    finish();
  }
}
