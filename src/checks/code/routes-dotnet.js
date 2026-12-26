// The addresses of ASP.NET apps: controllers and app.MapGet("/x", …).
import { AUTH } from './about.js';
import { functionTrigger, noteArgs, noteText } from './notes.js';
import { blockFunction, joined, pathsIn } from './paths.js';
import { pageRoutes } from './routes-pages.js';
import { codeOf } from './text.js';
import { pathOf, valuesOf } from './trees.js';

const HTTP_NOTE = /^Http(Get|Post|Put|Patch|Delete)(Attribute)?$/;
const FILTER = /^(?:I(?:Async)?(?:Authorization|Action|Resource)Filter|ActionFilterAttribute|AuthorizeAttribute|TypeFilterAttribute|IEndpointFilter)$/;
const ANSWERS = /ActionResult|ViewResult|JsonResult|ContentResult|FileResult|RedirectResult|HttpResponseMessage|IHttpActionResult|PartialViewResult/;

export function dotnetRoutes(app, project, add) {
  const code = app.infos.filter((i) => i.lang === 'csharp').map((i) => i.text).join('\n');
  const everywhere = /Map(?:Controllers\w*|RazorPages|RazorComponents<\w+>)\([^)]*\)\s*(?:\.\w+\(\)\s*){0,4}\.RequireAuthorization\(|new AuthorizeFilter\(|FallbackPolicy\s*=|Filters\.Add\(\s*(?:new\s+)?(?:typeof\()?\w*Authorize/.test(code);
  const guardNotes = (notes) => notes.filter((n) => /Authorize|RequireLogin|ServiceFilter|CustomAuth|ApiKey/.test(n.name)).map(noteText);
  const lineage = (cls, seen = []) => (seen.includes(cls) ? seen : cls.bases.map((b) => app.classes.get(b)?.[0]).filter(Boolean).reduce((all, c) => lineage(c, all), [...seen, cls]));
  // [OrderAccess]: a filter that the app has written itself
  const filtersOf = (notes) => notes.flatMap((n) => {
    const own = [n.name, `${n.name}Attribute`].map((name) => app.classes.get(name)?.[0]).find((c) => c?.info.lang === 'csharp');
    const all = own ? lineage(own) : [];
    return all.some((c) => c.bases.some((b) => FILTER.test(b))) ? all.flatMap((c) => c.methods.filter((m) => m.name !== c.name)) : [];
  });
  for (const info of app.infos) {
    if (info.lang !== 'csharp') continue;
    for (const cls of info.classes) {
      if (/\bHttpTrigger\b/.test(info.text)) for (const fn of cls.methods) {
        const trigger = functionTrigger(info, fn);
        for (const method of trigger?.methods ?? []) add(fn, { method, path: trigger.path, file: info.file.path, line: fn.line, guards: trigger.guards });
      }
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
        const gates = open ? [] : filtersOf([...all.flatMap((c) => c.notes), ...fn.notes]);
        const guards = open ? [] : [...outer, ...guardNotes(fn.notes), ...(gates.some((g) => AUTH.test(codeOf(g))) ? ['login check'] : [])];
        const base = templates[0] ?? (own.length ? '' : `${short}/${/^Index$/.test(fn.name) ? '' : '[action]'}${fn.params.some((p) => p.name === 'id') ? '/{id}' : ''}`);
        for (const path of own.length ? own : ['']) for (const method of new Set(methods)) {
          const full = (/^[~/]/.test(path) ? path.replace(/^~/, '') : joined(base, path)).replace(/\[controller\]/gi, short).replace(/\[action\]/gi, fn.name.replace(/Async$/, ''));
          add(fn, { method, path: full, file: info.file.path, line: fn.line, guards, gates, central: open || everywhere, isOpen: open });
        }
      }
    }
    if (!/\.Map(?:Get|Post|Put|Patch|Delete|Group|Methods)\(/.test(info.text)) continue;
    minimalRoutes(app, info, everywhere, add);
  }
  pageRoutes(app, project, { lineage, guardNotes, everywhere }, add);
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
