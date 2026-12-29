// What the files of a Python app have to agree on: the names of its addresses, the values in them, their order, and what is plugged in.
import { named, text } from './python-about.js';
import { addsNothing } from './python-answers.js';
import { plain } from './python-code.js';
import { isInAddress, needsOf, wrongDjangoLink, wrongFlaskLink } from './python-lookups.js';
import { checkModels, checkSession } from './python-models.js';
import { addressesOf, djangoNames, flaskNames, isFlask } from './python-names.js';
import { checkPages } from './python-pages.js';
import { brief, callsIn, splitArguments } from './reading.js';

export function checkParts(project, app, guard, report) {
  const files = [...app.files.values()].filter((i) => !i.file.isExample);
  const own = { project, app, files, flask: null, django: null, report };
  if (files.some(isFlask)) own.flask = guard.run('Addresses in Flask', () => flaskNames(app, app.routers)) ?? null;
  if (files.some((i) => /\burlpatterns\b/.test(i.file.text))) own.django = guard.run('Addresses in Django', () => djangoNames(app)) ?? null;
  for (const [name, check] of [['Methods', checkMethods], ['Links', checkLinks], ['Order of the addresses', checkOrder], ['Values in addresses', checkGiven], ['Addresses that are plugged in', checkLoose], ['Pages', checkPages], ['Fields of the models', checkModels], ['Session', checkSession]]) guard.run(name, () => check(own));
}

const hitter = (report) => (rule, info, line, certainty, note, more = {}) => report({ rule, file: info.path, line, certainty, note, ...more });

// ---- A Flask address that only takes GET, and a function that waits for a form
const ASKS_POST = /\brequest\.method\s*(?:==|!=)\s*["']POST["']|["']POST["']\s*==\s*(?:flask\.)?request\.method|\brequest\.method\s+in\s*[([{][^)\]}]*["']POST["']|\.validate_on_submit\(\)/;
const READS_FORM = /(?<![\w.])(?:flask\.)?request\.(?:form|files)\b/;
function checkMethods({ files, app, report }) {
  const hit = hitter(report);
  const takesPost = new Set(); // Addresses that some function answers with POST
  const all = files.filter(isFlask).flatMap((info) => info.functions.map((fn) => ({ info, fn, at: addressesOf(fn) })).filter((x) => x.at.length));
  const key = (info, a) => `${app.routers.homeOf(info, a.router)} ${a.path}`;
  for (const { info, at } of all) for (const a of at) if (!a.methods || [...a.methods].some((m) => /^(?:POST|PUT|PATCH)$/.test(m))) takesPost.add(key(info, a));
  for (const { info, fn, at } of all) {
    if (at.some((a) => !a.methods || takesPost.has(key(info, a)))) continue;
    const line = fn.own.find((l) => ASKS_POST.test(l.code)) ?? fn.own.find((l) => READS_FORM.test(l.code));
    if (!line) continue;
    const { path } = at[0];
    hit('method-not-allowed', info, fn.line, ASKS_POST.test(line.code) ? 'confirmed' : 'likely', `${path ? `"${brief(path)}"` : `${fn.name}()`} only takes GET, but line ${line.line} waits for a form`);
  }
}

// ---- Links to a name that no address has
const DJANGO_LINK = /^(?:redirect|reverse|reverse_lazy|resolve_url)$/;
function checkLinks({ project, files, flask, django, report }) {
  const hit = hitter(report);
  const tell = (info, line, wrong) => { if (wrong) hit('unknown-page-name', info, line, wrong.sure ? 'confirmed' : 'likely', wrong.note, wrong.more); };
  for (const info of files) {
    const forFlask = flask && isFlask(info);
    const forDjango = django && !forFlask && /\bdjango\b/.test(info.file.text);
    if (!forFlask && !forDjango) continue;
    for (const l of info.lines) {
      if (forFlask) for (const c of callsIn(l.code, /^(?:flask\.)?url_for$/)) tell(info, l.line, wrongFlaskLink(flask, c.args, project));
      if (!forDjango) continue;
      for (const c of callsIn(l.code, DJANGO_LINK)) {
        const name = text(c.args[0]);
        if (name && /^[\w:-]+$/.test(name)) tell(info, l.line, wrongDjangoLink(django, name, valuesGiven(c)));
      }
      const setting = /^(LOGIN_URL|LOGIN_REDIRECT_URL|LOGOUT_REDIRECT_URL)\s*=\s*["']([\w:-]+)["']\s*$/.exec(l.code);
      if (setting) tell(info, l.line, wrongDjangoLink(django, setting[2], null));
    }
  }
}
// redirect("show", note.id), reverse("show", args=[note.id]), reverse("show", kwargs={"pk": 1})
function valuesGiven({ name, args }) {
  const rest = args.slice(1);
  if (rest.some((a) => /^\*/.test(a))) return null;
  if (name === 'redirect' || name === 'resolve_url') {
    const keys = rest.map((a) => /^(\w+)\s*=(?!=)/.exec(a)?.[1]).filter((k) => k && !/^(?:permanent|preserve_request)$/.test(k));
    return { keys, count: rest.filter((a) => !/^\w+\s*=(?!=)/.test(a)).length };
  }
  const list = named(rest, 'args') ?? (rest[1] && !/=/.test(rest[1]) ? rest[1] : null);
  const keys = named(rest, 'kwargs');
  if (keys !== null) return /^\{/.test(keys) && !/\*\*/.test(keys) ? { count: 0, keys: splitArguments(keys.slice(1, -1)).map((k) => /^\s*["'](\w+)["']\s*:/.exec(k)?.[1]).filter(Boolean) } : null;
  if (list !== null) return /^[[(]/.test(list) ? { keys: [], count: splitArguments(list.slice(1, -1)).filter((x) => x.trim()).length } : null;
  return rest.length ? null : { keys: [], count: 0 };
}

// ---- The first address that fits takes the request: FastAPI and Django go through them from top to bottom.
function checkOrder({ files, app, django, report }) {
  const hit = hitter(report);
  for (const info of files) {
    if (!/\b(?:fastapi|starlette)\b/.test(info.file.text) && !isFlask(info)) continue;
    const byRouter = new Map();
    for (const fn of info.functions) for (const a of addressesOf(fn)) {
      if (a.path === null || !a.methods || a.more || fn.owner) continue;
      const list = byRouter.get(a.router) ?? byRouter.set(a.router, []).get(a.router);
      const before = list.find((x) => x.fn !== fn && x.fn.indent === fn.indent && [...x.a.methods].some((m) => a.methods.has(m)) && (isFlask(info) ? sameAddress(x.a.path, a.path) : takesFirst(x.a.path, a.path, /^\{(\w+)(?::(\w+))?\}$/)));
      list.push({ fn, a });
      if (before) hit('route-never-reached', info, fn.line, 'confirmed', `${[...a.methods][0]} ${brief(a.path, 50)} always goes to ${before.fn.name}() in line ${before.fn.line}, because ${brief(before.a.path, 50)} comes first`, orderOf(before.a.path === a.path || isFlask(info)));
    }
  }
  for (const { paths } of django?.lists.values() ?? []) {
    const all = paths.filter((p) => !p.isRegex && p.pattern !== null && !/^\s*(?:if|else)\b/.test(p.view));
    all.forEach((p, i) => {
      const before = all.slice(0, i).find((x) => x.around === p.around && x.view !== p.view && takesFirst(x.pattern, p.pattern, /^<(?:(\w+):)?(\w+)>$/));
      if (before) hit('route-never-reached', p.info, p.line, 'confirmed', `"${brief(p.pattern, 50)}" always goes to ${brief(before.view, 40)}, because "${brief(before.pattern, 50)}" in line ${before.line} comes first`, orderOf(before.pattern === p.pattern));
    });
  }
}
const orderOf = (isSame) => ({
  title: isSame ? 'Two functions share one address, so the second one never runs' : 'An address is never reached, because a general one stands above it',
  why: isSame ? 'The server takes the first function that fits the address. The second one is never asked.' : 'The server tries its addresses from top to bottom and takes the first one that fits. A placeholder fits every word, also this one.',
  fix: isSame ? 'Give each function an address of its own, or put both into one.' : 'Put the special address above the general one.',
  example: isSame ? '@app.get("/notes")\ndef notes(): …\n\n@app.get("/notes/old")\ndef old_notes(): …' : '@app.get("/notes/mine")\ndef mine(): …\n\n@app.get("/notes/{name}")\ndef show(name: str): …',
});
const sameAddress = (a, b) => a.replace(/<[^<>]*>/g, (m) => m.replace(/\w+>$/, '>')) === b.replace(/<[^<>]*>/g, (m) => m.replace(/\w+>$/, '>'));
// Whether every request for `special` already fits `general`. {id:int} and <int:id> only take numbers.
function takesFirst(general, special, placeholder) {
  const [a, b] = [general, special].map((p) => p.replace(/^\/|\/$/g, '').split('/'));
  if (/\/$/.test(general) !== /\/$/.test(special) && general !== '/' && special !== '/') return false;
  let isWider = general === special;
  for (let i = 0; i < a.length; i++) {
    const m = placeholder.exec(a[i]);
    const kind = m && (/^</.test(a[i]) ? m[1] : m[2]);
    if (m && kind === 'path' && i === a.length - 1) return b.length >= a.length && b.slice(0, i).join('/') === a.slice(0, i).join('/') && !/[<{]/.test(b[i]);
    if (b[i] === undefined) return false;
    if (a[i] === b[i]) continue;
    if (!m || (kind && !/^(?:str|slug)$/.test(kind)) || /[<{]/.test(b[i]) || (kind === 'slug' && !/^[\w-]+$/.test(b[i])) || !b[i]) return false;
    isWider = true;
  }
  return isWider && a.length === b.length;
}

// ---- The values in an address, and those that its function takes
const VALUE_MISSING = {
  title: 'The address and its function do not agree about a value',
  why: 'The server hands every value in the address to the function, under the name that stands there. When the function does not know the name, or waits for one that never comes, it stops with an error.',
  fix: 'Use the same name in the address and in the function.', example: '@app.route("/notes/<int:note_id>")\ndef show(note_id): …\n\npath("notes/<int:note_id>/", views.show)',
};
function takes(fn, skip) {
  const all = fn.params.slice(skip).map((p) => ({ p, star: /^\*+/.exec(p)?.[0] ?? '', name: /^\*{0,2}(\w+)/.exec(p)?.[1], isOptional: /=/.test(p.replace(/:[^=]*(?==)/, '')) })).filter((x) => x.p !== '/' && x.p !== '*');
  return { names: all.filter((x) => !x.star).map((x) => x.name), needs: all.filter((x) => !x.star && !x.isOptional).map((x) => x.name), all: all.some((x) => x.star === '**') };
}
function compare(fn, given, skip, { isLoose = false } = {}) {
  const { names, needs, all } = takes(fn, skip);
  const extra = all ? [] : given.filter((n) => !names.includes(n));
  const missing = isLoose || all ? [] : needs.filter((n) => !given.includes(n));
  if (!extra.length && !missing.length) return null;
  if (extra.length && missing.length) return `The address has "${extra[0]}", but ${fn.name}() takes "${missing[0]}"`;
  return extra.length ? `The address has "${extra[0]}", but ${fn.name}() does not take it` : `${fn.name}() waits for "${missing[0]}", but the address does not have it`;
}
const LOOKS_FOR = /^(?:DetailView|UpdateView|DeleteView|\w*(?:RetrieveUpdateDestroy|RetrieveUpdate|RetrieveDestroy|Retrieve|Update|Destroy)APIView)$/;

function checkGiven({ project, files, app, django, report }) {
  const hit = hitter(report);
  if (project.ask('fills in addresses', (code) => /url_defaults|url_value_preprocessor/.test(code))) return;
  for (const info of files) {
    const isFast = /\bfastapi\b/.test(info.file.text);
    if (!isFast && !isFlask(info)) continue;
    for (const fn of info.functions) {
      const at = addressesOf(fn);
      if (!at.length || fn.owner || /^(?:ws|sock|socket|websocket)\b/.test(fn.params[0] ?? '') || at.some((a) => a.path === null || a.more) || !fn.decorators.every((d) => /^@[\w.]+\.(?:route|get|post|put|patch|delete|api_route)\(/.test(d) || addsNothing(d, info, app))) continue;
      if (isFast) {
        const given = [...at[0].path.matchAll(/\{(\w+)(?::\w+)?\}/g)].map((m) => m[1]);
        const { names } = takes(fn, 0);
        const lost = given.find((n) => !names.includes(n));
        const waits = fn.params.map((p) => /^(\w+)\s*:\s*(?:int|str|UUID|uuid\.UUID)\s*$/.exec(p)?.[1]).find((n) => n && !given.includes(n));
        if (at.length === 1 && lost && waits && !fn.params.some((p) => /Depends|Request|Path\(|\*/.test(p)) && !/[<{]/.test(app.routers.placesAt(info, at[0].router).map((p) => p.prefix).join())) {
          hit('wrong-param', info, fn.line, 'confirmed', `The address has "${lost}", but ${fn.name}() takes "${waits}". FastAPI looks for it behind a question mark and refuses the request`, { ...VALUE_MISSING, example: '@app.get("/notes/{note_id}")\ndef show(note_id: int): …' });
        }
        continue;
      }
      for (const a of at) {
        const inFront = app.routers.placesAt(info, a.router).map((p) => p.prefix).join('/');
        const wrong = compare(fn, [...needsOf(inFront), ...needsOf(a.path)], 0);
        if (!wrong) continue;
        hit('wrong-param', info, fn.line, 'confirmed', wrong, VALUE_MISSING);
        break;
      }
    }
  }
  for (const { paths } of django?.lists.values() ?? []) for (const p of paths) {
    if (p.isRegex || p.more || p.pattern === null) continue;
    const isLoose = isInAddress(django.lists, p.info.path);
    const found = viewOf(p, app);
    if (found?.missing) hit('broken-import', p.info, p.line, 'confirmed', `${found.missing.file} has no "${found.missing.name}"`, {
      title: 'An address points to a function that does not exist', why: 'Python stops when it reads this line, so the whole app does not start.', fix: 'Write the function, or take the address out until it is there.',
      example: '# views.py\ndef add(request): …\n\n# urls.py\npath("add/", views.add, name="add")',
    });
    const given = needsOf(p.pattern);
    if (found?.fn && !found.fn.owner && found.fn.decorators.every((d) => addsNothing(d, found.info, app))) {
      const wrong = compare(found.fn, given, 1, { isLoose });
      if (wrong) hit('wrong-param', p.info, p.line, 'confirmed', wrong, VALUE_MISSING);
    }
    if (!found?.cls) continue;
    const { all, bases, code } = found;
    const methods = all[0].cls.methods;
    const wrong = [...methods.values()].filter((m) => /^(?:get|post|put|patch|delete)$/.test(m.name) && !m.decorators.length && /^self$/.test(m.params[0] ?? '')).map((m) => compare(m, given, 2, { isLoose })).find(Boolean);
    if (wrong) hit('wrong-param', p.info, p.line, 'confirmed', wrong, VALUE_MISSING);
    else if (!isLoose && bases.some((b) => LOOKS_FOR.test(b)) && !given.some((n) => n === 'pk' || n === 'slug') && !/\b(?:pk_url_kwarg|slug_url_kwarg|lookup_field|lookup_url_kwarg|get_object|dispatch|setup)\b|\b(?:get|post)\s*\(\s*self/.test(code)) {
      hit('wrong-param', p.info, p.line, 'confirmed', `${all[0].cls.name} looks for "pk" or "slug" in the address, but ${given.length ? `it only has "${given[0]}"` : 'there is no value in it'}`, {
        ...VALUE_MISSING, fix: 'Call the value "pk", or tell the class its name with pk_url_kwarg.', example: 'path("notes/<int:pk>/", NoteDetail.as_view())\n\nclass NoteDetail(DetailView):\n    model = Note\n    pk_url_kwarg = "note_id"',
      });
    }
  }
}

// login_required(views.show) → the function or the class behind it
function viewOf({ info, view: written }, app) {
  let view = written.trim();
  for (let outer = /^([\w.]+)\(([\s\S]*)\)$/.exec(view); outer; outer = /^([\w.]+)\(([\s\S]*)\)$/.exec(view)) {
    if (/\.as_view$/.test(outer[1])) {
      view = outer[1].replace(/\.as_view$/, '');
      break;
    }
    if (!/login|permission|staff|csrf|cache|never/i.test(outer[1])) return null;
    view = splitArguments(outer[2]).at(-1) ?? '';
  }
  if (!/^[A-Za-z_][\w.]*$/.test(view)) return null;
  const parts = view.split('.');
  const target = parts.length > 1 ? info.imports.get(parts.slice(0, -1).join('.')) : null;
  const cls = app.classNamed(info, view);
  if (cls) {
    const all = [cls];
    for (const x of all) for (const b of all.length < 10 ? x.cls.bases : []) {
      const up = app.classNamed(x.info, b);
      if (up && !all.some((y) => y.cls === up.cls)) all.push(up);
    }
    return { cls, all, bases: all.flatMap((x) => x.cls.bases.map((b) => b.split('.').at(-1))), code: all.map((x) => x.info.lines.slice(x.cls.start, x.cls.end).map((l) => l.code).join('\n')).join('\n') };
  }
  const fn = target ? app.inFile(target.path, [target.name, parts.at(-1)].filter(Boolean)) : app.inFile(info.path, parts);
  if (fn) return fn;
  const there = target && !target.name ? app.files.get(target.path) : null;
  const n = plain(parts.at(-1));
  if (!there || there.stars.length || /\bimport[ \t]+\*|\b__getattr__\b|\bglobals\(\)/.test(there.file.text) || new RegExp(`^[ \\t]*(?:async[ \\t]+)?(?:def|class)[ \\t]+${n}\\b|^[ \\t]*${n}\\b[^\\n=]*=|\\bimport\\b[^\\n]*\\b${n}\\b|^[ \\t]+${n}[ \\t]*,?[ \\t]*$`, 'm').test(there.file.text)) return null;
  return { missing: { file: there.path.split('/').at(-1), name: parts.at(-1) } };
}

// ---- Addresses that nobody plugs in: a blueprint without register_blueprint(), a router without include_router(), a urls.py that no other one includes
const LOADS_BY_ITSELF = /\b(?:importlib|import_module|find_modules|pkgutil|__import__|iter_modules|autodiscover|load_blueprints|NestedMixin)\b/;
function checkLoose({ project, app, files, django, report }) {
  const hit = hitter(report);
  if (project.ask('loads parts by itself', (code) => LOADS_BY_ITSELF.test(code))) return;
  const { homeOf, routers, mounts } = app.routers;
  const isApp = files.some((i) => /=\s*(?:\w+\.)?(?:Flask|Quart|FastAPI)\(/.test(i.file.text));
  const plugs = files.flatMap((info) => info.lines.flatMap((l) => (/\.(?:register_blueprint|include_router)\(/.test(l.code) ? callsIn(l.code, /\.(?:register_blueprint|include_router)$/).map((c) => homeOf(info, c.args[0] ?? '')) : [])));
  if (isApp && plugs.every((k) => routers.has(k))) {
    for (const info of files) {
      const loose = new Map();
      for (const fn of info.functions) for (const a of addressesOf(fn)) {
        const key = homeOf(info, a.router);
        if (routers.has(key) && !mounts.has(key) && key.startsWith(`${info.path}#`)) loose.set(key, [...(loose.get(key) ?? []), { fn, a }]);
      }
      for (const [key, list] of loose) {
        const name = key.split('#')[1];
        const at = info.lines.find((l) => new RegExp(`^\\s*${plain(name)}\\s*(?::[^=]+)?=`).test(l.bare));
        if (!at || !/\b(?:Blueprint|APIRouter)\(/.test(at.code)) continue;
        const isBlueprint = /Blueprint\(/.test(at.code);
        hit('route-never-reached', info, at.line, 'confirmed', `Nothing plugs "${name}" into the app, so ${list.length === 1 ? `the address of ${list[0].fn.name}() does` : `its ${list.length} addresses do`} not exist`, {
          title: 'A group of addresses is never plugged in', why: 'The functions are written, but the app does not know them. Every page behind them shows "Not Found".',
          fix: isBlueprint ? 'Hand the blueprint to the app with register_blueprint().' : 'Hand the router to the app with include_router().',
          example: isBlueprint ? 'from notes import bp\n\napp.register_blueprint(bp)' : 'from notes import router\n\napp.include_router(router)',
        });
      }
    }
  }
  if (!django) return;
  const root = /^[ \t]*ROOT_URLCONF[ \t]*=[ \t]*["']([\w.]+)["']/m.exec(files.find((i) => /^[ \t]*ROOT_URLCONF[ \t]*=/m.test(i.file.text))?.file.text ?? '')?.[1];
  const end = root && `${root.replaceAll('.', '/')}.py`;
  const start = end && [...django.lists.keys()].find((p) => p === end || p.endsWith(`/${end}`));
  const includes = [...django.lists.values()].flatMap((l) => l.includes.map((i) => ({ ...i, info: l.info })));
  for (const i of includes) {
    const folder = i.module?.split('.').slice(0, -1).join('/');
    const last = i.module?.split('.').at(-1);
    if (i.to || !folder || last !== 'urls' || project.incomplete || !files.some((f) => new RegExp(`(?:^|/)${plain(folder)}/(?:views|models|apps|admin)\\.py$`).test(f.path)) || project.files.some((f) => new RegExp(`(?:^|/)${plain(folder)}/urls(?:\\.py|/)`).test(f.path))) continue;
    hit('broken-import', i.info, i.line, 'confirmed', `${folder}/urls.py does not exist`, {
      title: 'The app plugs in a file with addresses that does not exist', why: 'Django looks for this file as soon as it starts. Without it, the whole app does not start.',
      fix: 'Make the file, or take the line out until it is there.', example: '# notes/urls.py\nfrom django.urls import path\nfrom . import views\n\nurlpatterns = [\n    path("", views.home, name="home"),\n]',
    });
  }
  if (!start || includes.some((i) => !i.module && !i.to && !/\.urls$/.test(i.what))) return;
  for (const [path, list] of django.lists) {
    if (path === start || !list.paths.length || !/(?:^|\/)urls\.py$/.test(path) || includes.some((i) => i.to === path) || !/^urlpatterns\b/m.test(list.info.file.text)) continue;
    if (files.some((i) => i.path !== path && [...i.imports.values()].some((t) => t.path === path))) continue;
    hit('route-never-reached', list.info, list.paths[0].line, 'likely', `No other file includes ${path}, so ${list.paths.length === 1 ? 'its address does' : `its ${list.paths.length} addresses do`} not exist`, {
      title: 'A file with addresses is never plugged in', why: 'The addresses are written, but the app does not know them. Every page behind them shows "Page not found".',
      fix: `Include the file in ${start}.`, example: 'from django.urls import include, path\n\nurlpatterns = [\n    path("notes/", include("notes.urls")),\n]',
    });
  }
}
