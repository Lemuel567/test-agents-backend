// Routers: the objects that addresses are added to, in Express, Koa, Fastify, Hono, Elysia and others.
import { calleeName, enclosingFunction, getProp, isFunction, keyName, pathOf, propName, receiverOf, staticString, unwrap } from './ast.js';

export const METHODS = /^(get|post|put|patch|delete|del|all)$/;
// These give the router back, so that more can follow: new Hono().use(check).get('/x', …)
const CHAINED = /^(?:use|route|group|guard|mount|register|onBeforeHandle|derive|resolve|state|decorate|model|macro|onError|notFound|basePath|prefix|param|options|head|after)$/;
const TAKES_PLUGIN = /^(?:register|group|guard)$/;
const MADE = /^(await\s+)?(express|fastify|Fastify|restify\.createServer|polka|require\(\s*['"`](?:express|fastify|polka)['"`]\s*\))\(|Router\(|new\s+(Hono|Koa|Router|Elysia|OpenAPIHono)\b|express\.Router|jsonServer/;
const USUAL_NAME = /^(app|router|server|api|fastify|routes?|instance)$/i;
const HOOKS = /^(preHandler|onRequest|preValidation|preParsing|beforeHandle)$/;

export function createRouters({ src, taint }) {
  const { findVariable } = taint;
  const made = new Map(); // this.router → whether the class makes it itself

  const isMade = (node) => MADE.test(src.getText(node).slice(0, 300));

  // app.register(async (api) => { … }): the function gets a router.
  const getsRouter = (def) => {
    const fn = def?.type === 'Parameter' ? def.node : null;
    const call = fn?.parent?.type === 'CallExpression' ? fn.parent : null;
    return Boolean(call && fn.params[0]?.name === def.name.name && TAKES_PLUGIN.test(calleeName(call) ?? '') && isRouter(receiverOf(call)));
  };

  // class UserRoutes { router = Router(); constructor() { this.router.get('/', …) } }
  function isOwnField(name) {
    if (!/^\w+$/.test(name ?? '')) return false;
    if (!made.has(name)) made.set(name, new RegExp(`\\b${name}\\s*(?::\\s*[\\w.]+\\s*)?=\\s*(?:express\\b|Router\\(|new\\s+(?:Router|Hono|Koa)\\b|[fF]astify\\()`).test(src.text));
    return made.get(name);
  }

  function isRouter(node, depth = 0) {
    const n = unwrap(node);
    if (!n || depth > 200) return false;
    if (n.type === 'NewExpression') return isMade(n);
    if (n.type === 'CallExpression') {
      const name = calleeName(n) ?? '';
      if (name === 'route' && n.arguments.length < 2) return true;
      return METHODS.test(name) || CHAINED.test(name) ? isRouter(receiverOf(n), depth + 1) : /^(?:express|fastify|polka)$|Router$/i.test(name) && isMade(n);
    }
    if (n.type === 'MemberExpression') return n.object.type === 'ThisExpression' && isOwnField(propName(n));
    if (n.type !== 'Identifier') return false;
    const def = findVariable(n)?.defs[0];
    const init = unwrap(def?.node?.init);
    if (init) return isMade(init) || (init.type === 'CallExpression' && CHAINED.test(calleeName(init) ?? '') && isRouter(init, depth + 1));
    return USUAL_NAME.test(n.name) || /Router$|Routes$/.test(n.name) || getsRouter(def);
  }

  // The object at the beginning of app.get(…).post(…)
  function baseOf(node) {
    let n = unwrap(node);
    while (n?.type === 'CallExpression' && receiverOf(n) && (METHODS.test(calleeName(n) ?? '') || CHAINED.test(calleeName(n) ?? ''))) n = unwrap(receiverOf(n));
    return n;
  }

  // Two functions may both call their router "api", so the function belongs to the name.
  const nameIn = (fn) => (fn?.params[0]?.type === 'Identifier' ? `${fn.params[0].name}@${fn.range[0]}` : '');

  // app for app.get(…).post(…), and login for const login = new Hono().get(…)
  function routerName(node) {
    const n = baseOf(node);
    const def = n?.type === 'Identifier' ? findVariable(n)?.defs[0] : null;
    if (def?.type === 'Parameter' && def.node.params[0]?.name === n.name) return nameIn(def.node);
    const path = pathOf(n);
    if (path) return path.join('.');
    let p = n?.parent;
    for (let i = 0; p && i < 400 && /^(?:CallExpression|MemberExpression|AwaitExpression|ChainExpression|TS\w+)$/.test(p.type); i++) p = p.parent;
    return p?.type === 'VariableDeclarator' ? p.id.name ?? '' : p?.type === 'PropertyDefinition' ? `this.${keyName(p)}` : '';
  }

  // The variable that gets the result of this call.
  function declaredAs(node) {
    let p = node.parent;
    while (p && /^(?:AwaitExpression|ChainExpression|TS\w+)$/.test(p.type)) p = p.parent;
    return p?.type === 'VariableDeclarator' ? p.id.name ?? null : null;
  }

  // Whether the thing that answers is made in this file, as in const app = express().
  function isMadeHere(node) {
    const n = baseOf(node);
    if (n?.type === 'MemberExpression') return n.object.type === 'ThisExpression' && isOwnField(propName(n));
    if (n?.type === 'NewExpression' || n?.type === 'CallExpression') return isMade(n);
    const def = n?.type === 'Identifier' ? findVariable(n)?.defs[0] : null;
    return Boolean(def?.node?.init) || getsRouter(def);
  }

  // api.post('/login', data) in a web page looks like a server address, but it asks a server for something:
  // its answer is used, or it hands over data where a server would name a function.
  function isRequest(call) {
    let n = call;
    for (;;) {
      const p = n.parent;
      if (p.type === 'ChainExpression' || p.type.startsWith('TS')) n = p;
      else if (p.type === 'MemberExpression' && p.object === n && p.parent.type === 'CallExpression' && p.parent.callee === p) {
        if (!METHODS.test(propName(p) ?? '')) return true;
        n = p.parent;
      } else break;
    }
    if (/^(ReturnStatement|AwaitExpression|VariableDeclarator|AssignmentExpression|CallExpression|ArrayExpression|Property|YieldExpression)$/.test(n.parent.type)) return true;
    const last = unwrap(call.arguments.at(-1));
    if (last?.type === 'ObjectExpression') return !['handler', 'preHandler', 'schema', 'onRequest'].some((k) => last.properties.some((p) => keyName(p) === k));
    return last?.type === 'Identifier' && n.parent.type === 'ArrowFunctionExpression' && findVariable(last)?.defs[0]?.type === 'Parameter';
  }

  // The router that a plugin gets, for a function of this file: app.register(orders)
  function pluginRouter(node) {
    const n = unwrap(node);
    const def = n?.type === 'Identifier' ? findVariable(n)?.defs[0] : null;
    const fn = isFunction(n) ? n : def?.type === 'FunctionName' ? def.node : unwrap(def?.node?.init);
    return isFunction(fn) ? nameIn(fn) : null;
  }

  const hooksOf = (object) => (object?.type === 'ObjectExpression' ? object.properties.filter((p) => HOOKS.test(keyName(p) ?? '')).map((p) => p.value) : []);
  const textsOf = (node) => (unwrap(node)?.type === 'ArrayExpression' ? unwrap(node).elements.map(staticString).filter((x) => x !== null) : [staticString(node)].filter((x) => x !== null));

  // What Fastify, Hono, Koa and Elysia write differently from Express: { route }, { use } or null.
  function otherWay(node, name) {
    if (!/^(?:route|register|addHook|onBeforeHandle|group|guard|basePath)$/.test(name)) return null;
    const [first, second, third] = node.arguments.map(unwrap);
    if (!first || !isRouter(receiverOf(node))) return null;
    const path = staticString(first) ?? '';
    if (name === 'route' && second && !isFunction(second)) return { use: { path, targets: [second] } }; // Hono: app.route('/orders', orders)
    if (name === 'route' && first.type === 'ObjectExpression') { // Fastify: app.route({ method: 'DELETE', url: '/orders/:id', onRequest: check, handler })
      const url = getProp(first, 'url') ?? getProp(first, 'path');
      const handler = getProp(first, 'handler');
      if (!url || !handler) return null;
      return { route: { methods: textsOf(getProp(first, 'method')?.value), path: staticString(url.value) ?? '', handlers: [...hooksOf(first), handler.value], hasSchema: Boolean(getProp(first, 'schema')) } };
    }
    if (name === 'register') { // Fastify: app.register(orders, { prefix: '/orders' })
      const dir = getProp(second, 'dir');
      const folder = dir && /auto/i.test(src.getText(first)) ? /(\w[\w-]*)['"`]?\s*\)?\s*$/.exec(src.getText(dir.value))?.[1] : null;
      return { use: { path: staticString(getProp(second, 'prefix')?.value) ?? '', targets: [first], isPlugin: true, folder } };
    }
    if (name === 'addHook') return second && HOOKS.test(path) ? { use: { path: '', checks: [second], isEverywhere: true } } : null;
    if (name === 'onBeforeHandle') return { use: { path: '', checks: node.arguments.filter((a) => unwrap(a).type !== 'ObjectExpression') } };
    if (name === 'basePath') return baseOf(receiverOf(node)).type === 'Identifier' && declaredAs(node) ? { use: { path, alias: declaredAs(node) } } : null; // const api = app.basePath('/api')
    const inner = [first, second, third].find(isFunction);
    if (/^(?:group|guard)$/.test(name) && inner) return { use: { path, checks: hooksOf([first, second].find((a) => a?.type === 'ObjectExpression')), targets: [inner] } };
    return null;
  }

  // new Router({ prefix: '/orders' }), router.prefix('/orders'), new Hono().basePath('/api')
  function prefixIn(node) {
    const name = calleeName(node) ?? '';
    const value = node.type === 'NewExpression' || /Router$/.test(name) ? staticString(getProp(node.arguments[0], 'prefix')?.value)
      : /^(?:prefix|basePath)$/.test(name) && isRouter(receiverOf(node)) ? staticString(node.arguments[0]) : null;
    if (!value || (node.type === 'NewExpression' && !isMade(node))) return null;
    if (name === 'basePath' && baseOf(node).type === 'Identifier') return null;
    return { router: routerName(name === 'prefix' || name === 'basePath' ? receiverOf(node) : node), path: value };
  }

  // ${this.path}/:id, where the class has path = '/users'
  function fieldText(node) {
    const n = unwrap(node);
    if (n?.type !== 'MemberExpression' || n.object.type !== 'ThisExpression') return null;
    for (let fn = enclosingFunction(n); fn; fn = enclosingFunction(fn)) {
      const cls = fn.parent?.type === 'MethodDefinition' || fn.parent?.type === 'PropertyDefinition' ? fn.parent.parent : null;
      if (cls) return staticString(cls.body.find((m) => m.type === 'PropertyDefinition' && keyName(m) === propName(n))?.value);
    }
    return null;
  }

  return { isRouter, isMadeHere, isRequest, routerName, pluginRouter, otherWay, prefixIn, fieldText, hooksOf };
}
