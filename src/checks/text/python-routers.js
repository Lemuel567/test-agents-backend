// Where the routers and blueprints of a Python app are plugged in, and what stands in front of them.
import { asksLogin, isGuard, named, text } from './python-about.js';
import { callsIn } from './reading.js';

const MAKES = /^\s*(\w+)\s*(?::\s*\w+\s*)?=\s*(?:\w+\.)?(APIRouter|Blueprint|Namespace|Api|NinjaAPI|NinjaExtraAPI|Router)\(/;
const MADE = /(^|\.)(?:APIRouter|Blueprint|Namespace|Api|NinjaAPI|NinjaExtraAPI|Router)$/;
const PLUGS = /\.(?:include_router|register_blueprint|blueprint|add_namespace|add_router|namespace)\(/;
const PLUG = /\.(include_router|register_blueprint|blueprint|add_namespace|add_router|namespace)$/;

/** Gives the places of a router: [{ prefix, guards }]. A router that is plugged in twice has two. */
export function createRouters({ files }, project) {
  const constant = (expression) => {
    const own = text(expression);
    if (own !== null || !expression) return own ?? '';
    const name = expression.split('.').at(-1);
    return (/^\w+$/.test(name) && new RegExp(`\\b${name}\\s*(?::\\s*\\w+\\s*)?=\\s*["'](/[^"']*)["']`).exec(project.codeText)?.[1]) || '';
  };
  // Depends(get_current_user) in FastAPI, auth=… in Django Ninja, method_decorators=[…] in Flask-RESTful
  const checksIn = (args) => {
    const auth = named(args, 'auth');
    const list = named(args, 'decorators') ?? named(args, 'method_decorators');
    return [...(asksLogin(named(args, 'dependencies')) ? ['dependencies'] : []), ...(auth && auth !== 'None' ? ['auth'] : []), ...(list && isGuard(list.replace(/^[[(]\s*/, '')) ? ['decorators'] : [])];
  };
  const prefixIn = (args) => constant(named(args, 'prefix') ?? named(args, 'url_prefix') ?? named(args, 'path'));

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
  const plug = (key, mount) => {
    if (!mounts.has(key)) mounts.set(key, []);
    mounts.get(key).push(mount);
  };
  for (const info of files.values()) {
    for (const l of info.lines) {
      const made = MAKES.exec(l.code);
      if (made) {
        const { args } = callsIn(l.code, MADE)[0];
        const key = `${info.path}#${made[1]}`;
        // Flask-RESTX: Namespace('orders') answers at /orders.
        const own = prefixIn(args) || (made[2] === 'Namespace' && text(args[0])) || '';
        routers.set(key, { prefix: own, guards: checksIn(args), isNamespace: made[2] === 'Namespace' });
        // Flask-RESTful: api = Api(blueprint)
        if (made[2] === 'Api' && /^\w[\w.]*$/.test(args[0] ?? '')) plug(key, { by: homeOf(info, args[0]), prefix: '', guards: [] });
      }
      if (!PLUGS.test(l.code)) continue;
      for (const c of callsIn(l.code, PLUG)) {
        const by = `${info.path}#${c.name.split('.').at(-2)}`;
        if (c.name.endsWith('.namespace')) { // ns = api.namespace('orders', path='/orders')
          const name = /^\s*(\w+)\s*=/.exec(l.code)?.[1];
          if (name) routers.set(`${info.path}#${name}`, { prefix: prefixIn(c.args) || (text(c.args[0]) ?? ''), guards: checksIn(c.args), isNamespace: true });
          if (name) plug(`${info.path}#${name}`, { by, prefix: '', guards: [] });
          continue;
        }
        // Django Ninja: api.add_router('/orders', router)
        const isNinja = c.name.endsWith('.add_router') && text(c.args[0]) !== null;
        plug(homeOf(info, c.args[isNinja ? 1 : 0] ?? ''), { by, name: text(named(c.args, 'name')), prefix: isNinja ? text(c.args[0]) : prefixIn(c.args), guards: checksIn(c.args) });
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
    // api.add_namespace(orders, path='/orders') replaces the path that the namespace has by itself.
    return found.slice(0, 4).flatMap((m) => placesOf(m.by, [...seen, key]).map((up) => ({ prefix: `${up.prefix}/${m.prefix}/${own.isNamespace && m.prefix ? '' : own.prefix}`, guards: [...up.guards, ...m.guards, ...own.guards] })));
  };

  return {
    constant, homeOf, routers, mounts,
    placesAt(info, name) {
      const at = `${info.path}#${name}`;
      return placesOf(routers.has(at) || mounts.has(at) ? at : homeOf(info, name));
    },
  };
}
