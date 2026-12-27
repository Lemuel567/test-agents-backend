// Follows what visitors send through Java, Kotlin, C#, Go, Ruby and Python: into variables, through the app's own functions, and back.
import { changeBy, takenBy, usesAfter } from '../cleaned.js';
import { brief, named } from '../text/reading.js';
import { walk, resultsOf } from './branches.js';
import { anyOf, either, givenAt, splitChoice } from './constants.js';
import { createFacts } from './facts.js';
import { Known } from './known.js';
import { checkFor, cleansFor, COMMON, FORMATS, GO_CONTEXT, GO_FRAMEWORK, handsOn, isHarmless, isOpenStart, packs, PASS, PYTHON_SERVER, REQUEST_NOTE, shortPath, SOURCES, unpacks, USES } from './names.js';
import { checkedNames } from './name-lists.js';
import { hasLookedAt, isPlainPlace } from './path-checks.js';
import { nameIn } from './python-forms.js';
import { filledIn, givesData, percentValues } from './python-texts.js';
import { questionIn } from './searches.js';
import { codeOf, holds } from './text.js';
import { each, isNumberType, pathOf, textOf, valuesOf } from './trees.js';
import { plainOf } from './words.js';

const NONE = new Set();
const DECODES = /(?:(?:url|uri|html|xml|percent)\w*[._]?decode|unescape|unquote)[^()]*\(\)$/i;
const undone = (safeFor) => new Set([...safeFor].filter((use) => !UNDONE.has(use)));
const REPLACES = /^(?:replace|replaceAll|Replace|ReplaceAll|ReplaceAllString|ReplaceAllLiteralString|gsub!?|sub|tr|delete)$/;
const PUTS_IN = /^(?:replace|replaceAll|Replace|gsub|sub)$/;
const UNDONE = new Set(['sql', 'shell', 'file', 'html', 'code', 'search', 'quoted', 'doubled']); // What decoding a value undoes: %27 becomes a quote
const JVM_LANG = /^(java|kotlin)$/;
const TEXT_CLASS = /^(?:java\.lang\.)?(?:String|StringBuilder|StringBuffer)$/; // new String(x) is still x.
const COMPARES = /^(==|!=|<|>|<=|>=|===|=~|!~|is|in|instanceof|<=>|!|not)$/;
const COUNTS = /^(\*|\/|-|\^|&|\*\*|\/\/)$/;
const COUNTS_IN_PYTHON = /^(\*|-|\^|&|\*\*|\/\/)$/; // Path('files') / name
const SETS = /^(=|:=|\+=|\|\|=|\?\?=|&&=|<<)$/;
const SETS_ANY = /^(?::?|[-+*/%&|^@]|\/\/|\*\*|<<|>>)=$/;
const ADDS = /^[+%/|]=$/; // The new value still holds the old one.
const FILLS = /^(append|add|put|push|insert|concat|write|set\w*|Add|Append\w*|Insert|Push|Put|Write\w*|Set\w*|unshift|<<|addAll|AddRange|merge!|Enqueue|store)$/;
const FILLS_IN_PYTHON = /^(?:append|appendleft|add|insert|extend|update|setdefault|put|push|set|write|writelines)$/;
const FILLED_BY = /^(Decode|Unmarshal|Bind\w*|ShouldBind\w*|MustBind\w*|BodyParser|QueryParser|ParamsParser|ReadJSON|ReadForm|ReadBody|DecodeJSON\w*|ParseBody|ParseForm)$/;
const MAY_CHECK = /contains|include\?|match|key\?|member\?|=~|!~|isNumeric|isAlpha|isDigits|IsLocalUrl|valueOf|IsDefined|\b(?:in|is|not)\s+(?:listOf|setOf|arrayOf|")|valid|sanit|allowed|whitelist|safe/i;
const SENDS_ALL = /\.(?:args|form|forms|values|json|data|GET|POST|query|params|query_params|get_json\(\)|json\(\)|form\(\)|post\(\)|get_data\(\)|body|json_body)$/; // Every field, not only one
const ASKS_OTHERS = /\breq(?:uest)?\s*=\s*[\w.]*Request\(/; // A request that the app sends itself
const SKIPPED_NAME = /^(_|err|error|ok|e|ex|exc|exception)$/;

// List<OrderDto>, IEnumerable<OrderDto>, OrderDto[], []OrderDto: what is in the list
const LIST_OF = /^(?:final\s+)?(?:\w+\.)*(?:I?(?:Enumerable|List|Collection|ReadOnlyList|ReadOnlyCollection|Set|HashSet)|Iterable|Optional|ArrayList|LinkedList|MutableList)<\s*([\w.]+)\??\s*>\??$|^([\w.]+)\??\[\]\??$|^\[\]\*?([\w.]+)$/;

// The functions and classes of the app: who calls whom, what they are given and what they hand back.
// finder(v, n, around): the app's own functions behind a call, for languages with rules of their own.
export function createApp(infos, project, finder = null) {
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
    const own = classes.get(simple(type)) ?? classes.get(simple(LIST_OF.exec(type ?? '')?.slice(1).find(Boolean))) ?? [];
    return own.find((c) => c.fields.size) ?? own[0] ?? null;
  };
  // Whether a class is this type, is built on it, or is what the type is built on.
  const related = new Map();
  const isOwn = (owner, type) => {
    const name = simple(type);
    if (!name) return false;
    const key = `${owner} ${name}`;
    if (!related.has(key)) related.set(key, isRelated(owner, name, 0) || (classes.get(name) ?? []).some((c) => c.bases.some((b) => owner === simple(b))));
    return related.get(key);
  };
  const isRelated = (owner, name, depth) => owner === name || (depth <= 4 && (classes.get(owner) ?? []).some((c) => c.bases.some((b) => isRelated(simple(b), name, depth + 1))));

  // The app's own functions behind a call: one, or a few when several classes fill in the same interface. `typeOf` gives the type of a variable.
  function find(v, n, around, typeOf) {
    if (finder) return finder(v, n, around);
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
    const type = n === 1 && v.kind === 'new' ? on : n === 1 && v.kind === 'name' ? typeOf(on) : v.steps[n - 2] && /^(this|self)$/.test(v.name) ? typeOf(on) : '';
    if (type) {
      const near = all.filter((f) => f.info === around.info && isOwn(f.owner, type)); // A class inside this one
      return few(near.length ? near : all.filter((f) => isOwn(f.owner, type)));
    }
    return COMMON.test(name) ? null : only(all.filter((f) => f.owner));
  }

  // Whether this told us something new about the function.
  function give(fn, name, input) {
    const names = given.get(fn) ?? given.set(fn, new Map()).get(fn);
    const before = names.get(name);
    const isWorse = before?.isObject && !input.isObject; // The value itself instead of an object that holds it.
    const fields = before ? allFields([before, input]) : input.fields;
    if (before && !isWorse && before.fields?.size === fields?.size && [...before.safeFor].every((use) => input.safeFor.has(use))) return false;
    names.set(name, before ? { ...(isWorse ? input : before), fields, safeFor: new Set([...before.safeFor].filter((use) => input.safeFor.has(use))) } : input);
    return true;
  }

  // What a function hands back: the numbers of the values that come back, and input it reads itself. fixed: one of the app's own texts, always.
  function answerOf(fn) {
    if (answers.has(fn)) return answers.get(fn);
    const answer = [];
    const values = [];
    const isPython = fn.info.lang === 'python';
    let parts = null; // Python: what each place of "return a, b" holds
    let isUneven = false;
    const isData = [];
    answers.set(fn, answer); // Also stops functions that call themselves.
    if (isNumberType(fn.type)) return answer;
    const start = new Map(fn.params.map((p, index) => [p.name, { from: p.name, index, safeFor: isNumberType(p.type) ? new Set(USES) : NONE, type: p.type }]));
    follow(app, fn, (s, env) => {
      const back = env.answerIn(s);
      if (!back) return;
      if (back.length) values.push(env.fixedOf(back));
      const take = (list, seq) => {
        for (const input of env.inputsIn(seq)) {
          if (env.checked(input)) continue;
          const same = list.find((x) => x.index === input.index && x.from === input.from);
          if (same) same.safeFor = new Set([...same.safeFor].filter((use) => input.safeFor.has(use)));
          else if (list.length < 12) list.push({ ...input, via: input.index === undefined ? input.via ?? { file: fn.info.file.path, line: s.line } : undefined });
        }
      };
      take(answer, back);
      if (!isPython || (back.length === 1 && back[0].name === 'None')) return;
      isData.push(givesData(back, env));
      const own = back.length === 1 && back[0].kind === 'group' && back[0].name === '(' && !back[0].steps.length ? back[0].args : splitSeq(back);
      parts ??= own.map(() => []);
      if (own.length < 2 || own.length !== parts.length) isUneven = true;
      else own.forEach((seq, k) => take(parts[k], seq));
    }, start);
    answer.parts = isUneven ? null : parts;
    answer.isData = isData.length > 0 && isData.every(Boolean);
    // A function that checks a path or an address, and hands it back
    for (const use of ['file', 'url', 'link']) if (answer.length && holds(fn, checkFor(use, fn.info.lang))) for (const x of answer) x.safeFor = new Set([...x.safeFor, use]);
    answer.fixed = values.length ? either(values) : null;
    return answer;
  }

  const app = { project, infos, classes, classOf, find, give, answerOf, given: (fn) => given.get(fn) ?? new Map(), byName, handed: [] };
  return app;
}

// Input that only one of several branches lets through is still input. It is only safe for what it is safe for in all of them.
function anyInput(list) {
  const found = list.filter(Boolean);
  if (found.length < 2 || found.every((x) => x === found[0])) return found[0];
  const keys = found.every((x) => x.keys) ? new Set(found.flatMap((x) => [...x.keys])) : undefined;
  return { ...(found.find((x) => !x.isObject) ?? found[0]), keys, fields: allFields(found), safeFor: sharedBy(found) };
}
// new Item { Name = input } and item.setName(input) say nothing about item.Id. No list means that any field can hold input.
const allFields = (list) => (list.every((x) => x.fields) ? new Set(list.flatMap((x) => [...x.fields])) : undefined);
const sharedBy = (list) => new Set(USES.filter((use) => list.every((x) => x.safeFor.has(use))));
const sameText = (list) => either(list.map((x) => x ?? null)) ?? undefined;

// class Handler(BaseHTTPRequestHandler): Python's own web server. There can be a class of the app in between.
const answersRequests = (app, cls, depth = 0) => Boolean(cls) && depth < 5 && cls.bases.some((b) => /HTTPRequestHandler$/.test(b)
  || (app.classes.get(b.split('.').at(-1)) ?? []).some((c) => c !== cls && answersRequests(app, c, depth + 1)));

// Goes through the statements of a function, branch by branch. `visit` sees each one, together with what is known at that point.
export function follow(app, fn, visit, start = null) {
  const { info } = fn;
  const { lang } = info;
  const outside = (list) => list?.filter(([name]) => !fn.params.some((p) => p.name === name)) ?? []; // What is known about the names of the function around this one
  const inputs = new Known([...outside(fn.around?.inputs), ...(start ?? [...entriesOf(app, fn), ...app.given(fn)])], anyInput);
  const fixed = new Known([...outside(fn.around?.fixed), ...(start ? fn.params.map((p, k) => [p.name, givenAt(k)]) : [])], sameText); // See facts.js
  const isPython = lang === 'python';
  const types = new Map(fn.params.map((p) => [p.name, p.type]));
  const names = new Set([...types.keys(), ...(fn.around?.names ?? [])]); // The variables of the function
  const innerOnes = []; // The functions that are written inside this one
  const text = codeOf(fn);
  const usesFramework = lang === 'go' && info.imports.some((x) => GO_FRAMEWORK.test(x.name));
  const isServer = isPython && answersRequests(app, fn.own?.owner);

  const typeOf = (name) => types.get(name) ?? fieldOf(fn.cls, name)?.type ?? '';
  const fieldOf = (cls, name) => {
    for (const c of cls ? app.classes.get(cls.name) ?? [cls] : []) if (c.fields.has(name)) return c.fields.get(name);
    return null;
  };

  // The part of a value that comes from the request: how many steps it takes, or -1.
  const sourceIn = (v) => {
    if (v.kind !== 'name' || (inputs.has(v.name) && lang !== 'ruby')) return -1;
    if (isPython && /^req/.test(v.name) && holds(fn, ASKS_OTHERS)) return -1;
    if (isPython && v.name === 'self' && v.steps[1]?.name === 'data' && fn.own?.owner?.bases.some((b) => /Form$/.test(b))) return 2; // WTForms: self.name.data
    const full = pathOf(v);
    let best = 0;
    const tries = lang === 'kotlin' ? [...SOURCES.kotlin, ...SOURCES.java] : SOURCES[lang];
    for (const re of usesFramework ? [...tries, GO_CONTEXT] : isServer ? [...tries, PYTHON_SERVER] : tries) {
      const m = re.exec(full);
      if (m && m[0].length > best) best = m[0].length;
    }
    if (!best) return lang === 'csharp' ? control(v) : -1;
    if (lang === 'csharp' && /^\w+\.(?:PostedFile\.)?FileName$/.test(full.slice(0, best)) && !isUpload(v.name)) return -1;
    for (let n = 0; n <= v.steps.length; n++) if (pathOf(v, n).length >= best) return n;
    return -1;
  };
  // C#: file.FileName is what the visitor calls the file. row.FileName may be a name in the database.
  const isUpload = (name) => {
    const type = typeOf(name);
    if (type && type !== 'var') return /FormFile|PostedFile|FileUpload|BrowserFile|MultipartFile|^HttpFile/.test(type);
    const from = new RegExp(`\\b${name.replace(/\W/g, '')}\\s*(?:=(?!=)|\\bin\\b)\\s*([^;{]{0,200})`).exec(text)?.[1]; // var file = …, foreach (var file in …)
    if (from !== undefined) return /\bFiles?\b|FormFile|PostedFile|[uU]pload/.test(from) || /FormFile|PostedFile|BrowserFile/.test(typeOf(/^\w+/.exec(from)?.[0] ?? ''));
    return /file|upload|attachment|photo|image|^f$/i.test(name);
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
  const counts = isPython ? COUNTS_IN_PYTHON : COUNTS;
  const inputsIn = (seq) => {
    if (isPython && seq.some((x) => x.word)) {
      const at = seq.findIndex((x) => x.word && /^(?:for|lambda)$/.test(x.op));
      if (at >= 0) return seq[at].op === 'for' && at > 0 ? madeFrom(seq, at) : inputsIn(seq.slice(0, at));
    }
    const choice = choiceIn(seq);
    if (choice) return choice;
    const out = [];
    const asks = seq.findLastIndex((x) => x.op === '?' || (x.op === '&&' && lang === 'ruby')); // Up to there, values are only looked at: a ? b : c
    const starts = []; // Where the sum begins that a value is part of: base + "/users/" + id
    let asked = null;
    for (let k = 0; k < seq.length; k++) {
      const v = seq[k];
      if (v.op !== undefined) continue;
      const a = seq[k - 1]?.op;
      const b = seq[k + 1]?.op;
      starts[k] = (a === '+' || (a === '/' && isPython)) && k > 1 && seq[k - 2].op === undefined ? starts[k - 2] : k;
      if (a === '%' && isPython && k > 1 && seq[k - 2].kind === 'text') { // "… %s" % name
        out.push(...filled(seq[k - 2], '%', percentValues([v])));
        continue;
      }
      if (COMPARES.test(a ?? '') || (COMPARES.test(b ?? '') && b !== '!' && (b !== 'not' || isPython)) || (counts.test(a ?? '') && !(k === 1 && a[0] === '*')) || (counts.test(b ?? '') && b !== '*')) continue;
      if (k < asks) continue;
      const own = inputsOf(v);
      // In base + "/users/" + id, the id cannot change which server is meant.
      const first = own.length && starts[k] < k ? seq[starts[k]] : null;
      const question = own.length && (a === '+' || b === '+' || v.parts?.length > 1) ? (asked ??= seq.flatMap((x) => (x.kind === 'text' ? questionIn(plainOf(x.word, '1'), info) : []))) : [];
      const more = [...(first && !(first.kind === 'text' && isOpenStart(plainOf(first.word))) ? ['url', 'link'] : []), ...question];
      out.push(...(more.length ? add(own, more) : own));
    }
    return out;
  };
  // "a ? b : c", and in Kotlin and Ruby "if (a) b else c": what each branch gives, as far as it can be reached.
  const choiceIn = (seq) => {
    for (const x of seq) if (x.word && x.given) return x.given.inputs;
    const ways = resultsOf(seq, info);
    if (ways) return ways.flatMap(inputsIn);
    const parts = splitChoice(seq);
    if (!parts) return null;
    const [cond, yes, no] = parts;
    const answer = facts.decide(cond);
    return [true, false].flatMap((holds) => {
      if (answer === !holds) return [];
      for (const known of [inputs, fixed]) known.start();
      facts.narrow(cond, holds);
      const own = inputsIn(holds ? yes : no);
      for (const known of [inputs, fixed]) known.undo();
      return own;
    });
  };
  // Python: [name.strip() for name in names if name]
  const madeFrom = (seq, at) => {
    for (const known of [inputs, fixed]) known.start();
    for (let from = at; from >= 0;) {
      const next = seq.findIndex((x, k) => k > from && x.word && x.op === 'for');
      eachOf(seq.slice(from, next < 0 ? undefined : next));
      from = next;
    }
    const own = inputsIn(seq.slice(0, at)).map((x) => ({ ...x, name: undefined, isAll: undefined }));
    for (const known of [inputs, fixed]) known.undo();
    return own;
  };
  // "… %s" % name and "… {}".format(name): the text says what the values become part of.
  const filled = (text, sign, args) => {
    const plain = plainOf(text.word);
    const more = questionIn(plain, info);
    return filledIn(plain, sign, args).flatMap((p) => (p.isNumber ? [] : add(inputsIn(p.seq), p.before === null || isOpenStart(p.before) ? more : ['url', 'link', ...more])));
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
      const form = isPython ? app.formAt(fn, v, source) : null;
      list = isPython && (givesNumber(last) || (form?.field && form.isHarmless(form.field))) ? [] : [{ from: brief(info.text.slice(v.s, Math.max(end, v.s)), 50), safeFor: NONE, isAll: isPython && SENDS_ALL.test(pathOf(v, source)), form: form?.field === null ? form : undefined }];
    } else if (v.kind === 'text') {
      const more = v.parts.length > 1 ? questionIn(plainOf(v.word, '1'), info) : [];
      list = v.parts.flatMap((p, k) => (typeof p === 'string' ? [] : add(inputsIn(p), [...(k > 1 || !isOpenStart(v.parts[0]) ? ['url', 'link'] : []), ...more])));
    }
    else if (v.kind === 'group') list = v.args.flatMap((a, k) => (isPython && v.name !== '(' ? inputsIn(a).map((x) => ({ ...x, isAll: undefined, isPart: v.name === '[' && k > 0 })) : inputsIn(a)));
    else if (v.kind === 'name' && !v.args) {
      const isSelf = /^(this|self)$/.test(v.name);
      const field = v.steps[0] && !v.steps[0].args && !v.steps[0].index && (isSelf || isPython) && !inputs.has(v.name) ? inputs.get(`${isSelf ? 'this' : v.name}.${v.steps[0].name}`) : undefined;
      if (field && isPython) from = 1;
      const own = inputs.get(v.name) ?? field;
      const slot = own && !field && facts.slotOf(v);
      if (slot) {
        from = 1;
        list = slot.inputs;
      } else if (own && !isOtherKey(own, v.steps[field ? 1 : 0])) list = [{ ...own, name: field ? undefined : v.name }];
    } else if (v.args) list = callOf(v, 0, []);
    for (let n = from + 1; n <= v.steps.length && (list.length || v.steps.slice(n - 1).some((x) => x.args)); n++) list = stepOf(v, n, list);
    if (list.length && v.kind === 'name' && !isPython && list.some((x) => !x.safeFor.has('file')) && hasLookedAt(app, fn, v)) return add(list, ['file']);
    return list;
  };

  // session.setAttribute("lang", x) says nothing about session.getAttribute("role").
  const isOtherKey = (input, step) => {
    const key = input.keys && step && (step.index ? textIn(step.index[0]) : /^(?:get\w*|Get\w*|remove|fetch|pop)$/.test(step.name) ? textIn(step.args?.[0]) : null);
    return Boolean(key) && !input.keys.has(key);
  };

  // Flask: request.args.get("page", 1, type=int)
  const givesNumber = (step) => Boolean(step.args?.some((a) => a.label === 'type' && a.length === 1 && a[0].kind === 'name' && isNumberType(a[0].name)));

  // The result of a call: helper(x), new File(x), Paths.get(x)
  const callOf = (v, n, on) => {
    const step = n === 0 ? v : v.steps[n - 1];
    const path = shortPath(pathOf(v, n), lang);
    if (isPython && givesNumber(step)) return [];
    const asked = on.length && !step.args.length ? /^(?:get|is)([A-Z]\w*)$/.exec(step.name)?.[1] : null;
    if (asked && on.some((x) => x.fields)) {
      on = on.filter((x) => !isOtherField(x, asked));
      if (on.length && on.every((x) => x.fields?.has(asked.toLowerCase()))) return on.flatMap((x) => partOf(x, asked, v, step.s + step.name.length));
    }
    const targets = isHarmless(path, lang) && !(isPython && n === 0) ? null : app.find(v, n, fn, typeOf);
    if (!targets || (!targets.length && isHarmless(path, lang))) return [];
    if (targets.length) {
      if (isPython && targets[0].name === '__init__' && step.name !== '__init__') return (step.args ?? []).flatMap(inputsIn).map((x) => ({ ...x, name: undefined, isAll: undefined, isWhole: false, isObject: true, type: step.name }));
      return targets.flatMap((target) => app.answerOf(target).flatMap((x) => handedBack(x, target, step)));
    }
    const isPacked = packs(path, lang);
    if (isPacked || unpacks(path, lang)) {
      const own = [...on, ...(step.args ?? []).flatMap(inputsIn)];
      return own.map((x) => (isPacked ? { ...x, safeFor: new Set(USES), packed: x.packed ?? x.safeFor } : { ...x, safeFor: x.packed ?? undone(x.safeFor), packed: undefined }));
    }
    const isFormat = FORMATS.test(path);
    const passes = on.length || PASS[lang].test(path) || (lang === 'kotlin' && PASS.java.test(path)) || handsOn(path, lang) || (isPython && isFormat && v.kind === 'text');
    // PAGE.replace("NAME", name): the new text stands somewhere in the result.
    if (!on.length && n && step.args.length === 2 && PUTS_IN.test(step.name)) return add(inputsIn(step.args[1]), ['url', 'link']);
    if (!passes) return [];
    if (isPython && isFormat && v.kind === 'text' && n === 1) return filled(v, '{', step.args);
    let list = isFormat ? [...on, ...formatted(v, step)] : [...on, ...(step.args ?? []).flatMap(inputsIn)];
    if (isPython) list = ownParts(path, step, on, list);
    if (step.kind === 'new' && !step.isList && list.length && !TEXT_CLASS.test(step.name)) {
      const fields = step.args.every((a) => a.label) ? new Set(step.args.filter((a) => inputsIn(a).length).map((a) => a.label.toLowerCase())) : undefined;
      return list.map((x) => ({ ...x, isWhole: false, isObject: true, fields, type: step.name }));
    }
    if (DECODES.test(path)) return list.map((x) => ({ ...x, safeFor: undone(x.safeFor) })); // Quotes that were taken out before can come back.
    const cleaned = [...cleansFor(path, lang), ...quotesIn(path, step)];
    const change = changeIn(path, v, n);
    if (change) list = list.map((x) => withoutSigns(x, change));
    return cleaned.length ? add(list, cleaned) : list;
  };
  const withoutSigns = (x, change) => {
    const gone = takenBy(change, x.gone);
    return { ...x, gone, safeFor: new Set([...x.safeFor, ...usesAfter(gone)]) };
  };
  const handedBack = (x, target, step) => {
    if (x.index === undefined) return [x];
    const arg = argumentFor(target, step, x.index);
    return arg ? inputsIn(arg).map((i) => ({ ...i, safeFor: new Set([...i.safeFor, ...x.safeFor]) })) : [];
  };
  // where, values = scope(name): every name gets its own part. Null when that is not known.
  const partsFrom = (seq, count) => {
    const v = seq.at(-1);
    if (v?.kind !== 'name' || seq.some((x) => x !== v && x.op !== 'await')) return null;
    const n = v.steps.length;
    const step = n ? v.steps[n - 1] : v;
    if (!step.args) return null;
    if (count === 2 && /(?:^|\.)path\.split(?:ext)?\(\)$/.test(pathOf(v))) return [inputsIn(step.args[0]), add(inputsIn(step.args[0]), ['file'])]; // The ending of a file, or its name without folders
    const targets = app.find(v, n, fn, typeOf);
    const all = targets.map((target) => app.answerOf(target).parts);
    if (!all.length || all.some((parts) => parts?.length !== count)) return null;
    return Array.from({ length: count }, (_, k) => targets.flatMap((target, i) => all[i][k].flatMap((x) => handedBack(x, target, step))));
  };
  // What a replacement does with a text: name.replaceAll("[^a-z]", ""), re.sub("[^a-z]", "", name), Regex.Replace(name, "[^a-z]", ""), name.gsub(/[^a-z]/, "")
  const changeIn = (path, v, n) => {
    const step = n === 0 ? v : v.steps[n - 1];
    if (!step.args || !REPLACES.test(step.name)) return null;
    if (/^(?:delete|tr)$/.test(step.name)) { // Ruby: name.delete("^a-z")
      const signs = textIn(step.args[0]);
      return lang === 'ruby' && signs ? changeBy({ pattern: `[${signs.replace(/[\]\\]/g, '\\$&')}]`, by: textIn(step.args[1]) ?? '' }) : null;
    }
    const isGo = /^ReplaceAll(?:Literal)?String$/.test(step.name); // regexp.MustCompile("[^a-z]").ReplaceAllString(name, "")
    const at = isGo ? 0 : /^(?:strings|Regex)\./.test(path) ? 1 : 0;
    const what = isGo ? (n > 1 ? v.steps[n - 2] : n === 1 ? v : null)?.args?.[0] : step.args[at];
    const by = /^(?:string|String)\.Empty$/.test(textOf(step.args[at + 1])) ? '' : textIn(step.args[at + 1]);
    if (by === null) return null;
    const inside = what?.length === 1 ? what[0] : null;
    const isPattern = isGo || path === 're.sub()' || /^Regex\./.test(path) || (lang === 'java' && step.name === 'replaceAll') || (lang === 'ruby' && inside?.word?.v === '/')
      || inside?.name === 'Regex' || inside?.steps?.[0]?.name === 'toRegex';
    const text = inside?.name === 'Regex' ? textIn(inside.args?.[0]) : inside?.steps?.length && !isPattern ? null : textIn(what);
    if (text === null) return null;
    return changeBy({ ...(isPattern ? { pattern: text } : { text }), by, isAll: lang !== 'ruby' || step.name === 'gsub' });
  };
  const textOf = (arg) => (arg?.length === 1 && arg[0].kind === 'name' ? [arg[0].name, ...arg[0].steps.map((s) => s.name)].join('.') : '');
  // name.replace("'", "''"), strings.ReplaceAll(name, "'", "''"), re.sub("['\"]", "", name)
  const quotesIn = (path, step) => {
    if (!/^(?:replace|replaceAll|Replace|ReplaceAll|gsub|sub|tr|delete)$/.test(step.name)) return [];
    const at = /^strings\./.test(path) ? 1 : 0;
    if (!/^(?:\\?['"]|\[[^\]^]*['"][^\]]*\]\+?)$/.test(textIn(step.args[at]) ?? '')) return [];
    const by = textIn(step.args[at + 1]) ?? (step.args[at + 1] ? '\\' : '');
    return by === "''" ? ['doubled'] : /['"\\]/.test(by) ? [] : ['quoted']; // A backslash in front of a quote is no protection: the visitor can send one too.
  };

  // What a Python call really hands on: data.get("name", other) gives no name of a key, and Path("files", name) begins with "files".
  const ownParts = (path, step, on, list) => {
    if (on.length && /\.(?:get|getlist|pop|split|rsplit|partition|strip|lstrip|rstrip|encode|decode|setdefault)\(\)$/.test(path)) return /\.(?:get|getlist|pop|setdefault)\(\)$/.test(path) ? partsOf(on, step) : on;
    if (/(?:^|\.)(?:Path|PurePath|join)\(\)$/.test(path) && step.args.length > 1) return step.args.flatMap((a, k) => (k ? add(inputsIn(a), ['url', 'link']) : inputsIn(a)));
    if (/(?:^|\.)urljoin\(\)$/.test(path)) return list; // A whole address in the second place wins.
    return list.some((x) => x.isPart) ? list.map((x) => ({ ...x, isPart: undefined })) : list;
  };
  const partsOf = (list, step) => {
    if (!list.some((x) => x.isPart || x.isAll || x.form)) return list;
    const field = nameIn(step);
    return list.filter((x) => !(x.form && field && x.form.isHarmless(field))).map((x) => ({ ...x, isPart: undefined, isAll: undefined, form: undefined }));
  };

  // String.format("select … %s", id): the text says what the values become part of.
  const formatted = (v, step) => {
    const args = step.args ?? [];
    const text = v.kind === 'text' && step !== v ? v : args.map((a) => (a.length === 1 && a[0].kind === 'text' ? a[0] : null)).find(Boolean);
    const plain = text ? plainOf(text.word) : '';
    const more = questionIn(plain, info);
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
    if (step.index) return partsOf(on, step);
    if (step.args) return callOf(v, n, on);
    if (step.name === 'as') return isNumberType(step.type) ? [] : on;
    const path = pathOf(v, n);
    if (!on.length || isHarmless(path, lang)) return [];
    // form.name: look up what kind of value it is.
    const cleaned = cleansFor(path, lang);
    const list = cleaned.length ? add(on, cleaned) : on;
    const isUpload = isPython && step.name === 'name'; // Django only keeps the last part of the name of an uploaded file.
    return list.flatMap((x) => partOf(isUpload && /\b(?:FILES|cleaned_data)\b/.test(x.from) ? { ...x, safeFor: new Set([...x.safeFor, 'file']) } : x, step.name, v, step.s + step.name.length));
  };

  // item.Id, when only item.Name was filled in. A field that the class puts together from others can still hold it.
  const isOtherField = (x, field) => {
    if (!x.fields || x.fields.has(field.toLowerCase())) return false;
    const cls = x.type ? app.classOf(x.type) : null;
    return !cls || cls.fields.has(field) || cls.fields.has(field[0].toLowerCase() + field.slice(1));
  };

  // One field of an object that was filled from the request.
  const partOf = (x, field, v, end) => {
    if (isOtherField(x, field)) return [];
    const cls = x.type ? app.classOf(x.type) : null;
    const type = cls?.fields.get(field)?.type ?? cls?.fields.get(field[0].toLowerCase() + field.slice(1))?.type;
    if (type && (isNumberType(type) || app.classOf(type)?.kind === 'enum')) return []; // Only a few fixed names fit into an enum.
    return [{ ...x, type, fields: undefined, isWhole: x.isWhole && Boolean(type && app.classOf(type)), isObject: false, from: x.isWhole ? brief(info.text.slice(v.s, end), 50) : x.from }];
  };

  const argumentFor = (target, step, index) => {
    const name = target.params[index]?.name;
    const labelled = step.args?.find((a) => a.label === name);
    if (labelled) return labelled;
    if (target.params[index]?.stars) { // Python: def find(*names, **more)
      const rest = target.params[index].stars === '*' ? step.args?.slice(index).filter((a) => !a.label) : step.args?.filter((a) => a.label && !target.params.some((p) => p.name === a.label));
      return rest?.length ? rest.flat() : null;
    }
    const shift = lang === 'csharp' && target.params.length === (step.args?.length ?? 0) + 1 && /this/.test(target.params[0]?.type) ? 1 : 0;
    const arg = step.args?.[index - shift];
    return arg && !arg.label ? arg : null;
  };

  // Whether the function compares this value with a list or a pattern.
  const checked = (input) => {
    if (!input?.name) return false;
    if (!isPython && !holds(fn, MAY_CHECK)) return false;
    fn.checks ??= new Map(); // Name → yes or no
    if (!fn.checks.has(input.name)) fn.checks.set(input.name, isPython ? isCheckedInPython(input.name) : isChecked(input.name));
    return fn.checks.get(input.name);
  };
  const isChecked = (name) => {
    const n = `${name.replace(/[^\w@]/g, '')}(?:\\??\\.\\w+(?:\\(\\))?|\\[[^\\]]*\\])*`;
    const isListed = `[\\w.]*\\w\\.(?:contains|containsKey|Contains|ContainsKey|include\\?|key\\?|member\\?)\\s*\\(\\s*${n}\\s*\\)`; // LIST.contains(name)
    const open = text.replace(new RegExp(`\\bif\\s*\\(?\\s*${isListed}\\s*\\)?\\s*\\{?\\s*(?=(?:return|throw|continue|break|raise|next)\\b)|\\b(?:return|raise|next)\\b[^\\n]*?\\bif\\s+${isListed}`, 'g'), ' '); // Names that are left out say nothing about the others.
    return new RegExp(`\\.(?:contains|containsKey|Contains|ContainsKey|include\\?|matches|IsMatch|Match|MatchString|matcher|match\\?|key\\?|member\\?)\\s*\\(?\\s*${n}\\s*[,)\\n]|\\b${n}\\s*\\.(?:matches|match\\??)\\s*\\(|\\bslices\\.Contains\\([^,]+,\\s*${n}|\\b${n}\\s*(?:=~|!~)|\\b(?:isNumeric|isAlpha\\w*|isDigits|IsLocalUrl|valueOf|IsDefined)\\([^)]*\\b${n}|\\b${n}\\s*(?:!in|in|is not|is)\\s+(?:listOf|setOf|arrayOf|")|(?:\\b(?:if|unless|while|return|assert\\w*|require\\w*)\\b[^\\n;{]*?|(?:^|[\\n;{}])\\s*(?:\\w+\\.)*)(?:\\w*(?:[vV]alid|[sS]anit|[aA]llowed|[wW]hitelist)\\w*|SAFE\\w*|ALLOWED\\w*)[(\\[][^)\\]]*\\b${n}`).test(open);
  };

  // Python: name in LIST, re.match(PATTERN, name), name.isdigit(), if is_valid(name)
  const isCheckedInPython = (name) => (fn.checked ??= checkedNames(text)).has(name);

  // The values that a statement hands back.
  const answerIn = (s) => {
    const seq = valuesOf(s, info);
    if (fn.result && s === fn.head) return resultOf(fn);
    const at = seq.findIndex((x) => x.word && (x.op === 'return' || (isPython && x.op === 'yield'))); // Also: if (a) return b;
    if (at >= 0) {
      const end = lang === 'ruby' ? seq.findIndex((x, k) => k > at && x.word && /^(if|unless)$/.test(x.op) && !x.given) : -1; // return a if b
      return seq.slice(at + 1, end < 0 ? undefined : end);
    }
    return lang === 'ruby' && fn.lastOnes?.has(s.index) && (!seq[0]?.word || seq[0].given) ? seq : null;
  };
  if (lang === 'ruby') fn.lastOnes ??= lastOnesOf(fn);

  const facts = createFacts({ app, fn, inputs, fixed, typeOf, isOwnName: (name) => names.has(name), fieldOf: isPython ? pythonField : (name) => fieldOf(fn.cls, name), inputsIn, checked, argumentFor });
  const { fixedOf, placesOf, entriesOf: slotsOf } = facts;
  const env = { app, fn, info, lang, text, typeOf, inputsIn, inputsOf, checked, answerIn, fixedOf, placesOf, entriesOf: slotsOf, find: (v, n) => app.find(v, n, fn, typeOf), argumentFor, name: (input) => named(input, info.file.path) };

  walk(fn, [inputs, fixed], {
    visit: (s) => visit(s, env),
    learn,
    decide: facts.decide,
    narrow: facts.narrow,
    settle: facts.settle,
    unsettle: facts.unsettle,
    valueOf: (seq) => ({ inputs: inputsIn(seq).filter((x) => !checked(x)), fixed: fixedOf(seq) }),
    inside: (s) => {
      info.byHead ??= new Map(info.functions.map((f) => [f.head, f]));
      const inner = info.byHead.get(s);
      if (!inner || start) return; // With "start", only the answer of this function is worked out. Its values are stand-ins.
      inner.around = whatIsKnown();
      innerOnes.push(inner);
    },
  });
  // By the time when they run, their values may have changed.
  if (innerOnes.length) {
    const end = whatIsKnown();
    const last = new Map(end.fixed);
    for (const inner of innerOnes) {
      const { around } = inner;
      const before = new Set(around.inputs.map(([name]) => name));
      inner.around = { names, inputs: [...around.inputs, ...end.inputs.filter(([name]) => !before.has(name))], fixed: around.fixed.filter(([name, value]) => last.get(name) === value) };
    }
  }
  function whatIsKnown() {
    return { names, inputs: [...inputs.now].filter(([name]) => !checked({ name })), fixed: [...fixed.now].filter(([, value]) => !value.ofGiven && !value.slots) };
  }

  // A constant of the file, of a file that it loads, or of the class: TABLE, settings.TABLE, self.table
  function pythonField(name, isThis) {
    if (isThis) return fieldOf(fn.cls, name);
    const own = info.constants?.get(name);
    if (own) return own;
    const [cls, field] = name.split('.');
    return (field && info.classes.find((c) => c.name === cls)?.fields.get(field)) || app.constantIn?.(info, name) || null;
  }

  // Takes in what a statement, or a part of it, does to the variables.
  function learn(seq) {
    const take = isPython ? assignInPython : assign;
    take(seq);
    for (const v of seq) if (v.kind === 'group' && v.name === '(') for (const a of v.args) take(a); // if ((x = read()) != null), for (String x : list)
    each(seq, (v) => {
      if (v.args && FILLED_BY.test(v.name)) fill(v, v.args, []);
      if (v.args) facts.lend(v, 0, v);
      v.steps.forEach((step, k) => {
        if (!step.args) return;
        facts.lend(v, k + 1, step);
        const holder = v.kind !== 'name' || v.args ? null : k === 0 ? v.name : k === 1 && /^(this|self)$/.test(v.name) && !v.steps[0].args && !v.steps[0].index ? `this.${v.steps[0].name}` : null;
        if (holder) facts.change(holder, step);
        if (FILLED_BY.test(step.name)) fill(v, step.args, k === 0 && v.kind === 'name' ? [] : inputsOf({ ...v, steps: v.steps.slice(0, k), paths: null }), step.name);
        // list.add(x), text.append(x), user.setName(x)
        const before = inputs.get(holder);
        const set = holder && !isPython && step.args.length === 1 ? /^set([A-Z]\w*)$/.exec(step.name)?.[1].toLowerCase() : null;
        if (set && (!before || before.fields)) fillField(holder, set, inputsIn(step.args[0]).find((x) => !checked(x)));
        else if (holder && (isPython ? FILLS_IN_PYTHON : FILLS).test(step.name) && (!before || before.keys)) {
          const got = step.args.flatMap(inputsIn)[0];
          const key = step.args.length > 1 ? textIn(step.args[0]) : null;
          if (got && !checked(got)) inputs.set(holder, before ? { ...before, keys: key ? new Set([...before.keys, key]) : undefined } : { ...got, name: undefined, keys: key ? new Set([key]) : undefined });
        }
        if (step.block?.params?.length) { // items.each do |item|
          const many = inputsOf({ ...v, steps: v.steps.slice(0, k), paths: null })[0];
          if (many) for (const p of step.block.params) inputs.set(p, many);
        }
      });
    });
  }

  // One field gets a value: input, or something harmless instead of the input that was there.
  function fillField(holder, field, input) {
    const before = inputs.get(holder);
    const fields = new Set(before?.fields);
    if (input) fields.add(field);
    else fields.delete(field);
    if (!fields.size) inputs.delete(holder);
    else inputs.set(holder, { ...(before ? (input ? mixed([before, { ...input, fields }]) : before) : input), name: undefined, keys: undefined, type: types.get(holder) ?? before?.type ?? input?.type, fields });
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
        const list = seq.slice(inside + 1);
        const many = inputsIn(list)[0];
        if (many) inputs.set(name.name, many);
        else inputs.delete(name.name);
        const own = fixedOf(list);
        hold(name.name, own && anyOf([own]));
      }
      if (seq.some((x) => x.op === '++' || x.op === '--' || (x.op !== undefined && !x.word && SETS_ANY.test(x.op)))) for (const x of seq) if (x.kind === 'name') fixed.delete(x.name); // i++, n *= 2
      if (lang === 'go' && seq[0]?.op === 'var' && seq[1]?.kind === 'name') types.set(seq[1].name, seq.slice(2).map((x) => (x.kind === 'name' ? pathOf(x) : '')).join(''));
      else if ((lang === 'java' || lang === 'csharp') && seq.length === 2 && seq[0].kind === 'name' && seq[1].kind === 'name' && !seq[1].steps.length) types.set(seq[1].name, pathOf(seq[0]));
      return;
    }
    const operator = seq[at].op;
    const right = seq.slice(at + 1);
    const left = seq.slice(0, at);
    if (operator === '<<' && (left.length !== 1 || lang !== 'ruby')) return;
    const range = right.findIndex((x) => x.op === 'range');
    const targets = leftNames(left);
    if (!targets.length) return;
    const type = declaredType(left, right);
    if (type && targets[0].isPlain) types.set(targets[0].name, type);
    const found = isNumberType(type) ? [] : inputsIn(range >= 0 ? right.slice(range + 1) : right);
    const parts = targets.length > 1 ? splitSeq(right) : [right];
    const isEach = targets.length > 1 && parts.length === targets.length; // a, b = 1, 2
    const values = targets.map((target, k) => certain(target, operator, isEach || targets.length === 1 ? parts[k] : null, range >= 0));
    targets.forEach((target, k) => {
      if (SKIPPED_NAME.test(target.name) && targets.length > 1) return;
      const got = found.find((x) => !checked(x)) ?? null;
      const input = got && mixed(found.filter((x) => !checked(x)));
      const own = isEach ? inputsIn(parts[k]).find((x) => !checked(x)) : input;
      const known = inputs.get(target.name);
      if (target.field && operator === '=' && (!known || known.fields)) {
        fillField(target.name, target.field.toLowerCase(), own);
        return;
      }
      const before = operator === '+=' || operator === '<<' ? known : null; // text += x still holds what was in it.
      if (own && !(checked({ name: target.name }) && target.isPlain)) inputs.set(target.name, { ...(before && !before.keys ? mixed([before, own]) : own), name: undefined, type: own.type ?? (own.isWhole ? type : undefined) });
      else if (target.isPlain && operator !== '+=' && operator !== '<<' && operator !== '||=' && operator !== '??=') inputs.delete(target.name);
      if (target.isPlain) hold(target.name, values[k]);
      else if (target.index && operator !== '+=') facts.setPlace(target.name, target.index, right);
    });
  }

  // Python: a = b = 1; a, b = 1, 2; a += 1; for a in b; with a as b; del a; (a := b)
  function assignInPython(seq) {
    const word = seq[0]?.word ? seq[0].op : '';
    if (/^(?:import|from|def|class|global|nonlocal|match|case)$/.test(word)) return;
    if (word === 'for') {
      eachOf(seq);
      return;
    }
    if (word === 'with' || word === 'except') { // with open(name) as file
      for (const part of splitSeq(seq.slice(1))) {
        const at = part.findIndex((x) => x.word && x.op === 'as');
        if (at > 0) for (const name of namesIn(part.slice(at + 1))) setName(name, word === 'with' ? part.slice(0, at) : [], '=');
      }
      return;
    }
    if (word === 'del') {
      for (const v of seq) if (v.kind === 'name') {
        if (!v.steps.length) inputs.delete(v.name);
        hold(/^self$/.test(v.name) && v.steps[0] ? `this.${v.steps[0].name}` : v.name, null);
      }
      return;
    }
    const end = seq.findIndex((x) => x.word && x.op === 'lambda');
    const signs = seq.flatMap((x, k) => (x.op !== undefined && !x.word && SETS_ANY.test(x.op) && (end < 0 || k < end) ? [k] : []));
    if (!signs.length) return;
    const right = seq.slice(signs.at(-1) + 1);
    signs.forEach((at, k) => {
      const targets = targetsIn(seq.slice(k ? signs[k - 1] + 1 : 0, at));
      const parts = targets.length > 1 ? (right.length === 1 && right[0].kind === 'group' && !right[0].steps.length ? right[0].args : splitSeq(right)) : [];
      const answered = targets.length > 1 && parts.length !== targets.length ? partsFrom(right, targets.length) : null;
      const values = targets.map((t, n) => (parts.length === targets.length ? parts[n] : right)).map((own, n) => ({ own, inputs: answered?.[n] ?? inputsIn(own), sure: targets.length === 1 || parts.length === targets.length ? facts.listIn(own) ?? fixedOf(own) : null })); // a, b = b, a
      targets.forEach((t, n) => setTarget(t, values[n], seq[at].op));
    });
  }
  function setName(name, own, op) {
    setTarget({ name, isPlain: true }, { own, inputs: own.length ? inputsIn(own) : [], sure: null }, op);
  }

  function setTarget(target, { own, inputs: all, sure }, op) {
    const { name } = target;
    const found = all.filter((x) => !checked(x));
    const input = found.length ? { ...mixed(found), name: undefined } : null;
    const before = inputs.get(name);
    if (!target.isPlain) { // data["name"] = x
      const key = target.index ? textIn(target.index) : null;
      if (input) {
        const keys = key && (!before || before.keys) ? new Set([...(before?.keys ?? []), key]) : undefined;
        inputs.set(name, before ? { ...before, safeFor: sharedBy([before, input]), keys } : { ...input, keys });
      } else if (key && before?.keys?.has(key)) {
        const keys = new Set([...before.keys].filter((x) => x !== key));
        if (keys.size) inputs.set(name, { ...before, keys });
        else inputs.delete(name);
      }
      if (target.index) facts.setPlace(name, target.index, own);
      return;
    }
    const adds = ADDS.test(op);
    if (input && !checked({ name }) && (adds || op === '=' || op === ':=')) inputs.set(name, adds && before && !before.keys ? { ...mixed([before, input]), name: undefined } : input);
    else if (op === '=' || op === ':=') inputs.delete(name);
    if (op === '=' || op === ':=') hold(name, sure);
    else {
      const known = fixed.get(name);
      const more = op === '+=' && known && !known.slots ? fixedOf(own) : null;
      hold(name, more && anyOf([known, more]));
    }
  }

  // for name in names: …, and the same inside [ ]
  function eachOf(part) {
    const at = part.findIndex((x) => x.word && x.op === 'in');
    if (at < 1) return;
    const when = part.findIndex((x, k) => k > at && x.word && x.op === 'if');
    const list = part.slice(at + 1, when < 0 ? undefined : when);
    const found = inputsIn(list).filter((x) => !checked(x));
    const input = found.length ? { ...mixed(found), name: undefined, isPart: undefined, isAll: undefined } : null;
    const own = fixedOf(list);
    const isCounted = list.length === 1 && list[0].kind === 'name' && pathOf(list[0]) === 'enumerate()';
    namesIn(part.slice(1, at)).forEach((name, k) => {
      if (input && !(isCounted && k === 0) && !checked({ name })) inputs.set(name, input);
      else inputs.delete(name);
      hold(name, own && anyOf([own]));
    });
    if (when > 0) facts.narrow(part.slice(when + 1), true);
  }
  function namesIn(seq) {
    return seq.flatMap((v) => (v.kind === 'name' && !v.steps.length && !v.args ? [v.name] : v.kind === 'group' ? v.args.flatMap(namesIn) : []));
  }
  // What stands in front of "=": name, self.name, order.name, data["name"], (a, b), and name: str
  function targetsIn(left) {
    const colon = left.findIndex((x) => x.op === ':');
    if (colon === 1 && left[0].kind === 'name' && !left[0].steps.length) types.set(left[0].name, left.slice(2).map((x) => (x.kind === 'name' ? pathOf(x) : '')).join(''));
    return splitSeq(colon > 0 ? left.slice(0, colon) : left).flatMap((p) => {
      const v = p.findLast((x) => x.op === undefined);
      if (v?.kind === 'group') return v.args.flatMap(targetsIn);
      if (v?.kind !== 'name' || v.args || v.steps.some((x) => x.args)) return [];
      const [first, second] = v.steps;
      const owner = v.name === 'self' ? 'this' : v.name;
      if (!first) return [{ name: v.name, isPlain: true }];
      if (first.index) return [{ name: v.name, isPlain: false, index: v.steps.length === 1 ? first.index[0] : null }];
      return second ? (second.index && v.steps.length === 2 ? [{ name: `${owner}.${first.name}`, isPlain: false, index: second.index[0] }] : []) : [{ name: `${owner}.${first.name}`, isPlain: true }];
    });
  }

  // The app's own text, or the list, that a name holds from now on.
  function certain(target, operator, right, isRange) {
    if (!right || !target.isPlain) return null;
    if (operator === '=' || operator === ':=') return isRange ? null : facts.listIn(right) ?? fixedOf(right);
    const before = fixed.get(target.name);
    if (operator === '<<' && before?.slots && !before.isMap) return { slots: [...before.slots, ...facts.listOfOne(right)] };
    const more = before && !before.slots ? fixedOf(right) : null; // x += "a"
    return more && anyOf([before, more]);
  }
  function hold(name, value) {
    names.add(name);
    if (value) fixed.set(name, value);
    else fixed.delete(name);
  }

  function leftNames(left) {
    const out = [];
    const parts = splitSeq(withoutAngles(left));
    for (const p of parts) {
      let v = p.findLast((x) => x.op === undefined);
      const colon = p.findIndex((x) => x.op === ':');
      if (colon > 0) v = p[colon - 1]; // val name: Type
      if (!v || v.op !== undefined || v.kind === 'text' || v.kind === 'num') continue;
      if (v.kind === 'group') { // (a, b) = …
        for (const a of v.args) if (a[0]?.kind === 'name') out.push({ name: a.at(-1).name, isPlain: true });
      } else if (!v.steps.length) out.push({ name: v.name, isPlain: true });
      else if (/^(this|self)$/.test(v.name)) out.push({ name: `this.${v.steps[0].name}`, isPlain: v.steps.length === 1 });
      else if (!v.steps.some((x) => x.args)) out.push({ name: v.name, isPlain: false, index: v.steps.length === 1 ? v.steps[0].index?.[0] : null, field: v.steps.length === 1 && !v.steps[0].index ? v.steps[0].name : null });
    }
    return out;
  }

  function declaredType(left, right) {
    const colon = left.findIndex((x) => x.op === ':');
    if (colon > 0) return left.slice(colon + 1).map((x) => (x.kind === 'name' ? pathOf(x) : '')).join('');
    const own = left.filter((x) => x.kind === 'name');
    if (own.length > 1 && lang !== 'ruby' && !withoutAngles(left).some((x) => x.op === ',')) return pathOf(own[0]);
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

// Map<String, Order> orders → Map orders
function withoutAngles(seq) {
  if (!seq.some((x) => x.op === '<')) return seq;
  let depth = 0;
  return seq.filter((x) => {
    if (x.op === '<') depth++;
    const isIn = depth > 0;
    if (x.op === '>') depth--;
    return !isIn;
  });
}

function splitSeq(seq) {
  const out = [[]];
  for (const x of seq) if (x.op === ',') out.push([]); else out.at(-1).push(x);
  return out.filter((x) => x.length);
}

// Several inputs in one value: it is only safe for what all of them are safe for.
function mixed(list) {
  return list.length === 1 ? list[0] : { ...list[0], fields: allFields(list), safeFor: sharedBy(list) };
}

function lastEnd(info, step) {
  const from = step.index ? info.text.indexOf(']', step.index.at(-1)?.e ?? step.s) : info.text.indexOf(')', step.args.at(-1)?.e ?? step.s);
  if (step.bare) return step.args.at(-1)?.e ?? step.s;
  return from < 0 ? step.s : from + 1;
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
    if (isNumberType(p.type) || !p.name || isPlainPlace(fn, p)) return;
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
        if (isNumberType(p.type) || target.entries?.has(p.name)) return;
        const arg = env.argumentFor(target, step, index);
        const input = arg && env.inputsIn(arg).find((x) => !env.checked(x));
        if (input && app.give(target, p.name, { from: input.from, safeFor: input.safeFor, isWhole: input.isWhole, isObject: input.isObject, fields: input.fields, type: input.type ?? p.type, by: input.by, isPart: input.isPart, isAll: input.isAll, form: input.form, via: input.via ?? { file: info.file.path, line: s.line } })) changed.add(target);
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
