// What is certain at one point of a function: which names hold one of the app's own texts, what is in which place of a list, and what a condition says.
import { resultsOf } from './branches.js';
import { ANY, anyOf, either, fixedValue } from './constants.js';
import { shortPath } from './names.js';
import { parse, pathOf } from './trees.js';

const LIST_TYPE = /^(?:java\.util\.)?(?:ArrayList|LinkedList|Vector|List)$/;
const MAP_TYPE = /^(?:java\.util\.)?(?:HashMap|LinkedHashMap|TreeMap|ConcurrentHashMap|Hashtable|Dictionary|SortedDictionary)$/;
const TEXT_TYPE = /^(?:java\.(?:lang|io|net)\.)?(?:String|StringBuilder|StringBuffer|File|URL|URI|Uri)$/;
const MAKES_LIST = /^(?:Arrays\.asList|List\.of|listOf|mutableListOf|arrayListOf|arrayOf)\(\)$/;
const MAKES_MAP = /^(?:mutableMapOf|hashMapOf)\(\)$/;
const SAME_EACH_TIME = /^(?:[sS]tring\.(?:format|valueOf|join|Format|Join|Concat)|(?:Integer|Long|Boolean|Objects)\.\w+|Arrays\.asList|List\.of|listOf|setOf|arrayOf|fmt\.Sprint\w*|strings\.\w+|strconv\.\w+|format|sprintf)\(\)$/;
const READS_FIRST = /^(?:getFirst|firstOrNull|first|First|FirstOrDefault|peekFirst)$/;
const READS_LAST = /^(?:getLast|lastOrNull|last|Last|LastOrDefault|peekLast)$/;
const READS_PLACE = /^(?:get|elementAt|ElementAt|getOrDefault|getOrElse|fetch|at)$/;
const CHANGES_ALL = /^(?:addAll|removeAll|removeIf|retainAll|replaceAll|sort\w*!?|AddRange|InsertRange|RemoveAll|RemoveRange|Sort|Reverse|reverse!?|shuffle!?|concat|merge!?|putAll|compute\w*|swap|offer\w*|poll\w*|push|pop|map!|select!|reject!|compact!|uniq!|Remove|Push|Pop|Enqueue|Dequeue|<<)$/;
const FILLS = /^(?:append|add|put|push|insert|concat|write|set\w*|replace|Add|Append\w*|Insert|Replace|Write\w*|Set\w*|<<|store)$/;
const NOTHING = Object.freeze({ inputs: Object.freeze([]), fixed: ANY });

const SAME_TEXT = /^(?:trim|strip|toLowerCase|toUpperCase|ToLower\w*|ToUpper\w*|Trim|lowercase|uppercase|downcase|upcase|to_s|toString|ToString)$/;
const EQUALS = /^(?:equals|equalsIgnoreCase|contentEquals|Equals|EqualFold|eql\?)$/;
const IS_EMPTY = /^(?:isEmpty|isBlank|isNullOrEmpty|isNullOrBlank|IsNullOrEmpty|IsNullOrWhiteSpace|empty\?|blank\?|nil\?)$/;
const IS_FILLED = /^(?:isNotEmpty|isNotBlank|present\?)$/;
const HAS = /^(?:contains|containsKey|containsValue|Contains|ContainsKey|include\?|key\?|has_key\?|member\?)$/;
const NONE = new Set();

function splitAt(seq, op) {
  const out = [[]];
  for (const x of seq) if (x.op !== undefined && op.test(x.op)) out.push([]); else out.at(-1).push(x);
  return out;
}

// inputs and fixed: see known.js. isOwnName(name): whether the function has a variable of this name.
export function createFacts({ app, fn, inputs, fixed, typeOf, isOwnName, fieldOf, inputsIn, checked, argumentFor }) {
  const { info } = fn;
  const { lang } = info;

  // The app's own text or number that a value always has. Null when it can be something else.
  const fixedOf = (seq) => {
    for (const x of seq) if (x.word && x.given) return x.given.fixed; // if (a) b else c: see branches.js
    const ways = resultsOf(seq, info); // n switch { 1 => "a", _ => "b" }
    return ways ? either(ways.map(fixedOf)) : fixedValue(seq, lookUp);
  };

  function lookUp(v, n) {
    if (n === 0 && v.kind === 'new') return TEXT_TYPE.test(v.name) ? anyOf(v.args.map(fixedOf)) : null;
    if (v.kind === 'name' && !v.args) {
      const isThis = n === 1 && /^(this|self)$/.test(v.name) && !v.steps[0].args && !v.steps[0].index;
      if (n === 0 || isThis) {
        const name = isThis ? v.steps[0].name : v.name;
        const own = fixed.get(isThis ? `this.${name}` : name);
        if (own) return own.slots ? anyOf(all(own).map((x) => x.fixed)) : own;
        return !isThis && isOwnName(name) ? null : constantOf(name);
      }
      const slot = n === 1 ? slotOf(v) : null;
      if (slot) return slot.fixed;
    }
    const step = n === 0 ? v : v.steps[n - 1];
    if (!step.args) return null;
    const targets = app.find(v, n, fn, typeOf);
    if (targets.length) {
      return either(targets.map((t) => {
        const own = app.answerOf(t).fixed ?? null;
        return own?.ofGiven ? anyOf([...own.ofGiven].map((k) => argumentFor(t, step, k)).map((a) => a && fixedOf(a))) : own;
      }));
    }
    return step.args.length && SAME_EACH_TIME.test(shortPath(pathOf(v, n), lang)) ? anyOf(step.args.map(fixedOf)) : null;
  }

  // private static final String ORDER = "name"
  function constantOf(name) {
    const field = fieldOf(name);
    if (!field?.isFixed || !field.value) return null;
    if (field.fixed === undefined) {
      field.fixed = null; // Also stops fields that are made from each other.
      field.fixed = fixedValue(parse(field.value, lang), lookUp);
    }
    return field.fixed;
  }

  // Whether a condition is always true, or always false. Undefined when it depends.
  const decide = (seq) => {
    const { value } = fixedOf(seq) ?? {};
    return typeof value === 'boolean' ? value : undefined;
  };

  // --- Lists and maps: { slots, isMap }. What is in each place is { inputs, fixed } ---
  const all = (own) => (own.isMap ? [...own.slots.values()] : own.slots);
  const listOf = (slots) => ({ slots });
  const mapOf = (slots) => ({ slots, isMap: true });
  const slotFor = (seq) => ({ inputs: inputsIn(seq).filter((x) => !checked(x)), fixed: fixedOf(seq) });

  // new ArrayList<>(), { "a", x }, new String[] { "a", x }, List.of("a", x), ["a", x], []string{"a", x}
  function listIn(seq) {
    const isGoList = lang === 'go' && seq.length === 2 && seq[0].kind === 'group' && seq[0].name === '[' && !seq[0].args.length && seq[1].kind === 'new';
    const v = isGoList ? seq[1] : seq[0];
    if ((seq.length !== 1 && !isGoList) || v.op !== undefined || v.steps.length > (v.kind === 'name' ? 1 : 0)) return null;
    const path = v.kind === 'name' ? pathOf(v) : '';
    if (MAKES_MAP.test(path)) return (v.steps.at(-1) ?? v).args.length ? null : mapOf(new Map());
    if (v.kind === 'new' && !v.isList && MAP_TYPE.test(v.name)) return v.args.length || v.block ? null : mapOf(new Map());
    let args = null;
    if (isGoList) args = v.args;
    else if (MAKES_LIST.test(path)) args = (v.steps.at(-1) ?? v).args;
    else if (v.kind === 'group' && (v.name === '[' ? lang === 'ruby' || lang === 'csharp' : v.name === '{' && (lang === 'java' || lang === 'csharp'))) args = v.args;
    else if (v.kind === 'new' && (v.isList || LIST_TYPE.test(v.name))) {
      const text = info.text.slice(v.s, v.e);
      if (/\}\s*$/.test(text) && !(v.isList && /\[[^\]]*\w[^\]]*\]/.test(text.split('{')[0]))) args = v.args;
      else if (v.isList || v.args.every((a) => a.length === 1 && a[0].kind === 'num')) args = []; // new String[3], new ArrayList<>(16)
    }
    return args && !args.some((a) => a.label || a[0]?.op !== undefined) && args.length <= 200 ? listOf(args.map(slotFor)) : null;
  }

  // The place that a value is read from: parts.get(1), parts["a"], parts[0]. Undefined when it is not certain which one.
  function slotOf(v) {
    const own = v.kind === 'name' && !v.args && v.steps.length ? fixed.get(v.name) : null;
    if (!own?.slots) return undefined;
    const [step] = v.steps;
    const args = step.index ?? step.args ?? [];
    if (!own.isMap && !args.length && READS_FIRST.test(step.name)) return own.slots[0] ?? NOTHING;
    if (!own.isMap && !args.length && READS_LAST.test(step.name)) return own.slots.at(-1) ?? NOTHING;
    if (!args.length || !(step.index || READS_PLACE.test(step.name))) return undefined;
    const { value } = fixedOf(args[0]) ?? {};
    if (value === undefined) return undefined;
    return (own.isMap ? own.slots.get(value) : own.slots[value]) ?? NOTHING;
  }

  // list.add(x), list.remove(0), map.put("a", x), text.append(x)
  function change(name, step) {
    const own = fixed.get(name);
    if (!own) return;
    if (own.slots) replace(name, own, changed(own, step.name, step.args));
    else if (FILLS.test(step.name)) {
      const parts = anyOf(step.args.map(fixedOf));
      if (!parts) fixed.delete(name);
      else if (parts.ofGiven) fixed.set(name, anyOf([own, parts]));
    }
  }
  const replace = (name, own, next) => {
    if (!next) fixed.delete(name);
    else if (next !== own) fixed.set(name, next);
  };

  function changed(own, action, args) {
    const { slots, isMap } = own;
    const { value } = args[0] ? fixedOf(args[0]) ?? {} : {};
    const n = args.length;
    if (/^(?:clear|Clear)$/.test(action)) return isMap ? mapOf(new Map()) : listOf([]);
    if (isMap) {
      if (/^(?:put|Add|TryAdd|store|set)$/.test(action) && n === 2) return value === undefined ? null : mapOf(new Map(slots).set(value, slotFor(args[1])));
      if (/^(?:remove|Remove|delete)$/.test(action)) return value === undefined ? null : mapOf(new Map([...slots].filter(([key]) => key !== value)));
    } else {
      if (/^(?:add|Add|append|addLast)$/.test(action) && n === 1) return listOf([...slots, slotFor(args[0])]);
      if (/^(?:addFirst|unshift|prepend)$/.test(action) && n === 1) return listOf([slotFor(args[0]), ...slots]);
      if (/^(?:add|Insert|insert)$/.test(action) && n === 2) return typeof value === 'number' ? listOf(slots.toSpliced(value, 0, slotFor(args[1]))) : null;
      if (/^(?:remove|RemoveAt|removeAt|delete_at)$/.test(action) && n === 1) return typeof value === 'number' ? listOf(slots.toSpliced(value, 1)) : null;
      if (/^(?:removeFirst|shift)$/.test(action)) return listOf(slots.slice(1));
      if (/^removeLast$/.test(action)) return listOf(slots.slice(0, -1));
      if (action === 'set' && n === 2) return typeof value === 'number' ? listOf(Object.assign([...slots], { [value]: slotFor(args[1]) })) : null;
    }
    return CHANGES_ALL.test(action) ? null : own;
  }

  // parts[1] = x
  function setPlace(name, index, right) {
    const own = fixed.get(name);
    if (!own?.slots) return;
    const { value } = fixedOf(index) ?? {};
    if (value === undefined || (!own.isMap && !(Number.isInteger(value) && value >= 0 && value < 200))) fixed.delete(name);
    else if (own.isMap) fixed.set(name, mapOf(new Map(own.slots).set(value, slotFor(right))));
    else fixed.set(name, listOf(Array.from({ length: Math.max(own.slots.length, value + 1) }, (_, k) => (k === value ? slotFor(right) : own.slots[k] ?? NOTHING))));
  }

  // A function of the app that gets a list can change it.
  function lend(v, n, step) {
    for (const a of step.args) if (a.length === 1 && a[0].kind === 'name' && !a[0].args && !a[0].steps.length && fixed.get(a[0].name)?.slots) {
      if (/^Collections\./.test(pathOf(v, n)) || app.find(v, n, fn, typeOf).length) fixed.delete(a[0].name);
    }
  }

  // What each word of a command is, when it is a list: [{ inputs, fixed }, …]
  const placesOf = (seq) => (seq.length === 1 && seq[0].kind === 'name' && !seq[0].args && !seq[0].steps.length ? fixed.get(seq[0].name)?.slots : null) ?? null;

  // --- What conditions say ---
  function settle(name) {
    inputs.delete(name);
    fixed.set(name, ANY);
  }
  const narrow = (seq, holds) => settledBy(seq, holds).forEach(settle);

  function unsettle(names) {
    for (const name of names) {
      fixed.delete(name);
      fixed.delete(`this.${name}`);
    }
  }

  // The names that can only be one of the app's own texts when a condition holds, or when it does not.
  function settledBy(seq, holds) {
    for (const [op, isEach] of [[/^(\|\||or)$/, !holds], [/^(&&|and)$/, holds]]) {
      const parts = splitAt(seq, op);
      if (parts.length < 2) continue;
      if (seq[1]?.op === 'is') break; // name is "a" or "b"
      const sets = parts.map((p) => settledBy(p, holds));
      return isEach ? new Set(sets.flatMap((x) => [...x])) : new Set([...sets[0]].filter((n) => sets.every((x) => x.has(n))));
    }
    const [first] = seq;
    if (!first) return NONE;
    if (first.op === '!' || first.op === 'not') return settledBy(seq.slice(1), !holds);
    if (seq.length === 1 && first.kind === 'group' && first.name === '(' && first.args.length === 1) return settledBy(first.args[0], holds);
    const name = seq.length === 1 ? askedIn(first, holds) : comparedIn(seq, holds);
    return name ? new Set([name]) : NONE;
  }

  // name, name.trim(), strings.ToLower(name), this.name
  function nameOf(seq) {
    if (seq?.length !== 1) return null;
    const [v] = seq;
    if (v.kind !== 'name' || v.args) return null;
    if (/^strings\.(?:ToLower|ToUpper|TrimSpace)\(\)$/.test(pathOf(v))) return nameOf(v.steps[0].args[0]);
    const isThis = /^(this|self)$/.test(v.name) && v.steps[0] && !v.steps[0].args && !v.steps[0].index;
    if (!v.steps.slice(isThis ? 1 : 0).every((x) => SAME_TEXT.test(x.name) && !x.index && !x.args?.length)) return null;
    return isThis ? `this.${v.steps[0].name}` : /^(this|self|super|null|nil|true|false)$/.test(v.name) ? null : v.name;
  }
  const isOwnText = (seq) => {
    const own = fixedOf(seq);
    return Boolean(own) && !own.ofGiven;
  };
  const other = (a, b) => (isOwnText(b) ? nameOf(a) : isOwnText(a) ? nameOf(b) : null);

  // name == "asc", name in LIST
  function comparedIn(seq, holds) {
    const k = seq.findIndex((x) => x.op !== undefined && /^(==|!=|===|!==|in|is)$/.test(x.op));
    if (k < 1) return null;
    const { op } = seq[k];
    const isNot = op[0] === '!' || seq[k - 1].op === '!' || seq[k + 1]?.op === 'not';
    if (isNot === holds) return null;
    const left = seq.slice(0, seq[k - 1].op === '!' ? k - 1 : k);
    const right = seq.slice(seq[k + 1]?.op === 'not' ? k + 2 : k + 1);
    if (op === 'in') return isOwnList(right) ? nameOf(left) : null;
    if (op === 'is') return right.every((x) => x.op === 'or' || (x.op === undefined && isOwnText([x]))) ? nameOf(left) : null;
    return other(left, right);
  }

  // name.equals("asc"), "asc".equals(name), LIST.contains(name), name.isEmpty()
  function askedIn(v, holds) {
    const step = v.steps.at(-1);
    if (!step) return null;
    const on = [{ ...v, steps: v.steps.slice(0, -1), paths: null }];
    if (step.index) return holds && lang === 'go' && isOwnList(on) ? nameOf(step.index[0]) : null; // if allowed[name]
    const args = step.args ?? [];
    if (IS_EMPTY.test(step.name) && holds) return args.length ? nameOf(args[0]) : nameOf(on);
    if (IS_FILLED.test(step.name) && !holds) return args.length ? nameOf(args[0]) : nameOf(on);
    if (!holds) return null;
    if (EQUALS.test(step.name)) return args.length > 1 ? other(args[0], args[1]) : args.length ? other(on, args[0]) : null;
    if (HAS.test(step.name)) return args.length > 1 ? (isOwnList(args[0]) ? nameOf(args[1]) : null) : args.length && isOwnList(on) ? nameOf(args[0]) : null; // slices.Contains(list, name)
    return null;
  }
  const isOwnList = (seq) => !inputsIn(seq).length;

  return { fixedOf, decide, narrow, settle, unsettle, listIn, listOfOne: (seq) => [slotFor(seq)], slotOf, change, setPlace, lend, placesOf };
}
