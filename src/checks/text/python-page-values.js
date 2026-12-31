// Whether every page gets the values that it uses: render_template("edit.html") in the code, and {{ post.title }} in edit.html
import { tellAround, tellLeftOut } from '../page-values.js';
import { constant, isReached, readNeeds } from './page-needs.js';
import { named, text } from './python-about.js';
import { plain } from './python-code.js';
import { isFlask } from './python-names.js';
import { callsIn, splitArguments } from './reading.js';

const JINJA = 'request url_for range dict lipsum cycler joiner namespace'.split(' ');
const FLASK = 'session g config get_flashed_messages'.split(' ');
const DJANGO = 'request user perms messages debug sql_queries LANGUAGES LANGUAGE_CODE LANGUAGE_BIDI STATIC_URL MEDIA_URL TIME_ZONE csrf_token DEFAULT_MESSAGE_LEVELS view'.split(' ');
// Names that packages of Flask bring into every page
const BROUGHT = [[/\bcsrf/i, ['csrf_token']], [/\bflask_(?:login|security|jwt\w*|user|principal|praetorian)\b/, ['current_user']], [/babel/i, ['_', 'gettext', 'ngettext', 'get_locale']]];
// Functions of Python that Jinja does not know
const INSTEAD = { len: 'Write books|length instead of len(books)', enumerate: 'Use loop.index inside of the loop', str: 'Write value|string', int: 'Write value|int', float: 'Write value|float', round: 'Write value|round', sorted: 'Write books|sort', sum: 'Write numbers|sum', max: 'Write numbers|max', min: 'Write numbers|min', abs: 'Write value|abs', list: 'Write value|list', zip: null, print: null, isinstance: null, type: null, map: null, any: null, all: null };

export function checkPageValues(own, shown, templates) {
  const { files, report } = own;
  const isDjango = files.some((i) => /\bdjango\b/.test(i.file.text));
  if (isDjango && files.some(isFlask)) return;
  const always = everywhere(own, isDjango);
  if (always.isOpen) return;
  const kind = isDjango ? 'django' : 'jinja';
  const pages = createPages(templates, isDjango);
  const views = new Map(); // Page → the places in the code that show it
  for (const s of shown) {
    const page = pages.named(s.name);
    if (page) views.set(page, [...(views.get(page) ?? []), { ...s, given: givenBy(s, isDjango) }]);
  }
  const around = new Map(); // "base.html name" → { need, stops, gives, lacks }
  for (const [page, by] of views) {
    const { needs, made, isOpen } = pages.whole(page);
    if (isOpen) continue;
    const known = by.filter((v) => v.given);
    const missing = new Map(); // View → [{ need, stops, isSure }]
    for (const [name, uses] of needs) {
      if (always.has(name)) continue;
      const lacks = known.filter((v) => !v.given.has(name));
      // Where the page of this call uses the value: the place where it stops with an error, or else the first one
      const placeFor = (v, places) => {
        // Nobody hands the value over: a template counts it as false, like an empty text.
        const valueOf = (n) => (v.given.has(n) ? v.given.get(n) : made.has(n) || always.has(n) ? null : { value: '' });
        const found = places.map((need) => ({ need, is: isReached(need, valueOf), stops: !need.isAsked && (isDjango ? Boolean(need.isLink) : need.breaks) })).filter((x) => x.is !== false);
        const best = found.find((x) => x.stops && x.is) ?? found.find((x) => x.stops) ?? found[0];
        return best && { need: best.need, stops: best.stops, isSure: best.is === true };
      };
      const own = uses.filter((n) => !n.isAround);
      if (own.length) for (const v of lacks) {
        const place = placeFor(v, own);
        if (place && (place.stops || lacks.length === by.length)) missing.set(v, [...(missing.get(v) ?? []), place]);
      } else {
        let places = lacks.map((v) => [v, placeFor(v, uses)]).filter(([, place]) => place);
        if (lacks.length < known.length) { // Another call for the same page hands it over: then these calls have left it out.
          for (const [v, place] of places) if (place.stops) missing.set(v, [...(missing.get(v) ?? []), place]);
          places = places.filter(([, place]) => !place.stops);
        }
        const { need, stops } = places.find(([, p]) => p.stops)?.[1] ?? places[0]?.[1] ?? { need: uses[0], stops: false };
        const key = `${need.page.file.path} ${name}`;
        const x = around.get(key) ?? around.set(key, { need, stops, gives: new Set(), lacks: new Set() }).get(key);
        x.stops ||= stops;
        for (const v of known) if (v.given.has(name)) x.gives.add(v.name);
        for (const [v] of places) x.lacks.add(v.name);
      }
    }
    for (const [view, list] of missing) tellView(report, kind, view, list);
  }
  for (const { need, stops, gives, lacks } of around.values()) {
    for (const name of gives) lacks.delete(name);
    if (gives.size && lacks.size && (stops || need.isList)) tellAround(report, { kind, at: placeOf(need), name: need.name, gives: [...gives], lacks: [...lacks], stops });
  }
}

const placeOf = ({ page, index }) => ({ file: page.file.path, line: page.file.lineAt(index) });

function tellView(report, kind, { info, line, name, given }, list) {
  const stops = list.some((x) => x.stops);
  const chosen = list.filter((x) => x.stops || !stops);
  const told = chosen.map((x) => x.need);
  const [need] = told;
  if (kind === 'jinja' && Object.hasOwn(INSTEAD, need.name)) return void report({
    rule: 'value-not-handed', ...placeOf(need), certainty: 'confirmed', severity: 'high',
    title: 'A template uses a function that it does not know', note: `${need.name}() does not exist in a template${INSTEAD[need.name] ? `. ${INSTEAD[need.name]}` : ''}`,
    why: `Templates of Jinja only know a few functions. The page stops with "'${need.name}' is undefined", and visitors only see an error page.`, fix: 'Use a filter of the template, or work the value out in the code and hand it over.', example: '<p>{{ books|length }} books</p>',
  });
  tellLeftOut(report, { kind, at: { file: info.path, line }, page: name, places: told.map((n) => ({ name: n.name, path: n.page.file.path, line: n.page.file.lineAt(n.index) })), given, stops, isSure: stops && chosen.some((x) => x.isSure) });
}

// ---- The pages: what each of them needs, together with what is around it and in it

function createPages(templates, isDjango) {
  const byName = new Map();
  for (const t of templates) {
    const last = t.file.path.split('/').at(-1);
    byName.set(last, [...(byName.get(last) ?? []), t]);
  }
  const named = (name) => {
    const fits = (byName.get(name.split('/').at(-1)) ?? []).filter((t) => t.file.path === name || t.file.path.endsWith(`/${name}`));
    const exact = fits.filter((t) => new RegExp(`(?:^|/)templates?/${plain(name)}$`, 'i').test(t.file.path));
    return (exact.length ? exact : fits).length === 1 ? (exact[0] ?? fits[0]) : null;
  };
  const read = (t) => (t.needs ??= readNeeds(t.text, { isDjango }));

  // Every name that the finished page needs: Map(name → all places). The page or something in it may know that a name can be missing.
  function whole(start) {
    const made = new Set();
    const out = { needs: new Map(), made, isOpen: false };
    const asked = new Set();
    const covered = new Set();
    const all = [];
    const take = (t, isAround, local, depth, when = []) => {
      const page = read(t);
      const isShown = (x) => (depth > 0 || !page.parent || x.blocks.length > 0) && !x.blocks.some((b) => depth === 0 && covered.has(b));
      out.isOpen ||= page.isOpen;
      for (const x of page.made) made.add(x);
      for (const x of page.asked) if (!local.has(x)) asked.add(x);
      for (const n of page.needs) if (isShown(n) && !local.has(n.name)) all.push({ ...n, page: t, isAround, isInside: depth > 0, when: [...when, ...n.when] });
      if (depth < 4) for (const i of page.includes) {
        const inner = isShown(i) ? named(i.name) : null;
        if (inner) take(inner, isAround, new Set([...local, ...i.local]), depth + 1, [...when, ...i.when]);
      }
    };
    for (let t = start, steps = 0; t && steps < 6; steps++) {
      take(t, t !== start, new Set(), 0);
      const { parent, blocks } = read(t);
      for (const b of blocks) covered.add(b);
      t = parent && parent !== '?' ? named(parent) : null;
    }
    for (const n of all) {
      // {% if books %}{% for book in books %}: the page can do without it, but it is of no use when nobody ever hands it over.
      const isAsked = asked.has(n.name);
      if (made.has(n.name) || (isAsked && (n.isAround || n.isInside || !(n.isList || n.breaks)))) continue;
      out.needs.set(n.name, [...(out.needs.get(n.name) ?? []), { ...n, isAsked }]);
    }
    return out;
  }
  return { named, whole };
}

// ---- The code: what a call hands over

/** What a page gets: Map(name → { value } when it is plain, else null). null when only the running app knows the names. */
function givenBy({ info, fn, call }, isDjango) {
  if (!call) return null;
  const kind = call.name.split('.').at(-1);
  const at = { info, fn };
  const { args } = call;
  if (/^(?:render_template|stream_template)$/.test(kind)) return isDjango ? null : fromArguments(args.slice(1), at);
  if (!(kind === 'TemplateResponse' || (isDjango && /^(?:render|render_to_string)$/.test(kind)))) return null;
  if (args.some((a) => /^\*/.test(a))) return null;
  const list = args.filter((a) => !/^\w+\s*=(?!=)/.test(a));
  const page = list.findIndex((a) => text(a) !== null);
  const values = named(args, 'context') ?? (page >= 0 ? list[page + 1] : null);
  return values ? keysOf(values, at) : new Map();
}

// A name that gets different values at different places has none that is known here.
const put = (all, name, value = null) => all.set(name, all.has(name) && all.get(name)?.value !== value?.value ? null : value);
const putAll = (all, more) => { for (const [name, value] of more ?? []) put(all, name, value); return Boolean(more); };

// a=1, b=b, **more
function fromArguments(args, at) {
  const out = new Map();
  for (const a of args) {
    const [start, key] = /^(\w+)\s*=(?!=)/.exec(a) ?? [];
    if (key) put(out, key, constant(a.slice(start.length)));
    else if (a.startsWith('**')) {
      if (!putAll(out, keysOf(a.slice(2), at))) return null;
    } else if (a.trim()) return null;
  }
  return out;
}

// {'note': note, **more}, dict(note=note), context
function keysOf(code, at, depth = 0) {
  const value = code.trim();
  if (depth > 4) return null;
  if (/^\{[^]*\}$/.test(value)) {
    const out = new Map();
    for (const part of splitArguments(value.slice(1, -1))) {
      const item = part.trim();
      if (!item) continue;
      const [start, key] = /^["'](\w+)["']\s*:/.exec(item) ?? [];
      if (key) put(out, key, constant(item.slice(start.length)));
      else if (!putAll(out, item.startsWith('**') ? keysOf(item.slice(2), at, depth + 1) : null)) return null;
    }
    return out;
  }
  if (/^dict\([^]*\)$/.test(value)) return fromArguments(callsIn(value, /^dict$/)[0]?.args ?? ['?'], at);
  return /^\w+$/.test(value) ? keysOfName(value, at, depth) : null;
}

// context = {…}, context["note"] = note, context.update(…). Another function that gets it may put more into it.
const ONLY_READS = /(?:^|\.)(?:render\w*|stream_template|TemplateResponse|print|len|str|repr|bool|debug|info|dict|copy|HttpResponse|JsonResponse|jsonify)$/;
function keysOfName(name, { info, fn }, depth) {
  if (!fn) return null;
  const out = new Map();
  const sets = new RegExp(`^\\s*${name}\\s*(?::[^=]+)?(\\|?)=(?!=)\\s*([^]*)$`);
  const puts = new RegExp(`^\\s*${name}\\[\\s*([^\\]]*?)\\s*\\]\\s*=(?!=)`);
  let isMade = false;
  for (const l of info.lines.slice(fn.start + 1, fn.end)) {
    if (!l.code.includes(name)) continue;
    const set = sets.exec(l.code);
    if (set) {
      if (!putAll(out, keysOf(set[2], { info, fn }, depth + 1))) return null;
      if (!set[1]) isMade = true;
    }
    const one = puts.exec(l.code);
    if (one && text(one[1]) === null) return null;
    if (one) out.set(text(one[1]), null);
    for (const c of callsIn(l.code, /./)) {
      if (c.name === `${name}.update`) {
        if (!putAll(out, c.args.length === 1 && !/^\w+\s*=/.test(c.args[0]) && !c.args[0].startsWith('**') ? keysOf(c.args[0], { info, fn }, depth + 1) : fromArguments(c.args, { info, fn }))) return null;
      } else if (c.name === `${name}.setdefault`) out.set(text(c.args[0]) ?? '', null);
      else if (!ONLY_READS.test(c.name) && c.args.some((a) => a.trim() === name)) return null;
    }
  }
  return isMade ? out : null;
}

/** What every page gets, whoever shows it: { has(name), isOpen }. isOpen: something hands over values that nobody can name. */
function everywhere({ project, files }, isDjango) {
  const names = new Set(isDjango ? DJANGO : [...JINJA, ...(files.some(isFlask) ? FLASK : [])]);
  const packages = new Set();
  const all = files.map((i) => i.file.text).join('\n');
  let isOpen = false;
  const add = (more) => { for (const k of more?.keys?.() ?? []) names.add(more instanceof Map ? k : more[k]); if (!more) isOpen = true; };
  // What a function gives back, in all of its answers
  const returned = (info, fn) => {
    const answers = info.lines.slice(fn.start, fn.end).map((l) => /(?:^|:)\s*return\b\s*([^]*)$/.exec(l.code)?.[1]).filter((x) => x !== undefined);
    if (!answers.length) add(null);
    for (const a of answers) if (a.trim()) add(keysOf(a, { info, fn }));
  };
  if (isDjango) {
    const setting = files.map((i) => /["']context_processors["']\s*:\s*\[([^\]]*)\]/.exec(i.file.text)?.[1]).find(Boolean);
    for (const [, , path] of (setting ?? '').matchAll(/(["'])([\w.]+)\1/g)) {
      if (path.startsWith('django.')) continue;
      const parts = path.split('.');
      const fn = parts.pop();
      const info = files.find((i) => i.path === `${parts.join('/')}.py` || i.path.endsWith(`/${parts.join('/')}.py`));
      const found = info?.functions.find((f) => f.name === fn && !f.owner);
      if (found) returned(info, found);
      else isOpen = true;
    }
    return { has: (name) => names.has(name), isOpen };
  }
  for (const [sign, brings] of BROUGHT) if (sign.test(all)) add(brings);
  for (const m of all.matchAll(/^[ \t]*(?:from|import)\s+flask_(\w+)/gm)) packages.add(m[1].toLowerCase());
  for (const info of files) for (const fn of info.functions) for (const d of fn.decorators) {
    if (/\bcontext_processor\b/.test(d)) returned(info, fn);
    else if (/\btemplate_global\b/.test(d)) add([fn.name, ...[...d.matchAll(/["'](\w+)["']/g)].map((m) => m[1])]);
  }
  for (const m of all.matchAll(/\bglobals\[\s*["'](\w+)["']\s*\]\s*=(?!=)/g)) add([m[1]]);
  for (const c of callsIn(all, /\bglobals\.update$|\badd_template_global$|\bcontext_processor$/)) {
    if (c.name.endsWith('context_processor')) { if (c.args.length && /^\w/.test(c.args[0])) add(null); } // app.context_processor(function)
    else if (c.name.endsWith('update')) add(c.args.length === 1 && !/^\w+\s*=/.test(c.args[0]) ? keysOf(c.args[0], { info: null, fn: null }) : fromArguments(c.args, { info: null, fn: null }));
    else add([c.args[0]?.trim() ?? '', text(named(c.args, 'name') ?? c.args[1]) ?? '']);
  }
  if (/\bcontext_processors\s*=\s*\[/.test(all) || project.ask('makes its own Jinja', (code) => /\bjinja_options\b|\bmake_shared_context\b/.test(code))) isOpen = true;
  return { has: (name) => names.has(name) || [...packages].some((p) => name.toLowerCase().startsWith(p) || p.startsWith(name.toLowerCase())), isOpen };
}
