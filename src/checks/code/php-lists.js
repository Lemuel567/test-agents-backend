// PHP apps that write their addresses down in a list: Laravel, Lumen, Slim and CodeIgniter 4. And the checks in front of each.
import { hasOtherJob } from '../login-names.js';
import { AUTH } from './about.js';
import { letsAllThrough } from './address-parts.js';
import { joined } from './paths.js';
import { codeOf } from './text.js';
import { pathOf, valuesOf } from './trees.js';
import { plainOf } from './words.js';

const ACTIONS = [['index', 'GET', ''], ['create', 'GET', '/create'], ['store', 'POST', ''], ['show', 'GET', '/{id}'], ['edit', 'GET', '/{id}/edit'], ['update', 'PUT', '/{id}'], ['destroy', 'DELETE', '/{id}']];
const CI_ACTIONS = [['index', 'GET', ''], ['new', 'GET', '/new'], ['create', 'POST', ''], ['show', 'GET', '/{id}'], ['edit', 'GET', '/{id}/edit'], ['update', 'PUT', '/{id}'], ['delete', 'DELETE', '/{id}']];
const GUARD = /^(auth|can|role|permission|admin|verified|signed|password\.confirm|ability|abilities|scope|scopes|jwt|token|session|group|chain|tokens|hmac)\b|auth|admin|login|logged|guard|sanctum|passport|lab\.basic|jwt/i;
export const TURNS_AWAY = /\b40[13]\b|redirect|\bthrow\b|abort|show_(?:404|error)|\bexit\b|\bdie\b|unauthori[sz]ed|forbidden|denied/i;
const ROUTER = /^\$(?:app|router|group|routes?|r|api|proxy|slim|this)$/;
const CALL = /\$(?:this->)?(?:app|router|group|routes?|r|api|proxy|slim)\s*->\s*(?:get|post|put|patch|delete|any|map|group|add|resource)\s*\(\s*['"[]/;
const ALIAS = /['"]([\w.-]{1,60})['"]\s*=>\s*(\\?[\w\\]{1,200})::class/g;

export function dialectOf(file, project) {
  if (file.lang !== 'php' || file.isTest) return null;
  const { path, text } = file;
  if (/(^|\/)routes\/[\w/-]+\.php$/.test(path) && /\bRoute::/.test(text)) return 'laravel';
  if (!CALL.test(text)) return null;
  if (/(^|\/)Config\/Routes\.php$/.test(path)) return 'codeigniter';
  if (/(^|\/)(?:routes\/[\w/-]+|Http\/routes)\.php$/.test(path) && /"laravel\/lumen-framework"/.test(project.packageText)) return 'lumen';
  return /\bSlim\\/.test(text) || /"slim\/slim"/.test(project.packageText) ? 'slim' : null;
}

// The texts and class names in a value: 'auth', OrderController::class, Admin\Orders::class, new Auth(), $auth
export function textsIn(seq) {
  const out = [];
  let space = '';
  for (const v of seq ?? []) {
    if (v.op !== undefined) {
      if (v.op === '\\') space += '\\';
      continue;
    }
    if (v.kind === 'text') out.push(plainOf(v.word));
    else if (v.kind === 'group') out.push(...v.args.flatMap(textsIn));
    else if (v.kind === 'new') out.push(v.name);
    else if (v.kind === 'name' && v.steps.at(-1)?.name === 'class') out.push(space + v.name);
    else if (v.kind === 'name' && !v.steps.length && !v.args && !v.name.startsWith('$')) {
      space += v.name;
      continue;
    }
    space = '';
  }
  return out;
}
const listOf = (seq) => seq?.find((x) => x.kind === 'group' && x.name === '[') ?? null;

// Every address of a list goes to `emit`: { method, path, cls, fn, closure, guards, isOpen, line }.
export function readList(file, dialect, { php, project, prefix = '', guards = [] }, emit) {
  const info = php.read(file);
  const isLaravel = dialect === 'laravel';
  const isFirst = (v) => (isLaravel ? v.name === 'Route' : ROUTER.test(v.name));
  // Route::pattern('id', '[0-9]+') counts for the whole app.
  const patterns = isLaravel ? project.files.filter((f) => f.lang === 'php' && f.text.includes('::pattern(')).flatMap((f) => [...f.text.matchAll(/\bRoute::pattern\(\s*['"](\w+)['"]\s*,\s*['"]([^'"\n]*)['"]/g)]) : [];
  const top = { path: prefix, guards, limited: new Set(patterns.filter((m) => !letsAllThrough(m[2])).map((m) => m[1])), controller: null, space: isLaravel || dialect !== 'codeigniter' ? '' : 'App\\Controllers' };
  for (const s of info.statements) if (!s.inside) line(s, top);

  function walk(block, ctx) {
    for (let i = block.from; i < block.to; i++) if (info.statements[i].inside === block) line(info.statements[i], ctx);
  }

  function line(s, ctx) {
    const v = valuesOf(s, info).find((x) => x.op === undefined && x.kind === 'name');
    if (!v || !isFirst(v) || !v.steps.some((x) => x.args)) {
      for (const w of s.items) if (w.t === 'block') walk(w, ctx);
      return;
    }
    const own = { ...ctx, guards: [...ctx.guards], limited: new Set(ctx.limited) };
    const checksIn = (names) => own.guards.push(...names.filter((n) => isCheck(n, file, php, project)));
    let route = null;
    const limits = {};
    // In Slim, the check comes after the group: $app->group(…)->add(new Auth())
    if (!isLaravel) for (const x of v.steps) if (/^(?:add|addMiddleware)$/.test(x.name) && x.args?.length === 1) checksIn(x.args.flatMap(oneName));
    for (const step of v.steps) {
      const args = step.args ?? [];
      const verb = /^(get|post|put|patch|delete|any|match|map|add)$/.exec(step.name)?.[1];
      if (verb && args.length > 1) {
        const isList = verb === 'match' || verb === 'map';
        const [first, second, third] = args;
        const path = textsIn(isList ? second : first)[0] ?? '';
        const handler = isList ? third : second;
        route = { methods: isList ? textsIn(first).map((x) => x.toUpperCase()) : [/^(?:any|add)$/.test(verb) ? 'ALL' : verb.toUpperCase()], path, handler };
        // ['uses' => 'OrderController@destroy', 'middleware' => 'auth'], and ['filter' => 'auth'] in CodeIgniter
        const settings = (dialect === 'codeigniter' ? listOf(args.at(-1)) : listOf(handler))?.args ?? [];
        for (const a of settings) {
          if (a.label === 'uses') route.handler = a;
          if (/^(?:middleware|filter)$/.test(a.label ?? '')) checksIn(textsIn(a));
          if (a.label === 'namespace') own.space = textsIn(a)[0] ?? '';
        }
      } else if (/^(resource|apiResource|presenter)$/.test(step.name)) {
        const name = textsIn(args[0])[0] ?? '';
        route = { resource: name, handler: args[1], isApi: step.name === 'apiResource' };
        for (const a of listOf(args.at(-1))?.args ?? []) {
          if (a.label === 'controller') route.handler = a;
          else if (/^(?:middleware|filter)$/.test(a.label ?? '')) checksIn(textsIn(a));
          else if (a.label) limits[a.label] = textsIn(a);
        }
        if (dialect === 'codeigniter') route.name = textsIn(route.handler)[0] ?? name.split('/').at(-1);
      } else if (/^(only|except)$/.test(step.name)) limits[step.name] = args.flatMap(textsIn);
      else if (step.name === 'middleware') checksIn(args.flatMap(textsIn));
      else if (step.name === 'withoutMiddleware') own.guards = own.guards.filter((g) => !args.flatMap(textsIn).includes(g));
      else if (/^where(?:Number|Uuid|Ulid|Alpha|AlphaNumeric|In)?$/.test(step.name)) limitedBy(step).forEach((n) => own.limited.add(n));
      else if (step.name === 'prefix') own.path = joined(own.path, args.flatMap(textsIn)[0] ?? '');
      else if (step.name === 'controller') own.controller = args.flatMap(textsIn)[0] ?? null;
      else if (step.name === 'group') {
        if (!isLaravel && args.length > 1 && !listOf(args[0])) own.path = joined(own.path, textsIn(args[0])[0] ?? '');
        for (const a of args.slice(0, 2).flatMap((x) => listOf(x)?.args ?? [])) {
          if (a.label === 'prefix') own.path = joined(own.path, textsIn(a)[0] ?? '');
          if (a.label === 'namespace') own.space = dialect === 'codeigniter' ? textsIn(a)[0] ?? own.space : [own.space, textsIn(a)[0]].filter(Boolean).join('\\');
          if (/^(?:middleware|filter)$/.test(a.label ?? '')) checksIn(textsIn(a));
        }
        const block = args.at(-1)?.find((x) => x.kind === 'block')?.block;
        if (block) walk(block, own);
      }
    }
    if (route) send(route, limits, own, s);
  }

  function send(route, limits, ctx, s) {
    const names = textsIn(route.handler);
    let [cls, action] = names.length > 1 ? names : [names[0] ?? '', ''];
    const at = /@|::|:/.exec(cls);
    if (names.length < 2 && at) [cls, action] = [cls.slice(0, at.index), cls.slice(at.index + at[0].length)];
    else if (names.length === 1 && ctx.controller && !/Controller$/.test(cls)) [cls, action] = [ctx.controller, cls];
    action = action.replace(/^:+/, '').replace(/[/(].*$/, ''); // CodeIgniter: 'Orders::delete/$1'
    const found = cls ? php.find(ctx.space && !cls.includes('\\') ? `\\${ctx.space}\\${cls}` : cls, file) : null;
    const one = (method, path, name) => {
      const fn = found ? php.methodOf(found, name || (dialect === 'codeigniter' ? 'index' : '__invoke')) : null;
      if (route.resource !== undefined && found && !fn) return;
      const block = !cls && route.handler?.find((x) => x.kind === 'block')?.block;
      const closure = block ? { name: '', owner: '', params: [], notes: [], type: '', info, head: s, list: info.statements.slice(block.from, block.to), from: 0, to: 0 } : null;
      const inside = found && isLaravel ? inConstructor(found, name) : { guards: [], isOpen: false };
      const isOpen = inside.isOpen && !ctx.guards.length && !inside.guards.length;
      const raw = joined(ctx.path, path);
      emit({ method, path: tidy(raw), raw, limited: ctx.limited, cls: found, action: name, fn, closure, guards: [...ctx.guards, ...inside.guards], isOpen, file, line: s.line });
    };
    if (route.resource === undefined) {
      const methods = route.methods.filter((m) => !/^(?:OPTIONS|HEAD|CLI)$/.test(m));
      for (const method of methods.length > 4 ? ['ALL'] : methods) one(method, route.path, action); // Such as the page for addresses that do not exist
      return;
    }
    if (route.name) cls = route.name;
    for (const [name, method, end] of dialect === 'codeigniter' ? CI_ACTIONS : ACTIONS) {
      if ((route.isApi && /^(create|edit)$/.test(name)) || (limits.only && !limits.only.includes(name)) || limits.except?.includes(name)) continue;
      one(method, joined(route.resource, end), name);
    }
  }

  // $this->middleware('auth')->except('index') in the controller
  function inConstructor(cls, action) {
    const out = [];
    let isOpen = false; // Somebody left this page out of the check.
    for (const m of cls.methods) {
      if (!/^(__construct|middleware)$/.test(m.name)) continue;
      for (const s of cls.info.statements.slice(m.from, m.to)) for (const v of valuesOf(s, cls.info)) {
        if (v.op !== undefined || v.kind !== 'name' || !/middleware\(\)/.test(pathOf(v))) continue;
        const names = v.steps.filter((x) => x.name === 'middleware').flatMap((x) => (x.args ?? []).flatMap(textsIn)).filter((n) => isCheck(n, cls.info.file, php, project));
        const only = v.steps.find((x) => x.name === 'only')?.args?.flatMap(textsIn);
        const except = v.steps.find((x) => x.name === 'except')?.args?.flatMap(textsIn) ?? [];
        if ((!only || only.includes(action)) && !except.includes(action)) out.push(...names);
        else if (names.length && except.includes(action)) isOpen = true;
      }
    }
    return { guards: out, isOpen };
  }
}

// /users/{id:[0-9]+}, /hello[/{name}], and orders/(:num) in CodeIgniter
export const tidy = (path) => path.replace(/\{(\w+):[^{}]*(?:\{[^{}]*\}[^{}]*)*\}/g, '{$1}').replace(/\((?::\w+|[^()/]*)\)/g, '{id}').replace(/\[\/|[[\]]/g, (m) => (m === '[/' ? '/' : ''));

// ->where('id', '[0-9]+'), ->where(['id' => '[0-9]+']), ->whereNumber('id'): the parts of the address that cannot hold every text
function limitedBy({ name, args }) {
  if (name !== 'where') return textsIn(args?.[0]);
  const list = listOf(args?.[0]);
  const rules = list ? list.args.map((a) => [a.label, textsIn(a)[0]]) : [[textsIn(args?.[0])[0], textsIn(args?.[1])[0]]];
  return rules.filter(([n, rule]) => n && rule && !letsAllThrough(rule)).map(([n]) => n);
}

// ->add($auth), ->add(new Auth()), ->add(Auth::class)
const oneName = (seq) => (seq.length === 1 && seq[0].kind === 'name' && seq[0].name.startsWith('$') ? [seq[0].steps.at(-1)?.name || seq[0].name.slice(1)] : textsIn(seq));

// Whether a name such as "auth" stands for a check of the login. When the name does not tell, the class behind it does.
export function isCheck(name, file, php, project) {
  const word = name.split(/[:,]/)[0].split('\\').at(-1);
  if (hasOtherJob(name) || hasOtherJob(word)) return false;
  if (GUARD.test(word)) return true;
  php.aliases ??= aliasesOf(project);
  const cls = php.find(php.aliases.get(word) ?? name, file);
  const fn = cls ? ['handle', 'process', '__invoke', 'before'].map((m) => php.methodOf(cls, m)).find(Boolean) : null;
  const code = fn ? codeOf(fn) : '';
  return AUTH.test(code) && TURNS_AWAY.test(code);
}

// 'staff' => \App\Http\Middleware\OnlyStaff::class
function aliasesOf(project) {
  const out = new Map();
  for (const f of project.files) if (/(^|\/)(?:Kernel|app|Filters)\.php$/.test(f.path)) for (const [, name, cls] of f.text.matchAll(ALIAS)) out.set(name, cls);
  return out;
}
