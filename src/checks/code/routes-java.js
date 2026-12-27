// The addresses of Spring, JAX-RS, Micronaut, servlets, Ktor, Javalin, Spark and Vert.x.
import { AUTH } from './about.js';
import { functionTrigger, noteArgs, noteText } from './notes.js';
import { blockFunction, GUARD, joined, pathsIn } from './paths.js';
import { interceptorsIn, isCovered } from './spring-interceptors.js';
import { settingsList } from './spring-settings.js';
import { modulesOf } from './java-modules.js';
import { each, pathOf, valuesOf } from './trees.js';

const VERBS = { __proto__: null, GetMapping: 'GET', PostMapping: 'POST', PutMapping: 'PUT', PatchMapping: 'PATCH', DeleteMapping: 'DELETE', GET: 'GET', POST: 'POST', PUT: 'PUT', PATCH: 'PATCH', DELETE: 'DELETE', Get: 'GET', Post: 'POST', Put: 'PUT', Patch: 'PATCH', Delete: 'DELETE' };
const JAVA_GUARD = /^(PreAuthorize|PostAuthorize|Secured|RolesAllowed|Authenticated|RequiresAuthentication|RequiresRoles|RequiresPermissions|RequiresUser|SaCheck\w+|LoginRequired|NeedLogin|Auth\w*)$/;

export function javaRoutes(app, project, add) {
  const { moduleOf, reachable } = modulesOf(project);
  const allRules = securityRules(app, project, () => true);
  // One project can hold several apps. The rules of the shop say nothing about the back office, unless both use the same module for them.
  const perModule = (all, read) => {
    const known = new Map();
    return (path) => {
      const name = moduleOf(path);
      if (!known.has(name)) {
        const own = reachable(name);
        const some = own ? read((p) => own.has(moduleOf(p))) : [];
        known.set(name, some.length ? some : all);
      }
      return known.get(name);
    };
  };
  const rulesOf = perModule(allRules, (isOwn) => securityRules(app, project, isOwn));
  const readGates = (isOwn) => interceptorsIn(app, project, antPattern, isOwn);
  const gatesOf = perModule(readGates(() => true), readGates);
  const isFilter = (bases) => app.infos.some((i) => /java|kotlin/.test(i.lang) && i.classes.some((c) => c.bases.some((b) => bases.test(b)) && AUTH.test(i.text.slice(0, 20_000)) && !/logg|cors|encod/i.test(c.name)));
  const hasOtherFilter = isFilter(/^(Filter|OncePerRequestFilter|GenericFilterBean|WebFilter|ContainerRequestFilter|HttpServerFilter|HttpFilter)$/);
  const hasFilter = hasOtherFilter || isFilter(/^HandlerInterceptor\w*$/);
  const starter = /spring-boot-starter-security/.test(project.all.filter((f) => /(^|\/)(pom\.xml|build\.gradle(\.kts)?)$/.test(f.path)).map((f) => f.text).join('\n'));
  const everywhere = !allRules.length && (hasFilter || starter);
  const guardsFor = (method, path, file) => {
    const rules = rulesOf(file.path);
    let isUnsure = false;
    for (const rule of rules) {
      if ((rule.method && rule.method !== method) || !(rule.any || rule.paths.some((p) => p.test(path)))) continue;
      // Nobody can tell which addresses this rule is about. The next one says what holds for all others.
      if (rule.unknown) isUnsure = true;
      else return rule.open ? { guards: [], central: true, isOpen: !isUnsure } : { guards: [rule.role ? `role check (${rule.role})` : 'login check'], central: isUnsure };
    }
    const gates = gatesOf(file.path);
    const covers = gates.filter((g) => g.asksLogin && isCovered(g, path));
    if (covers.some((g) => !g.isUnsure)) return { guards: ['login check'], central: isUnsure };
    // Every check says for which addresses it is, and none is for this one.
    if (!isUnsure && !rules.length && !covers.length && !hasOtherFilter && gates.some((g) => g.asksLogin) && !gates.some((g) => g.isUnsure)) return { guards: [], central: false };
    return { guards: [], central: isUnsure || (hasFilter && !rules.length) };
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
        const trigger = functionTrigger(info, fn);
        for (const method of trigger?.methods ?? []) add(fn, { method, path: trigger.path, file: info.file.path, line: fn.line, guards: trigger.guards });
        const mapped = fn.notes.filter((n) => VERBS[n.name] || n.name === 'RequestMapping');
        if (mapped.length) {
          const note = mapped[0];
          const args = noteArgs(note, lang);
          const own = [...args.filter((a) => !a.label || /^(value|path|uri)$/.test(a.label)), ...fn.notes.filter((n) => n.name === 'Path').flatMap((n) => noteArgs(n, lang))].flatMap((a) => pathsIn(app, a, cls));
          const asked = args.find((a) => a.label === 'method');
          const methods = VERBS[note.name] ? [VERBS[note.name]] : asked ? [...info.text.slice(asked.s, asked.e).matchAll(/\b(GET|POST|PUT|PATCH|DELETE)\b/g)].map((m) => m[1]) : ['ALL'];
          const guards = [...outer, ...fn.notes.filter((n) => JAVA_GUARD.test(n.name)).map(noteText), ...(fn.params.some((p) => p.notes.some((n) => n.name === 'Auth')) ? ['@Auth'] : [])]; // Dropwizard: mine(@Auth User user)
          const open = fn.notes.some((n) => n.name === 'PermitAll' || n.name === 'AnonymousAllowed' || (n.name === 'PreAuthorize' && /\b(?:permitAll|isAnonymous)\b/.test(noteText(n))));
          for (const a of top.length ? top : ['']) for (const b of own.length ? own : ['']) for (const method of methods) {
            const path = joined(a, b);
            const more = guardsFor(method, path, info.file);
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
    if (/io\.vertx/.test(info.text)) vertxRoutes(app, info, add);
    if (!/io\.ktor|io\.javalin|spark\.Spark|static spark/.test(info.text)) continue;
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
      const fn = block || !step.args[1] ? blockFunction(info, s, block) : handlerIn(app, info, step.args.at(-1)) ?? blockFunction(info, s, null);
      add(fn, { method: step.name.toUpperCase(), path: joined(...around, own[0]), file: info.file.path, line: s.line, guards, central: /\.(before|beforeMatched)\(/.test(info.text) && AUTH.test(info.text) });
    }
  }
}

// OrderController::delete, this::remove, new DeleteHandler(), or a name for one of these
function handlerIn(app, info, seq) {
  const v = seq?.length === 1 ? seq[0] : null;
  if (!v || v.op !== undefined) return null;
  const methodsOf = (name) => (app.classes.get(name) ?? []).flatMap((c) => c.methods);
  if (v.kind === 'new') return methodsOf(v.name).find((m) => /^(?:handle|invoke|accept|call)$/.test(m.name)) ?? null;
  const name = v.steps?.at(-1)?.name;
  if (v.kind !== 'name' || !name || v.steps.at(-1).args) return null;
  if (v.name === 'this') return info.classes.flatMap((c) => c.methods).find((m) => m.name === name) ?? null;
  const own = methodsOf(v.name).find((m) => m.name === name);
  const list = app.byName.get(name) ?? [];
  return own ?? list.find((m) => m.owner.toLowerCase() === v.name.toLowerCase()) ?? (list.length === 1 ? list[0] : null);
}

// Vert.x: router.delete("/orders/:id").handler(auth).handler(this::remove), after router.route("/api/*").handler(JWTAuthHandler.create(jwt))
const NO_CHECK = /^\s*(?:Session|Body|Static|Cors|Logger|Timeout|CSRF|Favicon|Error|Response\w*)Handler\b/;
function vertxRoutes(app, info, add) {
  const wide = []; // Checks for every address below a path
  for (const s of info.statements) {
    const v = valuesOf(s, info).find((x) => x.op === undefined && x.kind === 'name' && x.steps.some((y) => /^(?:blockingH|h)andler$/.test(y.name)));
    const at = v ? v.steps.findIndex((x) => /^(?:get|post|put|patch|delete|route)$/.test(x.name) && x.args) : -1;
    if (at < 0) continue;
    const { name, args } = v.steps[at];
    const handlers = v.steps.slice(at + 1).filter((x) => /^(?:blockingH|h)andler$/.test(x.name) && x.args?.[0]).map((x) => x.args[0]);
    const textOf = (seq) => info.text.slice(seq.s, seq.e);
    const guards = handlers.map(textOf).filter((t) => !t.includes('->') && GUARD.test(t) && !NO_CHECK.test(t)).map((t) => t.slice(0, 50));
    const asked = name === 'route' ? /HttpMethod\.(\w+)/.exec(args.map(textOf).join(' '))?.[1] : name.toUpperCase();
    const path = args.length ? pathsIn(app, args.at(-1))[0] ?? '' : '';
    if (!asked && (guards.length || !s.items.some((w) => w.t === 'block'))) {
      if (guards.length) wide.push({ path: path.replace(/\*$/, '').replace(/\/$/, ''), guards });
      continue;
    }
    const block = s.items.findLast((w) => w.t === 'block');
    const last = handlers.at(-1);
    const fn = last && !textOf(last).includes('->') ? handlerIn(app, info, last) : null;
    const before = wide.filter((w) => path === w.path || path.startsWith(`${w.path}/`)).flatMap((w) => w.guards);
    add(fn ?? blockFunction(info, s, block ?? null), { method: asked ?? 'ALL', path, file: info.file.path, line: s.line, guards: [...before, ...guards.filter((g) => !last || g !== textOf(last).slice(0, 50))] });
  }
}

const antPattern = (text) => new RegExp(`^${text.replace(/[.+^$()|[\]\\]/g, '\\$&').replace(/\/\*\*$/, '\u0002').replace(/\*\*/g, '\u0001').replace(/\*/g, '[^/]*').replace(/\{[^{}]*\}/g, '[^/]*').replace(/\?/g, '.').replaceAll('\u0002', '(?:/.*)?').replaceAll('\u0001', '.*')}/?$`);

// .requestMatchers("/login").permitAll().anyRequest().authenticated()
function securityRules(app, project, isOwn) {
  const out = [];
  for (const info of app.infos) {
    if (!/^(java|kotlin)$/.test(info.lang) || !isOwn(info.file.path) || !/authorizeRequests|authorizeHttpRequests|authorizeExchange|\.ignoring\(\)/.test(info.text)) continue;
    for (const s of info.statements) {
      each(valuesOf(s, info), (v) => {
        let matcher = null;
        const steps = v.kind === 'name' && v.args ? [v, ...v.steps] : v.steps;
        for (const step of steps) {
          if (/^(?:ant|mvc|regex|request|path|security)Matchers?$/.test(step.name) && step.args) {
            const codes = step.args.map((a) => info.text.slice(a.s, a.e));
            const paths = step.args.flatMap((a, i) => (a.length === 1 && a[0].kind === 'new' ? a[0].args.flatMap((x) => pathsIn(app, x)) : /HttpMethod/.test(codes[i]) ? [] : pathsIn(app, a)));
            if (!paths.length) paths.push(...codes.filter((c) => !/HttpMethod/.test(c)).flatMap((c) => settingsList(app, project, info, s, c, isOwn) ?? []));
            const method = codes.map((c) => /HttpMethod\.(\w+)/.exec(c)?.[1]).find(Boolean) ?? null;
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
  // Spring asks anyRequest() last. Here it can come first, because a rule inside a loop is read after the code around it.
  const isLast = (r) => r.any && !r.unknown && !r.method;
  return [...out.filter((r) => !isLast(r)), ...out.filter(isLast)];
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
