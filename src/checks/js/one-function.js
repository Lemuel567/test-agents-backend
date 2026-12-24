// Servers without a framework: one function gets every request and looks at the address itself.
// http.createServer((req, res) => …), Deno.serve(…), Bun.serve({ fetch }), Cloudflare Workers, and cloud functions.
import { calleeName, codeOf, getProp, isFunction, keyName, pathOf, receiverOf, staticString, unwrap, walk } from './ast.js';
import { LOGIN_CHECK } from './gates.js';

const VERB = /^(?:GET|POST|PUT|PATCH|DELETE)$/;
const STARTS = /^(?:create(?:Secure)?Server|serve|http|onRequest|addEventListener)$/;
const AZURE = { __proto__: null, get: 'GET', post: 'POST', put: 'PUT', patch: 'PATCH', deleteRequest: 'DELETE', http: null };
const METHOD_WORD = /\bmethod\b|httpMethod|routeKey/i;
const QUIET = /^(?:OPTIONS|HEAD)$/; // They change nothing.
const METHOD_NAME = /^(?:method|httpMethod|verb)$/i;
const PATH_NAME = /^(?:url|uri|path|pathname|rawPath|resource|route|endpoint|\w*(?:Path|Url|Pathname))$/;
const PIECES = /^(?:path|parts|segments|pathParts|pathSegments|pieces|tokens)$/i;
const BOTH = /^(GET|POST|PUT|PATCH|DELETE)[ :](\/\S*)$/; // case 'GET /orders':
// What such a function does when somebody has no login, besides what LOGIN_CHECK knows
const TURNS_AWAY = /\b(?:writeHead\(\s*|status(?:Code)?\s*[:=]\s*)40[13]\b|requestContext\.(?:authorizer|identity)|\bsessions?\s*(?:\[|\.get\()|\bcookies?\b.{0,60}\b(?:session|sid|token|user|auth)/i;
const looksAtLogin = (code) => LOGIN_CHECK.test(code) || TURNS_AWAY.test(code);

// "/^\/orders\/(\d+)$/" → "/orders/:id"
function pathOfPattern(source) {
  const path = source.replace(/^\^|\$$/g, '').replace(/\\\//g, '/').replace(/\(\?<(\w+)>[^()]*\)/g, ':$1').replace(/\((?:\?:)?[^()]*\)/g, ':id').replace(/\[[^\][]*\][+*]?|\\[dw][+*]?|\.[+*]/g, ':id').replace(/(?::id){2,}/g, ':id').replace(/\/\?$/, '');
  return /^\/[\w/:.-]*$/.test(path) ? path : null;
}

const lastName = (node) => {
  const n = unwrap(node);
  if (n?.type === 'CallExpression' && /^(?:toUpperCase|toLowerCase|trim|toString)$/.test(calleeName(n) ?? '')) return lastName(receiverOf(n));
  if (n?.type === 'MemberExpression' && n.computed) return PIECES.test(pathOf(n.object)?.at(-1) ?? '') ? 'piece' : null;
  return pathOf(n)?.at(-1) ?? null;
};
const isMethod = (node) => METHOD_NAME.test(lastName(node) ?? '');
const isPath = (node) => PATH_NAME.test(lastName(node) ?? '');
// `${req.method} ${url.pathname}`, or event.routeKey
const isBoth = (node) => {
  const n = unwrap(node);
  return n?.type === 'TemplateLiteral' ? n.expressions.length === 2 && isMethod(n.expressions[0]) && isPath(n.expressions[1]) : /^(?:routeKey|key|route)$/.test(lastName(n) ?? '');
};

// What a comparison says about the address: { method, path }
function compared(a, b) {
  const [left, right] = [unwrap(a), unwrap(b)];
  const [what, value] = staticString(right) !== null ? [left, staticString(right)] : [right, staticString(left)];
  if (value === null) return {};
  const both = BOTH.exec(value);
  if (both && isBoth(what)) return { method: both[1], path: both[2] };
  if (isMethod(what) && (VERB.test(value.toUpperCase()) || QUIET.test(value.toUpperCase()))) return { method: value.toUpperCase() };
  if (isPath(what) && value.startsWith('/')) return { path: value };
  return lastName(what) === 'piece' && /^[\w-]+$/.test(value) ? { path: `/${value}` } : {};
}

export function createReader({ src, taint, about, targetOf, helpersOf, project, file }) {
  const { findVariable, importOf } = taint;
  const valueOf = (node) => {
    const n = unwrap(node);
    return n?.type === 'Identifier' ? unwrap(findVariable(n)?.defs[0]?.node?.init) ?? n : n;
  };

  // The condition of an if: { method, path }, or null when it is not about the address
  function readTest(test, depth = 0) {
    const n = unwrap(test);
    if (!n || depth > 12) return null;
    if (n.type === 'LogicalExpression') {
      const [a, b] = [readTest(n.left, depth + 1), readTest(n.right, depth + 1)];
      if (!a && !b) return null;
      return { method: a?.method ?? b?.method, path: a?.path ?? b?.path };
    }
    let found = {};
    if (n.type === 'BinaryExpression' && /^={2,3}$/.test(n.operator)) found = compared(n.left, n.right);
    else if (n.type === 'Identifier' && valueOf(n) !== n) return readTest(valueOf(n), depth + 1); // const match = path.match(…); if (match)
    else if (n.type === 'CallExpression') {
      const [name, on, first] = [calleeName(n) ?? '', receiverOf(n), unwrap(n.arguments[0])];
      if (/^(?:startsWith|endsWith|includes)$/.test(name) && isPath(on) && staticString(first)?.startsWith('/')) found = { path: { startsWith: `${staticString(first).replace(/\/$/, '')}/*`, endsWith: `/*${staticString(first)}`, includes: `/*${staticString(first)}` }[name] };
      else if (/^(?:match|test|exec)$/.test(name)) {
        const pattern = [valueOf(on), valueOf(first)].find((x) => x?.regex || x?.type === 'NewExpression');
        const text = pattern?.regex ? pathOfPattern(pattern.regex.pattern) : staticString(getProp(pattern?.arguments[0], 'pathname')?.value);
        if (text?.startsWith('/')) found = { path: text };
      }
    }
    return found.method || found.path ? found : null;
  }

  // if (req.method !== 'POST') return …: whatever follows only answers POST.
  function onlyMethod(n) {
    const test = unwrap(n.test);
    if (test.type !== 'BinaryExpression' || !/^!={1,2}$/.test(test.operator)) return null;
    const body = n.consequent.type === 'BlockStatement' ? n.consequent.body.at(-1) : n.consequent;
    const { method } = compared(test.left, test.right);
    return method && VERB.test(method) && /^(?:ReturnStatement|ThrowStatement)$/.test(body?.type) ? method : null;
  }

  // Every address that a function answers: [{ method, path, node, before }]. before: what runs ahead of it.
  function branchesOf(fn) {
    const out = [];
    const listOf = (node) => (node?.type === 'BlockStatement' ? node.body : node ? [node] : []);
    const isEmpty = (node) => listOf(node).every((s) => /^(?:BreakStatement|EmptyStatement)$/.test(s.type));

    function inside(node, ctx, before, depth) {
      const count = out.length;
      block(listOf(node), ctx, before, depth + 1);
      if (out.length === count && !isEmpty(node) && !QUIET.test(ctx.method ?? '')) out.push({ ...ctx, node, before });
    }
    function either(n, ctx, before, depth) {
      const found = readTest(n.test);
      if (found) inside(n.consequent, { method: found.method ?? ctx.method, path: found.path ?? ctx.path }, before, depth);
      else block(listOf(n.consequent), ctx, [...before, n.test], depth + 1);
      if (n.alternate?.type === 'IfStatement') either(n.alternate, ctx, before, depth + 1);
      else if (n.alternate) block(listOf(n.alternate), ctx, before, depth + 1);
    }
    function choose(n, ctx, before, depth) {
      let same = [];
      for (const c of n.cases) {
        const found = c.test ? compared(n.discriminant, c.test) : {};
        if (found.method || found.path) same.push(found);
        if (!c.consequent.length) continue;
        const body = c.consequent.length === 1 && c.consequent[0].type === 'BlockStatement' ? c.consequent[0] : { type: 'BlockStatement', body: c.consequent, range: [c.consequent[0].range[0], c.consequent.at(-1).range[1]], loc: c.consequent[0].loc };
        for (const f of same) inside(body, { method: f.method ?? ctx.method, path: f.path ?? ctx.path }, before, depth);
        if (!same.length) block(c.consequent, ctx, before, depth + 1);
        same = [];
      }
    }
    // Returns what is known about the method once the end of the block is reached.
    function block(list, outer, shared, depth) {
      if (depth > 12 || out.length > 200) return outer;
      let ctx = outer;
      const before = [...shared];
      for (const s of list) {
        const only = s.type === 'IfStatement' ? onlyMethod(s) : null;
        if (only) ctx = { ...ctx, method: only };
        else if (s.type === 'IfStatement' && mentions(s)) either(s, ctx, before, depth);
        else if (s.type === 'SwitchStatement' && (isMethod(s.discriminant) || isPath(s.discriminant) || isBoth(valueOf(s.discriminant)) || lastName(s.discriminant) === 'piece')) choose(s, ctx, before, depth);
        else if (s.type === 'TryStatement') {
          const count = out.length;
          const after = block(s.block.body, ctx, before, depth + 1);
          if (after.method) ctx = after;
          if (out.length === count) before.push(s);
        } else if (s.type === 'BlockStatement') block(s.body, ctx, before, depth + 1);
        else before.push(s);
      }
      return ctx;
    }
    const mentions = (n, depth = 0) => Boolean(readTest(n.test)) || (depth < 8 && (listOf(n.consequent).some((s) => s.type === 'IfStatement' && mentions(s, depth + 1)) || (n.alternate?.type === 'IfStatement' && mentions(n.alternate, depth + 1))));
    const rest = fn.body?.type === 'BlockStatement' ? block(fn.body.body, {}, [], 0) : {};
    return { branches: out, method: rest.method };
  }

  const seen = new Map(); // Statement → what it does about the login
  const checkIn = (node) => {
    if (!seen.has(node)) seen.set(node, { asks: looksAtLogin(codeOf(src, node)), helpers: helpersOf({ body: node }), info: about({ type: 'Part', range: node.range, loc: node.loc, body: node, async: false, params: [] }) });
    return seen.get(node);
  };
  // The only thing that a piece of code does, when that is a call: return removeOrder(req, res), event.respondWith(answer(event.request))
  function onlyCall(node) {
    const list = node.type === 'BlockStatement' ? node.body.filter((s) => s.type !== 'BreakStatement' && !(s.type === 'ReturnStatement' && !s.argument)) : [node];
    if (list.length !== 1) return null;
    let call = unwrap(list[0].type === 'ReturnStatement' ? list[0].argument : list[0].type === 'ExpressionStatement' ? list[0].expression : list[0]);
    if (call?.type === 'AwaitExpression') call = unwrap(call.argument);
    if (call?.type === 'CallExpression' && calleeName(call) === 'respondWith') call = unwrap(call.arguments[0]);
    return call?.type === 'CallExpression' && !/^(?:end|send|json|write\w*|redirect|text|html|then|catch)$/.test(calleeName(call) ?? '') ? call : null;
  }
  const own = (callee) => {
    const def = unwrap(callee)?.type === 'Identifier' ? findVariable(unwrap(callee))?.defs[0] : null;
    const fn = def?.type === 'FunctionName' ? def.node : unwrap(def?.node?.init);
    return isFunction(fn) ? fn : null;
  };

  function handlerAt(fn, node, before) {
    // at: where the whole function starts. Other checks find its addresses by that place.
    const info = { ...about({ type: 'Part', range: node.range, loc: node.loc, body: node, async: fn.async, params: fn.params }), at: fn.range[0] };
    const call = info.writes || info.reads ? null : onlyCall(node);
    const target = call ? targetOf(call.callee) : null;
    const checks = before.map(checkIn);
    const helpers = checks.flatMap((c) => c.helpers);
    // Looking up the record and asking whose it is often come before if (req.method === 'PUT').
    for (const k of ['owner', 'self', 'role', 'byId', 'signed']) info[k] ||= checks.some((c) => c.info[k]);
    return {
      handler: target && (target.info || target.module?.startsWith('.')) ? target : { info: { ...info, auth: info.auth || looksAtLogin(codeOf(src, node)) } },
      guards: checks.some((c) => c.asks) || helpers.some((h) => h.auth) ? ['login check'] : [],
      others: helpers.filter((h) => h.module),
    };
  }

  // const routes = { '/orders': showOrders, 'DELETE /orders': removeOrder }; routes[url.pathname](req, res)
  function listed(fn) {
    let table = null;
    walk(fn.body, (n) => {
      if (n.type === 'MemberExpression' && n.computed && (isPath(n.property) || isBoth(valueOf(n.property)))) table ??= valueOf(n.object);
      return !table;
    });
    return table?.type === 'ObjectExpression' ? tableOf(table) : [];
  }
  // { '/orders/:id': { DELETE: fn }, '/users': fn }
  function tableOf(object) {
    const out = [];
    for (const p of object.properties) {
      const [key, value] = [keyName(p) ?? '', unwrap(p.value)];
      const both = BOTH.exec(key);
      const path = both?.[2] ?? (key.startsWith('/') ? key : null);
      if (path === null || !value) continue;
      const each = value.type === 'ObjectExpression' ? value.properties.filter((q) => VERB.test(keyName(q) ?? '')).map((q) => [keyName(q), q.value]) : [[both?.[1] ?? 'ALL', value]];
      for (const [method, node] of each) out.push({ method, path, line: node.loc.start.line, asksMethod: method !== 'ALL', handler: targetOf(node), guards: [], others: [] });
    }
    return out;
  }

  // [{ method, path, line, asksMethod, handler, guards, others }] for the function that answers. base: its own address, when it has one.
  function addressesOf(fn, base = null, depth = 0) {
    const { branches, method } = branchesOf(fn);
    const asksMethod = METHOD_WORD.test(codeOf(src, fn));
    const out = branches.map((b) => ({ method: b.method ?? 'ALL', path: base ?? b.path ?? '/', line: b.node.loc.start.line, asksMethod, ...handlerAt(fn, b.node, b.before) }));
    if (out.length) return out;
    const table = listed(fn);
    if (table.length) return table;
    const call = onlyCall(fn.body);
    const next = unwrap(call?.arguments.find(isFunction)) ?? own(call?.callee ?? null); // return handleErrors(request, async () => { … })
    if (next && next !== fn && depth < 3) return addressesOf(next, base, depth + 1);
    return [{ method: method ?? 'ALL', path: base ?? '/', line: fn.loc.start.line, asksMethod, ...handlerAt(fn, fn.body, []) }];
  }

  // A function, one with a name, or one inside another: withCors(async (req) => …)
  function functionIn(node) {
    let fn = unwrap(node);
    for (let i = 0; i < 4 && fn && !isFunction(fn); i++) fn = fn.type === 'Identifier' ? own(fn) : fn.type === 'CallExpression' ? unwrap(fn.arguments.find((a) => /Function|^CallExpression$|^Identifier$/.test(unwrap(a).type))) : null;
    return fn ?? null;
  }
  const answering = (node, base = null) => {
    const fn = functionIn(node);
    return fn ? addressesOf(fn, base) : [];
  };
  const inOptions = (object) => (object?.type === 'ObjectExpression' ? [...tableOf(unwrap(getProp(object, 'routes')?.value) ?? { properties: [] }), ...answering((getProp(object, 'fetch') ?? getProp(object, 'handler'))?.value)] : []);

  // The addresses of a server that starts with this call
  function fromCall(node) {
    const name = calleeName(node) ?? '';
    if (name in AZURE && importOf(receiverOf(node))?.module === '@azure/functions') return inAzure(node.arguments.map(unwrap), AZURE[name]);
    if (!STARTS.test(name)) return [];
    const from = importOf(node.callee)?.module ?? '';
    const path = pathOf(node.callee)?.join('.') ?? '';
    const args = node.arguments.map(unwrap);
    if (/^create(?:Secure)?Server$/.test(name)) return /^(?:node:)?http[s2]?$/.test(from) ? answering(args.at(-1)) : [];
    if (path === 'Bun.serve') return inOptions(args[0]);
    if (path === 'Deno.serve' || (name === 'serve' && /deno|@std\/http/.test(from))) {
      const at = /(?:^|\/)supabase\/functions\/([^/]+)\//.exec(file.path)?.[1];
      return functionIn(args.at(-1)) ? answering(args.at(-1), at ? `/functions/v1/${at}` : null) : inOptions(args[0]);
    }
    // Google: functions.http('removeOrder', (req, res) => …), and Firebase: exports.removeOrder = onRequest((req, res) => …)
    if (name === 'http') return /functions-framework/.test(from) ? answering(args[1], `/${staticString(args[0]) ?? ''}`) : [];
    if (name === 'onRequest') return /firebase-functions/.test(src.text) ? answering(args.at(-1), `/${givenTo(node) ?? ''}`) : [];
    // The older way of Cloudflare. In a web page, the same words are about working without the internet.
    if (staticString(args[0]) !== 'fetch' || ![...project.paths].some((p) => /(^|\/)wrangler\.(?:toml|jsonc?)$/.test(p)) || /skipWaiting|clients\.claim/.test(src.text)) return [];
    return answering(args[1]);
  }
  // app.http('removeOrder', { methods: ['DELETE'], authLevel: 'anonymous', route: 'orders/{id}', handler: async (request) => … })
  function inAzure([name, options], verb) {
    const given = (key) => (options?.type === 'ObjectExpression' ? getProp(options, key)?.value : null);
    const methods = verb ? [verb] : (unwrap(given('methods'))?.elements ?? []).map(staticString).filter(Boolean).map((m) => m.toUpperCase());
    const guards = /^(?:function|admin)$/.test(staticString(given('authLevel')) ?? '') ? ['key check'] : [];
    const found = answering(given('handler') ?? options, `/api/${staticString(given('route')) ?? staticString(name) ?? ''}`);
    return (methods.length ? methods : ['ALL']).flatMap((method) => found.map((a) => ({ ...a, method: a.method === 'ALL' ? method : a.method, guards: [...guards, ...a.guards] })));
  }
  const givenTo = (node) => {
    const p = node.parent;
    return p?.type === 'AssignmentExpression' ? pathOf(p.left)?.at(-1) : p?.type === 'VariableDeclarator' ? p.id.name : p?.type === 'Property' ? keyName(p) : null;
  };
  // export default { async fetch(request, env) { … } }: Cloudflare, Bun and Deno
  function fromDefault(node) {
    const fetch = unwrap(getProp(unwrap(node), 'fetch')?.value);
    return isFunction(fetch) && /^_?(?:req|request|r)$/i.test(fetch.params[0]?.name ?? '') ? answering(fetch) : [];
  }

  return { addressesOf, functionIn, fromCall, fromDefault };
}
