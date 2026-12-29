// What all PHP files of an app know together: their functions and classes, which file loads which, and what the variables of a page hold.
import { readFileSync } from 'node:fs';
import { entryOf, parsePhp, walkPhp } from './php-tree.js';
import { readScopes } from './php-scopes.js';
import { valueOf } from './php-values.js';
import { HEADS, isAlways, NEEDS_SESSION } from './php-paths.js';

const MANY_FILES = 1500; // Beyond that, what is handed from file to file takes too much memory.

// --- PHP's own functions: name → { least, most, fills: which values it changes }
let ownList = null;
const phpList = () => (ownList ??= readPhpList(readFileSync(new URL('./php-functions.txt', import.meta.url), 'utf8')));

/** Reads php-functions.txt. Git on Windows may have given its lines other ends. */
export function readPhpList(text) {
  const [functions, classes, classNames] = text.replace(/\r\n?/g, '\n').split('\n\n');
  const read = (word) => {
    const [name, least, most, fills] = word.split(':');
    return [name, { least: Number(least), most: most === '+' ? Infinity : Number(most), fills: fills ? fills.split(',').map((x) => ({ from: parseInt(x, 10), all: x.endsWith('+') })) : [] }];
  };
  return {
    classNames: new Set(classNames.trim().split(/\s+/).map((n) => n.toLowerCase())),
    functions: new Map(functions.split(/\s+/).map(read)),
    classes: new Map(classes.trim().split('\n').map((row) => {
      const [name, ...parts] = row.split(' ');
      return [name.toLowerCase(), { name, methods: new Map(parts.filter((p) => !p.startsWith('$')).map((p) => { const [n, is] = read(p); return [n.toLowerCase(), { ...is, name: n }]; })), fields: new Set(parts.filter((p) => p.startsWith('$')).map((p) => p.slice(1))) }];
    })),
  };
}
export const phpFunction = (name) => phpList().functions.get(name) ?? null;
export const phpFunctionNames = () => phpList().functions.keys();
export const phpClass = (name) => phpList().classes.get(String(name).toLowerCase()) ?? null;
export const isPhpClass = (name) => phpList().classNames.has(name.toLowerCase());
export const fills = (is, index) => is.fills.some((f) => f.from === index || (f.all && index >= f.from));

/** Reads every PHP file once and keeps only what other files need to know about it. */
export function createPhpWorld(files, project, guard) {
  const infos = [];
  const mistakes = new Map(); // file → what parsePhp() gave
  const isSmall = files.length <= MANY_FILES;
  for (const file of files) {
    guard.run(file.path, () => {
      const parsed = parsePhp(file);
      if (!parsed?.tree) return void (parsed && mistakes.set(file, parsed));
      infos.push(summary(file, readScopes(parsed.tree), isSmall));
    });
  }
  const byPath = new Map(infos.map((i) => [i.file.path, i]));
  const byFunction = new Map();
  const byMethod = new Map();
  const byClass = new Map();
  const calls = new Map();
  const constants = new Set();
  const fixedTexts = new Map(); // DB_USER → [{ text, line, file }]
  const asksFor = new Set();
  const globalsSet = new Set();
  const add = (map, key, value) => (map.get(key) ?? map.set(key, []).get(key)).push(value);
  for (const info of infos) {
    for (const fn of info.functions) add(fn.cls || fn.owner ? byMethod : byFunction, fn.name.toLowerCase(), fn);
    for (const cls of info.classes) if (cls.full) add(byClass, cls.full.toLowerCase(), cls);
    for (const c of info.calls) add(calls, c.key, c);
    for (const c of info.constants) constants.add(c);
    for (const t of info.fixedTexts) add(fixedTexts, t.name, { ...t, file: info.file.path });
    for (const f of info.asksFor) asksFor.add(f);
    for (const g of info.globalsSet) globalsSet.add(g);
  }
  for (const info of infos) info.calls = null;

  // --- Which file loads which
  const paths = [...byPath.keys()];
  for (const info of infos) {
    info.loads = [];
    info.isUnclear = info.isOpenPage; // Names can come from a file that is not in the project.
    for (const [index, inc] of info.includes.entries()) {
      const found = filesFor(inc.text, info.file.path, byPath, paths);
      if (!found.length && !/vendor\/autoload\.php$/.test(inc.text ?? '')) {
        if (inc.isPage) info.isUnclear = true;
        info.lacksFile = true;
      }
      for (const path of found) info.loads.push({ info: byPath.get(path), isPage: inc.isPage, index });
    }
  }
  const loadedBy = new Map();
  for (const info of infos) for (const l of info.loads) if (l.info !== info) add(loadedBy, l.info, { info, isPage: l.isPage });

  // The file itself, what it loads, and what these load
  function withLoaded(info, into = new Set()) {
    if (into.has(info)) return into;
    into.add(info);
    for (const l of info.loads) if (l.isPage) withLoaded(l.info, into);
    return into;
  }
  // Everything that can be there when the code of this page runs
  const around = new Map();
  function aroundOf(info) {
    if (around.has(info)) return around.get(info);
    const out = { infos: new Set(), isUnclear: false };
    around.set(info, out);
    const waiting = [info];
    const seen = new Set();
    while (waiting.length) {
      const now = waiting.pop();
      if (seen.has(now)) continue;
      seen.add(now);
      for (const x of withLoaded(now)) {
        out.infos.add(x);
        if (x.isUnclear) out.isUnclear = true;
      }
      for (const l of loadedBy.get(now) ?? []) if (l.isPage) waiting.push(l.info); else out.isUnclear = true; // Loaded inside of a function: it sees the names of that function.
    }
    return out;
  }

  const only = (list) => (list?.length === 1 ? list[0] : null);
  const classNamed = (name) => only(byClass.get(String(name).toLowerCase()));
  const chain = (cls) => {
    const out = [];
    for (let c = cls; c && !out.includes(c); c = c.parent ? classNamed(c.parent) : null) out.push(c);
    return out;
  };

  let below = null; // class → those that extend it

  const world = {
    infos, byPath, mistakes, constants, fixedTexts, asksFor, globalsSet, isSmall, classNamed, chain, aroundOf, loadedWith: withLoaded,
    hasOtherMode: /\bATTR_DEFAULT_FETCH_MODE\b\s*(?:,|=>)\s*\\?PDO::FETCH_(?!ASSOC|BOTH|NUM)\w+|->setFetchMode\(\s*\\?PDO::FETCH_(?!ASSOC|BOTH|NUM)/.test(project.codeText ?? ''),
    infoOf: (file) => byPath.get(file.path) ?? null,
    loadersOf: (info) => loadedBy.get(info) ?? [],
    functionsNamed: (name) => byFunction.get(name.toLowerCase()) ?? [],
    functionNamed: (name) => only(byFunction.get(name.toLowerCase())),
    functionNames: () => byFunction.keys(),
    methodsNamed: (name) => byMethod.get(name.toLowerCase()) ?? [],
    isPageName: (name) => infos.some((i) => i.page.has(name)),
    classesNamed: (name) => byClass.get(String(name).toLowerCase()) ?? [],
    isClassKnown: (name) => byClass.has(String(name).toLowerCase()),
    /** Whether everything about a class stands in the project: no parent, trait or __call from outside. */
    isWhole(cls) {
      return chain(cls).every((c) => (!c.parent || classNamed(c.parent)) && c.traits.every((t) => { const x = classNamed(t); return x && world.isWhole(x); }) && !c.methods.has('__call') && !c.methods.has('__callstatic'));
    },
    methodOf(cls, method) {
      for (const c of chain(cls)) {
        const own = c.methods.get(method) ?? c.traits.map((t) => classNamed(t)?.methods.get(method)).find(Boolean);
        if (own) return own;
      }
      return null;
    },
    /** Whether a class that extends this one has the method: the object may well be one of those. */
    isBelow(cls, method) {
      if (!below) {
        below = new Map();
        for (const c of [...byClass.values()].flat()) for (const up of chain(c).slice(1)) add(below, up, c);
      }
      return (below.get(cls) ?? []).some((c) => c.methods.has(method) || c.traits.some((t) => classNamed(t)?.methods.has(method)));
    },
    /** 'PDO' for PDO itself and for class Database extends PDO */
    builtInOf(type) {
      if (byClass.has(String(type).toLowerCase())) {
        const cls = classNamed(type);
        return cls ? phpClass(chain(cls).at(-1).parent)?.name ?? null : null;
      }
      return phpClass(type)?.name ?? null;
    },
    /** What a variable of the page holds: [{ value, info }], or null when nothing around this page sets it. */
    pageValues(name, info) {
      const find = (list) => [...list].flatMap((i) => (i.page.get(name) ?? []).map((value) => ({ value, info: i })));
      const near = find(aroundOf(info).infos);
      const all = near.length ? near : find(infos);
      return all.length ? all : null;
    },
    propValues(cls, name) {
      const out = chain(cls).flatMap((c) => (c.props.get(name) ?? []).map((value) => (value ? { value, info: c.info, cls: c } : null)));
      return out.length ? out : null;
    },
    callsTo(fn) {
      const key = fn.owner ? (fn.name === '__construct' ? `new:${fn.cls?.full?.toLowerCase()}` : `m:${fn.name.toLowerCase()}`) : `f:${fn.name.toLowerCase()}`;
      return calls.get(key) ?? null;
    },
    /** The function that a scope belongs to, as other files know it. */
    factOf(scope) {
      if (!scope || !/^(?:function|method)$/.test(scope.kind)) return null;
      return scope.fact ?? null;
    },
  };
  return world;
}

// The part of a file that matters to others. Values are written so that they can be understood without the file.
function summary(file, facts, isSmall) {
  const info = { file, page: new Map(), functions: [], classes: [], includes: [], calls: [], constants: facts.constants, fixedTexts: facts.fixedTexts, asksFor: facts.asksFor, globalsSet: facts.globalsSet, fieldsSet: facts.fieldsSet, setsLoader: facts.calls.some((c) => c.name === 'spl_autoload_register') || facts.functions.some((f) => f.name === '__autoload'), isOpenPage: facts.page.isOpen, pageNames: new Set([...facts.page.sets.keys(), ...facts.page.handed.map((h) => h.name)]) };
  aboutAnswers(info, facts);
  for (const [name, sets] of facts.page.sets) info.page.set(name, sets.filter((s) => s.how !== 'entry' && s.how !== 'change').map((s) => settle(s.value, facts.page)));
  const classes = new Map();
  for (const c of facts.classes) {
    const cls = { name: c.name, full: c.full, kind: c.kind, line: c.line, parent: c.parent, isAbstract: c.isAbstract, interfaces: c.interfaces, traits: c.traits, methods: new Map(), props: new Map(), info };
    classes.set(c, cls);
    info.classes.push(cls);
  }
  const functions = new Map();
  for (const f of facts.functions) {
    const cls = classes.get(f.scope.cls) ?? null;
    const fn = { name: f.name, owner: f.owner, params: f.params, line: f.line, isAbstract: f.isAbstract, isStatic: f.isStatic, isNested: f.isNested, ends: f.ends, cls, info, returns: [] };
    functions.set(f.scope, fn);
    fn.sendsHead = facts.calls.some((c) => c.scope === f.scope && isHead(c)) && !facts.calls.some((c) => c.scope === f.scope && c.name === 'headers_sent');
    fn.writes = facts.prints.some((p) => p.scope === f.scope && isAlways(p));
    fn.returns = f.scope.returns.slice(0, 12).map((v) => settle(v, f.scope, fn));
    if (cls) cls.methods.set(f.name.toLowerCase(), fn);
    info.functions.push(fn);
  }
  // $this->conn = $db; stands in a method, whose variables have to be followed here.
  for (const [c, cls] of classes) for (const [name, values] of c.props) cls.props.set(name, values.map((v) => settle(v.value, v.scope, functions.get(v.scope))));
  for (const inc of facts.includes) info.includes.push({ text: inc.text, line: inc.line, isPage: inc.scope.kind === 'page', isAlways: isAlways(inc) });
  if (isSmall) for (const c of facts.calls) {
    if (!c.name || c.isLoose || !c.count || c.count > 8) continue;
    const values = c.node.arguments.map((a) => settle(valueOf(a), c.scope, functions.get(c.scope)));
    if (!values.some((v) => v && !('text' in v) && !v.is && !('list' in v))) continue;
    const on = c.isMethod ? settle(valueOf(c.node), c.scope, functions.get(c.scope)) : null;
    info.calls.push({ key: `${c.isNew ? 'new' : c.isMethod ? 'm' : 'f'}:${c.name.toLowerCase()}`, info, values, on, cls: classes.get(c.cls) ?? null });
  }
  return info;
}

const isHead = (c) => !c.isMethod && !c.isNew && HEADS.has(c.name) && !(c.name === 'http_response_code' && !c.count);

// Whether a file opens the session, asks for it, writes something or wants to send people on
function aboutAnswers(info, facts) {
  const onPage = (x) => x.scope === facts.page;
  const named = (name) => facts.calls.some((c) => c.name === name && !c.isMethod && !c.isNew);
  info.startsSession = named('session_start');
  info.holdsBack = named('ob_start');
  info.loadsPackages = facts.includes.some((i) => /vendor\/autoload\.php$/.test(i.text ?? ''));
  const use = facts.session.find(onPage);
  const call = facts.calls.find((c) => onPage(c) && !c.isMethod && NEEDS_SESSION.has(c.name));
  info.sessionUse = use ? { line: use.line } : call ? { line: call.line, how: call.name } : null;
  info.sendsHead = named('headers_sent') ? null : facts.calls.find((c) => onPage(c) && isHead(c))?.name ?? null;
  const written = facts.prints.filter((p) => onPage(p) && isAlways(p));
  info.writes = written.length ? written.reduce((sum, p) => sum + p.size, 0) : null;
  // PHP swallows one line break behind ?>. All other empty lines around the code are sent.
  const { text } = info.file;
  info.blank = /^\s+<\?/.test(text) ? 'in front of the first <?php' : /\?>(?:\r?\n|[ \t]+)[ \t]*\r?\n\s*$/.test(text) ? 'behind the last ?>' : null;
  info.isShown = facts.prints.some(onPage) || facts.sent.some(onPage); // A page of its own, not only functions
  // What it takes from forms, and the questions around it: if (isset($_POST['save'])) { … $_POST['title'] … }
  const asked = new Map(facts.tests.map((t) => [t.node, namesIn(t.test)]));
  const inQuestion = new Set([...asked.values()].flat());
  info.whole = facts.whole;
  info.takes = facts.sent.filter((s) => s.key).map((s) => ({ from: s.from, key: s.key, line: s.line, isAsked: s.isAsked, isPage: onPage(s), isQuestion: inQuestion.has(s.key), under: s.path.flatMap((p) => (p.part === 'body' ? asked.get(p.node) ?? [] : [])) }));
}

function namesIn(test) {
  const out = [];
  walkPhp(test, (n) => {
    if (n.kind === 'offsetlookup' && n.what?.kind === 'variable' && n.what.name === '_POST' && entryOf(n)) out.push(entryOf(n));
  });
  return out;
}

/** Puts in place of { var: 'db' } what the scope says about it. */
export function settle(value, scope, fn, depth = 0) {
  if (!value || typeof value !== 'object') return value ?? null;
  if (depth > 6) return null;
  const next = (v) => settle(v, scope, fn, depth + 1);
  if (value.var) {
    if (!scope) return null;
    const sets = (scope.sets.get(value.var) ?? []).filter((s) => s.how !== 'entry' && s.how !== 'change' && s.value?.is !== 'nothing');
    if (scope.kind === 'page') return sets.length === 1 && sets[0].value && !sets[0].value.var ? next(sets[0].value) : { page: value.var };
    if (sets.length !== 1 || !sets[0].value) return null;
    const [own] = sets;
    if (own.value.given) return { given: own.value.given, to: fn };
    return next(own.value);
  }
  if (value.given) return { given: value.given, to: value.to ?? fn };
  if (value.outside) return settle({ var: value.name }, value.outside, null, depth + 1);
  if (value.type || value.is || value.page || 'text' in value || 'list' in value) return value;
  if (value.either) return { either: value.either.map(next) };
  if (value.prop) return { prop: value.prop, of: value.of ?? scope?.cls?.full ?? null };
  if (value.entry) return { ...value, entry: next(value.entry) };
  if (value.oneOf) return { oneOf: next(value.oneOf) };
  if (value.on) return { ...value, args: undefined, on: value.on.self ? { type: scope?.cls?.full ?? '?' } : next(value.on) };
  if (value.from) return { ...value, args: undefined, from: /^(?:self|static)$/i.test(value.from) ? scope?.cls?.full ?? value.from : value.from };
  return { ...value, args: undefined };
}

// The files that include … can mean: one for a fixed path, several for "pages/$page.php"
function filesFor(text, from, byPath, paths) {
  if (!text) return [];
  const dir = from.split('/').slice(0, -1);
  const holes = text.replace(/\\/g, '/').replace(/^\u0000+\/?/, '').replace(/^(?:\.\/)+/, '');
  if (!holes) return paths; // include $file
  const full = [];
  for (const part of [...dir, ...holes.split('/')]) if (part === '..') full.pop(); else if (part && part !== '.') full.push(part);
  if (!holes.includes('\u0000')) {
    if (byPath.has(full.join('/'))) return [full.join('/')];
    const end = holes.replace(/^(?:\.\.\/)+/, '').replace(/^\//, '');
    const found = paths.filter((p) => p === end || p.endsWith(`/${end}`));
    return found.length === 1 ? found : found.length ? [nearest(found, from)] : [];
  }
  const pattern = new RegExp(`(?:^|/)${holes.replace(/^(?:\.\.\/)+/, '').replace(/^\//, '').split(/\u0000+/).map((x) => x.replace(/[$.*+?^{}()|[\]\\]/g, '\\$&')).join('.{0,120}')}$`);
  return paths.filter((p) => pattern.test(p));
}

// Of several header.php, the one that shares most folders with the file that loads it
function nearest(found, from) {
  const shared = (p) => { const [a, b] = [p.split('/'), from.split('/')]; let n = 0; while (n < a.length && a[n] === b[n]) n++; return n; };
  return found.toSorted((a, b) => shared(b) - shared(a))[0];
}
