// AdonisJS writes the check behind the address, and one check may stand behind a whole group:
// router.group(() => { router.delete('/orders/:id', [OrdersController, 'destroy']) }).prefix('/api').use(middleware.auth())
import { calleeName, isFunction, propName, receiverOf, staticString, unwrap } from './ast.js';

const ROUTER = /['"](?:@adonisjs\/core\/services\/router|@ioc:Adonis\/Core\/Route)['"]|\buse\(\s*['"]Route['"]\s*\)/;
const VERB = /^(?:get|post|put|patch|delete|any)$/;
const CHECK = /^\s*(?:auth|acl|role|can|is|permission|admin|bouncer|jwt|silentAuth)\b/i; // .middleware(['auth', 'acl:admin'])
const ACTIONS = [['index', 'GET', ''], ['create', 'GET', '/create'], ['store', 'POST', ''], ['show', 'GET', '/:id'], ['edit', 'GET', '/:id/edit'], ['update', 'PUT', '/:id'], ['destroy', 'DELETE', '/:id']];

export function createAdonis({ src, taint, about, guardNames, project, file }) {
  if (!ROUTER.test(src.text)) return () => [];
  const { findVariable, importOf } = taint;
  const isRouter = (node) => node?.type === 'Identifier' && /^(?:router|Route)$/.test(node.name);
  const textsOf = (node) => (unwrap(node)?.type === 'ArrayExpression' ? unwrap(node).elements : [node]).map(staticString).filter((x) => x !== null);

  // What is called on the result: .prefix('/api').use(middleware.auth())
  function after(call) {
    const out = [];
    for (let n = call; n.parent?.type === 'MemberExpression' && n.parent.object === n && n.parent.parent?.type === 'CallExpression'; n = n.parent.parent) out.push({ name: propName(n.parent), args: n.parent.parent.arguments });
    return out;
  }

  function checksIn(steps, action = null) {
    const out = [];
    for (const { name, args } of steps) {
      if (!/^(?:use|middleware)$/.test(name) || !args.length) continue;
      const byAction = args.length === 2; // .use(['store', 'destroy'], middleware.auth()) behind a resource
      if (byAction && !textsOf(args[0]).some((x) => x === '*' || x === action)) continue;
      const own = byAction ? args[1] : args[0];
      const list = unwrap(own)?.type === 'ObjectExpression' // .middleware({ '*': ['auth'], store: ['auth'] })
        ? unwrap(own).properties.filter((p) => /^\*$/.test(p.key?.value ?? '') || (p.key?.name ?? p.key?.value) === action).map((p) => p.value) : [own];
      out.push(...list.flatMap(textsOf).filter((x) => CHECK.test(x)), ...guardNames(list.filter((x) => !textsOf(x).length)));
    }
    return out;
  }

  // The groups around an address, the outer one first
  function groupsOf(node) {
    const out = [];
    for (let p = node.parent; p; p = p.parent) if (isFunction(p) && p.parent?.type === 'CallExpression' && calleeName(p.parent) === 'group') out.unshift(after(p.parent));
    return out;
  }

  // OrdersController, with const OrdersController = () => import('#controllers/orders_controller')
  function classIn(node) {
    const n = unwrap(node);
    const from = n && importOf(n);
    if (from) return from.module;
    const init = n?.type === 'Identifier' ? unwrap(findVariable(n)?.defs[0]?.node?.init) : null;
    const lazy = isFunction(init) ? unwrap(init.body) : null;
    return lazy?.type === 'ImportExpression' ? staticString(lazy.source) : null;
  }

  // 'OrdersController.destroy' in AdonisJS 4 and 5
  function classNamed(name) {
    const end = `/${name.replace(/^App\/Controllers\/Http\//, '')}`;
    const found = project.files.find((f) => /(^|\/)app\/Controllers\/Http\//.test(f.path) && f.path.replace(/\.\w+$/, '').endsWith(end));
    return found ? `${file.dir ? '../'.repeat(file.dir.split('/').length) : './'}${found.path}` : null;
  }

  function handlerOf(node, action = null) {
    const n = unwrap(node);
    if (isFunction(n)) return { info: about(n) };
    const written = staticString(n);
    const [cls, name] = n?.type === 'ArrayExpression' ? [classIn(n.elements[0]), staticString(n.elements[1]) ?? 'handle']
      : written === null ? [classIn(n), action] : [classNamed(written.split('.')[0]), action ?? written.split('.')[1] ?? 'handle'];
    return cls ? { module: cls, name } : {};
  }

  return function fromCall(node) {
    const name = calleeName(node) ?? '';
    if (!isRouter(receiverOf(node)) || node.arguments.length < 2) return [];
    const isOne = VERB.test(name);
    if (!isOne && !/^(?:route|resource)$/.test(name)) return [];
    const path = staticString(node.arguments[0]);
    if (path === null) return [];
    const groups = groupsOf(node);
    const steps = after(node);
    const prefix = [...groups.map((g) => g.findLast((s) => s.name === 'prefix')), steps.find((s) => s.name === 'prefix')].map((s) => (s ? staticString(s.args[0]) ?? '' : ''));
    const make = (method, end, handler, action) => ({
      method, path: `/${[...prefix, path, end].join('/')}`.replace(/\/{2,}/g, '/').replace(/(?<=.)\/$/, ''), line: node.loc.start.line,
      guards: [...groups.flatMap((g) => checksIn(g)), ...checksIn(steps, action)], handler,
    });
    if (name === 'resource') {
      const names = (key) => { const s = steps.find((x) => x.name === key); return s && textsOf(s.args[0]); };
      const [only, except] = [names('only'), names('except')];
      const isApi = steps.some((s) => s.name === 'apiOnly');
      return ACTIONS.filter(([a]) => !(isApi && /^(?:create|edit)$/.test(a)) && (!only || only.includes(a)) && !except?.includes(a)).map(([a, method, end]) => make(method, end, handlerOf(node.arguments[1], a), a));
    }
    if (isOne) return [make(name === 'any' ? 'ALL' : name.toUpperCase(), '', handlerOf(node.arguments[1]))];
    return node.arguments.length < 3 ? [] : textsOf(node.arguments[1]).map((m) => make(m.toUpperCase(), '', handlerOf(node.arguments[2]))); // router.route('/orders', ['GET', 'POST'], …)
  };
}
