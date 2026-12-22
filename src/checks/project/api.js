// The API map: every address the server answers, which file answers it, and which checks stand in front of it.
import { GUARD_NAME, ROLE_NAME } from '../js/facts.js';

const PUBLIC_PATH = /(^|[/_-])(log-?in|sign-?in|sign-?up|register|log-?out|sign-?out|auth|oauth2?|sso|callback|forgot\w*|reset\w*|recover\w*|verify\w*|confirm\w*|activat\w*|refresh|token|session|otp|mfa|webhooks?|hooks?|health\w*|ping|status|ready|live|metrics|contact\w*|newsletter|subscribe\w*|feedback|captcha|csrf|public|search|robots|sitemap|favicon|docs|swagger|openapi|graphql|config|version|locale|i18n)([/_.:-]|$)/i;
const PRIVATE_PATH = /(^|\/)(admin|users?|customers?|clients?|accounts?|orders?|invoices?|payments?|transactions?|transfers?|wallets?|balances?|messages?|chats?|conversations?|notifications?|profiles?|me|patients?|students?|employees?|staff|salar(y|ies)|payroll|reports?|audit|logs?|settings|documents?|uploads|bookings?|appointments?|subscriptions?|addresses|cards?|loans?|grades?|results|votes?)(\/|$)/i;
const OPEN_BY_DESIGN = /(^|\/)(products?|items?|posts?|articles?|blogs?|news|categories|tags|comments?|reviews?|movies?|books?|recipes?|events?|courses?|pages?|images?|menu|restaurants?|jobs?)(\/|$)/i;
const SIGN_UP = /(^|\/)(users?|accounts?|customers?|members)\/?$/i;
const LOGIN_PATH = /(^|[/_-])(log-?in|sign-?in|auth|authenticate|token|session)s?\/?$/i;
const WEBHOOK_PATH = /web-?hook|(^|[/_-])ipn([/_-]|$)|payment-?(notify|notification|callback)/i;
const ADMIN_PATH = /(^|\/)(admin\w*|back-?office|superuser)(\/|$)/i;
const LIMITER = /rate-?limit|slow-?down|throttl|limiter|brute|loginAttempts|failedAttempts|failed_attempts|login_attempts|lockUntil|locked_until|tooManyRequests|status\(429\)|django-?axes|slowapi|flask_limiter/i;
const GUARD_WORDS = (g) => GUARD_NAME.test(g) || g === 'login check';

function joinPath(...parts) {
  const path = `/${parts.join('/')}`.replace(/\/{2,}/g, '/');
  return path.length > 1 ? path.replace(/\/$/, '') : path;
}

export default {
  id: 'api',
  surface: 'Server addresses (API)',
  fields: ['security', 'reliability'],
  notApplicable: 'No server addresses were found in the code.',
  applies: (project) => (project.pythonRoutes?.length ?? 0) > 0 || [...(project.facts?.values() ?? [])].some((f) => f.routes.length),

  async run({ project, report }) {
    const routes = [...javascriptRoutes(project), ...pythonRoutes(project)];
    const code = project.codeText;
    const hasLogin = routes.some((r) => r.guards.length || r.handler.auth) || /jsonwebtoken|jose['"]|passport|express-session|cookie-session|flask_login|flask_jwt|next-auth|lucia|@clerk|OAuth2PasswordBearer|login_required|iron-session|better-auth/.test(code);
    const limited = LIMITER.test(code) || LIMITER.test(project.packages.map((p) => Object.keys(project.dependenciesOf(p)).join(' ')).join(' '));

    for (const r of routes) {
      const where = { file: r.file, line: r.line };
      const name = `${r.method} ${r.path}`;
      const isPublic = PUBLIC_PATH.test(r.path) || (r.method === 'POST' && SIGN_UP.test(r.path));
      const guarded = r.guards.length > 0 || r.handler.auth;
      const changes = /^(PUT|PATCH|DELETE)$/.test(r.method) || (r.method === 'POST' && r.handler.writes) || (r.method === 'ALL' && r.handler.writes);

      if (r.crash) report({ rule: 'async-route-crash', ...where, certainty: 'confirmed', note: name });
      if (!guarded && !isPublic && r.handler.known !== false) {
        if (changes && hasLogin) report({ rule: 'no-login-check', ...where, certainty: r.reached && !r.central ? 'likely' : 'potential', note: name });
        else if (changes) report({ rule: 'no-login-check', ...where, certainty: 'potential', note: `${name}. The app has no login at all, so anyone who can reach it can change this data` });
        else if (hasLogin && r.method === 'GET' && PRIVATE_PATH.test(r.path) && !OPEN_BY_DESIGN.test(r.path) && (r.handler.reads || r.handler.byId)) report({ rule: 'no-login-check', ...where, certainty: 'potential', note: name });
      }
      // auth('manageUsers') names a permission, so it is more than a login check.
      const admin = r.guards.some((g) => ROLE_NAME.test(g) || /\(\s*\[?\s*['"`]\w/.test(g)) || r.handler.role;
      if (guarded && !admin && ADMIN_PATH.test(r.path) && !isPublic && !r.central) report({ rule: 'admin-no-role-check', ...where, certainty: r.handler.known === false ? 'potential' : 'likely', note: name });
      const checksOwner = /[:<{[](\w+:)?(user_?id|uid|user|account_?id|customer_?id)\b/i.test(r.path) ? r.handler.self ?? r.handler.owner : r.handler.owner;
      if (guarded && !admin && !ADMIN_PATH.test(r.path) && r.handler.byId && !checksOwner && /[:<{[]/.test(r.path) && !(r.method === 'GET' && OPEN_BY_DESIGN.test(r.path) && !PRIVATE_PATH.test(r.path))) {
        report({ rule: 'no-owner-check', ...where, certainty: changes && r.handler.writes ? 'likely' : 'potential', note: name });
      }
    }

    for (const r of routes) {
      if (r.handler.byForm && (r.guards.length || r.handler.auth) && !r.handler.role && !r.guards.some((g) => ROLE_NAME.test(g)) && !PUBLIC_PATH.test(r.path)) report({ rule: 'no-owner-check', file: r.file, line: r.line, certainty: 'likely', note: `${r.method} ${r.path}. The ID comes from the form` });
      if (/^(POST|ALL)$/.test(r.method) && WEBHOOK_PATH.test(r.path) && r.handler.known !== false && !r.handler.signed && !r.guards.length) report({ rule: 'webhook-not-verified', file: r.file, line: r.line, certainty: r.handler.writes ? 'likely' : 'potential', note: `${r.method} ${r.path}` });
    }
    checkPasswordRule(project, routes, report);
    checkForms(project, routes, report);

    const login = routes.find((r) => /^(POST|ALL)$/.test(r.method) && LOGIN_PATH.test(r.path) && !/refresh|logout|csrf/i.test(r.path));
    if (login && !limited) report({ rule: 'login-no-rate-limit', file: login.file, line: login.line, certainty: 'likely', note: `${login.method} ${login.path}` });
    checkHeaders(project, report);

    const reached = new Set(routes.filter((r) => r.reached).map((r) => `${r.method} ${r.path}`));
    const listed = new Set();
    project.endpoints = routes
      .filter((r) => r.reached || (!reached.has(`${r.method} ${r.path}`) && !listed.has(`${r.method} ${r.path}`) && listed.add(`${r.method} ${r.path}`)))
      .map((r) => ({ method: r.method, path: r.path, file: r.file, line: r.line, guards: [...new Set(r.guards)].slice(0, 4), login: r.guards.length ? 'yes' : PUBLIC_PATH.test(r.path) ? 'public' : r.handler.auth ? 'yes' : r.reached && r.handler.known !== false && !r.central ? 'no' : 'unknown' }))
      .sort((a, b) => a.path.localeCompare(b.path) || a.method.localeCompare(b.method));
  },
};

function javascriptRoutes(project) {
  const facts = project.facts ?? new Map();
  const hasExpress = project.hasPackage('express');
  const express5 = (path) => (project.majorVersion('express', path) ?? 5) >= 5;
  const globalCatch = /express-async-errors|express-async-handler\/global|express-promise-router/.test(project.codeText);
  // A login check that runs for everything, outside the router, such as Next.js middleware.
  const central = [...facts.keys()].some((p) => /(^|\/)(middleware|proxy)\.\w+$/.test(p) && /auth|session|token|clerk/i.test(project.byPath.get(p)?.text ?? ''))
    || /useGlobalGuards\(|APP_GUARD/.test(project.codeText);

  // Whether a name in app.use(...) stands for a file with routes rather than for a check.
  const isRouterFile = (path, use, name) => {
    const t = use.targets.find((x) => x.text === name);
    const to = t?.module ? project.resolveImport(path, t.module) : null;
    return Boolean(to && (facts.get(to.path)?.routes.length || facts.get(to.path)?.uses.length));
  };

  // Checks from other files count when their code looks at the login.
  for (const [path, f] of facts) {
    for (const r of [...f.routes, ...f.uses]) {
      for (const t of r.others ?? []) {
        const to = project.resolveImport(path, t.module);
        if (to && !facts.get(to.path)?.routes.length && facts.get(to.path)?.exports[t.name]?.auth) r.guards.push('login check');
      }
      r.others = [];
    }
  }

  // Where each router is plugged in: file → [{ inFile, router, path, guards, line }]
  const mounts = new Map();
  const add = (path, local, mount) => {
    const key = `${path}#${local}`;
    if (!mounts.has(key)) mounts.set(key, []);
    mounts.get(key).push(mount);
  };
  for (const [path, f] of facts) {
    for (const use of f.uses) {
      for (const t of use.targets) {
        const mount = { inFile: path, router: use.router, path: use.path, guards: use.guards.filter((g) => !isRouterFile(path, use, g) && g !== t.text), line: use.line };
        if (t.module) {
          const to = project.resolveImport(path, t.module);
          if (to) add(to.path, t.name && !/^(default|\*)$/.test(t.name) ? t.name : '*', mount);
        } else if (t.text) add(path, t.text, mount);
      }
    }
  }

  // Checks that a router runs before the given line: router.use(requireLogin)
  const before = (f, router, line, routePath) => f.uses
    .filter((u) => u.router === router && u.line <= line && u.guards.length && (!u.path || u.path === '/' || routePath.startsWith(u.path)))
    .filter((u) => !u.targets.some((t) => isRouterFile(f.path, u, t.text)))
    .flatMap((u) => u.guards);

  function placesOf(path, router, seen = new Set()) {
    const key = `${path}#${router}`;
    if (seen.has(key)) return [];
    seen.add(key);
    const found = [...(mounts.get(key) ?? []), ...(mounts.get(`${path}#*`) ?? [])];
    if (!found.length) return null;
    const out = [];
    for (const m of found) {
      const f = facts.get(m.inFile);
      const guards = [...before(f, m.router, m.line, m.path), ...m.guards];
      const above = placesOf(m.inFile, m.router, seen);
      if (!above) out.push({ prefix: m.path, guards });
      else for (const a of above) out.push({ prefix: joinPath(a.prefix, m.path), guards: [...a.guards, ...guards] });
    }
    return out;
  }

  const out = [];
  for (const [path, f] of facts) {
    const file = project.byPath.get(path);
    if (!file || file.isTest || !f.routes.length) continue;
    const own = file.text;
    const makesApp = /\b(express|fastify|Fastify)\(\)|new\s+(Hono|Koa|Elysia)|createServer\(/.test(own);
    const catches = globalCatch || /\b(fastify|hono|koa|elysia)\b/i.test(own.slice(0, 3000));
    for (const r of f.routes) {
      const places = r.nest || r.next ? [{ prefix: '', guards: [] }] : placesOf(path, r.router);
      const reached = Boolean(places?.length) || makesApp || r.nest || r.next || Boolean(r.handedIn);
      const handler = handlerOf(project, facts, path, r.handler);
      const local = r.nest || r.next ? [] : before(f, r.router, r.line, r.path);
      for (const place of (places?.length ? places : [{ prefix: '', guards: [] }]).slice(0, 4)) {
        const guards = [...place.guards, ...local, ...r.guards].filter(GUARD_WORDS);
        out.push({
          method: r.method, path: joinPath(place.prefix, r.path), file: path, line: r.line, guards, handler, reached, central: central || r.guards.includes('public on purpose'),
          crash: hasExpress && !r.nest && !r.next && !catches && !express5(path) && handler.async && handler.uncaught && !handler.wrapped,
        });
      }
    }
  }
  return dedupe(out);
}

function handlerOf(project, facts, path, handler) {
  if (handler.info) return handler.info;
  const target = handler.module ? project.resolveImport(path, handler.module) : null;
  const names = [handler.name, handler.local].filter(Boolean).map((n) => n.split('.').at(-1));
  const from = target ? facts.get(target.path) : handler.local ? facts.get(path) : null;
  let found = from && names.map((n) => from.exports[n]).find((x) => x && x.line);
  if (!found && from) {
    // The file may only pass on what another file exports.
    for (const i of from.imports) {
      const next = project.resolveImport(from.path, i.source);
      found = next && names.map((n) => facts.get(next.path)?.exports[n]).find((x) => x && x.line);
      if (found) break;
    }
  }
  return found ? { ...found, wrapped: found.wrapped || handler.wrapped } : { known: false, wrapped: handler.wrapped };
}

function pythonRoutes(project) {
  const out = [];
  const text = project.codeText;
  const everywhere = /@\w+\.before_request|LoginRequiredMiddleware|app\.middleware\(|add_middleware\([^)]*auth/i.test(text) && /before_request[\s\S]{0,400}(login|session|token|auth)|LoginRequired|middleware[\s\S]{0,400}auth/i.test(text);
  for (const r of project.pythonRoutes ?? []) {
    const file = project.byPath.get(r.file);
    const prefix = /(?:APIRouter|Blueprint)\([^)]*(?:prefix|url_prefix)\s*=\s*["']([^"']+)["']/.exec(file?.text ?? '')?.[1] ?? '';
    const routerGuard = /APIRouter\([^)]*dependencies\s*=\s*\[[^\]]*(user|auth|token|admin)/i.test(file?.text ?? '');
    const mounted = /include_router\([^)]*|register_blueprint\([^)]*/.exec(text)?.[0] ?? '';
    for (const method of r.methods) {
      out.push({
        method, path: joinPath(prefix, r.path), file: r.file, line: r.line, guards: [...r.guards, ...(routerGuard ? ['router check'] : [])],
        handler: { ...r.handler, reads: r.handler.byId || /\.(query|all|filter|execute|select|find)\b/.test(file?.text ?? '') }, reached: true, central: everywhere || /dependencies/.test(mounted), crash: false,
      });
    }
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

// Whether any code loads one of these packages. Being on the package list is not enough.
const loads = (project, names) => [...(project.facts?.values() ?? [])].some((f) => f.imports.some((i) => names.test(i.source)));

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

// Sign-ups that store a password without any rule for it, anywhere in the code.
function checkPasswordRule(project, routes, report) {
  const signUp = routes.find((r) => r.method === 'POST' && /(^|[/_-])(register|sign-?up)([/_-]|$)/i.test(r.path)) ?? routes.find((r) => r.method === 'POST' && SIGN_UP.test(r.path));
  if (!signUp || !/\.(js|ts|mjs|cjs|jsx|tsx|mts|cts)$/.test(signUp.file) || !project.hashesPasswords) return;
  if (/pass(word|wd)?\w*['"]?[^;]{0,160}?(\bmin\w*\s*[(:=]|\.length\b|isLength|isStrong|\.matches\(|\.test\(|\bpattern\b|regex|zxcvbn|[mM]inLength)|PASS\w*(REGEX|_RE|PATTERN)|@supabase|firebase|better-auth|clerk|auth0/i.test(project.codeText)) return;
  report({ rule: 'no-password-rule', file: signUp.file, line: signUp.line, certainty: 'likely', note: `${signUp.method} ${signUp.path}` });
}

// Forms in an app that logs people in with a session cookie, and no sign of a one-time code or a SameSite cookie.
function checkForms(project, routes, report) {
  if (!loads(project, /^(express-session|cookie-session)$/) || !/urlencoded\s*\(/.test(project.codeText) || !routes.some((r) => r.method === 'POST' && !PUBLIC_PATH.test(r.path))) return;
  if (loads(project, /csurf|csrf|xsrf|lusca/) || /csrf|xsrf|sameSite/i.test(project.codeText)) return;
  for (const f of project.facts.values()) {
    const use = f.imports.find((i) => /^(express-session|cookie-session)$/.test(i.source));
    const file = use && project.byPath.get(f.path);
    if (file && !file.isTest && !file.isExample) return void report({ rule: 'csrf-off', file: f.path, line: use.line, certainty: 'likely', note: 'Logins use a cookie, and no form carries a one-time code' });
  }
}
