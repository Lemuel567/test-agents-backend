// What the address maps of all languages share: joining paths, reading paths from code, and handlers written on the spot.
import { pathOf } from './trees.js';
import { plainOf } from './words.js';

export const GUARD = /auth(?!or(?!i[sz]))|logg?ed|login|signed-?_?in|session|protect|guard|jwt|token|verify|secure|permission|role|admin|passport|ensure|require|acl|restrict|policy|private/i;

export function joined(...parts) {
  const path = `/${parts.filter(Boolean).join('/')}`.replace(/\/{2,}/g, '/');
  return path.length > 1 ? path.replace(/\/$/, '') : path;
}

// Texts that stand for a path: "/users", BASE + "/users", { "/a", "/b" }
export function pathsIn(app, seq, cls = null) {
  const values = seq.filter((x) => x.op === undefined);
  if (values.length === 1 && values[0].kind === 'group') return values[0].args.flatMap((a) => pathsIn(app, a, cls));
  if (values.length === 1 && /^(?:arrayOf|new String)\(\)$/.test(pathOf(values[0]))) return values[0].args.flatMap((a) => pathsIn(app, a, cls));
  let out = '';
  for (const v of values) {
    if (v.kind === 'text') out += v.parts.map((p) => (typeof p === 'string' ? p : '{x}')).join('');
    else {
      const name = v.steps.at(-1)?.name ?? v.name;
      const field = constantOf(app, name, cls);
      if (field === null) return [];
      if (Array.isArray(field)) return field;
      out += field;
    }
  }
  return values.length ? [out] : [];
}

// The text behind a name that never changes, or null.
export function constantOf(app, name, cls) {
  app.constants ??= new Map();
  if (!app.constants.size) {
    app.constants.set('', '');
    for (const info of app.infos) {
      for (const c of info.classes) for (const [key, f] of c.fields) {
        if (!f.value?.length) continue;
        const own = f.value.filter((w) => w.t === 'str').map((w) => plainOf(w));
        const nested = f.value.flatMap((w) => (w.t === 'group' ? w.items.filter((x) => x.t === 'str').map((x) => plainOf(x)) : []));
        const value = nested.length ? nested : own.length === 1 && f.value.length === 1 ? own[0] : null;
        if (value !== null) for (const k of [key, `${c.name}.${key}`]) app.constants.set(k, value);
      }
      for (const s of info.rest?.list ?? []) if (/^(const|var|val)$/.test(s.items[0]?.v ?? '') || info.lang === 'ruby') {
        const at = s.items.findIndex((w) => w.v === '=' || w.v === ':=');
        if (at > 0 && s.items.length === at + 2 && s.items[at + 1].t === 'str') app.constants.set(s.items[at - 1].v, plainOf(s.items[at + 1]));
      }
    }
  }
  return (cls && app.constants.get(`${cls.name}.${name}`)) ?? app.constants.get(name) ?? null;
}

// A handler written where the address is set: r.Get("/x", func(…) { … })
export function blockFunction(info, s, block, params = []) {
  const list = block ? info.statements.slice(block.from, block.to) : [s];
  const cls = info.functions.find((f) => s.index >= f.from && s.index < f.to)?.cls ?? null;
  return { name: '', owner: cls?.name ?? '', cls, params, type: '', notes: [], line: s.line, endLine: s.line, info, head: s, inner: true, isBlock: true, result: null, from: block?.from ?? 0, to: block?.to ?? 0, list };
}
