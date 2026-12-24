// The addresses of Laravel apps: routes/web.php and routes/api.php, and the middleware in front of them.
import { createGuard } from '../guard.js';
import { hasOtherJob } from '../login-names.js';
import { readCode } from './read.js';
import { joined } from './paths.js';
import { pathOf, valuesOf } from './trees.js';
import { plainOf } from './words.js';

const ACTIONS = [['index', 'GET', ''], ['create', 'GET', '/create'], ['store', 'POST', ''], ['show', 'GET', '/{id}'], ['edit', 'GET', '/{id}/edit'], ['update', 'PUT', '/{id}'], ['destroy', 'DELETE', '/{id}']];
const GUARD = /^(auth|can|role|permission|admin|verified|signed|password\.confirm|ability|abilities|scope|scopes|jwt|token)\b|auth|admin|login|guard|sanctum|passport|lab\.basic/i;
const isGuard = (name) => GUARD.test(name) && !hasOtherJob(name); // throttle:login only counts tries.
const blank = (m) => m.replace(/[^\n]/g, ' ');

const textsIn = (seq) => (seq ?? []).filter((x) => x.op === undefined).flatMap((v) => (v.kind === 'text' ? [plainOf(v.word)] : v.kind === 'group' ? v.args.flatMap(textsIn) : v.kind === 'name' && v.steps.at(-1)?.name === 'class' ? [v.name] : []));

export function laravelRoutes(project, add) {
  const guard = createGuard();
  const read = (file) => guard.run(file.path, () => readCode(file, 'php', file.text.replace(/<\?php|\?>/g, blank))) ?? { classes: [], statements: [], functions: [] };
  const lists = project.files.filter((f) => f.lang === 'php' && !f.isTest && /(^|\/)routes\/[\w/-]+\.php$/.test(f.path) && /\bRoute::/.test(f.text));
  if (!lists.length) return;
  const classes = new Map();
  const forms = new Map(); // class UpdateArticle extends FormRequest { function authorize() { … } }: Laravel asks it first.
  for (const f of project.files) {
    if (f.lang !== 'php' || f.isTest) continue;
    if (/class\s+\w*Controller\b/.test(f.text)) for (const c of read(f).classes) classes.set(c.name, c);
    else if (/function\s+authorize\s*\(/.test(f.text)) for (const c of read(f).classes) forms.set(c.name, c.methods.find((m) => m.name === 'authorize'));
  }
  const provider = project.files.filter((f) => /RouteServiceProvider\.php$|bootstrap\/app\.php$/.test(f.path)).map((f) => f.text).join('\n');

  for (const file of lists) {
    const info = read(file);
    const name = file.path.split('/').at(-1).replace('.php', '');
    const prefix = new RegExp(`prefix\\(\\s*['"]([^'"]+)['"]\\s*\\)(?:(?!;)[\\s\\S]){0,200}?routes/${name}\\.php`).exec(provider)?.[1] ?? (name === 'api' ? 'api' : '');
    const top = { path: prefix, guards: [], controller: null, info, file };
    for (const s of info.statements) if (!s.inside) line(s, top);
  }

  function walk(block, ctx) {
    for (let i = block.from; i < block.to; i++) if (ctx.info.statements[i].inside === block) line(ctx.info.statements[i], ctx);
  }

  function line(s, ctx) {
    const v = valuesOf(s, ctx.info).find((x) => x.op === undefined && x.kind === 'name');
    if (v?.name !== 'Route') {
      for (const w of s.items) if (w.t === 'block') walk(w, ctx);
      return;
    }
    const own = { ...ctx, guards: [...ctx.guards] };
    let route = null;
    const limits = {};
    for (const step of v.steps) {
      const args = step.args ?? [];
      const verb = /^(get|post|put|patch|delete|any|match)$/.exec(step.name)?.[1];
      if (verb && args.length > 1) {
        const [first, second, third] = args;
        const path = textsIn(verb === 'match' ? second : first)[0] ?? '';
        route = { methods: verb === 'match' ? textsIn(first).map((x) => x.toUpperCase()) : [verb === 'any' ? 'ALL' : verb.toUpperCase()], path, handler: verb === 'match' ? third : second };
      } else if (/^(resource|apiResource)$/.test(step.name)) {
        route = { resource: textsIn(args[0])[0] ?? '', handler: args[1], isApi: step.name === 'apiResource' };
        for (const a of args[2]?.find((x) => x.kind === 'group')?.args ?? []) limits[a.label] = textsIn(a);
      } else if (/^(only|except)$/.test(step.name)) limits[step.name] = args.flatMap(textsIn);
      else if (step.name === 'middleware') own.guards.push(...args.flatMap(textsIn).filter(isGuard));
      else if (step.name === 'withoutMiddleware') own.guards = own.guards.filter((g) => !args.flatMap(textsIn).includes(g));
      else if (step.name === 'prefix') own.path = joined(own.path, args.flatMap(textsIn)[0] ?? '');
      else if (step.name === 'controller') own.controller = args.flatMap(textsIn)[0] ?? null;
      else if (step.name === 'group') {
        const settings = args[0]?.find((x) => x.kind === 'group' && x.name === '[');
        for (const a of settings?.args ?? []) {
          if (a.label === 'prefix') own.path = joined(own.path, textsIn(a)[0] ?? '');
          if (a.label === 'middleware') own.guards.push(...textsIn(a).filter(isGuard));
        }
        const block = args.at(-1)?.find((x) => x.kind === 'block')?.block;
        if (block) walk(block, own);
      }
    }
    if (route) send(route, limits, own, s);
  }

  function send(route, limits, ctx, s) {
    const names = textsIn(route.handler);
    let [cls, action] = names.length > 1 ? names : (names[0] ?? '').includes('@') ? names[0].split('@') : ctx.controller && names.length === 1 && !/Controller$/.test(names[0]) ? [ctx.controller, names[0]] : [names[0] ?? '', '__invoke'];
    cls = cls.split('\\').at(-1);
    const found = classes.get(cls);
    const place = { file: ctx.file.path, line: s.line, central: false };
    const one = (method, path, name) => {
      const fn = found?.methods.find((m) => m.name === name) ?? null;
      if (route.resource !== undefined && found && !fn) return;
      const block = !cls && route.handler?.find((x) => x.kind === 'block')?.block;
      const closure = block ? { name: '', owner: '', params: [], notes: [], type: '', info: ctx.info, head: s, list: ctx.info.statements.slice(block.from, block.to), from: 0, to: 0 } : null;
      const before = (fn?.params ?? []).map((p) => forms.get(p.type.split('\\').at(-1))).filter(Boolean);
      const own = found ? inConstructor(found, name) : { guards: [], isOpen: false };
      const isOpen = own.isOpen && !ctx.guards.length && !own.guards.length;
      add(fn ?? closure, { method, path: joined(ctx.path, path), ...place, before, guards: [...ctx.guards, ...own.guards], central: isOpen, isOpen });
    };
    if (route.resource === undefined) {
      for (const method of route.methods) one(method, route.path, action);
      return;
    }
    for (const [name, method, end] of ACTIONS) {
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
        const guards = v.steps.filter((x) => x.name === 'middleware').flatMap((x) => (x.args ?? []).flatMap(textsIn)).filter(isGuard);
        const only = v.steps.find((x) => x.name === 'only')?.args?.flatMap(textsIn);
        const except = v.steps.find((x) => x.name === 'except')?.args?.flatMap(textsIn) ?? [];
        if ((!only || only.includes(action)) && !except.includes(action)) out.push(...guards);
        else if (guards.length && except.includes(action)) isOpen = true;
      }
    }
    return { guards: out, isOpen };
  }
}
