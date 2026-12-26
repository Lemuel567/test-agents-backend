// The addresses of Go servers: net/http, gorilla, chi, gin, echo, fiber and httprouter.
import { ABOUT_LOGIN, hasOtherJob } from '../login-names.js';
import { blockFunction, GUARD, joined, pathsIn } from './paths.js';
import { codeOf } from './text.js';
import { pathOf, valuesOf } from './trees.js';

const VERB = /^(GET|POST|PUT|PATCH|DELETE|Get|Post|Put|Patch|Delete|Any|All|ANY|Handle|HandleFunc|Method|MethodFunc|HandlerFunc|Add)$/;
const ROUTER_TYPE = /Router|Engine|Mux|RouterGroup|Echo|fiber\.(?:App|Router)|IRoutes|Group\b/;
const NOT_A_GUARD = /logg(?:er|ing)|cors|json|recover|metric|gzip|compress|request_?id|timeout|trac(?:e|ing)|header|HandlerFunc|WrapH|WrapF/i;
const isGuard = (name) => GUARD.test(name) && !NOT_A_GUARD.test(name) && !hasOtherJob(name);
// What ends a request instead of passing it on.
const STOPS = /\bAbort\w*\(|\bhttp\.Error\(|\.WriteHeader\(|Redirect\(|[uU]nauthorized|[fF]orbidden|\b(?:30[1237]|40[13])\b|\bpanic\(|HTTPError|NewError\(|\.(?:JSON|String|SendStatus|SendString|Render|HTML|NoContent|XML|Data)\(|\breturn\s*(?:\n|\}|;)|\breturn\s+(?:err|false|nil)\b/;

// In Flamego: {id: /[0-9]+/}, {file: **}, {**}
const PATTERN = /\{(?:(\w+):\s+(?:\*\*|\/(?:[^/{}]|\{[^{}]*\})*\/)[^{}]*|\*\*)\}/g;
const copyOf = ({ prefix, guards, gates }) => ({ prefix, guards: [...guards], gates: [...gates] });

// Some checks only load a session or connect to something, and let everyone through.
function letsAllThrough(fn) {
  const code = codeOf(fn);
  if (!/\bNext\(\)|\.ServeHTTP\(|\bnext\(/.test(code)) return false;
  return !STOPS.test(code) || !ABOUT_LOGIN.test(fn.isBlock ? code : code.slice(code.indexOf('{')));
}

// return withCORS(requireKey(mux)), or Handler: requireLogin(mux): checks in front of the whole router. Name of the router → checks
function checksAround(text) {
  const steps = []; // outer = requireLogin(inner)
  for (const m of text.matchAll(/(?:\breturn\s+|\bHandler:\s*|\bListenAndServe(?:TLS)?\([^()\n]{0,200},\s*|\b(\w*[hH]andler|h|root|app|srv|mux|router|r)\s*:?=\s*)((?:[\w.]+(?:\([^()\n]{0,200}\))?\(\s*){1,8})&?([\w.]+)(?:\(\))?\s*[,)]/g)) {
    steps.push({ outer: m[1] ?? null, names: m[2].split('(').map((x) => x.replace(/^[^)]*\)/, '').trim()).filter(isGuard), inner: m[3].split('.').at(-1) });
  }
  const found = new Map();
  const above = (name, seen) => {
    if (seen.has(name)) return [];
    seen.add(name);
    return steps.filter((s) => s.inner === name).flatMap((s) => [...s.names, ...(s.outer ? above(s.outer, seen) : [])]);
  };
  for (const { inner } of steps.slice(0, 200)) if (!found.has(inner)) found.set(inner, above(inner, new Set()));
  return found;
}

export function goRoutes(app, add) {
  const infos = app.infos.filter((i) => i.lang === 'go');
  const passing = new Map(); // Function → whether it lets everyone through
  const passes = (fn) => passing.get(fn) ?? passing.set(fn, letsAllThrough(fn)).get(fn);
  // The name of a check, when the function is not at hand: it is none when every function of the app with this name lets everyone through.
  const isReal = (name) => {
    const own = (app.byName.get(name.split('.').at(-1)) ?? []).filter((f) => f.info.lang === 'go' && !f.inner);
    return !own.length || !own.every(passes);
  };
  // Handler: requireLogin(routes()) stands in front of everything that routes() adds, also in another file of the package.
  const wrapped = new Map();
  for (const i of infos) for (const [name, all] of checksAround(i.text)) {
    const names = all.filter(isReal);
    if (names.length && new RegExp(`\\b${name}\\(\\)`).test(i.text)) wrapped.set(`${i.package} ${name}`, names);
  }
  const all = infos.flatMap((i) => [...i.functions, ...(i.rest ? [i.rest] : [])]).filter((fn) => /\.(?:GET|POST|PUT|PATCH|DELETE|Get|Post|Put|Patch|Delete|Any|All|Handle|HandleFunc|Method|MethodFunc|Group|Route|Mount|PathPrefix|Use)\(/.test(fn.info.text));
  const given = new Map(); // Function → name of the router → { prefix, guards, gates }. gates: the app's own functions that run first
  const seen = new Set();
  // Functions that get a router from others come last, when it is known what they get.
  for (let round = 0; round < 4; round++) for (const fn of all) walk(fn, null);
  for (const fn of all) walk(fn, add);

  function walk(fn, report) {
    const { info } = fn;
    const routers = new Map(given.get(fn) ?? []);
    const start = routers.get('*') ?? { prefix: '', guards: wrapped.get(`${info.package} ${fn.name}`) ?? [], gates: [] };
    const back = []; // What a name meant before the block of r.Route("/x", func(r chi.Router) { … })
    const types = new Map(fn.params.map((p) => [p.name, p.type]));
    const list = fn.list ?? info.statements.slice(fn.from, fn.to);
    const around = list.length ? checksAround(info.text.slice(list[0].start, list.at(-1).end)) : new Map();
    for (const s of list) {
      while (back.length && s.index >= back.at(-1).until) {
        const b = back.pop();
        if (b.old) routers.set(b.name, b.old); else routers.delete(b.name);
      }
      const seq = valuesOf(s, info);
      seq.forEach((v, k) => {
        if (v.op !== undefined || v.kind !== 'name') return;
        const at = chain(v, s, report);
        if (at.isRouter && seq[k - 1] && /^(:=|=)$/.test(seq[k - 1].op ?? '')) {
          const target = seq.slice(0, k - 1).find((x) => x.op === undefined);
          if (target?.kind === 'name') routers.set(target.steps.length ? pathOf(target) : target.name, copyOf(at));
        }
      });
    }

    // Checks, and other functions that run before the handler, such as one that loads the record.
    function runsFirst(at, list, s) {
      for (const a of list) {
        const own = a[0]?.op === 'func' ? unwrap(a, s).target : targetsOf(a)[0];
        at.guards.push(...guardNames(a));
        if (own?.isBlock && /\bNext\(\)|\.ServeHTTP\(|\bnext\(/.test(codeOf(own)) && !passes(own)) at.guards.push('login check');
        if (own) at.gates.push(own);
      }
    }

    function routerOf(name) {
      return routers.get(name) ?? null;
    }

    function chain(v, s, out) {
      // The router can also be a field: s.router.HandleFunc(…)
      let from = 0;
      let known = routerOf(v.name);
      for (let n = 1; n <= v.steps.length && !v.steps[n - 1].args && !v.steps[n - 1].index; n++) {
        from = n;
        known = routerOf(pathOf(v, n)) ?? known;
      }
      if (v.args) for (const target of app.find(v, 0, fn, (n) => types.get(n) ?? '')) hand(target, v.args, s);
      const at = { ...copyOf(known ?? start), isRouter: false };
      for (let n = from; n < v.steps.length; n++) {
        const step = v.steps[n];
        const { args } = step;
        if (!args) continue;
        const text = args[0] ? pathsIn(app, args[0])[0] : undefined;
        const isPath = text !== undefined && (text === '' || /^[/*]/.test(text));
        const closure = args.find((a) => a[0]?.op === 'func' && a.some((x) => x.kind === 'group' || x.kind === 'block'));
        if (/^(Group|Route|Party|Namespace|Version)$/.test(step.name) && (isPath || closure)) {
          if (isPath) at.prefix = joined(at.prefix, text);
          runsFirst(at, args.slice(isPath ? 1 : 0).filter((a) => a !== closure), s);
          at.isRouter = true;
          const block = closure?.find((x) => x.kind === 'block')?.block;
          // m.Group("/orders", func() { m.Get(…) }, reqLogin()): inside, the same name has the new path and checks.
          const name = closure?.find((x) => x.kind === 'group')?.args[0]?.[0]?.name ?? pathOf(v, n);
          if (block) {
            back.push({ name, old: routers.get(name), until: block.to });
            routers.set(name, copyOf(at));
          }
        } else if (step.name === 'Combo' && isPath) { // f.Combo("/keys/{id}", check).Get(show).Delete(remove)
          at.combo = args[0];
          runsFirst(at, args.slice(1), s);
        } else if (at.combo && VERB.test(step.name)) register({ ...step, args: [at.combo, ...args] }, v, n, at, s, out);
        else if (step.name === 'PathPrefix' && isPath) at.prefix = joined(at.prefix, text);
        else if (step.name === 'Subrouter') at.isRouter = true;
        else if (step.name === 'With') runsFirst(at, args, s);
        else if (step.name === 'Use') {
          const name = pathOf(v, n);
          const own = routers.get(name) ?? copyOf(at);
          runsFirst(own, args, s);
          routers.set(name, own);
        } else if (step.name === 'Mount' && isPath && args[1]) {
          for (const target of targetsOf(args[1])) give(target, '*', { ...copyOf(at), prefix: joined(at.prefix, text) });
        } else if (VERB.test(step.name) && args.length > 1) register(step, v, n, at, s, out);
        else for (const target of app.find(v, n + 1, fn, (x) => types.get(x) ?? '')) hand(target, args, s);
      }
      return at;
    }

    // users.Register(v1.Group("/users")): that function gets a router with a prefix.
    function hand(target, args, s) {
      target.params.forEach((p, i) => {
        if (!ROUTER_TYPE.test(p.type) || !args[i]) return;
        const v = args[i].find((x) => x.op === undefined);
        if (v?.kind !== 'name') return;
        const at = chain(v, s, null);
        give(target, p.name, copyOf(at));
      });
    }

    function register(step, v, n, at, s, out) {
      let { args } = step;
      let method = step.name.toUpperCase();
      if (/^(Handle|Method|MethodFunc|Add)$/.test(step.name) && args.length > 2) { // r.Handle("GET", "/x", handler)
        method = pathsIn(app, args[0])[0]?.toUpperCase() ?? 'ALL';
        args = args.slice(1);
      } else if (/^(Any|All|ANY|Handle|HandleFunc|HandlerFunc)$/.test(step.name)) method = 'ALL';
      let text = pathsIn(app, args[0] ?? [])[0];
      const own = /^(GET|POST|PUT|PATCH|DELETE)\s+(\S*)$/.exec(text ?? '');
      if (own) [, method, text] = own;
      if (text === undefined || (text !== '' && !/^[/*]/.test(text))) return;
      const asked = v.steps.slice(n + 1).find((x) => x.name === 'Methods' && x.args);
      const methods = asked ? asked.args.flatMap((a) => pathsIn(app, a)).filter((m) => /^(GET|POST|PUT|PATCH|DELETE)$/i.test(m)).map((m) => m.toUpperCase()) : [method];
      if (!asked && method === 'ALL') { // The handler itself asks for the method.
        const target = args.slice(1).flatMap(targetsOf)[0];
        const code = target ? info.text && target.info.text.slice(target.head?.start ?? 0, target.info.statements[target.to - 1]?.end ?? 0) : '';
        const m = [...code.matchAll(/Method\s*(?:!=|==)\s*(?:http\.Method|")(Get|Post|Put|Patch|Delete|GET|POST|PUT|PATCH|DELETE)/g)].map((x) => x[1].toUpperCase());
        if (m.length === 1) methods.splice(0, 1, m[0]);
      }
      if (!out) return;
      const rest = args.slice(1);
      let handler = null;
      const guards = [...at.guards, ...[v, ...v.steps.slice(0, n)].flatMap((x) => around.get(x.name) ?? []).filter(isReal)];
      const gates = [...at.gates];
      for (const a of rest) {
        const { target, wrappers } = unwrap(a, s);
        if (target) gates.push(target);
        const names = wrappers.filter((x) => isGuard(x) && isReal(x));
        if (target && (!handler || !GUARD.test(target.name))) {
          if (handler?.name && isGuard(handler.name) && !passes(handler)) guards.push(handler.name);
          handler = target;
        } else if (target?.name && isGuard(target.name)) guards.push(...(passes(target) ? [] : [target.name]));
        else if (!target) names.push(...guardNames(a));
        guards.push(...names);
      }
      const line = info.file.lineAt(step.s);
      for (const m of methods.length ? methods : ['ALL']) {
        const path = joined(at.prefix, text).replace(/\/\{\$\}$/, '').replace(PATTERN, (all, name) => (name ? `{${name}}` : '{path}'));
        const key = `${m} ${path} ${info.file.path}:${line}`;
        if (seen.has(key)) continue;
        seen.add(key);
        out(handler, { method: m, path, file: info.file.path, line, guards: [...new Set(guards)], gates: [...new Set(gates)].filter((f) => f !== handler) });
      }
    }

    // auth(logging(handler)) → handler, with the names around it
    function unwrap(a, s) {
      const wrappers = [];
      let list = a;
      for (let depth = 0; depth < 8; depth++) {
        const closure = list[0]?.op === 'func' ? list.find((x) => x.kind === 'block') : null;
        if (closure) {
          const params = list.find((x) => x.kind === 'group')?.args.map((p) => ({ name: p[0]?.name ?? '', type: p.slice(1).map((x) => (x.kind === 'name' ? pathOf(x) : x.op ?? '')).join(''), notes: [] })) ?? [];
          const own = blockFunction(info, s, closure.block, params);
          return { target: own, wrappers };
        }
        const v = list.find((x) => x.op === undefined);
        if (!v || v.kind !== 'name') return { target: null, wrappers };
        const last = v.steps.at(-1) ?? v;
        const found = targetsOf(list);
        if (!last.args) return { target: found[0] ?? null, wrappers };
        const inner = last.args.find((x) => x[0]?.op === 'func' || targetsOf(x).length || x.find((y) => y.op === undefined && (y.steps?.at(-1) ?? y).args));
        // handler() returns the function that answers.
        if (!inner && found.length) return { target: found[0], wrappers };
        wrappers.push(last.name);
        if (!inner) return { target: null, wrappers };
        list = inner;
      }
      return { target: null, wrappers };
    }

    function targetsOf(a) {
      const v = a.find((x) => x.op === undefined);
      if (!v || v.kind !== 'name') return [];
      const last = v.steps.at(-1) ?? v;
      const on = v.steps.length ? v.steps.at(-2)?.name ?? v.name : null;
      const list = (app.byName.get(last.name) ?? []).filter((f) => f.info.lang === 'go' && !f.inner);
      if (!on) return list.filter((f) => !f.owner && f.info.package === info.package).slice(0, 1);
      const direct = list.filter((f) => !f.owner && f.info.package === on);
      if (direct.length) return direct.slice(0, 1);
      const type = (types.get(on) ?? '').replace(/^\*/, '').split('.').at(-1);
      const own = list.filter((f) => f.owner && (f.owner === type || (on === fn.head?.items?.[1]?.items?.[0]?.v && f.owner === fn.owner)));
      return own.length ? own.slice(0, 1) : list.filter((f) => f.owner).length === 1 ? list.filter((f) => f.owner) : list.filter((f) => f.owner && f.info.package === info.package).slice(0, 1);
    }

    function guardNames(a) {
      const v = a.find((x) => x.op === undefined);
      if (!v) return [];
      const name = v.kind === 'name' ? pathOf(v).replace(/\(\)$/, '') : '';
      const own = targetsOf(a)[0];
      return isGuard(name) && !(own && passes(own)) ? [name] : [];
    }

    function give(target, name, router) {
      const own = given.get(target) ?? given.set(target, new Map()).get(target);
      if (!own.has(name)) own.set(name, router);
    }
  }
}
