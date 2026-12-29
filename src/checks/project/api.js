// The API map: every address the server answers, which file answers it, and which checks stand in front of it.
import { readApp } from '../code/index.js';
import { ROLE_NAME } from '../js/facts.js';
import { GUARD_NAME } from '../js/gates.js';
import { checksBefore } from '../js/layouts.js';
import { withoutComments } from '../text/reading.js';
import { cloudAddresses } from './cloud-functions.js';
import { createDoes } from './does.js';
import { phpPages } from './php-pages.js';
import { checkLogins, COOKIE_LOGIN, HARMLESS, hasLogin, isSignUp, loads, loginOf, OPEN_TO_READ, PUBLIC_PATH, PUBLIC_PERSON, SECRET_IN_PATH, SIGN_UP, spacedPath } from './logins.js';
import { findLostCart } from './lost-carts.js';
import { aboutUnread } from './unread-servers.js';

// /getAllUsers, /gettodo, /fetchMyOrders, /user-orders and /userDetails are about the same things as /users, /todo and /orders.
const about = (names) => new RegExp(`(^|/)(?!readme)(?:(?:get|fetch|list|show|view|read|load|find|display|retrieve)[-_]?)?(?:(?:all|my|single|one|every)[-_]?)?(?:(?:user|customer|student|client|employee|patient)s?[-_]?)?(${names})(?:[-_]?(?:list|details?|data|info|records?|by[-_]?[\\w-]+))?(/|$)`, 'i');
const PRIVATE_PATH = about('admin|users?|customers?|clients?|accounts?|orders?|invoices?|payments?|transactions?|transfers?|wallets?|balances?|messages?|chats?|conversations?|notifications?|profiles?|me|patients?|students?|employees?|staff|salar(y|ies)|payroll|reports?|audit|logs?|settings|documents?|uploads|bookings?|appointments?|subscriptions?|addresses|cards?|loans?|grades?|results|votes?|tickets?|notes?|todos?|tasks?|contacts?|prescriptions?|diagnos[ie]s|medical[\\w-]*|expenses?|incomes?|budgets?|attendances?|submissions?|complaints?|payslips?|refunds?|receipts?|applicants?|enrol?lments?|participants?|attendees?|passengers?|enquir(?:y|ies)|inquir(?:y|ies)|carts?|wish-?lists?|favou?rites?|diar(?:y|ies)|journals?|habits?|workouts?');
const OPEN_BY_DESIGN = about('products?|goods|items?|posts?|articles?|blogs?|news|categories|tags|comments?|reviews?|movies?|books?|recipes?|events?|courses?|pages?|images?|menu|restaurants?|jobs?');
const WEBHOOK_PATH = /web-?hook|(^|[/_-])ipn([/_-]|$)|payment-?(notify|notification|callback)/i;
// GET /orders/delete/:id. A cart or a cookie banner does no harm.
const CHANGE_PATH = /(^|[/_.-])(delete|del|remove|destroy|erase|purge|cancel|approve|reject|decline|ban|unban|block|unblock|promote|demote|transfer|refund|deactivate|disable|enable|archive|publish|unpublish|toggle|make-?_?admin|(?:update|change|set)-?_?(?:status|role))([/_.:<{[?-]|$)/i;
// One password for everybody who works there: the app does not know who is logged in, so no record belongs to anyone.
const ONE_PASSWORD = /(?:process\.env\.|environ(?:\.get)?[([]\s*["']|getenv\(\s*["']|\benv\(\s*["'])(?:ADMIN|LOGIN|SITE|APP|STAFF|OWNER|MASTER|SHARED|DASHBOARD|OFFICE)_?PASS(?:WORD|PHRASE|CODE)?\b/;
const KNOWS_WHO = /\b(?:req|request|ctx|context|session|locals|state|g)\b(?:\?\.|\.|\[\s*["'])(?:session(?:\?\.|\.|\[\s*["']))?(?:user|account|customer|member|uid|email|current)\w*|current_?user|\$_SESSION\s*\[\s*["'](?:user|id|email|account|member|customer|login)|\bjwt\b|passport|getServerSession/i;
const CHANGE_WORDS = /(?:^|\/)(?:start|begin|take|submit|finish|complete|enrol?l|join|leave|borrow|return|issue|renew|reserve|cast|accept|confirm|mark|assign|activate|insert|increase|decrease|increment|decrement)[_-]?(?:in_?)?(?:exam|quiz|test|attempt|book|item|order|request|course|class|group|team|event|vote|attendance|as|all|paid|done|room|seat|task|todo|user|student|loan|product|quantity|qty|stock)s?(?:[/_.:<{[?-]|$)/i;
const SMALL_CHANGE = /cart|basket|wish|compare|cookie|filter|session|notification|theme|subscri|preview/i;
// The first start of an app that everybody installs for themselves. Somebody has to make the first account.
const FIRST_START = /(^|[/_-])(?:bootstrap|set-?up|install(?:ation|er)?|first-?(?:run|start|user)|initiali[sz]e|initial-?(?:setup|user)|onboarding|init)([/_.-]|$)/i;
const ADMIN_FOLDER = /(^|\/)admin[\w-]*\//i;
const ADMIN_PATH = /(^|\/)(admin[\w-]*|back-?office|superuser)(\/|\.php$|$)/i;
// In .NET, [Authorize] alone only asks for a login. So does @PreAuthorize("isAuthenticated()") in Spring.
const LOGIN_ONLY = /^Authorize(?:\((?:AuthenticationSchemes\s*=.*)?\))?$|^RequireAuthorization\(\)$|^PreAuthorize\(['"]?is(?:Fully)?Authenticated\(\)['"]?\)$|\bpermission_classes\W+(?:permissions\.)?IsAuthenticated(?:OrReadOnly)?\W*$/;
// passport.authenticate('jwt') names a way to log in.
const WAY_TO_LOG_IN = /authenticate\(|\(\s*\[?\s*['"`](?:jwt|local|bearer|basic|session|oauth2?|openid\w*|oidc|google|facebook|github|cookie|token|access|refresh|api-?key|header)\b/i;
// auth('manageUsers') names a permission, so it is more than a login check.
// A key for other programs, such as InfraTokenGuard, belongs to nobody in particular.
const asksRole = (g) => !LOGIN_ONLY.test(g) && (ROLE_NAME.test(g) || /infra|machine|internal|service_?token|cron|^key check$/i.test(g) || (!WAY_TO_LOG_IN.test(g) && /\(\s*\[?\s*['"`]\w/.test(g)));
const GUARD_WORDS = (g) => GUARD_NAME.test(g) || /^(?:login|key) check$/.test(g);
// Browsers add cookies by themselves, but never one of these.
const BY_KEY = /^key check$|api_?key|cron|bearer/i;

// With process.on('unhandledRejection', …) the server keeps running, but the visitor still hears nothing.
const HANGS = {
  severity: 'medium',
  title: 'A failed request never gets an answer',
  why: 'In Express 4, errors in async handlers are not caught. The app writes them down and keeps running, but the visitor waits until the browser gives up.',
};

function joinPath(...parts) {
  const path = `/${parts.join('/')}`.replace(/\/{2,}/g, '/');
  return path.length > 1 ? path.replace(/\/$/, '') : path;
}

// app.use('/orders/*', check) also stands in front of /orders/:id. In Hono, app.use('/orders', check) only stands in front of /orders.
function covers({ at, isExact }, path) {
  const [a, b] = [at, path].map((x) => x.split('/').filter(Boolean));
  for (let i = 0; i < a.length; i++) {
    if (/[*]/.test(a[i])) return true;
    if (b[i] === undefined || (a[i] !== b[i] && !a[i].startsWith(':'))) return false;
  }
  return !isExact || a.length === b.length;
}

export default {
  id: 'api',
  surface: 'Server addresses (API)',
  fields: ['security', 'reliability'],
  notApplicable: 'No server addresses were found in the code.',
  isBuiltOnOthers: true, // Whether it applies depends on what the checks before it found.
  applies: (project) => (project.pythonRoutes?.length ?? 0) > 0 || [...(project.facts?.values() ?? [])].some((f) => f.routes.length) || cloudAddresses(project).length > 0 || readApp(project).routes.length > 0 || phpPages(project).length > 0 || aboutUnread(project, false) !== null,

  async run({ project, report, note, cannot }) {
    const routes = [...javascriptRoutes(project), ...pythonRoutes(project), ...dedupe(readApp(project).routes), ...phpPages(project)];
    project.routes = routes;
    const unread = aboutUnread(project, routes.length > 0);
    if (unread && routes.length) note(unread, { incomplete: true });
    else if (unread) cannot(unread);
    const withLogin = routes.some((r) => r.guards.length || r.handler.auth) || [...(project.facts?.values() ?? [])].some((f) => f.uses.some((u) => u.guards.length)) || hasLogin(project) || Boolean(loginOf(routes)) || routes.some((r) => r.logsIn);
    const isPublic = (r) => PUBLIC_PATH.test(spacedPath(r.path)) || (r.handler.once && FIRST_START.test(spacedPath(r.path))) || SECRET_IN_PATH.test(r.path) || (HARMLESS.test(r.path) && r.method !== 'DELETE') || (r.method === 'GET' && (OPEN_TO_READ.test(spacedPath(r.path)) || r.isOpen || PUBLIC_PERSON.test(r.path)));

    const nobodyOwns = ONE_PASSWORD.test(project.codeText) && !KNOWS_WHO.test(project.codeText);
    const staysUp = /\bprocess\s*\.\s*(?:on|once|addListener)\s*\(\s*['"`](?:unhandledRejection|uncaughtException)/.test(project.codeText);
    const cookies = COOKIE_LOGIN.test(project.codeText);
    // Opening the address is enough to change something. With a list of methods, one handler may answer the form as well.
    const isLink = (r) => (r.method === 'GET' || (r.method === 'ALL' && r.handler.asksMethod === false)) && !r.isPage && r.handler.writes && r.handler.known !== false && (CHANGE_PATH.test(spacedPath(r.path)) || CHANGE_WORDS.test(spacedPath(r.path))) && !SMALL_CHANGE.test(r.path) && !SECRET_IN_PATH.test(r.path) && !r.guards.some((g) => BY_KEY.test(g))
      && !(r.handler.asksMethod !== false && routes.some((o) => o !== r && o.path === r.path && o.file === r.file && o.line === r.line && o.method !== 'GET'));
    for (const r of routes) {
      const where = { file: r.file, line: r.line };
      const places = r.places?.length ? r.places : [where];
      const name = `${r.method} ${r.path}`;
      // "/view-orders.php" → "/view/orders"
      const words = r.isPage ? spacedPath(r.path).replace(/[-_]/g, '/') : spacedPath(r.path);
      const guarded = r.guards.length > 0 || r.handler.auth;
      const changes = /^(PUT|PATCH|DELETE)$/.test(r.method) || ((/^(POST|ALL)$/.test(r.method) || r.isPage) && r.handler.writes) || isLink(r);

      if (r.crash) report({ rule: 'async-route-crash', ...where, certainty: 'confirmed', note: name, ...(staysUp ? HANGS : {}) });
      if (!guarded && !isPublic(r) && !(/^(?:POST|PUT)$/.test(r.method) && (SIGN_UP.test(r.path) || (isSignUp(r) && !ADMIN_PATH.test(r.path)))) && r.handler.known !== false) {
        if (changes && withLogin) for (const place of places) report({ rule: 'no-login-check', ...place, certainty: r.reached && !r.central && !r.isDoubtful ? 'likely' : 'potential', note: name, ...r.hint });
        else if (changes) for (const place of places) report({ rule: 'no-login-check', ...place, certainty: 'potential', note: `${name}. The app has no login at all, so anyone who can reach it can change this data`, ...r.hint });
        else if (withLogin && r.method === 'GET' && PRIVATE_PATH.test(words) && !OPEN_BY_DESIGN.test(words) && (r.handler.reads || r.handler.byId)) report({ rule: 'no-login-check', ...where, certainty: 'potential', note: name, ...r.hint });
      }
      if (r.byLink || (guarded && cookies && isLink(r))) report({ rule: 'change-by-link', ...(r.byLink ?? where), certainty: 'likely', note: `GET ${r.path}` });
      const admin = r.guards.some(asksRole) || r.handler.role;
      r.forAdmins = r.guards.some(asksRole) || ADMIN_PATH.test(r.path);
      if (guarded && !admin && ADMIN_PATH.test(r.path) && !isPublic(r) && !r.central) report({ rule: 'admin-no-role-check', ...where, certainty: r.handler.known === false ? 'potential' : 'likely', note: name });
      const checksOwner = /[:<{[](\w+:)?(user_?id|uid|user|account_?id|customer_?id)\b/i.test(r.path) ? r.handler.self ?? r.handler.owner : r.handler.owner;
      // The record's owner is read, but nothing looks at who is logged in.
      const onlyReads = checksOwner && r.handler.self === false && r.isFollowed && !(r.method === 'POST' && OPEN_BY_DESIGN.test(r.path));
      const byId = r.handler.byId || (/^(PUT|PATCH|DELETE)$/.test(r.method) && r.handler.writes && /[:<{[](\w+:)?\w*(id|slug|uuid|pk)\b/i.test(r.path) && !PUBLIC_PATH.test(spacedPath(r.path)) && !/(^|\/)sessions?\//i.test(r.path)); // PUT /orders/{id}. DELETE /sessions/:id logs out.
      if (guarded && !admin && !nobodyOwns && !ADMIN_PATH.test(r.path) && !ADMIN_FOLDER.test(r.file) && byId && (!checksOwner || onlyReads) && (r.isPage || /[:<{[]/.test(r.path)) && !(r.method === 'GET' && PUBLIC_PERSON.test(r.path)) && !(r.method === 'GET' && OPEN_BY_DESIGN.test(words) && !PRIVATE_PATH.test(words))) {
        report({ rule: 'no-owner-check', ...where, certainty: changes && r.handler.writes && !onlyReads ? 'likely' : 'potential', note: name });
      }
    }

    for (const r of routes) {
      if (r.handler.byForm && (r.guards.length || r.handler.auth) && !r.handler.role && !r.guards.some(asksRole) && !PUBLIC_PATH.test(spacedPath(r.path))) report({ rule: 'no-owner-check', file: r.file, line: r.line, certainty: 'likely', note: `${r.method} ${r.path}. The visitor sends the ID` });
      if (/^(POST|ALL)$/.test(r.method) && WEBHOOK_PATH.test(r.path) && r.handler.known !== false && !r.handler.signed && !r.guards.length) report({ rule: 'webhook-not-verified', file: r.file, line: r.line, certainty: r.handler.writes ? 'likely' : 'potential', note: `${r.method} ${r.path}` });
    }
    checkLogins(project, routes, report);
    findLostCart(project, report);
    checkHeaders(project, report);

    const reached = new Set(routes.filter((r) => r.reached).map((r) => `${r.method} ${r.path}`));
    const listed = new Set();
    project.endpoints = routes
      .filter((r) => r.reached || (!reached.has(`${r.method} ${r.path}`) && !listed.has(`${r.method} ${r.path}`) && listed.add(`${r.method} ${r.path}`)))
      .map((r) => ({ method: r.method, path: r.path, file: r.file, line: r.line, guards: [...new Set(r.guards)].slice(0, 4), login: r.guards.length ? 'yes' : isPublic(r) ? 'public' : r.handler.auth ? 'yes' : r.reached && r.handler.known !== false && (!r.central || r.isOpen) ? 'no' : 'unknown' }))
      .sort((a, b) => a.path.localeCompare(b.path) || a.method.localeCompare(b.method));
  },
};

function javascriptRoutes(project) {
  const facts = project.facts ?? new Map();
  const hasExpress = project.hasPackage('express');
  const express5 = (path) => (project.majorVersion('express', path) ?? 5) >= 5;
  const globalCatch = /express-async-errors|express-async-handler\/global|express-promise-router/.test(project.codeText);
  // A login check that runs for everything, outside the router, such as Next.js middleware.
  const textOf = (p) => project.byPath.get(p)?.text ?? '';
  const central = [...facts.keys()].some((p) => /(^|\/)(middleware|proxy)\.\w+$/.test(p) && /auth|session|token|clerk/i.test(textOf(p)))
    || [...facts.keys()].some((p) => /(^|\/)(hooks\.server|server\/middleware\/[^/]+)\.\w+$/.test(p) && /auth|session|token|locals\.user/i.test(textOf(p)) && /\b(?:redirect|sendRedirect|redirectTo\w*)\(|\b40[13]\b/.test(textOf(p)))
    || /useGlobalGuards\(|APP_GUARD/.test(project.codeText);

  // hapi: server.auth.default('jwt') stands in front of every address that says nothing else.
  const hapiLogin = /\.auth\.default\(\s*(?:['"`][\w-]+|\{(?![^{}]{0,200}\bmode\s*:\s*['"`](?:try|optional)))/.test(project.codeText) ? 'auth.default' : null;

  // Whether something in app.use(...) is a file with routes rather than a check.
  const isRouterFile = (path, t) => {
    const to = t.module ? project.resolveImport(path, t.module) : null;
    const f = to && facts.get(to.path);
    return Boolean(f && (f.routes.length || f.uses.length) && (/^(default|\*)$/.test(t.name ?? '*') || !f.exports[t.name]?.line));
  };

  // React Router: the middleware of the layouts around a page
  for (const [path, f] of facts) {
    if (!f.routes.length || !/(?:^|\/)app\/routes\//.test(path)) continue;
    const checks = checksBefore(project, facts, path);
    for (const r of f.routes) r.guards.push(...checks);
  }

  // Checks from other files count when their code looks at the login, and not when they let everyone through.
  for (const [path, f] of facts) {
    for (const r of [...f.routes, ...f.uses]) {
      if (r.byDefault && hapiLogin && !r.guards.length) r.guards.push(hapiLogin);
      for (const t of r.others ?? []) {
        const to = project.resolveImport(path, t.module);
        const does = to && !facts.get(to.path)?.routes.length ? facts.get(to.path)?.exports[t.name] : null;
        if (does?.auth && !does.passes) r.guards.push(does.isKey ? 'key check' : 'login check');
      }
      for (const k of r.known ?? []) {
        const to = project.resolveImport(path, k.module);
        if (to && facts.get(to.path)?.exports[k.export]?.passes) r.guards = r.guards.filter((g) => g !== k.name);
      }
      r.others = [];
      r.known = [];
    }
  }

  // Where each router is plugged in: file → [{ inFile, router, path, guards, line }]
  const mounts = new Map();
  const add = (path, local, mount) => {
    const key = `${path}#${local}`;
    if (!mounts.has(key)) mounts.set(key, []);
    mounts.get(key).push(mount);
  };
  const prefixOf = (path, router) => facts.get(path)?.prefixes.find((p) => p.router === router)?.path ?? '';
  for (const [path, f] of facts) {
    for (const use of f.uses) {
      if (use.folder) addFolder(path, use);
      for (const t of use.targets) {
        const mount = { inFile: path, router: use.router, path: use.path, guards: use.guards.filter((g) => !use.targets.some((x) => x.label === g && (x === t || isRouterFile(path, x)))), line: use.line };
        if (t.module) {
          const to = project.resolveImport(path, t.module);
          if (to) add(to.path, t.name && !use.isPlugin && !/^(default|\*)$/.test(t.name) ? t.name : '*', mount);
          // With fastify-plugin, the checks of a plugin count for the whole app.
          if (to && use.isPlugin && facts.get(to.path)?.imports.some((i) => i.source === 'fastify-plugin')) Object.assign(use, { line: 0, guards: facts.get(to.path).uses.filter((u) => !u.path).flatMap((u) => u.guards) });
        } else if (t.text) add(path, t.text, mount);
      }
    }
  }

  // app.register(autoload, { dir: 'routes' }): each file in that folder is a router, and the folders below it are part of the address.
  function addFolder(path, use) {
    for (const [other, f] of facts) {
      const at = `/${other}`.indexOf(`/${use.folder}/`);
      if (at < 0 || !f.routes.length || other === path) continue;
      const below = `/${other}`.slice(at + use.folder.length + 2).split('/').slice(0, -1).map((x) => x.replace(/^_/, ':'));
      add(other, '*', { inFile: path, router: use.router, path: joinPath(use.path, ...below), guards: [], line: use.line });
    }
  }

  // Express: app.use(require('./auth')) runs the checks of that router for all that comes after it, also when none of its addresses fits.
  const passedThrough = (path, use) => use.targets.flatMap((t) => {
    const to = t.module && isRouterFile(path, t) ? facts.get(project.resolveImport(path, t.module).path) : null;
    if (!to?.imports.some((i) => i.source === 'express')) return [];
    return to.uses.filter((u) => !u.path && !u.targets.some((x) => isRouterFile(to.path, x))).flatMap((u) => u.guards);
  });

  // Checks that a router runs before the given line, with the addresses they stand in front of: router.use('/orders', requireLogin)
  const before = (f, router, line, prefix) => f.uses
    .filter((u) => u.router === router && u.line <= line)
    .map((u) => ({ at: joinPath(prefix, u.path), names: u.targets.some((t) => isRouterFile(f.path, t)) ? (u.line < line ? passedThrough(f.path, u) : []) : u.guards, isExact: u.isExact }))
    .filter((u) => u.names.length);

  function placesOf(path, router, seen = new Set()) {
    const key = `${path}#${router}`;
    if (seen.has(key)) return [];
    seen.add(key);
    const found = [...(mounts.get(key) ?? []), ...(mounts.get(`${path}#*`) ?? [])];
    if (!found.length) return null;
    const out = [];
    for (const m of found) {
      const f = facts.get(m.inFile);
      for (const a of placesOf(m.inFile, m.router, seen) ?? [{ prefix: prefixOf(m.inFile, m.router), checks: [] }]) {
        const prefix = joinPath(a.prefix, m.path, prefixOf(path, router));
        out.push({ prefix, checks: [...a.checks, ...before(f, m.router, m.line, a.prefix), ...(m.guards.length ? [{ at: prefix, names: m.guards }] : [])] });
      }
    }
    return out;
  }

  const does = createDoes(project, facts);
  function about(found, file) {
    const all = does(file, found);
    return { ...all, file, auth: all.auth || asksOthers(project, facts, file, found) };
  }
  function handlerOf(handler, path) {
    if (handler.info) return about(handler.info, path);
    const target = handler.module ? project.resolveImport(path, handler.module) : null;
    const names = [handler.name, handler.local].filter(Boolean).map((n) => n.split('.').at(-1));
    const from = target ? facts.get(target.path) : handler.local ? facts.get(path) : null;
    let found = from && names.map((n) => from.exports[n]).find((x) => x && x.line);
    let file = from?.path;
    if (!found && from) {
      // The file may only pass on what another file exports.
      for (const i of from.imports) {
        const next = project.resolveImport(from.path, i.source);
        found = next && names.map((n) => facts.get(next.path)?.exports[n]).find((x) => x && x.line);
        file = next?.path;
        if (found) break;
      }
    }
    return found ? { ...about(found, file), wrapped: found.wrapped || handler.wrapped } : { known: false, wrapped: handler.wrapped };
  }
  // upload.single('photo') in front of the handler, when files are kept: here, or by the file that makes "upload"
  const keepsUpload = (path, r) => (r.uploads ?? []).some((u) => {
    const text = u.here ? null : withoutComments(project.resolveImport(path, u.module)?.text ?? '', 'javascript');
    return u.here || (/\bmulter\b/.test(text) && /\bdest\s*:|\bstorage\b/.test(text) && !/memoryStorage/.test(text));
  });

  // routes.forEach((route) => this.app.use('/', route.router))
  const usesFields = /\.use\([^()\n]{0,200}\.(?:router|routes?|getRouter\(\))\s*[,)]/.test(project.codeText);
  const out = [];
  for (const [path, f] of facts) {
    const file = project.byPath.get(path);
    if (!file || file.isTest || !f.routes.length) continue;
    const own = file.text;
    const makesApp = /\b(?:express|[fF]astify|polka)(?:['"`]\))?\(|new\s+(?:Hono|Koa|Elysia)|createServer\(/.test(own);
    const catches = globalCatch || /\b(fastify|hono|koa|elysia)\b/i.test(own.slice(0, 3000));
    for (const r of f.routes) {
      const places = r.nest || r.next ? [{ prefix: '', checks: [] }] : placesOf(path, r.router);
      const reached = Boolean(places?.length) || makesApp || r.nest || r.next || Boolean(r.handedIn) || (r.router.startsWith('this.') && usesFields);
      const handler = handlerOf(r.handler, path);
      if (!handler.writes && handler.known !== false) handler.writes = keepsUpload(path, r) || (r.steps ?? []).some((step) => handlerOf(step, path).writes);
      for (const place of (places?.length ? places : [{ prefix: prefixOf(path, r.router), checks: [] }]).slice(0, 4)) {
        const full = joinPath(place.prefix, r.path);
        const checks = [...place.checks, ...(r.nest || r.next ? [] : before(f, r.router, r.line, place.prefix))];
        const guards = [...checks.filter((c) => covers(c, full)).flatMap((c) => c.names), ...r.guards].filter(GUARD_WORDS);
        out.push({
          method: r.method, path: full, file: path, line: r.line, guards, handler, reached, validated: r.validated, central: central || r.guards.includes('public on purpose'),
          crash: hasExpress && !r.nest && !r.next && !catches && !express5(path) && handler.async && handler.uncaught && !handler.wrapped,
        });
      }
    }
  }
  // AWS Lambda: the list in serverless.yml says which function answers.
  for (const { to, name, guards, line, file: list, ...address } of cloudAddresses(project)) {
    const path = ['.js', '.ts', '.mjs', '.cjs', '.mts', '.tsx', '/index.js', '/index.ts'].map((end) => to + end).find((p) => facts.has(p));
    const found = path && facts.get(path).exports[name];
    if (found?.line) out.push({ ...address, file: path, line: found.line, guards, handler: about(found, path), reached: true, hint: { note: `${address.method} ${address.path}, as ${list} says in line ${line}` } });
  }
  return dedupe(out);
}

// Whether another function looks at the login for this one: const user = await whoIs(req, res); if (!user) return;
function asksOthers(project, facts, path, found, depth = 0) {
  return (found.helpers ?? []).some((h) => {
    if (h.auth) return true;
    const to = project.resolveImport(path, h.module);
    const other = to && facts.get(to.path)?.exports[h.name];
    return Boolean(other && (other.auth || (depth < 2 && asksOthers(project, facts, to.path, other, depth + 1))));
  });
}

function pythonRoutes(project) {
  const out = [];
  const text = project.codeText;
  const everywhere = /@\w+\.before_(app_)?request|LoginRequiredMiddleware|app\.middleware\(|add_middleware\([^)]*auth/i.test(text) && /before_(app_)?request[\s\S]{0,400}(login|session|token|auth)|LoginRequired|middleware[\s\S]{0,400}auth/i.test(text);
  for (const r of project.pythonRoutes ?? []) {
    for (const method of r.methods) out.push({ method, path: joinPath('', r.path.replace(/\/?\?$/, '')), file: r.file, line: r.line, guards: r.guards, handler: r.handler, reached: true, central: everywhere || Boolean(r.open), isOpen: Boolean(r.open), crash: false });
  }
  return dedupe(out);
}

function dedupe(list) {
  const seen = new Set();
  return list.filter((r) => {
    const key = `${r.method} ${r.path} ${r.file}:${r.line}`;
    return !seen.has(key) && seen.add(key);
  });
}

function checkHeaders(project, report) {
  if (!project.hasPackage('express') || loads(project, /^(helmet|lusca|@fastify\/helmet)$/)) return;
  if (/X-Frame-Options|Content-Security-Policy|\bnosecone\b/i.test(project.codeText)) return;
  const isListed = project.hasPackage('helmet', 'lusca');
  for (const f of project.files) {
    if (f.isTest || f.isExample || !/^(javascript|typescript)$/.test(f.lang)) continue;
    const m = /\bexpress\(\)/.exec(f.text);
    if (m) {
      report({ rule: 'no-security-headers', file: f.path, line: f.lineAt(m.index), certainty: 'likely', note: isListed ? 'helmet is on the package list, but nothing uses it' : undefined });
      return;
    }
  }
}
