// Finds the checks that stand in front of a page: app.get('/orders', requireLogin, showOrders).
import { ABOUT_LOGIN, hasOtherJob } from '../login-names.js';
import { calleeName, codeOf, insideTry, isFunction, keyName, pathOf, propName, staticString, unwrap, walk } from './ast.js';

export const LOGIN_CHECK = /\b(?:req|request|ctx|context|socket|res)\.(?:user|session|auth|userId|currentUser|account|admin|locals\.user|state\.user|jwt|decoded|token)\b|getServerSession|getSession\(|currentUser\(|\bauth\(\)|getAuth\(|getToken\(|\bverify\(|verifyToken|verifyJwt|verifyIdToken|auth\.getUser|isAuthenticated\(|headers\.authorization|headers\[['"]authorization|get\(['"]authorization|requireAuth|requireUser|requireLogin|checkAuth|ensureAuth|validateRequest\(|isLoggedIn|CurrentUser|(?:status|sendStatus|Error|abort)\(\s*401\b|Unauthori[sz]ed|jwtVerify\(|validateSession|\blocals\.(?:user|session|auth)|event\.context\.(?:user|session|auth)|requestContext\??\.(?:authorizer|identity)|getUserSession\(|jwtPayload|\b(?:bearerAuth|basicAuth|expressjwt|keyAuth|passport\.authenticate)\(|\brequire\w{0,30}?(?:auth(?!or(?!i[sz]))|user|login|session|identity|admin|member|permission|role|owner|account|access(?!ib|or))\w{0,30}\(|\b(?:verify|check|assert|enforce|ensure|validate)\w{0,20}?(?:auth(?!or(?!i[sz]))|session|identity|permission|login|jwt|admin|api_?key|bearer|access(?!ib|or|ed_at))\w{0,30}\(/i;
export const GUARD_NAME = /auth(?!or(?!i[sz]))|logg?ed|login|signed-?_?in|sign-?_?in|session|protect|guard|jwt|token|verify|secure|permission|role|admin|passport|ensure|requireuser|acl|restrict|policy|private|clerk|api_?key|secret/i;
// A key that belongs to a program, such as the one that starts the housekeeping every night. A browser never sends it by itself.
const FOR_PROGRAMS = /\bbearerAuth\(\s*\{\s*token\s*:|\b(?:cron|internal|service|machine|infra|scheduler)_?-?(?:key|secret|token)\b/i;
const FOR_PEOPLE = /cookie|session|\bjwt|\bverify|\busers?\b/i;
export const isProgramKey = (code) => FOR_PROGRAMS.test(code) && !FOR_PEOPLE.test(code);
// Settings with which a ready-made check lets everyone through: jwt({ secret, credentialsRequired: false })
const LETS_IN = /\b(?:authRequired|credentialsRequired|required|mandatory|requireAuth)\s*:\s*false\b|\b(?:optional|passthrough|allowAnonymous)\s*:\s*true\b/;
// What answers the visitor instead of going on: res.status(401), ctx.throw(401), reply.code(403)
const ANSWERS = /^(?:status|sendStatus|send|json|jsonp|end|redirect|render|writeHead|throw|code|body|text|html|notFound|forbidden|unauthorized|badRequest|boom|abort|destroy)$/;
// Own functions that may well stop someone by throwing an error.
const MAY_STOP = /^(?:verify|authenticate|authori[sz]e|require|ensure|check|assert|protect|validate|guard|must|enforce|demand|reject|deny|restrict)/i;
const MISSING = /(?:token|authorization|header|cookie|session|user|jwt|bearer|credentials?|auth)$/i;

// The function that runs for each request: (role) => (req, res, next) => { … } gives the inner one.
function innermost(fn) {
  let f = fn;
  for (let depth = 0; depth < 3; depth++) {
    const body = unwrap(f.body);
    const next = isFunction(body) ? body : body?.type === 'BlockStatement' ? unwrap(body.body.findLast((s) => s.type === 'ReturnStatement')?.argument) : null;
    if (!isFunction(next)) return f;
    f = next;
  }
  return f;
}

// if (!token) return next(): someone without a login may go on.
function letsMissingPass(n, next) {
  const test = unwrap(n.test);
  const what = test?.type === 'UnaryExpression' && test.operator === '!' ? unwrap(test.argument) : test?.type === 'BinaryExpression' && /^[!=]==?$/.test(test.operator) && test.operator.startsWith('=') && /^(null|undefined)$/.test(test.right.name ?? String(test.right.value)) ? unwrap(test.left) : null;
  const name = pathOf(what)?.at(-1) ?? (what?.type === 'CallExpression' && /^(?:get|header)$/.test(calleeName(what) ?? '') ? staticString(what.arguments[0]) : null);
  if (!name || !MISSING.test(name)) return false;
  const then = n.consequent.type === 'BlockStatement' ? n.consequent.body : [n.consequent];
  const last = then.at(-1);
  const call = unwrap(last?.type === 'ReturnStatement' ? last.argument : last?.type === 'ExpressionStatement' ? last.expression : null);
  return call?.type === 'CallExpression' && call.callee.name === next && !call.arguments.length;
}

// Whether a check lets everyone go on, because it only connects to the database or only finds out who someone is.
export function letsAllThrough(src, outer) {
  const fn = innermost(outer);
  const params = fn.params.map((p) => p.name).filter(Boolean);
  const next = params.length > 1 ? params.at(-1) : null;
  if (!next) return false;
  let goesOn = false;
  let handsOver = false;
  let stops = false;
  let letsSome = false;
  walk(fn.body, (n) => {
    if (n.type === 'ThrowStatement') stops ||= !insideTry(n);
    else if (n.type === 'ReturnStatement' && !n.argument) {
      const list = n.parent.type === 'BlockStatement' ? n.parent.body : [];
      const before = unwrap(list[list.indexOf(n) - 1]?.expression);
      stops ||= before?.callee?.name !== next;
    } else if (n.type === 'IfStatement') letsSome ||= letsMissingPass(n, next);
    else if (n.type === 'AssignmentExpression') stops ||= /^(?:status|statusCode|body)$/.test(pathOf(n.left)?.[1] ?? '') && params.includes(pathOf(n.left)[0]);
    else if (n.type === 'NewExpression') stops ||= /Response|Exception|Error/.test(calleeName(n) ?? '') && !insideTry(n);
    else if (n.type === 'CallExpression') {
      const name = calleeName(n) ?? '';
      const path = pathOf(n.callee);
      if (path?.length === 1 && name === next) {
        if (n.arguments.some((a) => a.value !== null && a.name !== 'undefined')) stops = true;
        else goesOn = true;
      } else if (n.arguments.some((a) => unwrap(a).name === next)) {
        if (/^(?:then|finally)$/.test(name)) goesOn = true;
        else if (name === 'catch') stops = true;
        else handsOver = true;
      } else if (ANSWERS.test(name) && params.includes(rootOf(n.callee))) stops = true;
      else if (MAY_STOP.test(name) && !insideTry(n) && n.arguments.length) stops = true;
      else if (/^(?:createError|Response|NextResponse|json|redirect)$/.test(name) && !params.includes(rootOf(n.callee))) stops ||= !insideTry(n);
    }
    return true;
  });
  if (handsOver || !goesOn) return false;
  return letsSome || !stops || !ABOUT_LOGIN.test(codeOf(src, fn.body));
}

// The name at the very beginning: res for res.status(401).json
function rootOf(node) {
  let n = unwrap(node);
  for (let i = 0; i < 30 && n; i++) {
    if (n.type === 'MemberExpression') n = unwrap(n.object);
    else if (n.type === 'CallExpression') n = unwrap(n.callee);
    else break;
  }
  return n?.name ?? null;
}

// passport.authenticate('jwt', …): what a check is called, without the functions and settings it is given.
export function nameOf(node, depth = 0) {
  const n = unwrap(node);
  if (!n || depth > 10) return '…';
  if (n.type === 'Identifier') return n.name;
  if (n.type === 'ThisExpression') return 'this';
  if (n.type === 'Literal') return typeof n.value === 'string' ? `'${n.value.slice(0, 40)}'` : String(n.value);
  if (n.type === 'AwaitExpression') return nameOf(n.argument, depth + 1);
  if (n.type === 'MemberExpression') return `${nameOf(n.object, depth + 1)}.${propName(n) ?? '…'}`;
  if (n.type === 'ArrayExpression') return `[${n.elements.slice(0, 6).map((e) => nameOf(e, depth + 1)).join(', ')}]`;
  if (n.type === 'CallExpression' || n.type === 'NewExpression') {
    if (n.callee.name === 'require') return staticString(n.arguments[0]) ?? 'require';
    const args = n.arguments.slice(0, 6).map((a) => nameOf(a, depth + 1)).map((x) => (/(?:schema|dto|rules|validator|body)$/i.test(x) ? '…' : x));
    return `${nameOf(n.callee, depth + 1)}(${args.join(', ')})`;
  }
  return '…';
}

export function createGates({ src, taint }) {
  const { importOf, findVariable } = taint;

  const meaning = (n) => {
    const def = n.type === 'Identifier' ? findVariable(n)?.defs[0] : null;
    return def?.type === 'FunctionName' ? def.node : unwrap(def?.node?.init) ?? null;
  };

  // The function behind a check, when this file has it: requireLogin, asyncHandler(async (req, res, next) => …), requireRole('admin')
  function functionOf(node, depth = 0) {
    const n = unwrap(node);
    if (!n || depth > 3) return null;
    if (isFunction(n)) return n;
    if (n.type === 'Identifier') return functionOf(meaning(n), depth + 1);
    if (n.type !== 'CallExpression') return null;
    const inside = n.arguments.map(unwrap).filter(isFunction);
    if (inside.length === 1) return inside[0].params.length > 1 ? inside[0] : null;
    return functionOf(n.callee, depth + 1);
  }

  // jwt({ secret, credentialsRequired: false }), or clerkMiddleware() without a function that decides
  function isOptional(node, depth = 0) {
    const n = unwrap(node);
    if (n?.type === 'Identifier' && depth < 3) return isOptional(meaning(n), depth + 1);
    if (n?.type !== 'CallExpression') return false;
    if (hasOtherJob(nameOf(n)) || (calleeName(n) === 'clerkMiddleware' && !n.arguments.some((a) => isFunction(unwrap(a))))) return true;
    return n.arguments.some((a) => unwrap(a).type === 'ObjectExpression' && unwrap(a).properties.some((p) => LETS_IN.test(`${keyName(p)}: ${src.getText(p.value ?? p).slice(0, 10)}`)));
  }

  function guardsIn(nodes) {
    const found = [];
    for (const node of nodes) {
      const n = unwrap(node);
      if (!n) continue;
      if (n.type === 'ArrayExpression') {
        found.push(...guardsIn(n.elements));
        continue;
      }
      const own = functionOf(n);
      const name = isFunction(n) ? '' : nameOf(n).slice(0, 60);
      if ((own && letsAllThrough(src, own)) || hasOtherJob(name) || isOptional(n)) continue;
      if (GUARD_NAME.test(name)) found.push({ name, node: n });
      else if (own && LOGIN_CHECK.test(codeOf(src, own))) found.push({ name: isProgramKey(codeOf(src, own)) ? 'key check' : 'login check', node: n });
    }
    return found;
  }

  // Where a check comes from, when another file has it. What it does is looked up later.
  function originOf(node) {
    let n = unwrap(node);
    for (let i = 0; i < 5 && n?.type === 'CallExpression' && n.callee.name !== 'require'; i++) n = unwrap(n.callee);
    const from = importOf(n);
    return from ? { module: from.module, export: from.name === '*' ? 'default' : from.name } : {};
  }

  return {
    guardNames: (nodes) => guardsIn(nodes).map((g) => g.name),
    // The same with the place where each one is written.
    known: (nodes) => guardsIn(nodes).map((g) => ({ name: g.name, ...originOf(g.node) })).filter((g) => g.module),
  };
}
