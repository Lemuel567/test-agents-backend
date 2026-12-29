// Goes through a function the way it runs. "if", "switch", "try" and loops are branches: after them, all that one of the branches left behind is possible.
import { either } from './constants.js';
import { parse, pathOf, valuesOf } from './trees.js';

const LEADS = { java: /^(if|switch|for|while|do|try)$/, csharp: /^(if|switch|for|foreach|while|do|try)$/, kotlin: /^(if|when|for|while|do|try)$/, go: /^(if|switch|select|for)$/, ruby: /(?!)/, python: /^(if|match|for|while|try)$/ };
const GIVES_VALUE = { java: /^switch$/, kotlin: /^(if|when|try)$/, csharp: /(?!)/, go: /(?!)/, ruby: /(?!)/, python: /(?!)/ }; // name = if (a) b else c
const ENDS = { java: /^(return|throw)$/, csharp: /^(return|throw|goto)$/, kotlin: /^(return|throw)$/, go: /^(return|goto)$/, ruby: /^(return|raise|fail)$/, python: /^(return|raise)$/ };
const LEAVES = { java: /^(break|continue|yield)$/, csharp: /^(break|continue)$/, kotlin: /^(break|continue)$/, go: /^(break|continue)$/, ruby: /^(break|next)$/, python: /^(break|continue)$/ };
const ENDS_ALL = /^(?:panic|os\.Exit|log\.Fatal\w*|System\.exit|Environment\.Exit|exitProcess|abort|exit|quit|sys\.exit|os\._exit|flask\.abort)\(\)$/;
const CONSTANT = /^[A-Z]\w*(?:\.[A-Z]\w*)+$/; // Sort.Newest
const RUNS_ONCE = /^(synchronized|using|lock|unsafe|checked|unchecked|fixed|with)$/;
const RUBY_BLOCK = /^(if|unless|case|begin|while|until|for)$/;
// Names that get another value: x = 1, x += 1, x++, list.add(x)
const CHANGES = /(?<![\w$])([A-Za-z_$][\w$]*)(?:\[[^\]\n]*\])?\s*(?:=(?![=~>])|(?:[-+*/%&|^:]|\/\/|\*\*)=|\+\+|--|<<|\.(?:add|remove|push|pop|append|put|set|clear|insert|shift|unshift|delete|store|Add|Remove|Insert|Clear|extend|update|sort|reverse)\w*!?\s*\()|(?:\+\+|--)([A-Za-z_$][\w$]*)/g;
const CHANGES_SEVERAL = /^[ \t]*([\w(][\w \t,()*]*,[\w \t,()*]*)=(?!=)|\bfor[ \t]+([\w \t,()*]+?)[ \t]+in\b|\bdel[ \t]+([\w, \t]+)/gm; // Python: a, b = 1, 2

const IS = { op: '==', s: 0, steps: [] };

const isWord = (w, re) => w?.t === 'id' && re.test(w.v);
const once = (run) => {
  let isDone = false;
  return () => {
    if (!isDone) run();
    isDone = true;
  };
};

// Every block in a list of words, also those between brackets.
function blocksIn(items, out = []) {
  for (const w of items) {
    if (w.t === 'block') out.push(w);
    else if (w.t === 'group') blocksIn(w.items, out);
  }
  return out;
}

// The first statement after this one and all its blocks.
export const nextOf = ({ statements }, i) => (statements[i].next ??= blocksIn(statements[i].items).reduce((next, b) => Math.max(next, b.to), i + 1));

// known: the stores that have to be taken back and joined.
// tools: visit(s) sees every statement once, with what is known before it. learn(values) takes in what they do. decide(values) says whether a
// condition is always true or always false. narrow(values, holds) takes in what a condition says about names. settle(name): it is a fixed text now.
// unsettle(names): these change again. valueOf(values): { inputs, fixed } of a branch that is a value, as in name = if (a) b else c.
// inside(s): a function that is written inside this one begins here. It is followed on its own, with what is known at this point.
export function walk(fn, known, { visit, learn, decide, narrow, settle, unsettle, valueOf, inside }) {
  const { info } = fn;
  const { statements, lang } = info;
  const own = fn.list ? new Set(fn.list) : null;
  const around = []; // The loops and switches around this point, which "break" and "continue" leave
  let giving = null; // What the branches give, while they are a value

  const start = () => known.map((k) => k.start())[0];
  const since = (branch) => known.map((k) => k.since(branch));
  const undo = () => known.forEach((k) => k.undo());
  const join = (ends) => known.forEach((k, i) => k.join(ends.map((end) => end[i])));
  const same = known.map(() => new Map());

  const after = (i) => nextOf(info, i);

  // The values in a part of a statement, read once.
  function valuesIn(s, items) {
    if (!items.length) return [];
    if (items.length === s.items.length && items[0] === s.items[0]) return valuesOf(s, info);
    s.parts ??= new Map();
    const key = `${items[0].s}-${items.length}`;
    if (!s.parts.has(key)) s.parts.set(key, parse(items, lang));
    return s.parts.get(key);
  }

  // Goes through the statements from..to. Returns whether the code after them can be reached.
  function range(from, to, skip = 0) {
    if (lang === 'ruby') {
      const parts = partsOf(from, to, /^(rescue|ensure)$/);
      if (parts.length > 1) return attempt(parts.map((p) => ({ word: p.word, before: () => p.head && meet(p.head), run: () => range(p.from, p.to), ends: () => lastIn(p, info) }))); // def … rescue … end
    }
    let goesOn = true;
    for (let i = from; i < to;) {
      const s = statements[i];
      if (!s || (own && !own.has(s))) {
        i++;
        continue;
      }
      const { next, ends } = code(s, s.items.slice(i === from ? skip : 0), i, to, once(() => visit(s)));
      if (ends) goesOn = false;
      i = Math.max(next, i + 1);
    }
    return goesOn;
  }

  const meet = (s) => {
    visit(s);
    learn(valuesOf(s, info));
  };

  // Runs one piece of code, all of a statement or the end of it. `to`: up to there, statements may belong to it, such as "else" and "catch".
  function code(s, items, i, to, see) {
    const [first] = items;
    if (!first) return { next: after(i), ends: false };
    if (items.length === 1 && first.t === 'block') return { next: after(i), ends: !range(first.from, first.to) };
    if (lang === 'ruby') return { next: after(i), ends: ruby(s, items, see) };
    if (lang === 'python' && isWord(first, /^(def|class)$/)) return { next: after(i), ends: apart(s, items, see) };
    let k = first.t === 'id' && items[1]?.v === ':' && isWord(items[2], LEADS[lang]) ? 2 : 0; // outer: for (…)
    if (isWord(items[k], /^await$/)) k++;
    if (isWord(items[k], LEADS[lang])) {
      const run = () => lead(s, items.slice(k), i, to, see, k > 1 ? first.v : '');
      return lang === 'kotlin' && isWord(items[k], GIVES_VALUE.kotlin) ? choice(s, items, k, run) : run();
    }
    const at = items.findIndex((w, n) => n > 0 && isWord(w, GIVES_VALUE[lang]) && items[n - 1].v !== '.');
    return at < 0 ? { next: after(i), ends: plain(s, items, see) } : value(s, items, at, i, to, see);
  }

  // name = if (a) b else c
  function value(s, items, at, i, to, see) {
    const { next } = choice(s, items, at, () => lead(s, items.slice(at), i, to, () => {}, ''));
    see();
    learn(valuesIn(s, items));
    return { next, ends: isWord(items[0], ENDS[lang]) };
  }

  // Runs branches that give a value, and keeps what they give at the word that starts them: "if", "when", "case"
  function choice(s, items, at, branches) {
    const found = [];
    giving = found;
    const out = branches();
    giving = null;
    const given = found.length ? { inputs: found.flatMap((x) => x.inputs), fixed: either(found.map((x) => x.fixed)) } : null;
    for (const seq of [valuesOf(s, info), valuesIn(s, items)]) for (const x of seq) if (x.word && x.s === items[at].s) x.given = given;
    return out;
  }
  const taken = () => {
    const found = giving;
    giving = null;
    return found;
  };
  // found: where the values of the branches go, when there is somebody who wants them. ends: the last values of a branch.
  const give = (found, ends) => {
    if (found) for (const seq of ends()) if (seq.length) found.push(valueOf(seq));
  };
  // The value at the end of a branch: its last statement, or the branch itself when it has no brackets.
  const endsOf = (s, body) => (!body.length ? [] : body.length === 1 && body[0].t === 'block' ? lastIn(body[0], info) : resultIn(valuesIn(s, body), info));

  function lead(s, items, i, to, see, label) {
    switch (items[0].v) {
      case 'if': return ifs(s, items, i, to, see);
      case 'switch': case 'when': case 'select': case 'match': return cases(s, items, i, to, see);
      case 'try': return tries(s, items, i, to, see);
      default: return loop(s, items, i, to, see, label);
    }
  }

  // Python: a function inside this one, or a class with functions.
  function apart(s, items, see) {
    see();
    const block = items.at(-1);
    if (items[0].v === 'def') inside(s);
    else if (block.t === 'block') for (let k = block.from; k < block.to; k = after(k)) if (isWord(statements[k].items[0], /^def$/)) inside(statements[k]);
    return false;
  }

  // Code without branches of its own. The blocks in it are functions that may run or not: list.forEach(x -> { … })
  function plain(s, items, see) {
    see();
    const seq = valuesIn(s, items);
    learn(seq);
    const [first] = items;
    const last = items.at(-1);
    if (isWord(first, RUNS_ONCE) && last.t === 'block') return !range(last.from, last.to);
    if (lang === 'python' && isWord(first, /^assert$/)) narrow(valuesIn(s, splitAt(items.slice(1))[0] ?? []), true);
    maybe(blocksIn(items));
    if (isWord(first, ENDS[lang])) return true;
    if (isWord(first, LEAVES[lang]) && (first.v !== 'yield' || (items.length > 1 && items[1].t !== 'op'))) {
      if (first.v === 'yield') give(around.findLast((p) => !p.isLoop)?.found, () => [seq.slice(1)]);
      leave(first.v, items[1]?.v);
      return true;
    }
    return (seq.length === 1 && seq[0].op === undefined && ENDS_ALL.test(pathOf(seq[0]))) || (lang === 'ruby' && isWord(items.at(-1), /^return$/)); // redirect_to root_path and return
  }

  function maybe(blocks) {
    for (const b of blocks) {
      const branch = start();
      unsettle(changedIn(b));
      const place = { branch, breaks: [], nexts: [], isLoop: true };
      around.push(place);
      range(b.from, b.to);
      around.pop();
      const ends = [same, since(branch), ...place.breaks, ...place.nexts];
      undo();
      join(ends);
    }
  }

  function leave(word, label) {
    const isNext = /^(continue|next)$/.test(word);
    const place = around.findLast((p) => p.label && p.label === label) ?? around.findLast((p) => (word === 'yield' ? !p.isLoop : !isNext || p.isLoop));
    if (place) (isNext ? place.nexts : place.breaks).push(since(place.branch));
  }

  // Runs code that cannot be reached: nothing that it leaves behind counts.
  function run(isReached, piece) {
    const marks = isReached ? null : around.map((p) => [p.breaks.length, p.nexts.length]);
    const goesOn = piece();
    marks?.forEach(([breaks, nexts], n) => {
      around[n].breaks.length = breaks;
      around[n].nexts.length = nexts;
    });
    return goesOn && isReached;
  }

  // --- if … else if … else. A piece is { before, cond, isNot, isElse, run, ends }. No condition means that it could not be read. ---
  function choose(pieces) {
    const found = taken();
    const branch = start(); // The way on which no condition has been true so far
    const ends = [];
    let isOpen = true;
    for (const p of pieces) {
      p.before?.();
      const answer = p.cond ? decide(p.cond) : undefined;
      const is = p.isElse || (p.isNot && answer !== undefined ? !answer : answer);
      if (p.cond) learn(p.cond);
      start();
      if (p.cond) narrow(p.cond, !p.isNot);
      if (run(isOpen && is !== false, p.run)) {
        ends.push(since(branch));
        give(found, p.ends);
      }
      undo();
      if (is === true) isOpen = false;
      else if (p.cond) narrow(p.cond, Boolean(p.isNot));
    }
    if (isOpen) ends.push(since(branch));
    undo();
    join(ends);
    return !ends.length;
  }

  // In Go, "if x := f(); x > 0 {" is read as two statements, and "for i := 0; i < n; i++ {" as three. Returns the one with the block.
  function headOf(i, to) {
    if (lang !== 'go') return i;
    let at = i;
    while (at - i < 2 && at + 1 < to && !statements[at].items.some((w) => w.t === 'block')) at++;
    return statements[at].items.some((w) => w.t === 'block') ? at : i;
  }
  const meetHead = (i, at) => {
    for (let n = i; n < at; n++) meet(statements[n]);
  };

  function ifs(s, items, i, to, see) {
    const pieces = [];
    let own = s;
    let at = i;
    let rest = items;
    let look = see;
    for (;;) {
      const first = at;
      at = headOf(at, to);
      if (at > first) {
        own = statements[at];
        rest = own.items;
        look = once(() => visit(statements[at]));
      }
      cut(own, rest, at > first).forEach((p, n) => pieces.push(piece(own, p, at, n ? null : () => meetHead(first, at), look)));
      const next = after(at);
      if (lang === 'kotlin' || next >= to || !isWord(statements[next]?.items[0], /^(else|elif)$/) || (lang === 'python' && isWord(rest[0], /^else$/))) return { next, ends: choose(pieces) };
      at = next;
      own = statements[at];
      rest = own.items;
      look = once(() => visit(statements[at]));
    }
  }

  // if (a) b else if (c) { d } else e → [{ cond, body }, …]
  function cut(s, items, isHead) {
    if (lang === 'python') return [isWord(items[0], /^else$/) ? { isElse: true, body: items.slice(-1) } : { cond: items.slice(1, -1), body: items.slice(-1) }];
    const out = [];
    let from = 0;
    for (let n = 1; n <= items.length; n++) {
      if (n < items.length && !isWord(items[n], /^else$/)) continue;
      const own = items.slice(from, n);
      from = n;
      const k = isWord(own[0], /^else$/) ? 1 : 0;
      if (!isWord(own[k], /^if$/) && !isHead) out.push({ isElse: true, body: own.slice(k) });
      else if (lang === 'go') out.push({ cond: own.slice(isHead ? 0 : k + 1, -1), body: own.slice(-1) });
      else out.push({ cond: own[k + 1]?.items ?? [], body: own.slice(k + 2) });
    }
    return out;
  }

  function piece(s, { cond, body, isElse }, i, before, see) {
    const isBlock = body.length === 1 && body[0].t === 'block';
    return {
      isElse,
      cond: cond?.length ? valuesIn(s, cond) : null,
      before: () => {
        before?.();
        if (isBlock) see();
      },
      run: () => !code(s, body, i, 0, see).ends,
      ends: () => endsOf(s, body),
    };
  }

  // --- switch, when, select ---
  function cases(s, items, i, to, see) {
    const at = headOf(i, to);
    see();
    if (at > i) {
      learn(valuesOf(s, info));
      visit(statements[at]);
    }
    const own = at > i ? statements[at].items : items;
    const block = own.findLast((w) => w.t === 'block');
    if (!block) {
      learn(valuesIn(s, items));
      return { next: after(i), ends: false };
    }
    const head = own.slice(at > i ? 0 : 1, own.indexOf(block));
    const subject = head[0]?.t === 'group' ? head[0].items : head;
    const parts = lang === 'kotlin' ? whenParts(block) : lang === 'python' ? matchParts(block) : caseParts(block);
    return { next: after(at), ends: pick(statements[at], subject, parts, lang !== 'kotlin' && lang !== 'python', items[0].v === 'select') };
  }

  // case 1: case 2: x = a; break; default: … → [{ labels, isDefault, isArrow, run }]
  function caseParts(block) {
    const out = [];
    for (let k = block.from; k < block.to; k = after(k)) {
      const found = labelsOf(statements[k]);
      if (found) out.push({ ...found, from: k, to: k });
      if (out.length) out.at(-1).to = after(k);
    }
    return out.map((c) => {
      const s = statements[c.from];
      const body = s.items.slice(c.skip);
      return { ...c, run: () => range(c.from, c.to, c.skip), ends: () => (c.isArrow && body[0]?.t !== 'block' ? endsOf(s, body) : []) };
    });
  }

  function labelsOf({ items }) {
    const labels = [];
    let isDefault = false;
    let isArrow = lang === 'go';
    let k = 0;
    while (isWord(items[k], /^(case|default)$/)) {
      const from = k;
      const end = items.findIndex((w, n) => n > from && w.t === 'op' && /^(:|->)$/.test(w.v));
      if (end < 0) break;
      if (items[k].v === 'default') isDefault = true;
      else labels.push(...splitAt(items.slice(k + 1, end)));
      if (items[end].v === '->') isArrow = true;
      k = end + 1;
    }
    return k ? { labels, isDefault, isArrow, skip: k } : null;
  }

  // Kotlin: 1, 2 -> a; else -> b
  function whenParts(block) {
    const out = [];
    for (let k = block.from; k < block.to; k = after(k)) {
      const s = statements[k];
      const see = once(() => visit(s));
      let from = 0;
      for (let n = 1; n <= s.items.length; n++) { // "2 -> { … } else -> x" is read as one statement.
        if (n < s.items.length && !(isWord(s.items[n], /^else$/) && s.items[n + 1]?.v === '->')) continue;
        const items = s.items.slice(from, n);
        from = n;
        const arrow = items.findIndex((w) => w.t === 'op' && w.v === '->');
        const body = items.slice(arrow + 1);
        const run = () => {
          see();
          return !body.length || !code(s, body, k, 0, see).ends;
        };
        out.push({ labels: splitAt(items.slice(0, Math.max(arrow, 0))), isDefault: isWord(items[0], /^else$/), isArrow: true, run, ends: () => endsOf(s, body) });
      }
    }
    return out;
  }

  // Python: case 'a' | 'b': …, case [x, *rest] if x: …, case _: …
  function matchParts(block) {
    const out = [];
    for (let k = block.from; k < block.to; k = after(k)) {
      const s = statements[k];
      const body = s.items.at(-1);
      if (s.items[0]?.v !== 'case' || body.t !== 'block') continue;
      const guard = s.items.findIndex((w) => isWord(w, /^if$/));
      const labels = splitAt(s.items.slice(1, guard < 0 ? -1 : guard), '|');
      const isAny = labels.some((l) => l.length === 1 && l[0].t === 'id' && !/^(None|True|False)$/.test(l[0].v)); // _ or a name that takes the value
      out.push({
        labels: isAny ? [] : labels,
        isDefault: isAny && guard < 0,
        isOpen: guard >= 0, // Nobody knows whether it holds.
        isArrow: true,
        run: () => {
          visit(s);
          return range(body.from, body.to);
        },
        ends: () => [],
      });
    }
    return out;
  }

  const splitAt = (items, sign = ',') => {
    const out = [[]];
    for (const w of items) if (w.t === 'op' && w.v === sign) out.push([]); else out.at(-1).push(w);
    return out.filter((x) => x.length);
  };

  // What the label of a case says about the value: case "asc", in LIST ->, case String text
  function labelled(labels, about, name) {
    const isText = (l) => (l.length === 2 && l[0].op === 'in' ? !valueOf(l.slice(1)).inputs.length : l.length > 0 && l[0].op === undefined && (CONSTANT.test(pathOf(l[0])) || Boolean(valueOf(l).fixed)));
    if (name && labels.every(isText)) settle(name);
    const [l] = labels;
    if (labels.length === 1 && l.length > 1 && l[0].kind === 'name' && l[1].kind === 'name' && !l[1].steps.length && !l[1].args) learn([l[1], { op: '=' }, ...about]);
  }

  // isCovered: one of the parts always runs.
  function pick(s, subject, parts, canLeave, isCovered = false) {
    const found = taken();
    const about = subject.length ? valuesIn(s, subject) : null;
    if (about) learn(about); // when (val name = read())
    const name = about?.length === 1 && about[0].kind === 'name' && !about[0].args && !about[0].steps.length ? about[0].name : null;
    const chosen = about && decide([...about, IS, ...about]) !== undefined ? chosenOf(s, about, parts) : null;
    const branch = start();
    const place = { branch, breaks: [], nexts: [], isLoop: false, found };
    if (canLeave) around.push(place);
    const ends = [];
    let before = null; // The end of the case before, when it runs on into this one
    parts.forEach((c, n) => {
      const isReached = chosen === null || chosen === n;
      start();
      if (before) join(isReached ? [same, before] : [before]);
      const cond = !about && !isCovered && c.labels.length === 1 ? valuesIn(s, c.labels[0]) : null; // when { name.isEmpty() -> … }
      if (cond) narrow(cond, true);
      else if (isReached && about && !c.isDefault && !before) labelled(c.labels.map((l) => valuesIn(s, l)), about, name);
      const end = run(isReached || Boolean(before), c.run) ? since(branch) : null;
      if (end) give(found, c.ends);
      undo();
      if (cond) narrow(cond, false);
      if (end && c.isArrow) ends.push(end);
      before = c.isArrow ? null : end;
    });
    if (before) ends.push(before);
    ends.push(...place.breaks);
    if (canLeave) around.pop();
    if (!isCovered && (chosen === null ? !parts.some((c) => c.isDefault) : chosen < 0)) ends.push(since(branch));
    undo();
    join(ends);
    return !ends.length;
  }

  // The part that always runs when the value never changes: its place, -1 for none of them, and null when it is not certain.
  function chosenOf(s, about, parts) {
    const answers = parts.map((c) => (c.isOpen && !c.labels.length ? [undefined] : c.labels.map((label) => decide([...about, IS, ...valuesIn(s, label)]))));
    const at = answers.findIndex((list) => list.some((x) => x !== false));
    if (at < 0) return parts.findIndex((c) => c.isDefault);
    return answers[at].includes(true) && !parts[at].isOpen ? at : null;
  }

  // --- for, while, do ---
  function loop(s, items, i, to, see, label) {
    const at = headOf(i, to);
    const isDo = items[0].v === 'do';
    const isGo = lang === 'go' || lang === 'python'; // No brackets around what the loop goes through
    const own = at > i ? statements[at] : s;
    const all = at > i ? own.items : items;
    const block = all.findLastIndex((w) => w.t === 'block');
    const body = isGo ? all.slice(block) : all.slice(isDo ? 1 : 2);
    const branch = start();
    if (at > i) {
      see();
      learn(valuesOf(s, info));
      meetHead(i + 1, at);
    }
    if (!isDo) learn(valuesIn(own, all.slice(0, isGo ? block : 2)));
    if (isGo && at > i) visit(own);
    else see();
    unsettle(changedIn(own, s));
    const place = { branch, breaks: [], nexts: [], isLoop: true, label };
    around.push(place);
    const goesOn = !body.length || !code(own, body, at, 0, () => {}).ends;
    around.pop();
    const ends = [...place.breaks, ...place.nexts, ...(goesOn ? [since(branch)] : []), ...(isDo ? [] : [same])];
    undo();
    join(ends);
    return { next: after(at), ends: false };
  }

  // The names that get another value somewhere in a statement or a block.
  function changedIn(part, first = part) {
    if (part.changes) return part.changes;
    const isBlock = part.t === 'block';
    const last = isBlock ? part.e : Math.max(part.end, ...blocksIn(part.items).map((b) => b.e));
    const names = new Set();
    const text = info.text.slice(isBlock ? part.s : first.items[0].s, last);
    for (const m of text.matchAll(CHANGES)) names.add(m[1] ?? m[2]);
    if (lang === 'python') for (const m of text.matchAll(CHANGES_SEVERAL)) for (const name of (m[1] ?? m[2] ?? m[3]).match(/[A-Za-z_]\w*/g) ?? []) names.add(name);
    part.changes = names;
    return names;
  }

  // --- try … catch … finally. The first part is what is tried ---
  function tries(s, items, i, to, see) {
    const parts = [{
      word: 'try',
      before: () => {
        see();
        learn(valuesIn(s, items.slice(0, -1))); // try (InputStream in = open(name))
      },
      run: () => !code(s, items.slice(-1), i, 0, see).ends && runElse(),
      ends: () => endsOf(s, items.slice(-1)),
    }];
    let runElse = () => true; // Python: what runs when nothing went wrong
    let next = after(i);
    while (next < to && isWord(statements[next].items[0], lang === 'python' ? /^(except|else|finally)$/ : /^(catch|finally)$/)) {
      const own = statements[next];
      const block = own.items.findLast((w) => w.t === 'block');
      if (own.items[0].v === 'else') runElse = () => { visit(own); return !block || range(block.from, block.to); };
      else parts.push({ word: own.items[0].v, before: () => visit(own), run: () => !block || range(block.from, block.to), ends: () => (block ? lastIn(block, info) : []) });
      next = after(next);
    }
    return { next, ends: !attempt(parts) };
  }

  // Returns whether the code after it can be reached.
  function attempt([first, ...others]) {
    const found = taken();
    let branch = start();
    first.before?.();
    const isFine = first.run();
    const tried = since(branch);
    if (isFine) give(found, first.ends);
    undo();
    const ends = isFine ? [tried] : [];
    for (const p of others.filter((x) => !/^(finally|ensure)$/.test(x.word))) { // Anywhere on the way, it can go wrong.
      branch = start();
      join([same, tried]);
      p.before?.();
      if (p.run()) {
        ends.push(since(branch));
        give(found, p.ends);
      }
      undo();
    }
    join(ends.length ? ends : [tried]);
    let goesOn = ends.length > 0;
    for (const p of others.filter((x) => /^(finally|ensure)$/.test(x.word))) {
      p.before?.();
      if (!p.run()) goesOn = false;
    }
    return goesOn;
  }

  // --- Ruby: if … elsif … else … end is one block, with these words between its statements ---
  function partsOf(from, to, words) {
    const out = [{ word: '', head: null, from, to: from }];
    for (let k = from; k < to; k = after(k)) {
      const [first] = statements[k].items;
      if (isWord(first, words)) out.push({ word: first.v, head: statements[k], from: k + 1, to: k + 1 });
      else out.at(-1).to = after(k);
    }
    return out;
  }

  // Returns whether the function ends here.
  function ruby(s, items, see) {
    const b = items.findIndex((w) => w.t === 'block' && RUBY_BLOCK.test(w.v));
    if (b < 0) return behind(s, items, see);
    const block = items[b];
    const w = items.findLastIndex((x, n) => n < b && isWord(x, RUBY_BLOCK) && x.v === block.v);
    if (w < 0) return plain(s, items, see);
    const isValue = w > 0;
    const ends = choice(s, items, w, () => rubyBlock(s, block, items.slice(w + 1, b), isValue ? () => {} : see));
    if (isValue) { // name = if … end
      see();
      learn(valuesIn(s, items));
    }
    return ends || isWord(items[0], ENDS.ruby);
  }

  function rubyBlock(s, block, head, see) {
    const { v: word, from, to } = block;
    const runs = (p) => () => range(p.from, p.to);
    if (word === 'begin') {
      see();
      if (partsOf(from, to, /^(rescue|ensure)$/).length > 1) return !range(from, to); // See attempt()
      const found = taken();
      const goesOn = range(from, to);
      if (goesOn) give(found, () => lastIn(block, info));
      return !goesOn;
    }
    if (word === 'case') {
      see();
      learn(valuesIn(s, head));
      const parts = partsOf(from, to, /^(when|in|else)$/).slice(1);
      return pick(s, head, parts.map((p) => ({ labels: splitAt(p.head.items.slice(1)), isDefault: p.word === 'else', isArrow: true, run: () => { visit(p.head); return runs(p)(); }, ends: () => lastIn(p, info) })), false);
    }
    if (word === 'if' || word === 'unless') {
      return choose(partsOf(from, to, /^(elsif|else)$/).map((p) => ({
        isElse: p.word === 'else',
        cond: p.word === 'else' ? null : p.head ? valuesIn(p.head, p.head.items.slice(1)) : valuesIn(s, head),
        isNot: !p.head && word === 'unless',
        before: () => (p.head ? visit(p.head) : see()),
        run: runs(p),
        ends: () => lastIn(p, info),
      })));
    }
    see();
    learn(valuesIn(s, head));
    taken(); // Nobody knows what the call makes of the values in its block.
    maybe([block]);
    return false;
  }

  // name = "all" if name.empty?
  function behind(s, items, see) {
    const at = items.findIndex((w, n) => n > 0 && isWord(w, /^(if|unless)$/) && items[n - 1].v !== '.');
    if (at < 0) return plain(s, items, see);
    const cond = valuesIn(s, items.slice(at + 1));
    return choose([{ cond, isNot: items[at].v === 'unless', run: () => !plain(s, items.slice(0, at), see), ends: () => endsOf(s, items.slice(0, at)) }]);
  }

  if (fn.list) range(0, statements.length);
  else if (!fn.result) range(fn.from, fn.to);
  else { // fun name(q: String) = …
    const look = once(() => visit(fn.head));
    const at = fn.result.findIndex((w) => isWord(w, GIVES_VALUE[lang]));
    if (at === 0) value(fn.head, fn.result, 0, fn.head.index, 0, look);
    else code(fn.head, fn.result, fn.head.index, 0, look);
  }
}

// The values that can come out of "if (a) b else c", "when", "switch" and "case". Null when the values are not a choice.
export function resultsOf(seq, info) {
  const { lang } = info;
  if (lang === 'python') return null; // See splitChoice().
  const at = seq.findIndex((x) => x.word && /^(if|unless|when|switch|case|try|begin)$/.test(x.op));
  if (at < 0) return null;
  const word = seq[at].op;
  if (lang === 'kotlin' && word === 'if') {
    const out = [];
    let from = at;
    for (let n = at + 1; n <= seq.length; n++) {
      if (n < seq.length && seq[n].op !== 'else') continue;
      const own = seq.slice(from, n);
      from = n;
      const k = own[0].op === 'else' ? 1 : 0;
      const body = own.slice(own[k]?.op === 'if' ? k + 2 : k);
      const block = body.length ? body.length === 1 && body[0].kind === 'block' && body[0].block : own.at(-1).block;
      out.push(...(block ? lastIn(block, info) : [body]));
    }
    return out;
  }
  const block = seq.findLast((x) => x.kind === 'block')?.block;
  if (!block) return null;
  if (lang === 'ruby') return sectionsIn(block, info);
  return word === 'try' ? lastIn(block, info) : arrowsIn(block, info);
}

// The last value in a block, unless the function ends there.
function lastIn({ from, to }, info) {
  let last = null;
  for (let k = from; k < to; k = nextOf(info, k)) last = k;
  return last === null ? [] : resultIn(valuesOf(info.statements[last], info), info);
}
const resultIn = (seq, info) => (seq[0]?.word && ENDS[info.lang].test(seq[0].op) ? [] : [seq[0]?.op === 'yield' ? seq.slice(1) : seq]);

// Ruby: the last value before "else", "elsif", "when" and "end"
function sectionsIn({ from, to }, info) {
  const out = [];
  let last = null;
  const take = () => {
    if (last !== null) out.push(...resultIn(valuesOf(info.statements[last], info), info));
    last = null;
  };
  for (let k = from; k < to; k = nextOf(info, k)) {
    if (isWord(info.statements[k].items[0], /^(else|elsif|when|in|rescue|ensure)$/)) take();
    else last = k;
  }
  take();
  return out;
}

// 1 -> a; case 2 -> { yield b; } default -> c, and in C#: 1 => a, _ => b
function arrowsIn({ from, to }, info) {
  const out = [];
  const sign = info.lang === 'csharp' ? '=>' : '->';
  for (let k = from; k < to; k = nextOf(info, k)) {
    const seq = valuesOf(info.statements[k], info);
    let start = -1;
    const take = (end) => {
      if (start < 0) return;
      const body = seq.slice(start, end);
      out.push(...(body.length === 1 && body[0].kind === 'block' ? lastIn(body[0].block, info) : resultIn(body, info)));
      start = -1;
    };
    seq.forEach((x, n) => {
      if (x.op === sign) start = n + 1;
      else if (x.op === ',' || (x.op === 'else' && seq[n + 1]?.op === sign)) take(n);
    });
    take(seq.length);
    if (start < 0 && !seq.some((x) => x.op === sign)) for (const [n, x] of seq.entries()) if (x.op === 'yield') out.push(seq.slice(n + 1));
  }
  return out;
}
