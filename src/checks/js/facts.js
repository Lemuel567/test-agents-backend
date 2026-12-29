// Collects what other checks need to know about a file: imports, exports, web addresses it answers, and what its functions do.
import { signsUp } from '../project/logins.js';
import { createAdonis } from './adonis.js';
import { calleeName, codeOf, functionName, getProp, insideTry, isFunction, keyName, pathOf, propName, receiverOf, staticString, unwrap, walk } from './ast.js';
import { createCallFinder } from './calls.js';
import { createDecorated } from './decorated.js';
import { routesOfFile } from './file-routes.js';
import { createGates, letsAllThrough, LOGIN_CHECK, nameOf, isProgramKey } from './gates.js';
import { createReader } from './one-function.js';
import { createRouters, METHODS } from './routers.js';
import { SCHEMA } from './taint.js';

export const ROLE_NAME = /admin|role|permission|authorize|restrict|policy|can[A-Z]|acl|moderator|\bmods?\b|staff|superuser|owner(?!less)|belongs_?to/i;
// Who is logged in: req.user, req.decoded.user, c.get('userId')
const PERSON = String.raw`\b(?:req|request|ctx|context)\.(?:state\.|locals\.)?(?:user|session|auth|userId|currentUser|decoded|jwt|jwtPayload|account|member|principal|identity|claims|tokenData)\b|\.get\(\s*['"](?:user|userId|session|jwtPayload|auth|currentUser|account)['"]\s*\)`;
const OWNER = new RegExp(String.raw`${PERSON}|owner|createdBy|created_by|author|userId|user_id|user\.id|user\._id|session\.user|currentUser|belongsTo`, 'i');
const SELF = new RegExp(String.raw`${PERSON}|session\.user|currentUser|locals\.user`, 'i');
// list.find((x) => …) and headers.get('cookie') ask no database.
const DB = /\bnew\s+(?:Get|Query|Scan|Put|Update|Delete|Batch|Transact)\w*Command\(|\.(?!find(?:Last)?(?:Index)?\(\s*(?:async\b|function\b|\(|\w+\s*=>|Boolean\b))(?<!\b(?:headers|[sS]earchParams|cookies|cookieStore|formData)(?:\(\))?\.)(?:find|get|update|delete|remove|fetch|load|create|insert)\w*\(|\.(?:destroy|query|execute|save|upsert|aggregate|run|all|exec)\(/;
// Steps in front of the last function that do more than check: app.post('/import', readFile, saveOrders, answer)
const WORKS = /^(?:\w+\.)*(?:handle|upload|save|store|create|import|insert|add|update|delete|remove|process|place|register)[A-Z_]\w*$/;
const BY_FORM = /\b(?:_?id|user_?id|uid|account_?id)\b['"]?\s*:\s*(?:(?:String|Number|parseInt)\(\s*)?(?:req|request)\.(?:body|query)\.\w*id\w*|(?:findBy(?:Pk|Id)|findOneBy|deleteById|updateById)\w*\(\s*(?:(?:String|Number|parseInt)\(\s*)?(?:req|request)\.(?:body|query)\.\w*id\w*/i;
const MOST_CALLS = 40;
const BY_FORM_ALL = new RegExp(BY_FORM.source, 'gi');
const WRITES = /\bnew\s+(?:Put|Update|Delete|BatchWrite|TransactWrite)\w*Command\(|\benv\.\w+\.put\(|\.put\(\s*\{\s*TableName|(?<!\w*(?:req|res|request|response|socket|stream|connection|server|session))\.destroy\(|\.create(?!ReadStream|Server|Hash|Hmac|Element|Gzip|Interface|Transport|Cipher|Decipher|Connection|Client|Context|Sign|Verify|Url)\w*\(|\.(?:save|insert\w*|update\w*|delete\w*|remove|findByIdAnd\w+|findOneAnd\w+|bulkWrite|upsert|replaceOne|unlink\w*|mv|upload(?:_?stream|file)?)\(|\b(?:writeFile|createWriteStream|rename|copyFile)(?:Sync)?\(|\b(?:addDoc|setDoc|updateDoc|deleteDoc|formidable|IncomingForm)\(|\bcollection\([^()]{0,80}\)\s*\.(?:add|doc\([^()]{0,80}\)\s*\.set)\(|\b(?:INSERT\s+INTO|UPDATE\s+\w+\s+SET|DELETE\s+FROM)\b/i;

// What only changes something in memory: hash.update(text), headers.delete('x'), axios.create(…), and seen.delete(key) where seen = new Set()
const IN_MEMORY = String.raw`\bcreateH(?:ash|mac)\([^()]{0,120}\)\s*\.update\(|(?<![\w.])(?:axios|Object|ky|got|winston|React|document|i18n\w*|\w*Factory)\.create\w*\(|(?:\bcookies\(\)|(?<![\w.])(?:this\.)?\w*(?:hash|hmac|cipher|digest|sha\d+|md5|cookies?|cookieStore|headers|params|cache|seen|visited|listeners|timers?|pending))\s*\.\s*(?:delete|remove|update)\(`;
const inMemory = new WeakMap();
function memoryOnly(src) {
  if (!inMemory.has(src)) {
    const names = new Set([...src.text.matchAll(/\b(\w{1,60})\s*(?::[^=;,()\n]{1,80})?=\s*new\s+(?:Weak)?(?:Set|Map|URLSearchParams|Headers|FormData)\b|\b(\w{1,60})\??\s*:\s*(?:Weak)?(?:Set|Map)</g)].map((m) => m[1] ?? m[2]));
    inMemory.set(src, new RegExp(names.size ? String.raw`${IN_MEMORY}|(?<![\w.])(?:this\.)?(?:${[...names].slice(0, 200).join('|')})\s*\.\s*(?:delete|remove|update)\(` : IN_MEMORY, 'gi'));
  }
  return inMemory.get(src);
}

// What a function does that asks who is logged in, or turns people away. It counts for the functions that call it, too.
const ASKS = /getServerSession|getUserSession\(|\bgetSession\(|current_?user|\bauth\(\)|\bgetAuth\(|auth\.getUser|isAuthenticated\(|\brequire\w{0,30}?(?:auth(?!or(?!i[sz]))|user|login|session|identity|admin|member|permission|role|owner|account|access(?!ib|or))\w{0,30}\(|\b(?:verify|check|assert|enforce|ensure|validate)\w{0,20}?(?:auth(?!or(?!i[sz]))|session|identity|permission|login|jwt|admin)\w{0,30}\(|\b(?:bearerAuth|basicAuth)\(|isLoggedIn|\b(?:status|sendStatus|Error|abort)\(\s*401\b|Unauthori[sz]ed|\blocals\.(?:user|session|auth)|\b(?:req|request|ctx|context)\.(?:user|session|auth|userId|decoded)\b/i;

// A first start that stops when it was done before: if (await User.count()) return res.status(400).json({ error: 'Already set up' })
const ONCE = /already[\s_-]{0,3}(?:been[\s_-]{0,3})?(?:boot|set|install|config|initiali|complet|exist|done)|needs?_?(?:bootstrap|set_?up|install)|\bis_?(?:set_?up|installed|configured|initiali[sz]ed|first_?(?:run|user|time))\b|set_?up_?(?:complete|done|required|needed)|(?:count\w{0,30}\s{0,3}(?:\([^()]{0,80}\))?\)?|\.length|\bcount)\s{0,3}(?:[!=]==?|>)\s{0,3}0|has_?(?:users?|admins?|owners?)\b/i;

// NestJS: a note of the app that stands for several others, return applyDecorators(UseGuards(AuthGuard('jwt'), ScopeGuard))
const PUTS_CHECKS_TOGETHER = /\bapplyDecorators\([\s\S]*\b(?:UseGuards|Auth|Authenticated|Authorized)\(/;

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
  const takesId = /params(?:\.|\[|\s*[;)])|\{[^{}]{0,300}?\bid\b[^{}]{0,300}\}\s*=\s*(?:await\s+)?(?:\w+\.)?params/i.test(code);
  return {
    line: fn.loc.start.line,
    at: start,
    async: Boolean(fn.async),
    uncaught,
    auth: LOGIN_CHECK.test(code) || PUTS_CHECKS_TOGETHER.test(code),
    role: /role|isAdmin|is_admin|permission|\.admin\b/i.test(code),
    owner: OWNER.test(code),
    self: SELF.test(code),
    asks: ASKS.test(code),
    isKey: isProgramKey(code),
    once: ONCE.test(code),
    hasSignature: /signature|constructEvent|timingSafeEqual|\bsvix|x-hub/i.test(code),
    takesId,
    byId: takesId && DB.test(code),
    signsUp: !takesId && signsUp(code),
    writes: WRITES.test(code.replace(memoryOnly(src), ' (')),
    reads: DB.test(code),
    // An ID from the form decides which record is changed, and nothing compares it with who is logged in.
    byForm: BY_FORM.test(work) && WRITES.test(work) && !OWNER.test(work.replace(BY_FORM_ALL, ' ')),
    signed: /signature|constructEvent|createHmac|timingSafeEqual|svix|verif\w*\(|secret|x-hub|\.unwrap\(|webhook_?token|is_?authori[sz]ed\(/i.test(code),
  };
}

export function factRules({ src, taint, facts, file, project }) {
  const { importOf, findVariable } = taint;
  const { guardNames, known: knownChecks } = createGates({ src, taint });
  const { isRouter, isMadeHere, isRequest, routerName, pluginRouter, otherWay, prefixIn, fieldText, hooksOf } = createRouters({ src, taint });
  const byFile = routesOfFile(file.path, project);
  const isHapi = project.hasPackage('@hapi/hapi', 'hapi');

  // Functions that look at the request for this one, such as const user = await whoIs(req, res)
  function helpersOf(fn) {
    const found = [];
    walk(fn.body, (n) => {
      if (n.type !== 'CallExpression' || found.length > 20 || !n.arguments.some((a) => /\b(?:req|request|ctx|context|headers|cookies)\b/.test(src.getText(a).slice(0, 80)))) return true;
      const from = importOf(n.callee);
      const def = !from && n.callee.type === 'Identifier' ? findVariable(n.callee)?.defs[0] : null;
      const own = def?.type === 'FunctionName' ? def.node : unwrap(def?.node?.init);
      if (from?.module) found.push({ module: from.module, name: from.name });
      else if (isFunction(own) && own !== fn && LOGIN_CHECK.test(codeOf(src, own))) found.push({ auth: true });
      return true;
    });
    return found;
  }
  const isHono = /\bfrom\s+['"]hono\b/.test(src.text);

  // The app's own functions that a function calls: [{ module, name }], or { at } for one of this file.
  const calls = createCallFinder({ taint, file, project });
  function callsOf(fn) {
    const found = new Map();
    walk(fn.body, (n) => {
      if (n.type !== 'CallExpression' || found.size >= MOST_CALLS) return true;
      const own = calls.ownFunction(n.callee);
      const to = own ? null : calls.targetOf(n.callee);
      if (own && own !== fn) {
        facts.inside.set(own.range[0], known(own));
        found.set(own, { at: own.range[0] });
      } else if (to?.module && calls.isInApp(to.module)) found.set(`${to.module}#${to.name}`, { module: to.module, name: to.name });
      return true;
    });
    return [...found.values()];
  }
  const described = new Map();
  function known(fn) {
    if (!described.has(fn)) {
      const info = { ...describe(src, fn), helpers: helpersOf(fn), passes: letsAllThrough(src, fn), calls: [] };
      described.set(fn, info); // Also stops functions that call each other.
      info.calls = callsOf(fn);
    }
    return described.get(fn);
  }
  const about = (fn) => ({ ...known(fn) });

  const reader = createReader({ src, taint, about, targetOf, helpersOf, project, file });
  const decorated = createDecorated({ src, about, guardNames, otherChecks });
  const inAdonis = createAdonis({ src, taint, about, guardNames, project, file });
  // From servers in which one function answers everything
  const addAddress = ({ asksMethod, handler, ...a }) => facts.routes.push({ ...a, router: '', handler: handler.info ? { ...handler, info: { ...handler.info, asksMethod } } : handler, next: true });

  const importing = (source, node, names = []) => {
    if (typeof source === 'string' && source) facts.imports.push({ source, line: node.loc.start.line, names });
  };

  // `/tutorial/${page}` → /tutorial/:page
  function templatePath(node) {
    return node.quasis.map((q, i) => {
      const e = unwrap(node.expressions[i]);
      if (!e) return q.value.cooked ?? '';
      const init = e.type === 'Identifier' ? findVariable(e)?.defs[0]?.node?.init : null;
      const known = init ? staticString(init) : fieldText(e);
      const isPrefix = i === 0 && !node.quasis[0].value.raw; // `${PREFIX}/users`
      return `${q.value.cooked ?? ''}${known ?? (isPrefix ? '' : `:${pathOf(e)?.at(-1) ?? 'value'}`)}`;
    }).join('').slice(0, 80);
  }

  // Checks from other files whose name gives nothing away. Whether they look at the login is found out later.
  function otherChecks(nodes) {
    return nodes.map(unwrap).flatMap((n) => (n?.type === 'ArrayExpression' ? n.elements.map(unwrap) : [n]))
      .filter((n) => n && !isFunction(n) && !guardNames([n]).length).map(targetOf).filter((t) => t.module);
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
    if (isFunction(n)) return { info: { ...about(n), wrapped } };
    if (n?.type === 'CallExpression' && importOf(n.callee)) return { module: importOf(n.callee).module, name: '*', wrapped }; // userRoutes(db)
    if (n?.type === 'MemberExpression' && calleeName({ callee: n }) === 'bind') n = unwrap(n.object);
    const from = importOf(n);
    if (from) return { module: from.module, name: from.name, wrapped };
    const path = pathOf(n);
    if (!path) return {};
    if (n.type === 'MemberExpression' && (n.object.type === 'Identifier' || n.object.object?.type === 'ThisExpression')) {
      // const orders = new OrderController(); router.get('/', orders.list), or this.orders.list in a class
      const init = unwrap(n.object.type === 'Identifier' ? findVariable(n.object)?.defs[0]?.node?.init : fieldValue(n.object));
      const kind = init?.type === 'NewExpression' || init?.type === 'CallExpression' ? importOf(init.callee) : null;
      if (kind?.module?.startsWith('.')) return { module: kind.module, name: path.at(-1), wrapped };
    }
    if (n.type === 'Identifier') {
      const def = findVariable(n)?.defs[0];
      const fn = def?.type === 'FunctionName' ? def.node : unwrap(def?.node?.init);
      if (isFunction(fn)) return { info: { ...about(fn), wrapped } };
      if (fn?.type === 'CallExpression') {
        const inner = targetOf(fn);
        if (inner.info || (inner.module && calls.isInApp(inner.module))) return inner; // const orders = require('./orders')(io)
      }
    }
    return { local: path.at(-1), wrapped };
  }

  // this.orders, where the class has orders = new OrderController()
  function fieldValue(member) {
    let found = null;
    const name = propName(member);
    walk(src.ast, (n) => {
      if (n.type === 'PropertyDefinition' && keyName(n) === name && n.value) found ??= n.value;
      else if (n.type === 'AssignmentExpression' && pathOf(n.left)?.join('.') === `this.${name}`) found ??= n.right;
      return !found;
    });
    return found;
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

  // What stands in front of the last function and does a part of the work: upload.single('photo'), savePhoto
  // → { steps: functions, uploads: true or the modules that may keep the file }
  function stepsOf(handlers) {
    const steps = [];
    const uploads = [];
    for (const h of handlers.map(unwrap).flatMap((n) => (n?.type === 'ArrayExpression' ? n.elements.map(unwrap) : [n]))) {
      if (!h) continue;
      const takesFile = h.type === 'CallExpression' && /^(?:single|array|fields|any)$/.test(calleeName(h) ?? '');
      const maker = takesFile ? unwrap(receiverOf(h)) : h.type === 'Identifier' ? h : null;
      if (maker && keepsFiles(maker)) uploads.push({ here: true });
      else if (maker && importOf(maker) && (takesFile || /upload|multer|file|image|photo|picture|avatar/i.test(maker.name ?? ''))) uploads.push(importOf(maker));
      if (WORKS.test(nameOf(h))) steps.push(targetOf(h));
    }
    return { steps, uploads };
  }

  // multer({ dest: 'uploads/' }) and multer({ storage }) keep the file that was sent. Without settings it only stays in memory.
  function keepsFiles(node, depth = 0) {
    const n = unwrap(node);
    if (n?.type === 'Identifier') return depth < 4 && keepsFiles(findVariable(n)?.defs[0]?.node?.init, depth + 1);
    if (n?.type !== 'CallExpression') return false;
    if (/^(?:single|array|fields|any)$/.test(calleeName(n) ?? '')) return depth < 4 && keepsFiles(receiverOf(n), depth + 1);
    if (importOf(n.callee)?.module !== 'multer') return false;
    let options = unwrap(n.arguments[0]);
    if (options?.type === 'Identifier') options = unwrap(findVariable(options)?.defs[0]?.node?.init);
    if (options?.type !== 'ObjectExpression') return false;
    let storage = unwrap(getProp(options, 'storage')?.value);
    if (storage?.type === 'Identifier') storage = unwrap(findVariable(storage)?.defs[0]?.node?.init) ?? storage;
    return Boolean(getProp(options, 'dest') || (storage && !/memoryStorage/.test(src.getText(storage))));
  }

  // [protect, validate(schema)], ...steps and const steps = [protect, validate(schema)]: each step by itself
  function eachStep(nodes, depth = 0) {
    return nodes.flatMap((node) => {
      const n = unwrap(node?.type === 'SpreadElement' ? node.argument : node);
      if (n?.type === 'ArrayExpression') return eachStep(n.elements, depth);
      const list = n?.type === 'Identifier' && depth < 4 ? setOnce(n) : null;
      return list?.type === 'ArrayExpression' ? eachStep(list.elements, depth + 1) : n ? [n] : [];
    });
  }

  // The value of a variable that never gets another one
  function setOnce(n) {
    const variable = findVariable(n);
    const def = variable?.defs[0];
    if (def?.type !== 'Variable' || def.node.id.type !== 'Identifier' || variable.references.filter((r) => r.isWrite()).length !== 1) return null;
    return unwrap(def.node.init);
  }

  // const checkBody = validate(schema); router.post('/', checkBody, save)
  function checksInput(step) {
    const made = step.type === 'Identifier' ? setOnce(step) : null;
    return [step, made?.type === 'CallExpression' ? made : null].some((n) => n && SCHEMA.test(src.getText(n).slice(0, 2000)));
  }

  function addRoute(call, method, path, router, given, hasSchema = false) {
    const handlers = eachStep(given);
    facts.routes.push({
      handedIn: isHandedIn(receiverOf(call)),
      method: method === 'del' ? 'DELETE' : method.toUpperCase(),
      path: path ?? '',
      router,
      line: call.loc.start.line,
      guards: guardNames(handlers.slice(0, -1)),
      known: knownChecks(handlers.slice(0, -1)),
      others: otherChecks(handlers.slice(0, -1)),
      validated: hasSchema || handlers.slice(0, -1).some(checksInput),
      handler: handlers.length ? targetOf(handlers.at(-1)) : {},
      ...stepsOf(handlers.slice(0, -1)),
    });
  }

  // Something that a router uses for all addresses, or for those below a path: checks and other routers.
  function addUse(on, line, { path, checks = [], targets = [], isEverywhere = false, ...more }) {
    facts.uses.push({
      ...more, router: routerName(on), path, isExact: isHono && path !== '' && !path.includes('*'), line: isEverywhere ? 0 : line,
      guards: guardNames(checks), known: knownChecks(checks), others: otherChecks(checks), targets,
    });
  }

  function exported(name, node) {
    const fn = unwrap(node);
    const inner = fn?.type === 'CallExpression' ? unwrap(fn.arguments.find((a) => isFunction(unwrap(a)))) : fn;
    if (isFunction(inner)) facts.exports[name] = { ...about(inner), wrapped: inner !== fn && /async|catch|wrap|try|handler/i.test(calleeName(fn) ?? '') };
    else if (fn?.type === 'Identifier') {
      const def = findVariable(fn)?.defs[0];
      const target = def?.type === 'FunctionName' ? def.node : unwrap(def?.node?.init);
      if (isFunction(target)) facts.exports[name] = about(target);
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
      // React Router: export const middleware = [requireLogin]
      const first = d?.type === 'VariableDeclaration' ? unwrap(d.declarations.find((v) => /^(?:unstable_)?middleware$/.test(v.id.name))?.init) : null;
      if (first?.type === 'ArrayExpression') facts.runsFirst = first.elements.filter(Boolean).map((e) => ({ ...targetOf(e), label: src.getText(e).replace(/\s+/g, ' ').slice(0, 60) }));
      for (const s of node.specifiers) {
        const local = s.local.name;
        if (!node.source && local) exported(s.exported.name ?? s.exported.value, s.local);
      }
      if (isFunction(d)) addFileRoute(d.id?.name, d);
      for (const v of d?.type === 'VariableDeclaration' ? d.declarations : []) addFileRoute(v.id.name, v.init);
    },
    'ExportAllDeclaration'(node) {
      importing(node.source.value, node);
    },
    'ExportDefaultDeclaration'(node) {
      if (isFunction(node.declaration)) {
        facts.exports.default = about(node.declaration);
      } else if (node.declaration.type === 'ObjectExpression') exportObject(node.declaration);
      else exported('default', node.declaration);
      addFileRoute('default', node.declaration);
      if (file.lang !== 'vue') reader.fromDefault(node.declaration).forEach(addAddress);
    },
    'ImportExpression'(node) {
      importing(staticString(node.source), node);
    },
    'CallExpression'(node) {
      const name = calleeName(node);
      if (node.callee.name === 'require' || (node.callee.type === 'MemberExpression' && pathOf(node.callee)?.join('.') === 'require.resolve')) importing(staticString(node.arguments[0]), node);
      if (/^(jest|vi)$/.test(receiverOf(node)?.name ?? '') && name === 'mock') return;
      const listed = inAdonis(node);
      listed.forEach(addAddress);
      if (METHODS.test(name ?? '') && !listed.length) {
        const on = receiverOf(node);
        if (!isRouter(on) || (!isMadeHere(on) && isRequest(node))) return;
        // app.route('/x').get(a).post(b)
        let base = unwrap(on);
        while (base?.type === 'CallExpression' && METHODS.test(calleeName(base) ?? '')) base = unwrap(receiverOf(base));
        if (base?.type === 'CallExpression' && calleeName(base) === 'route') {
          addRoute(node, name, staticString(base.arguments[0]), routerName(receiverOf(base)), node.arguments);
          return;
        }
        const first = staticString(node.arguments[0]);
        if (node.arguments.length < 2 || (first === null && unwrap(node.arguments[0]).type !== 'ArrayExpression' && unwrap(node.arguments[0]).type !== 'TemplateLiteral')) return;
        const options = unwrap(node.arguments[1]);
        const handlers = node.arguments.slice(1);
        const hasSchema = options?.type === 'ObjectExpression' && options.properties.some((p) => keyName(p) === 'schema');
        if (options?.type === 'ObjectExpression') handlers.splice(0, 1, ...hooksOf(options));
        const list = unwrap(node.arguments[0]);
        const paths = list.type === 'ArrayExpression' ? list.elements.map(staticString).filter(Boolean) : [];
        for (const path of paths.length ? paths : [first ?? (list.type === 'TemplateLiteral' ? templatePath(list) : src.getText(list).slice(0, 60))]) addRoute(node, name, path, routerName(on), handlers, hasSchema);
      }
      if (name === 'use' && isRouter(receiverOf(node))) {
        const args = [...node.arguments];
        const at = args.length ? staticString(args[0]) : null;
        const several = unwrap(args[0])?.type === 'ArrayExpression' ? unwrap(args[0]).elements.map(staticString) : []; // app.use(['/orders', '/users'], check)
        const paths = several.length && !several.includes(null) ? several : [at ?? ''];
        if (at !== null || paths === several) args.shift();
        for (const { path, target } of args.length === 2 ? listedRouters(args[0], args[1]) : []) addUse(receiverOf(node), node.loc.start.line, { path, targets: [{ ...targetOf(target), text: src.getText(target) }] });
        const targets = args.map((a) => ({ ...targetOf(a), text: src.getText(a).replace(/\s+/g, ' ').replace(/\.(?:routes|middleware)\(\)$/, '').slice(0, 60), label: nameOf(a).slice(0, 60) }));
        for (const path of paths.slice(0, 40)) addUse(receiverOf(node), node.loc.start.line, { path, checks: args, targets });
      }
      const other = otherWay(node, name ?? '');
      if (other?.use) {
        const { targets = [], alias, ...use } = other.use;
        const plugins = targets.map((t) => [pluginRouter(t), t]).map(([router, t]) => (router === null ? { ...targetOf(t), text: src.getText(t).slice(0, 60) } : { text: router }));
        addUse(receiverOf(node), node.loc.start.line, { ...use, targets: alias ? [{ text: alias }] : plugins });
      } else if (other?.route && !isHapi) {
        const { methods, path, handlers, hasSchema } = other.route;
        for (const method of methods.length ? methods.slice(0, 7) : ['all']) if (METHODS.test(method.toLowerCase())) addRoute(node, method.toLowerCase(), path, routerName(receiverOf(node)), handlers, hasSchema);
      }
      addPrefix(node);
      reader.fromCall(node).forEach(addAddress);
    },
    'NewExpression': addPrefix,
    ...(isHapi && { 'ObjectExpression': addHapi }),
    'AssignmentExpression'(node) {
      const path = pathOf(node.left);
      if (!path) return;
      const right = unwrap(node.right);
      if (path[0] === 'module' && path[1] === 'exports') {
        if (path[2]) exported(path[2], right);
        else if (right.type === 'ObjectExpression') exportObject(right);
        else exported('default', right);
        addFileRoute(path[2] ?? 'default', right);
      } else if (path[0] === 'exports' && path[1]) {
        exported(path[1], right);
        addFileRoute(path[1], right);
      } else if (path[0] === 'this' && path.length === 2 && isFunction(right)) facts.exports[path[1]] ??= about(right);
    },
    // class OrderController { remove = catchAsync(async (req, res) => { … }) }
    'PropertyDefinition'(node) {
      const name = keyName(node);
      const value = unwrap(node.value);
      if (name && !facts.exports[name] && (isFunction(value) || (value?.type === 'CallExpression' && value.arguments.some((a) => isFunction(unwrap(a)))))) exported(name, value);
    },
    'MethodDefinition'(node) {
      const name = keyName(node);
      if (name && name !== 'constructor' && isFunction(node.value)) facts.exports[name] ??= about(node.value);
      const address = node.decorators?.length ? decorated(node) : null;
      if (address) facts.routes.push(address);
    },
  };

  function addPrefix(node) {
    const found = prefixIn(node);
    if (found) facts.prefixes.push(found);
  }

  // hapi: { method: 'DELETE', path: '/orders/{id}', options: { auth: 'jwt', handler } }, wherever the list of them is
  function addHapi(node) {
    const [method, path] = ['method', 'path'].map((k) => getProp(node, k)?.value);
    const options = unwrap((getProp(node, 'options') ?? getProp(node, 'config'))?.value);
    const handler = getProp(node, 'handler') ?? getProp(options, 'handler');
    const at = staticString(path);
    const verbs = unwrap(method)?.type === 'ArrayExpression' ? unwrap(method).elements.map(staticString) : [staticString(method)];
    if (!handler || !at?.startsWith('/') || verbs.includes(null)) return;
    const auth = unwrap(getProp(options, 'auth')?.value);
    const text = auth ? src.getText(auth).slice(0, 400) : '';
    const role = /\bscope\s*:\s*\[?\s*['"`]([\w:+!-]+)/.exec(text)?.[1];
    const guards = text === 'false' ? ['public on purpose'] : !auth || /\bmode\s*:\s*['"`](?:try|optional)/.test(text) ? [] : [`auth(${staticString(auth) ?? /\bstrateg(?:y|ies)\s*:\s*\[?\s*['"`]([\w-]+)/.exec(text)?.[1] ?? 'default'})`, ...(role ? [`scope('${role}')`] : [])];
    const pre = unwrap(getProp(options, 'pre')?.value)?.elements?.map((e) => (unwrap(e)?.type === 'ObjectExpression' ? getProp(unwrap(e), 'method')?.value : e)).filter(Boolean) ?? [];
    for (const verb of verbs) {
      if (/^(?:options|head)$/i.test(verb)) continue;
      facts.routes.push({ method: verb === '*' ? 'ALL' : verb.toUpperCase(), path: at, router: '', line: node.loc.start.line, guards: [...guards, ...guardNames(pre)], others: otherChecks(pre), byDefault: !auth, handler: targetOf(handler.value), next: true });
    }
  }

  // A file that is an address by itself, as in Next.js, SvelteKit, Nuxt, Remix and Astro.
  function addFileRoute(name, node) {
    const method = name && node ? byFile?.methodOf(name) : null;
    if (!method || (byFile.needs && !byFile.needs.test(src.getText(node).slice(0, 200)))) return;
    const fn = reader.functionIn(node); // Also in withAuth(async (req) => { … })
    if (!isFunction(fn)) return;
    const around = unwrap(node).type === 'CallExpression' ? guardNames([unwrap(node).callee]) : [];
    // One function for every method may ask for a login in one of them only.
    if (method === 'ALL') for (const a of reader.addressesOf(fn, byFile.path)) addAddress({ ...a, guards: [...around, ...a.guards] });
    else facts.routes.push({ method, path: byFile.path, router: '', line: fn.loc.start.line, guards: around, handler: { info: about(fn) }, next: true });
  }

  function exportObject(object) {
    for (const p of object.properties) if (p.type === 'Property' && keyName(p)) exported(keyName(p), p.value);
  }
}

export { functionName };
