// Collects what other checks need to know about a file: imports, exports, web addresses it answers, and what its functions do.
import { calleeName, codeOf, functionName, insideTry, isFunction, keyName, pathOf, propName, receiverOf, staticString, unwrap, walk } from './ast.js';
import { SCHEMA } from './taint.js';

const METHODS = /^(get|post|put|patch|delete|del|all)$/;
export const LOGIN_CHECK = /\b(?:req|request|ctx|context|socket|res)\.(?:user|session|auth|userId|currentUser|account|admin|locals\.user|state\.user|jwt|decoded|token)\b|getServerSession|getSession\(|currentUser\(|\bauth\(\)|getAuth\(|getToken\(|\bverify\(|verifyToken|verifyJwt|verifyIdToken|auth\.getUser|isAuthenticated\(|headers\.authorization|headers\[['"]authorization|get\(['"]authorization|requireAuth|requireUser|requireLogin|checkAuth|ensureAuth|validateRequest\(|isLoggedIn|locals\.(?:user|session)|CurrentUser|(?:status|sendStatus|Error|abort)\(\s*401\b|Unauthori[sz]ed/i;
export const GUARD_NAME = /auth(?!or(?!i[sz]))|logg?ed|login|signed-?_?in|sign-?_?in|session|protect|guard|jwt|token|verify|secure|permission|role|admin|passport|ensure|requireuser|acl|restrict|policy|private|clerk/i;
const NOT_GUARD = /rate|limit|validat|upload|valid|verifyemail|loginlimiter|author(?!i[sz])|helmet|frameguard|csrf|cors|(^|\.)(session|cookieSession|expressSession|initialize|MongoStore)\(|^(session|cookieSession)$/i;
export const ROLE_NAME = /admin|role|permission|authorize|restrict|policy|can[A-Z]|acl/i;
const OWNER = /\b(?:req|request|ctx)\.(?:user|session|auth|userId)\b|owner|createdBy|created_by|author|userId|user_id|user\.id|user\._id|session\.user|currentUser|belongsTo/i;
const SELF = /\b(?:req|request|ctx|context)\.(?:user|session|auth|userId|currentUser)\b|session\.user|currentUser|locals\.user/i;
const DB = /\.(?:find|get|update|delete|remove|fetch|load|create|insert)\w*\(|\.(?:destroy|query|execute|save|upsert|aggregate|run|all|exec)\(/;
const BY_FORM = /\b(?:_?id|user_?id|uid|account_?id)\b['"]?\s*:\s*(?:(?:String|Number|parseInt)\(\s*)?(?:req|request)\.(?:body|query)\.\w*id\w*|(?:findBy(?:Pk|Id)|findOneBy|deleteById|updateById)\w*\(\s*(?:(?:String|Number|parseInt)\(\s*)?(?:req|request)\.(?:body|query)\.\w*id\w*/i;
const BY_FORM_ALL = new RegExp(BY_FORM.source, 'gi');
const WRITES = /\.(?:save|create\w*|insert\w*|update\w*|delete\w*|destroy|remove|findByIdAnd\w+|findOneAnd\w+|bulkWrite|upsert|unlink\w*|writeFile\w*)\(|\b(?:INSERT\s+INTO|UPDATE\s+\w+\s+SET|DELETE\s+FROM)\b/i;

export function describe(src, fn) {
  const [start] = fn.range;
  const code = codeOf(src, fn);
  // The same code without what it answers. Showing someone their own name does not mean that ownership was checked.
  let work = code;
  walk(fn.body, (n) => {
    if (n.type !== 'CallExpression' || !/^(render|json|send|flash)$/.test(calleeName(n) ?? '') || !/^(req|res|request|response|reply)\b/.test(src.getText(n).slice(0, 12))) return true;
    work = work.slice(0, n.range[0] - start) + ' '.repeat(n.range[1] - n.range[0]) + work.slice(n.range[1] - start);
    return false;
  });
  let uncaught = false;
  if (fn.async) {
    walk(fn.body, (n) => {
      if (isFunction(n)) return false;
      if (n.type === 'AwaitExpression' && !insideTry(n)) uncaught = true;
      return !uncaught;
    });
  }
  return {
    line: fn.loc.start.line,
    at: start,
    async: Boolean(fn.async),
    uncaught,
    auth: LOGIN_CHECK.test(code),
    role: /role|isAdmin|is_admin|permission/i.test(code),
    owner: OWNER.test(code),
    self: SELF.test(code),
    byId: /params(?:\.|\[|\s*[;)])|\{[^{}]{0,300}?\bid\b[^{}]{0,300}\}\s*=\s*(?:await\s+)?(?:\w+\.)?params/i.test(code) && DB.test(code),
    writes: WRITES.test(code),
    reads: DB.test(code),
    // An ID from the form decides which record is changed, and nothing compares it with who is logged in.
    byForm: BY_FORM.test(work) && WRITES.test(work) && !OWNER.test(work.replace(BY_FORM_ALL, ' ')),
    signed: /signature|constructEvent|createHmac|timingSafeEqual|svix|verif\w*\(|secret|x-hub|\.unwrap\(/i.test(code),
  };
}

export function factRules({ src, taint, facts, file }) {
  const { importOf, findVariable } = taint;
  const importing = (source, node, names = []) => {
    if (typeof source === 'string' && source) facts.imports.push({ source, line: node.loc.start.line, names });
  };

  function isRouter(node) {
    const n = unwrap(node);
    if (!n) return false;
    if (n.type === 'CallExpression' && calleeName(n) === 'route') return true;
    if (n.type === 'CallExpression' && METHODS.test(calleeName(n) ?? '')) return isRouter(receiverOf(n));
    if (n.type !== 'Identifier') return false;
    const init = unwrap(findVariable(n)?.defs[0]?.node?.init);
    if (init) {
      const code = src.getText(init);
      if (/^(await\s+)?(express|fastify|Fastify|restify\.createServer)\(|Router\(|new\s+(Hono|Koa|Router|Elysia|OpenAPIHono)\b|express\.Router|jsonServer/.test(code)) return true;
      return false;
    }
    return /^(app|router|server|api|fastify|routes?)$/i.test(n.name) || /Router$|Routes$/.test(n.name);
  }

  // Whether the thing that answers is made in this file, as in const app = express().
  function isMadeHere(node) {
    let n = unwrap(node);
    while (n?.type === 'CallExpression') n = unwrap(receiverOf(n));
    return n?.type === 'Identifier' && Boolean(findVariable(n)?.defs[0]?.node?.init);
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

  // `/tutorial/${page}` → /tutorial/:page
  function templatePath(node) {
    return node.quasis.map((q, i) => {
      const e = unwrap(node.expressions[i]);
      if (!e) return q.value.cooked ?? '';
      const init = e.type === 'Identifier' ? findVariable(e)?.defs[0]?.node?.init : null;
      const known = init ? staticString(init) : null;
      const isPrefix = i === 0 && !node.quasis[0].value.raw; // `${PREFIX}/users`
      return `${q.value.cooked ?? ''}${known ?? (isPrefix ? '' : `:${pathOf(e)?.at(-1) ?? 'value'}`)}`;
    }).join('').slice(0, 80);
  }

  function guardNames(nodes) {
    const names = [];
    for (const node of nodes) {
      const n = unwrap(node);
      if (!n) continue;
      const def = n.type === 'Identifier' ? findVariable(n)?.defs[0] : null;
      const own = isFunction(n) ? n : def?.type === 'FunctionName' ? def.node : unwrap(def?.node?.init);
      if (n.type === 'ArrayExpression') names.push(...guardNames(n.elements));
      else if (isFunction(own) && LOGIN_CHECK.test(codeOf(src, own)) && !NOT_GUARD.test(n.name ?? '')) names.push(n.name && GUARD_NAME.test(n.name) ? n.name : 'login check');
      else if (!isFunction(n)) names.push(src.getText(n).replace(/\s+/g, ' ').slice(0, 60));
    }
    return names.filter((name) => name === 'login check' || (GUARD_NAME.test(name) && !NOT_GUARD.test(name)));
  }

  // Checks from other files whose name gives nothing away. Whether they look at the login is found out later.
  function otherChecks(nodes) {
    return nodes.map(unwrap).flatMap((n) => (n?.type === 'ArrayExpression' ? n.elements.map(unwrap) : [n]))
      .filter((n) => n && !isFunction(n) && !guardNames([n]).length).map(targetOf).filter((t) => t.module?.startsWith('.'));
  }

  // require('./x') or require('./x').name, written in place.
  function required(n) {
    if (n?.type === 'CallExpression' && n.callee.name === 'require') return { module: staticString(n.arguments[0]), name: 'default' };
    if (n?.type === 'CallExpression') return required(unwrap(n.callee)); // require('./routes')()
    if (n?.type === 'MemberExpression' && !n.computed && unwrap(n.object)?.callee?.name === 'require') return { module: staticString(unwrap(n.object).arguments[0]), name: n.property.name };
    return null;
  }

  function targetOf(node) {
    let n = unwrap(node);
    let wrapped = false;
    const direct = required(n);
    if (direct?.module) return direct;
    while (n?.type === 'CallExpression' && n.arguments.length && !importOf(n.callee)?.module.startsWith('.')) {
      wrapped ||= /async|catch|wrap|try|handler/i.test(calleeName(n) ?? '');
      n = unwrap(n.arguments[0]);
    }
    if (n?.type === 'CallExpression' && n.arguments.length === 1 && /async|catch|wrap|try|handler/i.test(calleeName(n) ?? '')) {
      wrapped = true;
      n = unwrap(n.arguments[0]);
    }
    if (isFunction(n)) return { info: { ...describe(src, n), wrapped } };
    if (n?.type === 'CallExpression' && importOf(n.callee)) return { module: importOf(n.callee).module, name: '*', wrapped }; // userRoutes(db)
    if (n?.type === 'MemberExpression' && calleeName({ callee: n }) === 'bind') n = unwrap(n.object);
    const from = importOf(n);
    if (from) return { module: from.module, name: from.name, wrapped };
    const path = pathOf(n);
    if (!path) return {};
    if (n.type === 'MemberExpression' && n.object.type === 'Identifier') {
      // const orders = new OrderController(); router.get('/', orders.list)
      const init = unwrap(findVariable(n.object)?.defs[0]?.node?.init);
      const kind = init?.type === 'NewExpression' || init?.type === 'CallExpression' ? importOf(init.callee) : null;
      if (kind?.module?.startsWith('.')) return { module: kind.module, name: path.at(-1), wrapped };
    }
    if (n.type === 'Identifier') {
      const def = findVariable(n)?.defs[0];
      const fn = def?.type === 'FunctionName' ? def.node : unwrap(def?.node?.init);
      if (isFunction(fn)) return { info: { ...describe(src, fn), wrapped } };
      if (fn?.type === 'CallExpression') {
        const inner = targetOf(fn);
        if (inner.info) return inner;
      }
    }
    return { local: path.at(-1), wrapped };
  }

  // Whether the router was handed in: module.exports = (app) => { app.get(...) }
  const isHandedIn = (router) => {
    const n = unwrap(router);
    return n?.type === 'Identifier' && findVariable(n)?.defs[0]?.type === 'Parameter';
  };

  // [{ path: '/users', route: users }].forEach((r) => router.use(r.path, r.route))
  function listedRouters(first, second) {
    const [a, b] = [unwrap(first), unwrap(second)];
    if (a?.type !== 'MemberExpression' || b?.type !== 'MemberExpression' || a.object.name !== b.object.name || !a.object.name) return [];
    const found = [];
    walk(src.ast, (n) => {
      if (n.type !== 'ObjectExpression' || n.parent.type !== 'ArrayExpression') return true;
      const get = (key) => n.properties.find((p) => keyName(p) === key)?.value;
      const path = staticString(get(a.property.name));
      const target = get(b.property.name);
      if (path !== null && target) found.push({ path, target });
      return true;
    });
    return found;
  }

  function addRoute(call, method, path, router, handlers, hasSchema = false) {
    facts.routes.push({
      handedIn: isHandedIn(receiverOf(call)),
      method: method === 'del' ? 'DELETE' : method.toUpperCase(),
      path: path ?? '',
      router,
      line: call.loc.start.line,
      guards: guardNames(handlers.slice(0, -1)),
      others: otherChecks(handlers.slice(0, -1)),
      validated: hasSchema || handlers.slice(0, -1).some((h) => SCHEMA.test(src.getText(h).slice(0, 2000))),
      handler: handlers.length ? targetOf(handlers.at(-1)) : {},
    });
  }

  function exported(name, node) {
    const fn = unwrap(node);
    const inner = fn?.type === 'CallExpression' ? unwrap(fn.arguments.find((a) => isFunction(unwrap(a)))) : fn;
    if (isFunction(inner)) facts.exports[name] = { ...describe(src, inner), wrapped: inner !== fn && /async|catch|wrap|try|handler/i.test(calleeName(fn) ?? '') };
    else if (fn?.type === 'Identifier') {
      const def = findVariable(fn)?.defs[0];
      const target = def?.type === 'FunctionName' ? def.node : unwrap(def?.node?.init);
      if (isFunction(target)) facts.exports[name] = describe(src, target);
      else if (target?.type === 'CallExpression' && target.arguments.length) exported(name, target);
      else facts.exports[name] ??= {};
    } else facts.exports[name] ??= {};
  }

  // Every function of a file, for checks that only read its text.
  function keepFunction(fn) {
    if (!/^(javascript|typescript)$/.test(file.lang)) return;
    let named = fn;
    for (let p = fn.parent; p?.type === 'CallExpression' && p.callee !== named; p = p.parent) named = p; // exports.login = catchAsync(async (req, res) => …)
    const cls = fn.parent?.type === 'MethodDefinition' || fn.parent?.type === 'PropertyDefinition' ? fn.parent.parent.parent : null;
    facts.functions.push({ name: functionName(fn) ?? functionName({ parent: named.parent }) ?? '', owner: cls?.id?.name ?? '', from: fn.range[0], to: fn.range[1], line: fn.loc.start.line, params: fn.params.map((p) => src.getText(p).slice(0, 200)) });
  }

  return {
    'FunctionDeclaration': keepFunction,
    'FunctionExpression': keepFunction,
    'ArrowFunctionExpression': keepFunction,
    'ImportDeclaration'(node) {
      importing(node.source.value, node, node.importKind === 'type' ? ['type'] : []);
    },
    'ExportNamedDeclaration'(node) {
      if (node.source) importing(node.source.value, node);
      const d = node.declaration;
      if (isFunction(d) && d.id) exported(d.id.name, d);
      for (const v of d?.type === 'VariableDeclaration' ? d.declarations : []) if (v.id.type === 'Identifier') exported(v.id.name, v.init);
      for (const s of node.specifiers) {
        const local = s.local.name;
        if (!node.source && local) exported(s.exported.name ?? s.exported.value, s.local);
      }
      if (isFunction(d) && /(^|\/)route\.\w+$/.test(file.path) && /^(GET|POST|PUT|PATCH|DELETE)$/.test(d.id?.name ?? '')) addNextRoute(d.id.name, d);
      for (const v of d?.type === 'VariableDeclaration' ? d.declarations : []) {
        if (/(^|\/)route\.\w+$/.test(file.path) && /^(GET|POST|PUT|PATCH|DELETE)$/.test(v.id.name ?? '') && isFunction(unwrap(v.init))) addNextRoute(v.id.name, unwrap(v.init));
      }
    },
    'ExportAllDeclaration'(node) {
      importing(node.source.value, node);
    },
    'ExportDefaultDeclaration'(node) {
      if (isFunction(node.declaration)) {
        facts.exports.default = describe(src, node.declaration);
        if (/(^|\/)pages\/api\//.test(file.path)) addNextRoute('ALL', node.declaration);
      } else if (node.declaration.type === 'ObjectExpression') exportObject(node.declaration);
      else exported('default', node.declaration);
    },
    'ImportExpression'(node) {
      importing(staticString(node.source), node);
    },
    'CallExpression'(node) {
      const name = calleeName(node);
      if (node.callee.name === 'require' || (node.callee.type === 'MemberExpression' && pathOf(node.callee)?.join('.') === 'require.resolve')) importing(staticString(node.arguments[0]), node);
      if (/^(jest|vi)$/.test(receiverOf(node)?.name ?? '') && name === 'mock') return;
      if (METHODS.test(name ?? '')) {
        const on = receiverOf(node);
        if (!isRouter(on) || (!isMadeHere(on) && isRequest(node))) return;
        // app.route('/x').get(a).post(b)
        let base = unwrap(on);
        while (base?.type === 'CallExpression' && METHODS.test(calleeName(base) ?? '')) base = unwrap(receiverOf(base));
        if (base?.type === 'CallExpression' && calleeName(base) === 'route') {
          addRoute(node, name, staticString(base.arguments[0]), pathOf(receiverOf(base))?.join('.') ?? '', node.arguments);
          return;
        }
        const first = staticString(node.arguments[0]);
        if (node.arguments.length < 2 || (first === null && unwrap(node.arguments[0]).type !== 'ArrayExpression' && unwrap(node.arguments[0]).type !== 'TemplateLiteral')) return;
        const options = unwrap(node.arguments[1]);
        const handlers = node.arguments.slice(1);
        const hasSchema = options?.type === 'ObjectExpression' && options.properties.some((p) => keyName(p) === 'schema');
        if (options?.type === 'ObjectExpression') {
          const hooks = options.properties.filter((p) => /^(preHandler|onRequest|preValidation|beforeHandle)$/.test(keyName(p) ?? '')).map((p) => p.value);
          handlers.splice(0, 1, ...hooks);
        }
        const list = unwrap(node.arguments[0]);
        const paths = list.type === 'ArrayExpression' ? list.elements.map(staticString).filter(Boolean) : [];
        for (const path of paths.length ? paths : [first ?? (list.type === 'TemplateLiteral' ? templatePath(list) : src.getText(list).slice(0, 60))]) addRoute(node, name, path, pathOf(on)?.join('.') ?? '', handlers, hasSchema);
      }
      if (name === 'use' && isRouter(receiverOf(node))) {
        const args = [...node.arguments];
        const at = args.length ? staticString(args[0]) : null;
        if (at !== null) args.shift();
        for (const { path, target } of args.length === 2 ? listedRouters(args[0], args[1]) : []) facts.uses.push({ router: pathOf(receiverOf(node))?.join('.') ?? '', path, line: node.loc.start.line, guards: [], targets: [{ ...targetOf(target), text: src.getText(target) }] });
        facts.uses.push({
          router: pathOf(receiverOf(node))?.join('.') ?? '',
          path: at ?? '',
          line: node.loc.start.line,
          guards: guardNames(args),
          others: otherChecks(args),
          targets: args.map((a) => ({ ...targetOf(a), text: src.getText(a).replace(/\s+/g, ' ').slice(0, 60) })),
        });
      }
    },
    'AssignmentExpression'(node) {
      const path = pathOf(node.left);
      if (!path) return;
      const right = unwrap(node.right);
      if (path[0] === 'module' && path[1] === 'exports') {
        if (path[2]) exported(path[2], right);
        else if (right.type === 'ObjectExpression') exportObject(right);
        else exported('default', right);
      } else if (path[0] === 'exports' && path[1]) exported(path[1], right);
      else if (path[0] === 'this' && path.length === 2 && isFunction(right)) facts.exports[path[1]] ??= describe(src, right);
    },
    'MethodDefinition'(node) {
      const name = keyName(node);
      if (name && name !== 'constructor' && isFunction(node.value)) facts.exports[name] ??= describe(src, node.value);
      // NestJS: @Post('path') on a method of a @Controller('base') class.
      const owner = node.parent.parent;
      const isController = (owner.decorators ?? []).find((d) => calleeName(d.expression) === 'Controller');
      if (!isController) return;
      const verb = (node.decorators ?? []).find((d) => /^(Get|Post|Put|Patch|Delete|All)$/.test(calleeName(d.expression) ?? ''));
      if (!verb) return;
      // By the name of the note, not by what is in it: @Controller('auth') is an address, and @ApiBearerAuth() is only for the docs.
      const noteOf = (d) => calleeName(d.expression) ?? pathOf(d.expression)?.at(-1) ?? '';
      const guards = [...(owner.decorators ?? []), ...(node.decorators ?? [])].filter((d) => /^UseGuards$|Auth|Role|Permission|Guard|Protected|Polic(?:y|ies)|Acl/i.test(noteOf(d)) && !/^Api|Public|Skip|Allow/i.test(noteOf(d))).map((d) => src.getText(d).slice(0, 60));
      const open = (node.decorators ?? []).some((d) => /Public|Skip\w*Auth|AllowAnonymous|NoAuth/i.test(noteOf(d)));
      facts.routes.push({
        method: calleeName(verb.expression).toUpperCase(),
        path: `/${[staticString(isController.expression.arguments[0]), staticString(verb.expression.arguments[0])].filter(Boolean).join('/')}`,
        router: '', line: node.loc.start.line, guards: open ? ['public on purpose'] : guards, handler: { info: describe(src, node.value) }, nest: true,
      });
    },
  };

  function addNextRoute(method, fn) {
    const path = `/${file.path.replace(/^(.*\/)?(src\/)?(app|pages)\//, '').replace(/(^|\/)route\.\w+$|\.\w+$|\/index\.\w+$/, '').replace(/\([^)]*\)\/?/g, '')}`;
    facts.routes.push({ method, path, router: '', line: fn.loc.start.line, guards: [], handler: { info: describe(src, fn) }, next: true });
  }

  function exportObject(object) {
    for (const p of object.properties) if (p.type === 'Property' && keyName(p)) exported(keyName(p), p.value);
  }
}

export { functionName };
