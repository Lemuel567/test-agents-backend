// How the code of Java, Kotlin, C#, Go and Ruby is built: functions that are long, deep or hard to follow, loops that ask the database once per item, and names nobody uses.
import { statementsOf } from './text.js';
import { each, pathOf, valuesOf } from './trees.js';

const CONTROL = /^(if|else|for|foreach|while|switch|when|case|try|catch|do|using|lock|synchronized|select|unless|until|begin|rescue|elsif)$/;
const PATHS = { ruby: /^(if|elsif|unless|for|while|until|when|rescue|and|or)$/, other: /^(if|for|foreach|while|case|catch)$/ };
const BUILDS = /seed|init|load(?!s?By)|migrat|import|setup|reset|bootstrap|demo|sample|runner|fixture|generat/i; // Fills or changes the database once.

export function checkShape(app, fn, hit) {
  if (fn.isRest || fn.isBlock || !fn.head) return;
  const { info } = fn;
  const { lang } = info;
  const inner = [...info.functions.filter((f) => f !== fn && f.from > fn.from && f.to <= fn.to), ...(info.blocks ?? []).filter((b) => b.from > fn.from && b.to <= fn.to)];
  const own = statementsOf(fn).filter((s) => s && !inner.some((f) => s.index >= f.from && s.index < f.to));
  const name = `${fn.name}()`;
  const names = fn.notes.map((n) => n.name);
  const isMigration = /(^|\/)(migrations?|db\/migrate)\//i.test(info.file.path) || info.file.isPage; // The length of a page says little.

  const paths = 1 + own.reduce((n, s) => n + pathsIn(s, lang), 0);
  if (paths > 20 && !isMigration) hit('complex-function', fn.line, 'confirmed', `${name} has ${paths} paths. Aim for 10 or fewer`);
  const length = info.file.isPage ? 0 : fn.endLine - fn.line;
  if (length > 150 && !isMigration) hit('long-function', fn.line, 'confirmed', `${name} is about ${length} lines long`);
  const isMaker = fn.name === fn.cls?.name || /^(constructor|initialize)$/.test(fn.name);
  if (fn.params.length > 7 && !isMaker && !fn.route && !names.some((n) => /^(Bean|Composable|DllImport|Override|Query|Insert|Update|ParameterizedTest)$/.test(n)) && !fn.head.items.some((w) => /^(override|extern|native)$/.test(w.v))) hit('too-many-parameters', fn.line, 'confirmed', `${name} takes ${fn.params.length} values`);
  let deepest = null;
  for (const s of own) {
    const depth = depthOf(s, fn);
    if (depth > 5 && depth > (deepest?.depth ?? 0)) deepest = { depth, line: s.line };
  }
  if (deepest) hit('deep-nesting', deepest.line, 'confirmed', `${name} is ${deepest.depth} levels deep here`);
  checkLoops(app, fn, own, hit);
}

function pathsIn(s, lang) {
  const { items } = s;
  let n = 0;
  // if err != nil { return err } is how Go hands errors on.
  const isErrorCheck = lang === 'go' && items[0]?.v === 'if' && items.some((w, i) => /^\w*[eE]rr$/.test(w.v) && items[i + 1]?.v === '!=' && items[i + 2]?.v === 'nil');
  if (isErrorCheck) n--;
  const words = PATHS[lang] ?? PATHS.other;
  const count = (list) => {
    const lastColon = lang === 'kotlin' ? -1 : list.findLastIndex((x) => x.v === ':' && x.t === 'op'); // a ? b : c
    list.forEach((w, i) => {
      if (w.t === 'group') count(w.items);
      else if (w.t === 'id' ? words.test(w.v) && list[i - 1]?.v !== '.' : w.t === 'op' && (/^(&&|\|\|)$/.test(w.v) || (w.v === '?' && i + 2 <= lastColon))) n++;
    });
  };
  count(items);
  if (lang === 'kotlin' && items.some((w) => w.v === '->' && w.t === 'op') && s.inside?.owner.items.some((w) => w.v === 'when')) n++;
  return Math.max(0, n);
}

// The word in front of a block says what it is: "if (…) {", "for x := range list {", "xs.each do".
function isControl(block) {
  if (block.isControl !== undefined) return block.isControl;
  const { items } = block.owner;
  let i = items.indexOf(block) - 1;
  while (i >= 0 && items[i].t !== 'block' && !(items[i].t === 'id' && CONTROL.test(items[i].v))) i--;
  block.isControl = i >= 0 && items[i].t !== 'block';
  return block.isControl;
}

function depthOf(s, fn) {
  let depth = 0;
  for (let b = s.inside; b && b.owner !== fn.head; b = b.owner.inside) if (isControl(b)) depth++;
  return depth;
}

// --- One question to the database, or one request, for every item of a list ---
const ASKS = {
  java: /(?:^|\.)\w*(?:[rR]epo(?:sitory|s)?|[dD]ao)\.(?:find|get|load|count|exists|save|delete|select|insert|update|query)\w*\(\)$|(?:^|\.)\w*[mM]apper\.(?:select|insert|update|delete)\w*\(\)$|\.(?:executeQuery|executeUpdate|queryFor\w+|getForObject|getForEntity|postForObject|postForEntity)\(\)$|^(?:em|entityManager|session)\.(?:find|get|load|createQuery)\(\)/,
  csharp: /^(?:this\.)?_?(?:\w*[cC]ontext|\w*[dD]b|\w*[rR]epo(?:sitory)?)\b.*\.(?:First|Single|Find|Any|Count|ToList|ToArray|Load|Get\w*|SaveChanges|Execute\w*|Query\w*)(?:OrDefault)?(?:Async)?\(\)$|\.(?:ExecuteReader|ExecuteScalar|ExecuteNonQuery|GetAsync|GetStringAsync|PostAsync)(?:Async)?\(\)$/,
  go: /^(?:\w+\.)*(?:db|DB|tx|conn|pool|\w+(?:DB|Db|Repo|Repository|Store))(?:\.\w+\(\))*\.(?:Query\w*|Exec\w*|First|Find\w*|Get\w*|Take|Save|Create|Update\w*|Delete\w*)\(\)$|^http\.(?:Get|Post)\(\)$/,
  ruby: /^[A-Z]\w*\.(?:find|find_by\w*!?|where|exists\?|count)\(\)$|^(?:Net\.HTTP|HTTParty|Faraday|RestClient)\.\w+\(\)$/,
};
ASKS.kotlin = ASKS.java;
const NOT_ITEMS = /chunk|batch|slice|partition|page|statement|\bsql|quer(?:y|ies)\b/i; // One question for many items at once, or a list of different questions.
const LIST_LOOP = /\.(?:forEach|map|flatMap|each\w*|ForEach|Select|SelectMany|onEach|mapNotNull|flat_map|collect|find_each)\s*\(?\s*(?:async\s*)?(?:\(?[\w\s,]*\)?\s*(?:->|=>))?\s*$/;

function checkLoops(app, fn, own, hit) {
  const { info } = fn;
  if (BUILDS.test(fn.name) || BUILDS.test(fn.cls?.name ?? '') || /(^|\/)(db|migrations?|scripts?|tasks)\//.test(info.file.path)) return;
  const seen = new Set();
  for (const s of own) {
    let ask = null;
    each(valuesOf(s, info), (v) => { for (let n = 0; n <= v.steps.length && !ask; n++) if ((n ? v.steps[n - 1] : v).args && ASKS[info.lang].test(pathOf(v, n).replace(/::/g, '.'))) ask = v; });
    if (!ask) continue;
    if (/\bforeach\b|\bfor\b/.test(s.items[0]?.v ?? '') && !isInsideOf(ask, s)) continue; // for (User u : repository.findAll()) asks once.
    for (let b = s.inside; b && b.owner !== fn.head; b = b.owner.inside) {
      if (!isListLoop(b, info) || seen.has(b) || NOT_ITEMS.test(info.text.slice(b.owner.items[0].s, b.s))) continue;
      seen.add(b);
      hit('query-in-loop', s.line, 'likely', 'One query runs for every item');
      break;
    }
  }
}
const isInsideOf = (v, s) => s.items.some((w) => w.t === 'block' && v.s > w.s && v.e < w.e);

function isListLoop(b, info) {
  const { owner } = b;
  const head = info.text.slice(owner.items[0].s, b.s);
  if (info.lang === 'ruby') return /\.(?:each\w*|map|flat_map|collect|find_each)\s*(?:\([^()]*\))?\s*$/.test(head) || /^for\b/.test(head);
  if (LIST_LOOP.test(head)) return info.lang !== 'java' || !/\.map\s*\([^()]*$/.test(head) || /stream\(\)/.test(head); // Optional.map() runs once at most.
  const last = head.slice(Math.max(head.lastIndexOf('}'), 0)).replace(/^\}\s*/, '');
  if (/^(?:foreach|for)\b/.test(last)) return /\brange\b(?!\s+\d)|\.Next\(\)|\bin\b(?!\s*\d)|[^:]:[^:]|\.(?:size\(\)|length|Length|Count)\b/.test(last);
  return /^while\b.*\b(?:next|Next|Read|hasNext|ReadAsync)\(/.test(last);
}

// --- Names that are never used ---
const BY_LANGUAGE = /^(getValue|setValue|provideDelegate|invoke|get|set|plus|minus|times|div|rem|rangeTo|contains|iterator|next|hasNext|component\d+|compareTo|inc|dec|not|unaryPlus|unaryMinus|assign|\w+Assign|R|BuildConfig)$/; // Kotlin uses these without naming them.

export function checkUnused(app, info, hit) {
  if (info.lang === 'java' || info.lang === 'kotlin') {
    const pattern = /^[ \t]*import[ \t]+(?:static[ \t]+)?([\w.]+)(?:[ \t]+as[ \t]+(\w+))?[ \t]*;?[ \t]*(?:\/\/.*)?$/gm;
    const rest = info.text.replace(pattern, '');
    for (const m of info.text.matchAll(pattern)) {
      const name = m[2] ?? m[1].split('.').at(-1);
      if (!name || (info.lang === 'kotlin' && BY_LANGUAGE.test(name)) || new RegExp(`(?<![\\w$])${name}(?![\\w$])`).test(rest)) continue;
      hit('unused-code', info.file.lineAt(m.index + m[0].search(/\S/)), 'confirmed', `"${name}" is never used`);
    }
  }
  if (info.lang === 'go' || info.lang === 'ruby') return;
  for (const fn of info.functions) {
    if (!fn.cls || fn.notes.length || !fn.head.items.some((w) => w.v === 'private') || fn.head.items.some((w) => /^(override|partial|operator)$/.test(w.v)) || fn.name === fn.cls.name) continue;
    if (/^(readObject|writeObject|readResolve|writeReplace|finalize|main)$/.test(fn.name) || fn.params.some((p) => /EventArgs$/.test(p.type) || p.name === 'sender') || /UnityEngine/.test(info.text)) continue;
    const uses = new RegExp(`(?<![\\w$])${fn.name.replace(/[^\w]/g, '')}(?![\\w$])`, 'g');
    if ((info.text.match(uses) ?? []).length > 1) continue;
    if (fn.cls.info.lang === 'csharp' && (app.classes.get(fn.cls.name) ?? []).length > 1) continue; // The class goes on in another file.
    hit('unused-code', fn.line, 'likely', `${fn.name}() is never called`);
  }
}
