// Follows what visitors send through Java, Kotlin, C#, Go and Ruby: into variables, through the app's own functions, and back.
import { brief, named } from '../text/reading.js';
import { cleansFor, COMMON, FORMATS, GO_CONTEXT, GO_FRAMEWORK, isHarmless, isOpenStart, looksLikeQuery, PASS, REQUEST_NOTE, SOURCES, USES } from './names.js';
import { each, isNumberType, pathOf, textOf, valuesOf } from './trees.js';
import { plainOf } from './words.js';

const NONE = new Set();
const JVM_LANG = /^(java|kotlin)$/;
// java.net.URLDecoder.decode() → URLDecoder.decode()
export const shortPath = (path, lang) => (lang === 'java' || lang === 'kotlin' ? path.replace(/^(new )?(?:[a-z]\w*\.)+(?=[A-Z]\w*(?:\.|\())/, '$1') : path);
const COMPARES = /^(==|!=|<|>|<=|>=|===|=~|!~|is|in|instanceof|<=>|!|not)$/;
const COUNTS = /^(\*|\/|-|\^|&|\*\*)$/;
const SETS = /^(=|:=|\+=|\|\|=|\?\?=|&&=|<<)$/;
const FILLS = /^(append|add|put|push|insert|concat|write|set\w*|Add|Append\w*|Insert|Push|Put|Write\w*|Set\w*|unshift|<<|addAll|AddRange|merge!|Enqueue|store)$/;
const FILLED_BY = /^(Decode|Unmarshal|Bind\w*|ShouldBind\w*|MustBind\w*|BodyParser|QueryParser|ParamsParser|ReadJSON|ReadForm|ReadBody|DecodeJSON\w*|ParseBody|ParseForm)$/;
const SKIPPED_NAME = /^(_|err|error|ok|e|ex|exc|exception)$/;

// The functions and classes of the app: who calls whom, what they are given and what they hand back.
export function createApp(infos, project) {
  const byName = new Map();
  const classes = new Map();
  for (const info of infos) {
    for (const fn of info.functions) byName.set(fn.name, [...(byName.get(fn.name) ?? []), fn]);
    for (const c of info.classes) classes.set(c.name, [...(classes.get(c.name) ?? []), c]);
  }
  const given = new Map(); // Function → name → input
  const answers = new Map();
  const only = (list) => (list.length === 1 ? list : null);
  const few = (list) => (list.length && list.length <= 4 ? list : null);
  const simple = (type) => (type ?? '').replace(/^[*&[\]]+|\?$/g, '').replace(/<.*$/, '').split('.').at(-1);

  // The class behind a type, also when the type is an interface that one class of the app fills in.
  const classOf = (type) => {
    const own = classes.get(simple(type)) ?? [];
    return own.find((c) => c.fields.size) ?? own[0] ?? null;
  };
  const isOwn = (fn, type, depth = 0) => {
    const name = simple(type);
    if (!name || depth > 4) return false;
    return fn.owner === name || (classes.get(fn.owner) ?? []).some((c) => c.bases.some((b) => simple(b) === name || isOwn({ owner: simple(b) }, name, depth + 1))) || (classes.get(name) ?? []).some((c) => c.bases.some((b) => fn.owner === simple(b)));
  };

  // The app's own functions behind a call: one, or a few when several classes fill in the same interface. `typeOf` gives the type of a variable.
  function find(v, n, around, typeOf) {
    const step = n === 0 ? v : v.steps[n - 1];
    const name = step.name;
    const count = step.args?.length ?? 0;
    if (name === 'Send' && count && around.info.lang === 'csharp') {
      const handler = handlerOf(step.args[0], around, typeOf);
      if (handler) return [handler];
    }
    let all = byName.get(name);
    if (!all || !step.args || v.kind === 'text') return [];
    const fits = (f) => f.params.length === count || f.params.length > 6 || (f.params.length > count && f.info.lang !== 'java' && f.info.lang !== 'go') || (f.info.lang === 'csharp' && f.params.length === count + 1);
    all = all.filter((f) => f.info.lang === around.info.lang && fits(f) && f !== around);
    if (!all.length) return [];
    return pick(all, v, n, around, typeOf) ?? [];
  }

  // mediator.Send(new Delete.Command(id)) runs Handle(Command …) of the class that handles that kind of message.
  const handlers = new Map();
  for (const fn of byName.get('Handle') ?? []) {
    if (!fn.cls?.bases.some((b) => /^I\w*Handler$/.test(b)) || !fn.params[0]) continue;
    const type = simple(fn.params[0].type);
    for (const key of [`${fn.cls.outer?.name ?? ''}.${type}`, type]) handlers.set(key, [...(handlers.get(key) ?? []), fn]);
  }
  function handlerOf(arg, around, typeOf) {
    const v = arg.find((x) => x.op === undefined);
    const type = v?.kind === 'new' ? v.name : v?.kind === 'name' && !v.steps.length ? typeOf(v.name) ?? '' : '';
    const list = handlers.get(type.split('.').slice(-2).join('.')) ?? handlers.get(simple(type)) ?? [];
    return (only(list) ?? only(list.filter((f) => f.info.file.dir === around.info.file.dir)))?.[0]; // Each feature often has a Delete of its own.
  }

  function pick(all, v, n, around, typeOf) {
    const { name } = n === 0 ? v : v.steps[n - 1];
    if (n === 0) { // helper(x)
      if (v.kind === 'new') return null;
      const near = all.filter((f) => f.owner === around.owner && f.info.package === around.info.package);
      return only(near) ?? only(all.filter((f) => f.info === around.info)) ?? only(all.filter((f) => !f.owner && f.info.package === around.info.package)) ?? (around.info.lang === 'ruby' || around.info.lang === 'java' || around.info.lang === 'csharp' || around.info.lang === 'kotlin' ? only(all) : null);
    }
    const on = n === 1 ? v.name : v.steps[n - 2].name;
    if (n === 1 && v.kind === 'name' && !v.args) {
      if (/^(this|self|super|base)$/.test(on)) return only(all.filter((f) => f.owner === around.owner)) ?? only(all);
      const direct = all.filter((f) => f.owner === on || (!f.owner && f.info.package === on)); // Users.find(x), database.Find(x)
      if (direct.length) return only(direct);
      if (/^[A-Z]/.test(on) && around.info.lang !== 'csharp') return null;
    }
    const type = n === 1 && v.kind === 'name' ? typeOf(on) : v.steps[n - 2] && /^(this|self)$/.test(v.name) ? typeOf(on) : '';
    if (type) {
      const fit = all.filter((f) => isOwn(f, type));
      return few(fit);
    }
    return COMMON.test(name) ? null : only(all.filter((f) => f.owner));
  }

  // Whether this told us something new about the function.
  function give(fn, name, input) {
    const names = given.get(fn) ?? given.set(fn, new Map()).get(fn);
    const before = names.get(name);
    const isWorse = before?.isObject && !input.isObject; // The value itself instead of an object that holds it.
    if (before && !isWorse && [...before.safeFor].every((use) => input.safeFor.has(use))) return false;
    names.set(name, before ? { ...(isWorse ? input : before), safeFor: new Set([...before.safeFor].filter((use) => input.safeFor.has(use))) } : input);
    return true;
  }

  // What a function hands back: the numbers of the values that come back, and input it reads itself.
  function answerOf(fn) {
    if (answers.has(fn)) return answers.get(fn);
    const answer = [];
    answers.set(fn, answer); // Also stops functions that call themselves.
    if (isNumberType(fn.type)) return answer;
    const start = new Map(fn.params.map((p, index) => [p.name, { from: p.name, index, safeFor: isNumberType(p.type) ? new Set(USES) : NONE, type: p.type }]));
    follow(app, fn, (s, env) => {
      const back = env.answerIn(s);
      if (!back) return;
      for (const input of env.inputsIn(back)) {
        const same = answer.find((x) => x.index === input.index && x.from === input.from);
        if (same) same.safeFor = new Set([...same.safeFor].filter((use) => input.safeFor.has(use)));
        else if (answer.length < 12) answer.push({ ...input, via: input.index === undefined ? input.via ?? { file: fn.info.file.path, line: s.line } : undefined });
      }
    }, start);
    return answer;
  }

  const app = { project, infos, classes, classOf, find, give, answerOf, given: (fn) => given.get(fn) ?? new Map(), byName, handed: [] };
  return app;
}

// Goes through the statements of a function in order. `visit` sees each one, together with what is known at that point.
export function follow(app, fn, visit, start = null) {
  const { info } = fn;
  const { lang } = info;
  const inputs = new Map(start ?? [...entriesOf(app, fn), ...app.given(fn)]);
  const types = new Map(fn.params.map((p) => [p.name, p.type]));
  const text = codeOf(fn);
  const usesFramework = lang === 'go' && info.imports.some((x) => GO_FRAMEWORK.test(x.name));

  const typeOf = (name) => types.get(name) ?? fieldOf(fn.cls, name)?.type ?? '';
  const fieldOf = (cls, name) => {
    for (const c of cls ? app.classes.get(cls.name) ?? [cls] : []) if (c.fields.has(name)) return c.fields.get(name);
    return null;
  };

  // The part of a value that comes from the request: how many steps it takes, or -1.
  const sourceIn = (v) => {
    if (v.kind !== 'name' || (inputs.has(v.name) && lang !== 'ruby')) return -1;
    const full = pathOf(v);
    let best = 0;
    const tries = lang === 'kotlin' ? [...SOURCES.kotlin, ...SOURCES.java] : SOURCES[lang];
    for (const re of usesFramework ? [...tries, GO_CONTEXT] : tries) {
      const m = re.exec(full);
      if (m && m[0].length > best) best = m[0].length;
    }
    if (!best) return lang === 'csharp' ? control(v) : -1;
    for (let n = 0; n <= v.steps.length; n++) if (pathOf(v, n).length >= best) return n;
    return -1;
  };
  // In a page: request.getAttribute("name"), or @name
  const keptIn = (v) => {
    if (lang === 'ruby') {
      const input = v.name.startsWith('@') && !v.args ? handedTo(app, fn, v.name) : null;
      return input && { input, steps: 0 };
    }
    const k = v.steps.findIndex((x) => x.name === 'getAttribute' && x.args?.length === 1);
    const name = k >= 0 && JVM_LANG.test(lang) ? textIn(v.steps[k].args[0]) : null;
    const input = name && handedTo(app, fn, name);
    return input ? { input, steps: k + 1 } : null;
  };
  // Text boxes on a WebForms page: txtName.Text
  const control = (v) => {
    if (!/^(Text|Value|SelectedValue|FileName)$/.test(v.steps[0]?.name ?? '') || v.steps[0].args) return -1;
    const type = typeOf(v.name);
    return /(TextBox|HiddenField|DropDownList|ListBox|HtmlInput\w*|FileUpload)$/.test(type) || (!type && /\.as[cp]x(\.cs)?$/i.test(info.file.path) && /^(txt|tb|text|input|hdn|hid|ddl|upload)/i.test(v.name)) ? 1 : -1;
  };

  // Every input inside a list of values. Each says for which uses it was made safe.
  const inputsIn = (seq) => {
    const out = [];
    for (let k = 0; k < seq.length; k++) {
      const v = seq[k];
      if (v.op !== undefined) continue;
      const a = seq[k - 1]?.op;
      const b = seq[k + 1]?.op;
      if (COMPARES.test(a ?? '') || (COMPARES.test(b ?? '') && b !== '!' && b !== 'not') || COUNTS.test(a ?? '') || (COUNTS.test(b ?? '') && b !== '*')) continue;
      if (seq.slice(k + 1).some((x) => x.op === '?' || (x.op === '&&' && lang === 'ruby'))) continue;
      const own = inputsOf(v);
      // In base + "/users/" + id, the id cannot change which server is meant.
      const first = own.length && a === '+' ? startOf(seq, k) : null;
      const query = own.length && (a === '+' || b === '+' || v.parts?.length > 1) && seq.some((x) => x.kind === 'text' && looksLikeQuery(plainOf(x.word, '1')));
      const more = [...(first && !(first.kind === 'text' && isOpenStart(plainOf(first.word))) ? ['url', 'link'] : []), ...(query ? ['sql'] : [])]; // The query itself is reported where it is put together.
      out.push(...(more.length ? add(own, more) : own));
    }
    return out;
  };
  const startOf = (seq, k) => {
    let i = k;
    while (i >= 2 && seq[i - 1].op === '+' && seq[i - 2].op === undefined) i -= 2;
    return i < k ? seq[i] : null;
  };

  const add = (list, extra) => list.map((x) => ({ ...x, safeFor: new Set([...x.safeFor, ...extra]) }));

  const inputsOf = (v) => {
    if (v.cast && isNumberType(v.cast)) return [];
    let from = 0;
    let list = [];
    const source = sourceIn(v);
    const kept = info.file.isPage && source < 0 && v.kind === 'name' ? keptIn(v) : null;
    if (kept) {
      from = kept.steps;
      list = [kept.input];
    } else if (source >= 0) {
      from = source;
      const last = v.steps[source - 1] ?? v;
      const end = last.args || last.index ? lastEnd(info, last) : last.s + last.name.length;
      list = [{ from: brief(info.text.slice(v.s, Math.max(end, v.s)), 50), safeFor: NONE }];
    } else if (v.kind === 'text') {
      const isQuery = v.parts.length > 1 && looksLikeQuery(plainOf(v.word, '1'));
      list = v.parts.flatMap((p, k) => (typeof p === 'string' ? [] : add(inputsIn(p), [...(k > 1 || !isOpenStart(v.parts[0]) ? ['url', 'link'] : []), ...(isQuery ? ['sql'] : [])])));
    }
    else if (v.kind === 'group') list = v.args.flatMap(inputsIn);
    else if (v.kind === 'name' && !v.args) {
      const own = inputs.get(v.name) ?? (/^(this|self)$/.test(v.name) && v.steps[0] && !v.steps[0].args ? inputs.get(`this.${v.steps[0].name}`) : undefined);
      if (own && !isOtherKey(own, v.steps[0])) list = [{ ...own, name: v.name }];
    } else if (v.args) list = callOf(v, 0, []);
    for (let n = from + 1; n <= v.steps.length && (list.length || v.steps.slice(n - 1).some((x) => x.args)); n++) list = stepOf(v, n, list);
    return list;
  };

  // session.setAttribute("lang", x) says nothing about session.getAttribute("role").
  const isOtherKey = (input, step) => {
    const key = input.keys && step && (step.index ? textIn(step.index[0]) : /^(?:get\w*|Get\w*|remove|fetch)$/.test(step.name) ? textIn(step.args?.[0]) : null);
    return Boolean(key) && !input.keys.has(key);
  };

  // The result of a call: helper(x), new File(x), Paths.get(x)
  const callOf = (v, n, on) => {
    const step = n === 0 ? v : v.steps[n - 1];
    const path = shortPath(pathOf(v, n), lang);
    if (isHarmless(path)) return [];
    const targets = app.find(v, n, fn, typeOf);
    if (targets.length) {
      return targets.flatMap((target) => app.answerOf(target).flatMap((x) => {
        if (x.index === undefined) return [x];
        const arg = argumentFor(target, step, x.index);
        return arg ? inputsIn(arg).map((i) => ({ ...i, safeFor: new Set([...i.safeFor, ...x.safeFor]) })) : [];
      }));
    }
    const passes = on.length || PASS[lang].test(path) || (lang === 'kotlin' && PASS.java.test(path));
    if (!passes) return [];
    const list = FORMATS.test(path) ? [...on, ...formatted(v, step)] : [...on, ...(step.args ?? []).flatMap(inputsIn)];
    if (step.kind === 'new' && !step.isList && list.length) return list.map((x) => ({ ...x, isWhole: false, isObject: true, type: step.name }));
    const cleaned = cleansFor(path);
    return cleaned.length ? add(list, cleaned) : list;
  };

  // String.format("select … %s", id): the text says what the values become part of.
  const formatted = (v, step) => {
    const args = step.args ?? [];
    const text = v.kind === 'text' && step !== v ? v : args.map((a) => (a.length === 1 && a[0].kind === 'text' ? a[0] : null)).find(Boolean);
    const plain = text ? plainOf(text.word) : '';
    const more = looksLikeQuery(plain) ? ['sql'] : [];
    const start = plain.split(/%[-\d.]*[a-z]|\{\d/)[0];
    let count = 0;
    return args.flatMap((a) => {
      if (a[0] === text) return [];
      const isFirst = count++ === 0 && isOpenStart(start);
      return add(inputsIn(a), isFirst ? more : ['url', 'link', ...more]);
    });
  };

  const stepOf = (v, n, on) => {
    const step = v.steps[n - 1];
    if (step.index) return on;
    if (step.args) return callOf(v, n, on);
    if (step.name === 'as') return isNumberType(step.type) ? [] : on;
    const path = pathOf(v, n);
    if (!on.length || isHarmless(path)) return [];
    // form.name: look up what kind of value it is.
    const cleaned = cleansFor(path);
    const list = cleaned.length ? add(on, cleaned) : on;
    return list.flatMap((x) => partOf(x, step.name, v, step.s + step.name.length));
  };

  // One field of an object that was filled from the request.
  const partOf = (x, field, v, end) => {
    const cls = x.type ? app.classOf(x.type) : null;
    const type = cls?.fields.get(field)?.type ?? cls?.fields.get(field[0].toLowerCase() + field.slice(1))?.type;
    if (type && isNumberType(type)) return [];
    return [{ ...x, type, isWhole: x.isWhole && Boolean(type && app.classOf(type)), isObject: false, from: x.isWhole ? brief(info.text.slice(v.s, end), 50) : x.from }];
  };

  const argumentFor = (target, step, index) => {
    const name = target.params[index]?.name;
    const labelled = step.args?.find((a) => a.label === name);
    if (labelled) return labelled;
    const shift = lang === 'csharp' && target.params.length === (step.args?.length ?? 0) + 1 && /this/.test(target.params[0]?.type) ? 1 : 0;
    const arg = step.args?.[index - shift];
    return arg && !arg.label ? arg : null;
  };

  // Whether the function compares this value with a list or a pattern.
  const checked = (input) => {
    if (!input?.name) return false;
    const n = `${input.name.replace(/[^\w@]/g, '')}(?:\\??\\.\\w+(?:\\(\\))?|\\[[^\\]]*\\])*`;
    return new RegExp(`\\.(?:contains|containsKey|Contains|ContainsKey|include\\?|matches|IsMatch|Match|MatchString|matcher|match\\?|key\\?|member\\?)\\s*\\(?\\s*${n}\\s*[,)\\n]|\\b${n}\\s*\\.(?:matches|match\\??)\\s*\\(|\\bslices\\.Contains\\([^,]+,\\s*${n}|\\b(?:switch|when|case)\\s*\\(?\\s*${n}\\s*\\)?\\s*[{\\n]|\\b${n}\\s*(?:=~|!~)|\\b(?:isNumeric|isAlpha\\w*|isDigits|IsLocalUrl|valueOf|IsDefined)\\([^)]*\\b${n}|\\b${n}\\s*(?:!in|in|is not|is)\\s+(?:listOf|setOf|arrayOf|")|(?:\\b(?:if|unless|while|return|assert\\w*|require\\w*)\\b[^\\n;{]*?|(?:^|[\\n;{}])\\s*(?:\\w+\\.)*)(?:\\w*(?:[vV]alid|[sS]anit|[aA]llowed|[wW]hitelist)\\w*|SAFE\\w*|ALLOWED\\w*)[(\\[][^)\\]]*\\b${n}`).test(text);
  };

  // The values that a statement hands back.
  const answerIn = (s) => {
    const seq = valuesOf(s, info);
    if (fn.result && s === fn.head) return resultOf(fn);
    if (seq[0]?.op === 'return') return seq.slice(1).filter((v) => !(v.op !== undefined && v.word && lang === 'ruby'));
    return lang === 'ruby' && fn.lastOnes?.has(s.index) && !seq[0]?.word ? seq : null;
  };
  if (lang === 'ruby') fn.lastOnes ??= lastOnesOf(fn);

  const env = { app, fn, info, lang, text, inputs, types, typeOf, inputsIn, inputsOf, checked, answerIn, find: (v, n) => app.find(v, n, fn, typeOf), argumentFor, name: (input) => named(input, info.file.path) };

  for (const s of statementsOf(fn)) {
    if (!s) continue;
    visit(s, env);
    learn(s);
  }

  // Takes in what a statement does to the variables.
  function learn(s) {
    const seq = valuesOf(s, info);
    assign(seq);
    for (const v of seq) if (v.kind === 'group' && v.name === '(') for (const a of v.args) assign(a); // if ((x = read()) != null), for (String x : list)
    each(seq, (v) => {
      if (v.args && FILLED_BY.test(v.name)) fill(v, v.args, []);
      v.steps.forEach((step, k) => {
        if (!step.args) return;
        if (FILLED_BY.test(step.name)) fill(v, step.args, k === 0 && v.kind === 'name' ? [] : inputsOf({ ...v, steps: v.steps.slice(0, k), paths: null }), step.name);
        // list.add(x), text.append(x), user.setName(x)
        const before = inputs.get(v.name);
        if (k === 0 && v.kind === 'name' && !v.args && FILLS.test(step.name) && (!before || before.keys)) {
          const got = step.args.flatMap(inputsIn)[0];
          const key = step.args.length > 1 ? textIn(step.args[0]) : null;
          if (got && !checked(got)) inputs.set(v.name, before ? { ...before, keys: key ? new Set([...before.keys, key]) : undefined } : { ...got, name: undefined, keys: key ? new Set([key]) : undefined });
        }
        if (step.block?.params?.length) { // items.each do |item|
          const many = inputsOf({ ...v, steps: v.steps.slice(0, k), paths: null })[0];
          if (many) for (const p of step.block.params) inputs.set(p, many);
        }
      });
    });
  }

  function fill(v, args, on, name = v.name) {
    const isRequest = /^(Bind|ShouldBind|MustBind|BodyParser|QueryParser|ParamsParser|Read)/.test(name) && usesFramework;
    const got = on[0] ?? args.flatMap(inputsIn)[0] ?? (isRequest ? { from: 'the request', safeFor: NONE } : null);
    if (!got) return;
    for (const a of args) if (a[0]?.op === 'ref' && a[1]?.kind === 'name') inputs.set(a[1].name, { ...got, name: undefined, from: a[1].name, isWhole: true, type: types.get(a[1].name) ?? '' });
    if (lang !== 'go') return;
    const last = args.at(-1);
    if (isRequest && last?.length === 1 && last[0].kind === 'name' && !last[0].args) inputs.set(last[0].name, { from: last[0].name, isWhole: true, safeFor: NONE, type: types.get(last[0].name) ?? '' });
  }

  function assign(seq) {
    let at = seq.findIndex((x) => x.op !== undefined && SETS.test(x.op) && !x.word);
    if (at < 0) {
      // for (String x : list), for x in list, foreach (var x in list), for _, x := range list
      const inside = seq.findIndex((x) => x.op === ':' || x.op === 'in' || x.op === 'range');
      const name = inside > 0 ? seq.slice(0, inside).findLast((x) => x.kind === 'name') : null;
      if (name && !name.steps.length) {
        const many = inputsIn(seq.slice(inside + 1))[0];
        if (many) inputs.set(name.name, many);
        else inputs.delete(name.name);
      }
      if (lang === 'go' && seq[0]?.op === 'var' && seq[1]?.kind === 'name') types.set(seq[1].name, seq.slice(2).map((x) => (x.kind === 'name' ? pathOf(x) : '')).join(''));
      else if ((lang === 'java' || lang === 'csharp') && seq.length === 2 && seq[0].kind === 'name' && seq[1].kind === 'name' && !seq[1].steps.length) types.set(seq[1].name, pathOf(seq[0]));
      return;
    }
    const operator = seq[at].op;
    const right = seq.slice(at + 1);
    const left = seq.slice(0, at);
    if (operator === '<<' && (left.length !== 1 || lang !== 'ruby')) return;
    const range = right.findIndex((x) => x.op === 'range');
    const names = leftNames(left);
    if (!names.length) return;
    const type = declaredType(left, right);
    if (type && names[0].isPlain) types.set(names[0].name, type);
    const found = isNumberType(type) ? [] : inputsIn(range >= 0 ? right.slice(range + 1) : right);
    names.forEach((target, k) => {
      if (SKIPPED_NAME.test(target.name) && names.length > 1) return;
      const got = found.find((x) => !checked(x)) ?? null;
      const input = got && mixed(found.filter((x) => !checked(x)));
      const whole = names.length > 1 && lang === 'ruby' && right.filter((x) => x.op === ',').length === names.length - 1;
      const own = whole ? inputsIn(splitSeq(right)[k] ?? [])[0] : input;
      if (own && !(checked({ name: target.name }) && target.isPlain)) inputs.set(target.name, { ...own, name: undefined, type: own.type ?? (own.isWhole ? type : undefined) });
      else if (target.isPlain && operator !== '+=' && operator !== '<<' && operator !== '||=' && operator !== '??=') inputs.delete(target.name);
    });
  }

  function leftNames(left) {
    const out = [];
    const parts = splitSeq(left);
    for (const p of parts) {
      let v = p.findLast((x) => x.op === undefined);
      const colon = p.findIndex((x) => x.op === ':');
      if (colon > 0) v = p[colon - 1]; // val name: Type
      if (!v || v.op !== undefined || v.kind === 'text' || v.kind === 'num') continue;
      if (v.kind === 'group') { // (a, b) = …
        for (const a of v.args) if (a[0]?.kind === 'name') out.push({ name: a.at(-1).name, isPlain: true });
      } else if (!v.steps.length) out.push({ name: v.name, isPlain: true });
      else if (/^(this|self)$/.test(v.name)) out.push({ name: `this.${v.steps[0].name}`, isPlain: v.steps.length === 1 });
      else if (!v.steps.some((x) => x.args)) out.push({ name: v.name, isPlain: false });
    }
    return out;
  }

  function declaredType(left, right) {
    const colon = left.findIndex((x) => x.op === ':');
    if (colon > 0) return left.slice(colon + 1).map((x) => (x.kind === 'name' ? pathOf(x) : '')).join('');
    const own = left.filter((x) => x.kind === 'name');
    if (own.length > 1 && lang !== 'ruby' && !left.some((x) => x.op === ',')) return pathOf(own[0]);
    const first = right.find((x) => x.op === undefined);
    if (first?.kind === 'new') return first.name;
    if (first?.cast) return first.cast;
    if (lang === 'ruby' && first?.kind === 'name' && first.steps.at(-1)?.name === 'new') return first.name;
    const made = first?.kind === 'name' ? app.find(first, first.steps.length, fn, typeOf) : [];
    return made.length === 1 ? resultType(made[0]) : '';
  }
  return env;
}

// The kind of thing a function hands back: "(*User, error)" → "User", "Task<Order>" → "Order"
function resultType(fn) {
  const type = fn.info.lang === 'go' ? fn.type.split(',')[0].trim().split(' ').at(-1) : fn.type.replace(/^(?:ValueTask|Task|Optional|CompletableFuture|Mono)<(.+)>$/, '$1');
  return type.replace(/^[*&(]+/, '');
}

function splitSeq(seq) {
  const out = [[]];
  for (const x of seq) if (x.op === ',') out.push([]); else out.at(-1).push(x);
  return out.filter((x) => x.length);
}

// Several inputs in one value: it is only safe for what all of them are safe for.
function mixed(list) {
  return { ...list[0], safeFor: list.length === 1 ? list[0].safeFor : new Set(USES.filter((use) => list.every((x) => x.safeFor.has(use)))) };
}

function lastEnd(info, step) {
  const from = step.index ? info.text.indexOf(']', step.index.at(-1)?.e ?? step.s) : info.text.indexOf(')', step.args.at(-1)?.e ?? step.s);
  if (step.bare) return step.args.at(-1)?.e ?? step.s;
  return from < 0 ? step.s : from + 1;
}

// The code of a function as text, without comments.
// The statements of a function, those in its inner blocks included.
export const statementsOf = (fn) => fn.list ?? (fn.from === fn.to ? [fn.head] : fn.info.statements.slice(fn.from, fn.to));

export function codeOf(fn) {
  if (fn.code !== undefined) return fn.code;
  const { info } = fn;
  const parts = [];
  const list = fn.list ?? (fn.from === fn.to ? [fn.head] : [fn.head, ...info.statements.slice(fn.from, fn.to)]);
  for (const s of list) if (s?.items.length) parts.push(info.text.slice(s.items[0].s, Math.max(s.end, s.items[0].e)));
  fn.code = parts.join('\n').replace(/^[ \t]*(?:\/\/|#(?!\{)).*$/gm, '');
  return fn.code;
}

export function resultOf(fn) {
  const seq = valuesOf(fn.head, fn.info);
  const at = seq.findIndex((x) => x.op === (fn.info.lang === 'csharp' ? '=>' : '='));
  return seq.slice(at + 1);
}

// In Ruby, a function hands back its last value, also at the end of every "if" and "when".
function lastOnesOf(fn) {
  const out = new Set();
  const { statements } = fn.info;
  const take = (from, to) => {
    let k = to - 1;
    while (k > from && statements[k].level > statements[from].level) k--;
    if (k < from) return;
    const s = statements[k];
    const block = s.items.findLast((w) => w.t === 'block');
    if (block && /^(if|unless|case|begin)$/.test(block.v) && block.to > block.from) {
      let start = block.from;
      for (let i = block.from; i < block.to; i++) if (statements[i].level === s.level + 1 && /^(else|elsif|when|rescue|ensure|in)$/.test(statements[i].items[0]?.v ?? '')) {
        if (i > start) take(start, i);
        start = i + 1;
      }
      if (block.to > start) take(start, block.to);
    } else out.add(k);
  };
  if (fn.to > fn.from) take(fn.from, fn.to);
  return out;
}

// The values that the web framework fills in from the request.
export function entriesOf(app, fn) {
  if (fn.entries) return fn.entries;
  const out = new Map();
  fn.entries = out;
  const { lang } = fn.info;
  const add = (p) => {
    if (isNumberType(p.type) || !p.name) return;
    const cls = app.classOf(p.type);
    if (cls?.kind === 'enum') return;
    out.set(p.name, { from: p.name, safeFor: NONE, type: p.type, isWhole: Boolean(cls) || /Map|Dictionary|Form|JObject|JsonNode/.test(p.type) });
  };
  for (const p of fn.params) if (p.notes.some((n) => REQUEST_NOTE.test(n.name)) && !(lang === 'java' && p.notes.some((n) => n.name === 'Param') && !fn.route)) add(p);
  if (fn.route && lang !== 'go' && lang !== 'ruby') {
    for (const p of fn.params) {
      if (out.has(p.name) || p.notes.some((n) => /^(FromServices|Autowired|AuthenticationPrincipal|SessionAttribute|Context|Value|Inject|Suspended|CurrentUser)/.test(n.name))) continue;
      const cls = app.classOf(p.type);
      if (/^(String|string|String\[\]|string\[\]|List<String>|IEnumerable<string>|IFormFile\w*|MultipartFile|FormCollection|IFormCollection|JObject)\??$/.test(p.type) || (cls && cls.fields.size && !/(Service|Repository|Context|Manager|Session|Model|Dao|Principal|User\w*Details|Mapper|Client|Factory)$/.test(p.type))) add(p);
    }
  }
  if (lang === 'csharp' && fn.cls) for (const c of app.classes.get(fn.cls.name) ?? []) for (const [name, f] of c.fields) if (f.notes.some((n) => n.name === 'BindProperty') && !isNumberType(f.type)) out.set(name, { from: name, safeFor: NONE, type: f.type, isWhole: Boolean(app.classOf(f.type)) });
  return out;
}

// Hands input on to the functions that a statement calls. Returns the functions that now know more.
export function passOn(app, s, env) {
  const changed = new Set();
  const { info } = env;
  each(valuesOf(s, info), (v) => {
    for (let n = 0; n <= v.steps.length; n++) {
      const step = n === 0 ? v : v.steps[n - 1];
      if (!step.args?.length) continue;
      for (const target of env.find(v, n)) target.params.forEach((p, index) => {
        if (isNumberType(p.type)) return;
        const arg = env.argumentFor(target, step, index);
        const input = arg && env.inputsIn(arg).find((x) => !env.checked(x));
        if (input && app.give(target, p.name, { from: input.from, safeFor: input.safeFor, isWhole: input.isWhole, isObject: input.isObject, type: input.type ?? p.type, via: input.via ?? { file: info.file.path, line: s.line } })) changed.add(target);
      });
    }
  });
  return changed;
}

// What a function puts aside for its page: model.addAttribute("name", x), request.setAttribute("name", x), ViewBag.Name = x, @name = x.
export function handOver(app, s, env) {
  const { fn, info, lang } = env;
  const keep = (name, input) => {
    if (!input || input.safeFor.has('html') || env.checked(input) || app.handed.some((h) => h.name === name && h.fn === fn)) return;
    app.handed.push({ name, input, fn, file: info.file.path, line: s.line });
  };
  const seq = valuesOf(s, info);
  if (lang === 'ruby' || lang === 'csharp') {
    const at = seq.findIndex((x) => x.op === '=');
    const target = at === 1 ? seq[0] : null;
    if (target?.kind !== 'name') return;
    const name = lang === 'ruby' ? /^@\w+$/.exec(target.name)?.[0] : target.name === 'ViewBag' ? target.steps[0]?.name : target.name === 'ViewData' && target.steps[0]?.index ? textIn(target.steps[0].index[0]) : null;
    if (name && target.steps.length <= 1) keep(name, env.inputsIn(seq.slice(2))[0]);
    return;
  }
  if (lang === 'go') return;
  each(seq, (v) => {
    for (const step of v.steps) if (/^(addAttribute|setAttribute|addObject|put)$/.test(step.name ?? '') && step.args?.length === 2) {
      const name = textIn(step.args[0]);
      if (name) keep(name, env.inputsIn(step.args[1])[0]);
    }
  });
}
const textIn = (arg) => (arg?.[0]?.kind === 'text' && arg[0].word ? plainOf(arg[0].word) : null);

// The input that a page gets from the function that shows it.
function handedTo(app, fn, name) {
  const page = fn.info.file;
  const own = page.name.replace(/\..*$/, '').replace(/^_/, '').toLowerCase();
  const folder = page.dir.split('/').at(-1).toLowerCase();
  const fits = (h) => {
    if (h.name !== name) return false;
    if (fn.info.lang === 'ruby') return (h.fn.owner ?? '').replace(/^.*::/, '').replace(/Controller$/, '').replace(/([a-z0-9])([A-Z])/g, '$1_$2').toLowerCase() === folder;
    return new RegExp(`["'](?:[^"'\\s]*[/:])?${own}(?:\\.jsp[xf]?)?["']`, 'i').test(codeOf(h.fn));
  };
  const found = app.handed.find(fits);
  return found ? { ...found.input, name: undefined, via: found.input.via ?? { file: found.file, line: found.line } } : null;
}
export { textOf };
