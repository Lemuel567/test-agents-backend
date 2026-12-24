// Python apps that name the function or class behind an address in a call or above a class:
// Flask-RESTful, Flask-RESTX, MethodView, Tornado, Starlette, Falcon, Sanic, aiohttp and Pyramid.
import { ASKS, describe, isGuard, lineage, named, text } from './python-about.js';
import { ROUTE } from './python-app.js';
import { plain } from './python-code.js';
import { brief, callsIn, splitArguments } from './reading.js';

const NAMES_ADDRESS = /\.add_(?:resource|url_rule|api_route|route|view|get|post|put|patch|delete)\(|\b(?:Route|URLSpec)\(|\bweb\.(?:get|post|put|patch|delete|view|route)\(/;
const CALL = /\.add_(?:resource|url_rule|api_route|route|view|get|post|put|patch|delete)$|(?:^|\.)(?:Route|URLSpec)$|^web\.(?:get|post|put|patch|delete|view|route)$/;
const TORNADO = /^[ \t]*(?:from|import)[ \t]+tornado\b/m;
const STARLETTE = /^[ \t]*(?:from|import)[ \t]+(?:starlette|fastapi)\b/m;
const AIOHTTP = /^[ \t]*(?:from|import)[ \t]+aiohttp\b/m;
const PAIR = /\(\s*r?(["'])([^"'\n]{0,300})\1\s*,\s*([A-Za-z_][\w.]{0,200})\s*[,)]/g; // (r"/orders/(\d+)", OrderHandler)
const VERB = /^(on_)?(get|post|put|patch|delete)(?:_(\w+))?$/; // on_delete in Falcon
const IS_VERB = /^(?:GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS|\*)$/;
const NUMBER = /^(?:int|float|number|uuid|UUID)$/;

export function byCall(app, { placesAt }, add) {
  const names = new Map(); // Pyramid: config.add_route('order', '/orders/{id}')
  const send = (info, target, { paths, router = null, methods = null, guards = [], suffix = '', inFront = '' }) => {
    if (!target) return;
    const places = router ? placesAt(info, router) : [{ prefix: '', guards: [] }];
    for (const place of places) {
      for (const path of paths) {
        const at = { path: `${place.prefix}/${inFront}/${tidy(path)}`, guards: [...place.guards, ...guards, ...target.guards] };
        if (target.cls) ofClass(app, target.cls, { ...at, written: path, suffix, add });
        else {
          enter(target.fn.fn, path);
          const { info: home, fn } = target.fn;
          add(home, fn, { methods: methods ?? ['GET'], path: at.path, guards: [...at.guards, ...decoratorsOf(fn)], handler: describe(fn.code, fn.params.join(',')) });
        }
      }
    }
  };

  for (const info of app.files.values()) {
    const isTornado = TORNADO.test(info.file.text);
    for (const l of info.lines) {
      if (isTornado) for (const m of l.code.matchAll(PAIR)) if (/^[/^(.]/.test(m[2])) send(info, targetOf(app, info, m[3], true), { paths: [m[2]] });
      if (!NAMES_ADDRESS.test(l.code)) continue;
      const around = callsIn(l.code, /(?:^|\.)Mount$/).map((c) => ({ from: c.index, to: c.end, path: text(c.args[0]) ?? '' }));
      for (const c of callsIn(l.code, CALL)) {
        const found = readCall(c, info, names);
        if (!found?.paths.length) continue;
        const inFront = around.filter((a) => a.from < c.index && a.to >= c.end).map((a) => a.path).join('/');
        const dependencies = /\b(?:Depends|Security)\(\s*\w*(?:user|auth|token|admin|login|role|permission)/i.test(named(c.args, 'dependencies') ?? '') ? ['dependencies'] : [];
        send(info, targetOf(app, info, found.target), { ...found, router: c.name.includes('.add_') ? c.name.split('.').at(-2) : null, guards: dependencies, suffix: text(named(c.args, 'suffix')) ?? '', inFront });
      }
    }
    // @ns.route('/<int:id>') above class Order(Resource), and @blp.route(…) above class Order(MethodView)
    for (const cls of info.classes) {
      for (const d of above(info, cls)) {
        const router = /^@([\w.]+)\.(?:route|view)\(/.exec(d)?.[1];
        const paths = router ? callsIn(d, /\.(?:route|view)$/)[0]?.args.map(text).filter((x) => x !== null) ?? [] : [];
        if (paths.length) send(info, { cls: { info, cls }, guards: [] }, { paths, router });
      }
    }
  }
  // Pyramid: @view_config(route_name='order', request_method='DELETE', permission='edit')
  if (names.size) for (const info of app.files.values()) for (const fn of info.functions) for (const d of fn.decorators) {
    const { args } = (/^@(?:\w+\.)*view_config\(/.test(d) && callsIn(d, /view_config$/)[0]) || {};
    const path = args && names.get(text(named(args, 'route_name')) ?? '');
    if (path) send(info, { fn: { info, fn }, guards: named(args, 'permission') ? ['permission'] : [] }, { paths: [path], methods: verbsIn(named(args, 'request_method')) ?? ['ALL'] });
  }
}

const verbsIn = (code) => {
  const found = [...(code ?? '').matchAll(/["'](\w+)["']/g)].map((m) => m[1].toUpperCase()).filter((m) => IS_VERB.test(m));
  return found.length ? found : null;
};

// What a call says: { target, paths, methods }
function readCall(c, info, names) {
  const { args } = c;
  const kind = c.name.split('.').at(-1);
  const methods = verbsIn(named(args, 'methods') ?? named(args, 'method'));
  const [first, second] = args.map(text);
  const some = (path, target, own = methods) => (path === null || path === undefined ? null : { paths: [path], target, methods: own });
  if (kind === 'add_resource') return { target: args[0], paths: args.slice(1).map(text).filter((x) => x !== null), methods: null };
  if (kind === 'add_url_rule') return some(first ?? text(named(args, 'rule')), named(args, 'view_func') ?? args[2]);
  if (kind === 'add_api_route') return some(first, named(args, 'endpoint') ?? args[1]);
  if (kind === 'Route' || kind === 'URLSpec') return kind === 'URLSpec' || STARLETTE.test(info.file.text) ? some(first ?? text(named(args, 'path')), named(args, 'endpoint') ?? args[1]) : null;
  const verb = /^(?:add_)?(get|post|put|patch|delete)$/.exec(kind)?.[1];
  if (verb || kind === 'view' || kind === 'add_view' || kind === 'route') {
    if (!AIOHTTP.test(info.file.text)) return null;
    return kind === 'route' ? some(second ?? null, args[2], first === '*' ? ['ALL'] : [first ?? 'ALL']) : some(first, args[1], verb ? [verb.toUpperCase()] : null);
  }
  if (first === null || first === undefined) return some(second ?? null, args[0]); // Sanic: app.add_route(remove, '/orders/<id>')
  if (IS_VERB.test(first) && second) return some(second, args[2], first === '*' ? ['ALL'] : [first]); // aiohttp: router.add_route('DELETE', '/orders/{id}', remove)
  if (second) names.set(first, second);
  return second ? null : some(first, args[1]);
}

// The function or class that an expression means: remove, login_required(Order.as_view('order')), Order(db), order
function targetOf(app, info, expression, isClass = false) {
  const guards = [];
  let at = (expression ?? '').trim();
  for (let i = 0; i < 5; i++) {
    const call = /^([\w.]+)(?:\([^()]*\))?\(([\s\S]*)\)$/.exec(at);
    if (!call) break;
    const isView = /\.as_view$/.test(call[1]);
    if (isView || app.classNamed(info, call[1])) {
      at = call[1].replace(/\.as_view$/, '');
      break;
    }
    if (isGuard(call[1])) guards.push(call[1]);
    at = splitArguments(call[2]).at(-1) ?? '';
  }
  if (!/^[\w.]+$/.test(at)) return null;
  const made = new RegExp(`^[ \\t]*${plain(at)}[ \\t]*=[ \\t]*([\\w.]{1,200})\\(`, 'm').exec(info.file.text)?.[1]; // order = Order(db)
  const cls = app.classNamed(info, at) ?? (made ? app.classNamed(info, made) : null);
  if (cls || isClass) return cls ? { cls, guards } : null;
  const parts = at.split('.');
  const from = parts.length > 1 ? info.imports.get(parts.slice(0, -1).join('.')) : null;
  const fn = from ? app.inFile(from.path, [from.name, parts.at(-1)].filter(Boolean)) : app.inFile(info.path, parts);
  return fn ? { fn, guards } : null;
}

const decoratorsOf = (fn) => fn.decorators.filter((d) => isGuard(d) && !ROUTE.test(d)).map((d) => brief(d, 50));

function above(info, cls) {
  const out = [];
  for (let k = cls.start - 1; k >= 0 && info.lines[k].indent === cls.indent && /^\s*@/.test(info.lines[k].code); k--) out.unshift(info.lines[k].code.trim());
  return out;
}

// Each method of a class answers one kind of request: get, post, delete.
function ofClass(app, start, { path, written, guards, suffix, add }) {
  const all = lineage(start, app.classNamed);
  const seen = new Set();
  const outer = all.flatMap(({ info, cls }) => [
    ...above(info, cls).filter((d) => isGuard(d) && !ROUTE.test(d) && !/^@[\w.]+\.(?:route|view)\(/.test(d)).map((d) => brief(d, 50)),
    ...(ASKS.test(cls.methods.get('prepare')?.code ?? '') ? ['prepare'] : []), // Tornado runs it before every request.
  ]);
  for (const { info, cls } of all) {
    for (const [name, fn] of cls.methods) {
      const m = VERB.exec(name);
      if (!m || seen.has(m[2]) || (m[3] ?? '') !== (m[1] ? suffix : '')) continue;
      seen.add(m[2]);
      enter(fn, written);
      const lists = all.flatMap((x) => listed(x, m[2])).filter(isGuard);
      add(info, fn, { methods: [m[2].toUpperCase()], path, guards: [...guards, ...outer, ...lists, ...decoratorsOf(fn)], handler: describe(fn.code, fn.params.join(',')) });
    }
  }
}

// decorators = [login_required], method_decorators = {'post': [jwt_required()]}
function listed({ info, cls }, verb) {
  for (const l of info.lines.slice(cls.start + 1, cls.end)) {
    if (/^\s*(?:async\s+)?def\b/.test(l.code)) break;
    const list = /^\s*(?:method_)?decorators\s*=\s*([[({][\s\S]*)$/.exec(l.code)?.[1];
    if (!list) continue;
    const own = list.startsWith('{') ? new RegExp(`["']${verb}["']\\s*:\\s*[[(]([^\\])]*)`).exec(list)?.[1] ?? '' : list.slice(1, -1);
    return splitArguments(own).map((x) => x.trim()).filter(Boolean);
  }
  return [];
}

// /orders/(\d+) and /orders/(?P<id>\d+)$ in Tornado
const tidy = (path) => path.replace(/\((?:\?P<(\w+)>)?[^()]*\)/g, (all, name) => `<${name ?? 'id'}>`).replace(/^\^|\$$|\/\?$/g, '');

// Parts of the address that a function gets as values, unless they can only be numbers.
function enter(fn, path) {
  const names = fn.params.map((p) => /^\s*\*{0,2}(\w+)/.exec(p)?.[1] ?? '').filter((n) => n && !/^(?:self|cls|request|req|resp|response|ws)$/.test(n));
  let unnamed = 0;
  for (const m of path.matchAll(/<(?:(\w+)(?:\([^)]*\))?:)?(\w+)>|\{(\w+)(?::(\w+))?[^{}]*\}|\((\?P<(\w+)>)?([^()]*)\)/g)) {
    const isGroup = m[7] !== undefined;
    const name = m[2] ?? m[3] ?? m[6] ?? (isGroup ? names[unnamed++] : undefined);
    const isNumber = isGroup ? /^(?:\\d|\[0-9\])[+*{}\d,]*$/.test(m[7]) : NUMBER.test(m[1] ?? m[4] ?? '');
    const typed = fn.params.find((p) => new RegExp(`^${plain(name ?? '')}\\s*:\\s*(?:int|float|bool|UUID)\\b`).test(p.trim()));
    if (name && names.includes(name) && !isNumber && !typed) fn.entry.set(name, { from: name });
  }
}
