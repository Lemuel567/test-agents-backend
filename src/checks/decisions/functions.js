// The functions of an app in every language, in one form, for checks that only read their text.
import { readApp } from '../code/index.js';
import { codeOf, startOf } from '../code/text.js';
import { phpPages } from '../project/php-pages.js';
import { textsIn, withoutComments } from '../text/reading.js';
import { asksAdmin, isLoggedIn } from './words.js';

const LONGEST = 30_000; // A function longer than this is data or made by a program.
const known = new WeakMap();

// { file, lang, name, owner, params, text, bare, says, lineAt(index), routes, isOpen, isGuarded, forAdmins }
// says: its name, class, file and addresses. isOpen: a visitor reaches it without logging in.
export function functionsIn(project) {
  if (!known.has(project)) known.set(project, [...inScripts(project), ...inPython(project), ...inPhp(project), ...inOthers(project)].filter((fn) => fn.text.length < LONGEST));
  return known.get(project);
}

const spaced = (name) => name.replace(/([a-z\d])([A-Z])/g, '$1_$2');

function make(file, { name = '', owner = '', params = [], text, lineAt, routes = [], isPage = false, ...more }) {
  const guarded = (r) => r.guards.length > 0 || Boolean(r.handler?.auth) || r.central;
  return {
    file, lang: file.lang, name, owner, params, text, lineAt, routes, isPage, ...more,
    says: [name, owner, isPage ? file.name.replace(/\.\w+$/, '') : '', ...routes.map((r) => r.path)].map(spaced).join(' '),
    isOpen: routes.length > 0 && routes.some((r) => !guarded(r)),
    isGuarded: routes.length > 0 && routes.every(guarded),
    forAdmins: routes.length > 0 && routes.every((r) => r.forAdmins),
    // The same text without what stands in quotes. Values inside "…${name}…" stay.
    get bare() { return (this.withoutTexts ??= blankTexts(text, file.lang)); },
  };
}

const PLACED = { javascript: /\$\{[^{}]*\}/g, typescript: /\$\{[^{}]*\}/g, php: /\{?\$\w+(?:->\w+|\[[^\]]*\])*\}?/g, kotlin: /\$\{[^{}]*\}|\$\w+/g, csharp: /\{[^{}]*\}/g, python: /\{[^{}]*\}/g, ruby: /#\{[^{}]*\}/g };

function blankTexts(text, lang) {
  let out = '';
  let from = 0;
  for (const t of textsIn(text, lang === 'python' || lang === 'java' || lang === 'kotlin' ? ['"""', "'''", '"', "'"] : ['"', "'", '`'], { oneLine: true })) {
    const inner = text.slice(t.index + 1, t.end - 1);
    const before = text.slice(Math.max(0, t.index - 2), t.index);
    const holds = lang === 'javascript' || lang === 'typescript' ? text[t.index] === '`'
      : lang === 'python' ? /f/i.test(before.slice(-1)) || /f.$/i.test(before) && /[rb]$/i.test(before) : lang === 'csharp' ? before.includes('$') : lang === 'php' || lang === 'ruby' || lang === 'kotlin' ? text[t.index] === '"' : false;
    const blank = inner.replace(/[^\n]/g, ' ').split('');
    if (holds) for (const m of inner.matchAll(PLACED[lang])) for (let i = 0; i < m[0].length; i++) blank[m.index + i] = m[0][i];
    out += `${text.slice(from, t.index + 1)}${blank.join('')}`;
    from = t.end - 1;
  }
  return out + text.slice(from);
}

// A function that only holds others, such as module.exports = (app) => { app.get(…); app.post(…) }, is left out for the ones inside.
function outermost(list, routesOf, isHandler) {
  const all = list.toSorted((a, b) => a.from - b.from || b.to - a.to);
  const out = [];
  let end = -1;
  for (let i = 0; i < all.length; i++) {
    const fn = all[i];
    if (fn.from < end) continue;
    let handlers = 0;
    let isHolder = false;
    for (let k = i + 1; k < all.length && all[k].from < fn.to; k++) {
      if (routesOf(all[k]).length) isHolder = true;
      if (isHandler(all[k]) && ++handlers > 1) isHolder = true;
      if (isHolder) break;
    }
    if (isHolder && !routesOf(fn).length) continue;
    out.push(fn);
    end = fn.to;
  }
  return out;
}

function groupBy(list, key) {
  const out = new Map();
  for (const x of list) {
    const k = key(x);
    if (k !== null) out.set(k, [...(out.get(k) ?? []), x]);
  }
  return out;
}

// A file that begins with 'use server': browsers can call everything it exports.
const ACTIONS = /^\s*(?:(?:\/\*(?:[^*]|\*(?!\/)){0,5000}\*\/|\/\/[^\n]*\n)\s*)*['"]use server['"]/;
const isExported = (text, fn) => /\bexport\s+(?:default\s+)?(?:(?:const|let)\s+\w+\s*(?::[^=]{1,80})?=\s*)?$/.test(text.slice(Math.max(0, fn.from - 160), fn.from)) || Boolean(fn.name && new RegExp(`\\bexport\\s*\\{[^}]*\\b${fn.name}\\b`).test(text));

const HANDLER = /^(?:\{\s*)?(?:req|request|ctx|context|c|event)\b/;

function inScripts(project) {
  const out = [];
  const byPlace = groupBy(project.routes ?? [], (r) => (r.handler?.at === undefined ? null : `${r.handler.file}@${r.handler.at}`));
  for (const facts of project.facts?.values() ?? []) {
    const file = project.byPath.get(facts.path);
    if (!file || file.isTest || file.isExample || facts.side === 'browser' || !facts.functions?.length) continue;
    const clean = withoutComments(file.text, file.lang);
    const routesOf = (fn) => byPlace.get(`${file.path}@${fn.from}`) ?? [];
    const isActions = /\.tsx?$|\.jsx?$/.test(file.path) && ACTIONS.test(file.text);
    const add = (fn, isAction) => {
      const text = clean.slice(fn.from, fn.to);
      const routes = isAction ? [{ method: 'POST', path: fn.name, guards: [], isPage: true, handler: { auth: isLoggedIn(text) || asksAdmin(text) } }] : routesOf(fn);
      out.push(make(file, { ...fn, at: fn.from, text, isAction, lineAt: (i) => file.lineAt(fn.from + i), routes }));
    };
    for (const fn of outermost(facts.functions, routesOf, (f) => f.params.length > 0 && f.params.length < 5 && HANDLER.test(f.params[0]))) add(fn, isActions && isExported(file.text, fn));
    // async function save(data) { 'use server'; … } inside a page
    if (!isActions && /['"]use server['"]/.test(file.text)) for (const fn of facts.functions) if (/^[^{]*(?:=>\s*)?\{\s*['"]use server['"]/.test(clean.slice(fn.from, fn.from + 600))) add(fn, true);
  }
  return out;
}

function inPython(project) {
  const out = [];
  const byPlace = groupBy((project.routes ?? []).filter((r) => r.file.endsWith('.py')), (r) => `${r.file}:${r.line}`);
  for (const info of project.pythonFiles?.values() ?? []) {
    if (info.file.isExample) continue;
    const routesOf = (fn) => byPlace.get(`${info.path}:${fn.line}`) ?? [];
    const list = info.functions.map((fn) => ({ fn, line: fn.line, from: fn.start, to: fn.end, params: fn.params }));
    for (const { fn } of outermost(list, routesOf, () => false)) {
      const starts = [];
      let text = '';
      for (const l of info.lines.slice(Math.max(0, fn.start - fn.decorators.length), fn.end)) {
        starts.push([text.length, l.line]);
        text += `${l.code}\n`;
      }
      out.push(make(info.file, { name: fn.name, owner: fn.owner?.name, params: fn.params, text, lineAt: (i) => starts.findLast(([at]) => at <= i)?.[1] ?? fn.line, routes: routesOf(fn) }));
    }
  }
  return out;
}

function inPhp(project) {
  const out = [];
  const byPlace = groupBy((project.routes ?? []).filter((r) => r.of?.info?.lang === 'php'), (r) => `${r.of.info.file.path}:${r.of.line}`);
  const join = (list) => {
    const starts = [];
    let text = '';
    for (const s of list) {
      starts.push([text.length, s.line]);
      text += `${s.code.replace(/^=(?!=)\s*/, 'echo ')}\n`; // <?= $name ?>
    }
    const lineAt = (i) => {
      const [at, line] = starts.findLast(([from]) => from <= i) ?? [0, 1];
      return line + (text.slice(at, i).match(/\n/g)?.length ?? 0);
    };
    return { text, lineAt };
  };
  const pages = new Map(phpPages(project).map((r) => [r.file, r]));
  for (const info of project.phpFiles ?? []) {
    if (info.file.isExample) continue;
    const functions = [...info.functions.values()];
    for (const fn of functions) out.push(make(info.file, { name: fn.name, owner: fn.owner ?? '', params: fn.params, ...join(info.list.slice(fn.start, fn.end + 1)), routes: byPlace.get(`${info.file.path}:${info.list[fn.start].line}`) ?? [] }));
    const rest = info.list.filter((s, i) => !functions.some((fn) => i >= fn.start && i <= fn.end));
    const page = join(rest);
    const known = pages.get(info.file.path)?.handler;
    // A page that only shows a list takes nothing from its visitor.
    if ((known || /\$_(?:POST|GET|REQUEST|COOKIE|SESSION)\b|php:\/\/input/.test(page.text)) && !/\bRoute::/.test(page.text)) {
      const auth = known?.known ? known.auth : /\$_SESSION\b/.test(page.text);
      out.push(make(info.file, { ...page, isPage: true, routes: [{ method: 'ALL', path: `/${info.file.path}`, guards: [], handler: { auth } }] }));
    }
  }
  return out;
}

function inOthers(project) {
  const app = readApp(project);
  const byFunction = groupBy((project.routes ?? []).filter((r) => r.of), (r) => r.of);
  return app.infos.flatMap((info) => (info.file.isPage || info.file.isExample ? [] : [...info.functions.filter((fn) => !fn.inner), ...(info.blocks ?? [])].map((fn) => {
    const start = startOf(fn);
    return make(info.file, { name: fn.name, owner: fn.cls?.name ?? fn.owner ?? '', params: fn.params, text: codeOf(fn), lineAt: (i) => info.file.lineAt(start + i), routes: byFunction.get(fn) ?? [], fn });
  })));
}
