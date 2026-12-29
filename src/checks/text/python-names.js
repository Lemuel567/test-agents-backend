// The names under which links find an address: url_for("notes") in Flask, {% url 'notes' %} in Django.
import { named, text } from './python-about.js';
import { isInText, lineIn } from './python-code.js';
import { callsIn, splitArguments } from './reading.js';

const DECORATES = /^@([\w.]+)\.(route|get|post|put|patch|delete|api_route)\(/;
const LIST_OF_WORDS = /^[[({]\s*(?:["']\w+["'][\s,]*)*[\])}]$/;

/** What stands above a function: [{ router, path, methods, endpoint, more }]. methods is null when only the running app knows them. */
export function addressesOf(fn) {
  return (fn.addresses ??= fn.decorators.flatMap((d) => {
    const [, router, kind] = DECORATES.exec(d) ?? [];
    const args = router && callsIn(d.slice(1), /./)[0]?.args;
    if (!args) return [];
    const listed = named(args, 'methods');
    const words = listed === null ? ['GET'] : LIST_OF_WORDS.test(listed) ? listed.match(/\w+/g) ?? [] : null;
    return [{
      router, path: text(args[0]) ?? text(named(args, 'rule')) ?? text(named(args, 'path')), endpoint: named(args, 'endpoint'),
      methods: /route$/.test(kind) ? words && new Set(words.map((w) => w.toUpperCase())) : new Set([kind.toUpperCase()]),
      more: args.some((a) => /^(?:defaults|host|subdomain|redirect_to|websocket)\s*=|^\*\*/.test(a)),
    }];
  }));
}

export const isFlask = (info) => /\b(?:flask|quart)\b/i.test(info.file.text);

/**
 * Every address of a Flask app by its name: { names: Map(name → [{ info, fn, path, methods }]), blueprints: Set, isOpen }.
 * isOpen: some names only appear when the app runs.
 */
export function flaskNames({ files, resolve }, { homeOf, mounts }) {
  const names = new Map();
  const known = new Map(); // "file#variable" → the name of a blueprint
  let isOpen = false;
  const infos = [...files.values()].filter((i) => isFlask(i) && !i.file.isExample);
  for (const info of infos) for (const l of info.lines) {
    if (!/Blueprint\(/.test(l.code)) continue;
    const variable = /^\s*(?:self\.)?(\w+)\s*(?::[^=]+)?=/.exec(l.bare)?.[1];
    const made = callsIn(l.code, /(?:^|\.)Blueprint$/)[0];
    if (variable && made) known.set(`${info.path}#${variable}`, text(made.args[0]) ?? text(named(made.args, 'name')));
  }
  // "admin." or "shop.admin."
  const prefixes = (key, seen = []) => {
    const own = known.get(key);
    const up = seen.includes(key) || seen.length > 5 ? [] : (mounts.get(key) ?? []).flatMap((m) => prefixes(m.by, [...seen, key]).map((p) => (own === undefined ? p : `${p}${m.name ?? own}.`)));
    return up.length ? up : [own === undefined ? '' : `${own}.`];
  };
  const add = (info, router, name, entry) => {
    if (name === null) isOpen = true;
    else for (const p of prefixes(homeOf(info, router))) names.set(p + name, [...(names.get(p + name) ?? []), { info, ...entry }]);
  };
  for (const info of infos) {
    if (/\b(?:flask_restx|flask_restplus|flask_classful|flask_appbuilder|connexion|flask_openapi3)\b/.test(info.file.text)) isOpen = true;
    for (const fn of info.functions) for (const a of addressesOf(fn)) add(info, a.router, a.endpoint === null ? fn.name : text(a.endpoint), { ...a, fn });
    for (const l of info.lines) {
      for (const c of callsIn(l.code, /\.(?:add_url_rule|add_resource|endpoint)$/)) {
        const kind = c.name.split('.').at(-1);
        const router = c.name.slice(0, -kind.length - 1);
        const given = text(named(c.args, 'endpoint'));
        if (kind === 'endpoint') add(info, router, text(c.args[0]), {});
        else if (kind === 'add_resource') add(info, router, given ?? (/^[\w.]+$/.test(c.args[0] ?? '') ? c.args[0].split('.').at(-1).toLowerCase() : null), {});
        else {
          const view = named(c.args, 'view_func') ?? c.args[2] ?? '';
          const made = callsIn(view, /\.as_view$/)[0];
          const target = /^[\w.]+$/.test(view) ? resolve(info, null, view) : null;
          add(info, router, given ?? text(c.args[1]) ?? (made ? text(made.args[0]) : target?.fn.name ?? null), { fn: target?.fn, path: text(c.args[0]) ?? text(named(c.args, 'rule')) });
        }
      }
      // app.route("/notes")(notes)
      const direct = /\.(?:route|get|post)\((?:[^()]|\([^()]*\))*\)\(\s*([\w.]+)\s*\)/.exec(l.code);
      if (direct) names.set(direct[1].split('.').at(-1), [{ info }]);
    }
  }
  return { names, isOpen, blueprints: new Set([...names.keys()].filter((n) => n.includes('.')).map((n) => n.slice(0, n.lastIndexOf('.')))) };
}

// What the packages of Django bring along: include("django.contrib.auth.urls")
const READY = { 'django.contrib.auth.urls': 'login logout password_change password_change_done password_reset password_reset_done password_reset_confirm password_reset_complete' };

/**
 * Every address of a Django app by its name: { names: Map(name → [{ info, line, pattern, view }]), spaces, folders, outside, isOpen }.
 * spaces: what may stand in front of a colon. folders: apps that have addresses. outside: something from a package is plugged in without a name.
 */
export function djangoNames({ files, find }) {
  const lists = new Map(); // The files with addresses
  const out = { names: new Map(), spaces: new Set(['admin']), folders: new Map(), outside: false, hasRouter: false, isOpen: false, lists };
  const infos = [...files.values()].filter((i) => !i.file.isExample && /\bdjango\b|\brest_framework\b/.test(i.file.text) && /\b(?:path|re_path|url)\(/.test(i.file.text));
  const fileOf = (info, module) => {
    const target = find({ dir: '' }, module) ?? find(info.file, module);
    const end = `${module.replaceAll('.', '/')}.py`;
    return target?.path ?? [...files.keys()].find((p) => p === end || p.endsWith(`/${end}`)) ?? null;
  };
  for (const info of infos) {
    const own = { info, space: /^app_name[ \t]*(?::[^=\n]+)?=[ \t]*["'](\w+)["']/m.exec(info.file.text)?.[1] ?? null, paths: [], includes: [] };
    lists.set(info.path, own);
    const folder = info.file.dir.split('/').at(-1);
    if (folder && info.file.name === 'urls.py') out.folders.set(folder, own);
    for (const l of info.lines) {
      if (/\.register\(/.test(l.code)) out.hasRouter = true;
      if (l.isCut) out.isOpen = true; // A list that is too long to be read to its end
      const calls = callsIn(l.code, /^(?:path|re_path|url)$/).filter((c) => !isInText(l, c.index));
      for (const c of calls) {
        const line = lineIn(l, c.index);
        const around = calls.findLast((o) => o.index < c.index && o.end >= c.end) ?? null; // path("api/", include([path("notes/", …)]))
        const name = named(c.args, 'name') ?? (c.args.length === 4 ? c.args[3] : null);
        const view = c.args[1] ?? '';
        const included = callsIn(view, /(?:^|\.)include$/)[0];
        if (name !== null && text(name) === null) out.isOpen = true;
        if (!included) own.paths.push({ info, line, around, name: text(name), pattern: text(c.args[0]), view, isRegex: c.name !== 'path', more: c.args[2] !== undefined && !/^name\s*=/.test(c.args[2]), args: c.args });
        else own.includes.push(readInclude(info, included, line, text(c.args[0])));
      }
    }
  }
  function readInclude(info, { args }, line, pattern) {
    const [what, second] = /^\(/.test(args[0] ?? '') ? splitArguments(args[0].slice(1, -1)) : [args[0] ?? ''];
    const module = text(what);
    const space = text(named(args, 'namespace'));
    const to = module ? fileOf(info, module) : info.imports.get(what)?.path ?? null;
    return { line, pattern, module, to, what, spaces: [space, text(second)].filter(Boolean), isOwn: !module && !to };
  }
  // Where a file is plugged in, and what stands in front of its names there: "" or "notes:"
  const inFront = (path, seen = []) => {
    const own = lists.get(path);
    const found = [...lists.values()].flatMap((by) => by.includes.filter((i) => i.to === path).map((i) => ({ by, i })));
    if (!found.length || seen.includes(path)) return [own.space ? `${own.space}:` : ''];
    return found.flatMap(({ by, i }) => {
      const spaces = [...new Set([...i.spaces, own.space].filter(Boolean))];
      return inFront(by.info.path, [...seen, path]).flatMap((up) => (spaces.length ? spaces.map((s) => `${up}${s}:`) : [up]));
    });
  };
  for (const [path, own] of lists) {
    for (const front of new Set(inFront(path))) {
      if (front) out.spaces.add(front.slice(0, -1));
      for (const p of own.paths) if (p.name) out.names.set(front + p.name, [...(out.names.get(front + p.name) ?? []), p]);
    }
    for (const i of own.includes) {
      for (const s of i.spaces) out.spaces.add(s);
      if (i.isOwn && !/\.urls$/.test(i.what) && !/^\[|^\w+$/.test(i.what)) out.isOpen = true;
      if (!i.module || i.to) continue;
      const ready = READY[i.module];
      for (const n of ready?.split(' ') ?? []) out.names.set(n, []);
      // allauth makes more names for every company that people can sign in with.
      if ((!ready || /^allauth\b/.test(i.module)) && !i.spaces.length) out.outside = true;
    }
  }
  return out;
}
