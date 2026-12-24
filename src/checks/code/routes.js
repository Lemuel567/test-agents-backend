// The addresses that Java, Kotlin, C#, Go, Ruby and PHP apps answer, and which checks stand in front of each.
import { AUTH, describe } from './about.js';
import { blockFunction, joined, pathsIn } from './paths.js';
import { codeIgniterRoutes } from './routes-codeigniter.js';
import { goRoutes } from './routes-go.js';
import { phpRoutes } from './routes-php.js';
import { railsRoutes } from './routes-ruby.js';
import { symfonyRoutes } from './routes-symfony.js';
import { argumentsOf, each, pathOf, valuesOf } from './trees.js';
import { plainOf } from './words.js';

export function routesOf(app, project) {
  const out = [];
  // before: functions that run in front of this one, such as set_article in Rails. more: what else is known about it.
  const add = (fn, { answersText, isBlock, before, more, ...route }) => {
    if (fn) fn.route ??= { answersText, isBlock };
    const handler = { ...(fn ? describe(app, fn, before) : { known: false }), ...more };
    const byGuard = (route.guards ?? []).some((g) => /#\w+|owner/i.test(g)); // @PreAuthorize("@orders.isOwner(#id)")
    out.push({ guards: [], central: false, reached: true, crash: false, isFollowed: true, ...route, of: fn, path: joined(route.path), handler: byGuard ? { ...handler, owner: true, self: true } : handler });
  };
  const langs = new Set(app.infos.map((i) => i.lang));
  if (langs.has('java') || langs.has('kotlin')) javaRoutes(app, project, add);
  if (langs.has('csharp')) dotnetRoutes(app, project, add);
  if (langs.has('go')) goRoutes(app, add);
  if (langs.has('ruby')) railsRoutes(app, project, add);
  phpRoutes(project, add);
  symfonyRoutes(project, add);
  codeIgniterRoutes(project, add);
  return out;
}

const noteArgs = (note, lang) => argumentsOf(note.items, lang);
const noteText = (note) => (note.items.length ? `${note.name}(${note.items.map((w) => (w.t === 'str' ? `'${plainOf(w)}'` : w.v)).join('')})` : note.name);

// --- Spring, JAX-RS, Micronaut, servlets, Ktor, Javalin and Spark ---
const VERBS = { __proto__: null, GetMapping: 'GET', PostMapping: 'POST', PutMapping: 'PUT', PatchMapping: 'PATCH', DeleteMapping: 'DELETE', GET: 'GET', POST: 'POST', PUT: 'PUT', PATCH: 'PATCH', DELETE: 'DELETE', Get: 'GET', Post: 'POST', Put: 'PUT', Patch: 'PATCH', Delete: 'DELETE' };
const JAVA_GUARD = /^(PreAuthorize|PostAuthorize|Secured|RolesAllowed|Authenticated|RequiresAuthentication|RequiresRoles|RequiresPermissions|RequiresUser|SaCheck\w+|LoginRequired|NeedLogin|Auth\w*)$/;

function javaRoutes(app, project, add) {
  const rules = securityRules(app);
  const hasFilter = app.infos.some((i) => /java|kotlin/.test(i.lang) && i.classes.some((c) => c.bases.some((b) => /^(Filter|OncePerRequestFilter|GenericFilterBean|HandlerInterceptor\w*|WebFilter|ContainerRequestFilter|HttpServerFilter|HttpFilter)$/.test(b)) && AUTH.test(i.text.slice(0, 20_000)) && !/logg|cors|encod/i.test(c.name)));
  const starter = /spring-boot-starter-security/.test(project.all.filter((f) => /(^|\/)(pom\.xml|build\.gradle(\.kts)?)$/.test(f.path)).map((f) => f.text).join('\n'));
  const everywhere = !rules.length && (hasFilter || starter);
  const guardsFor = (method, path) => {
    const rule = rules.find((r) => (!r.method || r.method === method) && (r.any || r.paths.some((p) => p.test(path))));
    if (!rule) return { guards: [], central: hasFilter && !rules.length };
    if (rule.unknown) return { guards: [], central: true };
    return rule.open ? { guards: [], central: true, isOpen: true } : { guards: [rule.role ? `role check (${rule.role})` : 'login check'], central: false };
  };

  for (const info of app.infos) {
    if (!/^(java|kotlin)$/.test(info.lang)) continue;
    const { lang } = info;
    for (const cls of info.classes) {
      const names = cls.notes.map((n) => n.name);
      if (names.includes('FeignClient') || cls.kind === 'interface') continue;
      const isRest = names.includes('RestController') || names.some((n) => /^(Path|Controller)$/.test(n)) && /javax\.ws\.rs|jakarta\.ws\.rs|io\.micronaut/.test(info.text);
      const top = cls.notes.filter((n) => /^(RequestMapping|Path|Controller)$/.test(n.name)).flatMap((n) => noteArgs(n, lang).filter((a) => !a.label || /^(value|path)$/.test(a.label)).flatMap((a) => pathsIn(app, a, cls))).filter((p) => names.includes('Path') || p.startsWith('/') || names.includes('RequestMapping'));
      const outer = cls.notes.filter((n) => JAVA_GUARD.test(n.name)).map(noteText);
      for (const fn of cls.methods) {
        const mapped = fn.notes.filter((n) => VERBS[n.name] || n.name === 'RequestMapping');
        if (mapped.length) {
          const note = mapped[0];
          const args = noteArgs(note, lang);
          const own = [...args.filter((a) => !a.label || /^(value|path|uri)$/.test(a.label)), ...fn.notes.filter((n) => n.name === 'Path').flatMap((n) => noteArgs(n, lang))].flatMap((a) => pathsIn(app, a, cls));
          const asked = args.find((a) => a.label === 'method');
          const methods = VERBS[note.name] ? [VERBS[note.name]] : asked ? [...info.text.slice(asked.s, asked.e).matchAll(/\b(GET|POST|PUT|PATCH|DELETE)\b/g)].map((m) => m[1]) : ['ALL'];
          const guards = [...outer, ...fn.notes.filter((n) => JAVA_GUARD.test(n.name)).map(noteText)];
          const open = fn.notes.some((n) => n.name === 'PermitAll' || n.name === 'AnonymousAllowed' || (n.name === 'PreAuthorize' && /\b(?:permitAll|isAnonymous)\b/.test(noteText(n))));
          for (const a of top.length ? top : ['']) for (const b of own.length ? own : ['']) for (const method of methods) {
            const path = joined(a, b);
            const more = guardsFor(method, path);
            add(fn, { method, path, file: info.file.path, line: fn.line, guards: open ? [] : [...guards, ...more.guards], central: open || more.central || everywhere, isOpen: open || Boolean(more.isOpen), answersText: isRest || names.includes('ResponseBody') || fn.notes.some((n) => n.name === 'ResponseBody') });
          }
        } else if (/^do(Get|Post|Put|Delete)$/.test(fn.name) && cls.bases.some((b) => /Servlet$/.test(b))) {
          const note = cls.notes.find((n) => n.name === 'WebServlet');
          const paths = note ? noteArgs(note, lang).filter((a) => !a.label || /^(value|urlPatterns)$/.test(a.label)).flatMap((a) => pathsIn(app, a, cls)) : servletPaths(project, cls);
          for (const path of paths) add(fn, { method: fn.name.slice(2).toUpperCase(), path, file: info.file.path, line: fn.line, central: hasFilter });
        }
      }
    }
    // get("/x") { … }, app.get("/x", ctx -> …), Spark.post("/x", (req, res) -> …)
    if (!/io\.ktor|io\.javalin|spark\.Spark|static spark|io\.vertx/.test(info.text)) continue;
    for (const s of info.statements) {
      const v = valuesOf(s, info).find((x) => x.op === undefined && x.kind === 'name');
      const step = v && (v.steps.find((x) => /^(get|post|put|patch|delete)$/.test(x.name) && x.args) ?? (/^(get|post|put|patch|delete)$/.test(v.name) && v.args ? v : null));
      if (!step || !(step.args.length > 1 || step.block)) continue;
      const own = pathsIn(app, step.args[0]);
      if (!own.length || (own[0] && !/^[/:]/.test(own[0]) && !/ktor/.test(info.text))) continue;
      const around = [];
      const guards = [];
      for (let b = s.inside; b; b = b.owner.inside) {
        const o = valuesOf(b.owner, info).find((x) => x.kind === 'name' && x.args);
        if (/^(route|path)$/.test(o?.name ?? '') && o.args[0]) around.unshift(...pathsIn(app, o.args[0]));
        if (/^(authenticate|authorize\w*|withRole\w*|withAuth\w*)$/.test(o?.name ?? '')) guards.push(o.name);
      }
      const block = s.items.findLast((w) => w.t === 'block');
      const fn = blockFunction(info, s, block);
      add(fn, { method: step.name.toUpperCase(), path: joined(...around, own[0]), file: info.file.path, line: s.line, guards, central: /\.(before|beforeMatched)\(/.test(info.text) && AUTH.test(info.text) });
    }
  }
}

// A handler written on the spot: a function made of the statements in its block.
const antPattern = (text) => new RegExp(`^${text.replace(/[.+^$()|[\]\\]/g, '\\$&').replace(/\/\*\*$/, '\u0002').replace(/\*\*/g, '\u0001').replace(/\*/g, '[^/]*').replace(/\{[^{}]*\}/g, '[^/]*').replace(/\?/g, '.').replaceAll('\u0002', '(?:/.*)?').replaceAll('\u0001', '.*')}/?$`);

// .requestMatchers("/login").permitAll().anyRequest().authenticated()
function securityRules(app) {
  const out = [];
  for (const info of app.infos) {
    if (!/^(java|kotlin)$/.test(info.lang) || !/authorizeRequests|authorizeHttpRequests|authorizeExchange|\.ignoring\(\)/.test(info.text)) continue;
    for (const s of info.statements) {
      each(valuesOf(s, info), (v) => {
        let matcher = null;
        const steps = v.kind === 'name' && v.args ? [v, ...v.steps] : v.steps;
        for (const step of steps) {
          if (/^(?:ant|mvc|regex|request|path|security)Matchers?$/.test(step.name) && step.args) {
            const paths = step.args.flatMap((a) => (a.length === 1 && a[0].kind === 'new' ? a[0].args.flatMap((x) => pathsIn(app, x)) : /HttpMethod/.test(info.text.slice(a.s, a.e)) ? [] : pathsIn(app, a)));
            const method = step.args.map((a) => /HttpMethod\.(\w+)/.exec(info.text.slice(a.s, a.e))?.[1]).find(Boolean) ?? null;
            matcher = { method, paths: paths.map((p) => antPattern(p.startsWith('/') ? p : `/${p}`)), unknown: !paths.length && !method, any: !paths.length };
            if (/ignoring/.test(pathOf(v))) out.unshift({ ...matcher, open: true });
          } else if (/^any(Request|Exchange)$/.test(step.name)) matcher = { any: true, paths: [], method: null };
          else if (matcher && /^(permitAll|anonymous|authenticated|fullyAuthenticated|denyAll|has\w+|access)$/.test(step.name)) {
            const role = /^has|^access/.test(step.name) ? step.args?.map((a) => info.text.slice(a.s, a.e).replace(/["']/g, '')).join(', ') || 'role' : null;
            out.push({ ...matcher, open: /^(permitAll|anonymous)$/.test(step.name), role });
            matcher = null;
          }
        }
      });
    }
  }
  return out;
}

// Class → addresses, from <servlet> and <servlet-mapping> in web.xml
function servletPaths(project, cls) {
  project.servlets ??= readServlets(project);
  return project.servlets.get(cls.name) ?? [];
}

function readServlets(project) {
  const out = new Map();
  const inside = (text, tag) => new RegExp(`<${tag}>\\s*([^<]+?)\\s*</${tag}>`).exec(text)?.[1];
  const blocks = (text, tag) => text.split(`<${tag}>`).slice(1).map((part) => part.split(`</${tag}>`)[0]);
  for (const f of project.all) {
    if (!/(^|\/)web\.xml$/.test(f.path)) continue;
    const text = f.text.replace(/<!--[\s\S]*?-->/g, '');
    const paths = new Map();
    for (const block of blocks(text, 'servlet-mapping')) {
      const name = inside(block, 'servlet-name');
      paths.set(name, [...(paths.get(name) ?? []), ...blocks(block, 'url-pattern').map((x) => x.trim())]);
    }
    for (const block of blocks(text, 'servlet')) {
      const name = inside(block, 'servlet-class')?.split('.').at(-1);
      if (name) out.set(name, [...(out.get(name) ?? []), ...(paths.get(inside(block, 'servlet-name')) ?? [])]);
    }
  }
  return out;
}

// --- ASP.NET: controllers and app.MapGet("/x", …) ---
const HTTP_NOTE = /^Http(Get|Post|Put|Patch|Delete)(Attribute)?$/;
const ANSWERS = /ActionResult|ViewResult|JsonResult|ContentResult|FileResult|RedirectResult|HttpResponseMessage|IHttpActionResult|PartialViewResult/;

function dotnetRoutes(app, project, add) {
  const code = app.infos.filter((i) => i.lang === 'csharp').map((i) => i.text).join('\n');
  const everywhere = /MapControllers\w*\([^)]*\)\s*\.RequireAuthorization\(|new AuthorizeFilter\(|FallbackPolicy\s*=|Filters\.Add\(\s*(?:new\s+)?(?:typeof\()?\w*Authorize/.test(code);
  const guardNotes = (notes) => notes.filter((n) => /Authorize|RequireLogin|ServiceFilter|CustomAuth|ApiKey/.test(n.name)).map(noteText);
  const lineage = (cls, seen = []) => (seen.includes(cls) ? seen : cls.bases.map((b) => app.classes.get(b)?.[0]).filter(Boolean).reduce((all, c) => lineage(c, all), [...seen, cls]));
  for (const info of app.infos) {
    if (info.lang !== 'csharp') continue;
    for (const cls of info.classes) {
      if (!/Controller$/.test(cls.name) && !cls.notes.some((n) => n.name === 'ApiController')) continue;
      if (/^(abstract)$/.test(cls.kind)) continue;
      const short = cls.name.replace(/Controller$/, '');
      const all = lineage(cls);
      const outer = all.flatMap((c) => guardNotes(c.notes));
      const isOpenClass = cls.notes.some((n) => n.name === 'AllowAnonymous');
      const templates = all.flatMap((c) => c.notes.filter((n) => /^Route(Prefix)?$/.test(n.name)).flatMap((n) => noteArgs(n, 'csharp').slice(0, 1).flatMap((a) => pathsIn(app, a, cls))));
      for (const fn of cls.methods) {
        if (!fn.isPublic || fn.isProperty || fn.isStatic || fn.name === cls.name || fn.notes.some((n) => n.name === 'NonAction')) continue;
        const verbs = fn.notes.filter((n) => HTTP_NOTE.test(n.name));
        const routes = fn.notes.filter((n) => n.name === 'Route');
        if (!verbs.length && !routes.length && !ANSWERS.test(fn.type) && !cls.notes.some((n) => n.name === 'ApiController') && !(cls.bases.includes('ApiController') && /^(Get|Post|Put|Delete|Patch)/.test(fn.name))) continue;
        const own = [...verbs, ...routes].flatMap((n) => noteArgs(n, 'csharp').filter((a) => !a.label).slice(0, 1).flatMap((a) => pathsIn(app, a, cls)));
        const methods = verbs.length ? verbs.map((n) => HTTP_NOTE.exec(n.name)[1].toUpperCase()) : fn.notes.some((n) => n.name === 'AcceptVerbs') ? ['POST'] : [/^(Post|Put|Delete|Patch)(?=[A-Z]|$|Async)/.exec(fn.name)?.[1].toUpperCase() ?? 'GET'];
        const open = isOpenClass || fn.notes.some((n) => n.name === 'AllowAnonymous');
        const guards = open ? [] : [...outer, ...guardNotes(fn.notes)];
        const base = templates[0] ?? (own.length ? '' : `${short}/${/^Index$/.test(fn.name) ? '' : '[action]'}${fn.params.some((p) => p.name === 'id') ? '/{id}' : ''}`);
        for (const path of own.length ? own : ['']) for (const method of new Set(methods)) {
          const full = (/^[~/]/.test(path) ? path.replace(/^~/, '') : joined(base, path)).replace(/\[controller\]/gi, short).replace(/\[action\]/gi, fn.name.replace(/Async$/, ''));
          add(fn, { method, path: full, file: info.file.path, line: fn.line, guards, central: open || everywhere, isOpen: open });
        }
      }
    }
    if (!/\.Map(?:Get|Post|Put|Patch|Delete|Group|Methods)\(/.test(info.text)) continue;
    minimalRoutes(app, info, everywhere, add);
  }
}

function minimalRoutes(app, info, everywhere, add) {
  const groups = new Map(); // Name of a variable → { prefix, guards, open }
  const names = (v) => v.steps.filter((x) => /^(RequireAuthorization|AddEndpointFilter|RequireRole)$/.test(x.name)).map((x) => `${x.name}(${(x.args ?? []).map((a) => info.text.slice(a.s, a.e)).join(', ')})`);
  for (const s of info.statements) {
    const seq = valuesOf(s, info);
    for (const v of seq) {
      if (v.op !== undefined || v.kind !== 'name') continue;
      const up = groups.get(v.name) ?? { prefix: '', guards: [] };
      let { prefix } = up;
      const guards = [...up.guards, ...names(v)];
      for (const step of v.steps) {
        if (step.name === 'MapGroup' && step.args?.[0]) prefix = joined(prefix, pathsIn(app, step.args[0])[0] ?? '');
        const verb = /^Map(Get|Post|Put|Patch|Delete)$/.exec(step.name)?.[1];
        if (!verb || step.args?.length < 2) continue;
        const path = pathsIn(app, step.args[0])[0];
        if (path === undefined) continue;
        const handler = step.args.at(-1);
        const at = handler.findIndex((x) => x.op === '=>');
        const head = at > 0 ? handler.slice(0, at).findLast((x) => x.kind === 'group') : null;
        const notes = handler.slice(0, Math.max(0, at)).filter((x) => x !== head && x.kind === 'group' && x.name === '[').flatMap((x) => x.args.map((a) => info.text.slice(a.s, a.e).trim())); // [Authorize] async (…) => …
        const block = handler.find((x) => x.kind === 'block')?.block ?? null;
        const named = at < 0 ? app.byName.get(handler.at(-1)?.steps?.at(-1)?.name ?? handler.at(-1)?.name)?.[0] : null;
        const params = (head?.args ?? []).map((a) => {
          const words = a.filter((x) => x.kind === 'name');
          return { name: words.at(-1)?.name ?? '', type: words.length > 1 ? pathOf(words.at(-2)) : '', notes: a.filter((x) => x.kind === 'group' && x.name === '[').flatMap((x) => x.args.map((n) => ({ name: n[0]?.name ?? '', items: [], s: 0 }))) };
        });
        const fn = named ?? blockFunction(info, s, block, params);
        if (!named) (info.blocks ??= []).push(fn);
        const open = v.steps.some((x) => x.name === 'AllowAnonymous') || notes.some((n) => /^AllowAnonymous\b/.test(n));
        add(fn, { method: verb.toUpperCase(), path: joined(prefix, path), file: info.file.path, line: info.file.lineAt(step.s), guards: open ? [] : [...guards, ...notes.filter((n) => /^Authorize\b/.test(n))], central: everywhere || open, isOpen: open });
      }
      const equals = seq.findIndex((x) => x.op === '=');
      if (equals > 0 && seq.indexOf(v) > equals && v.steps.some((x) => /^Map(Group)$/.test(x.name))) groups.set(seq.slice(0, equals).findLast((x) => x.kind === 'name').name, { prefix, guards });
      else if (equals < 0 && v.steps.length === 1 && names(v).length) groups.set(v.name, { prefix, guards });
    }
  }
}
