// Finds patterns (regular expressions) that take forever on some text, because they can read the same signs in many ways.
// A pattern is seen as places that each read one sign, with arrows from a place to all places that can come next.
import { RegExpParser } from '@eslint-community/regexpp';

const parser = new RegExpParser({ ecmaVersion: 2025 });
const MANY = 20; // {0,20} is as good as endless when there are two ways through.
const LONG = 5000; // Below that, a second loop only makes a pattern slower by a fixed amount.
const MOST_PLACES = 160;
const MOST_STEPS = 60_000; // for one pattern
const isMany = (q) => q.max >= MANY;
const isGroup = (e) => e.type === 'Group' || e.type === 'CapturingGroup';

// --- Signs: every ASCII sign, and some others that stand for all the rest ---
const SIGNS = [...Array(128).keys(), 0xe9, 0x4e2d, 0xa0, 0x2028, 0x2014, 0x663];
const ALL = (1n << BigInt(SIGNS.length)) - 1n;
const setOf = (test) => SIGNS.reduce((set, c, i) => (test(c) ? set | (1n << BigInt(i)) : set), 0n);
const DIGIT = setOf((c) => c >= 48 && c <= 57);
const WORD = setOf((c) => (c >= 48 && c <= 57) || (c >= 65 && c <= 90) || c === 95 || (c >= 97 && c <= 122));
const SPACE = setOf((c) => (c >= 9 && c <= 13) || c === 32 || c === 0xa0 || c === 0x2028);
const NEW_LINE = setOf((c) => c === 10 || c === 13 || c === 0x2028);
const LETTER = setOf((c) => (c >= 65 && c <= 90) || (c >= 97 && c <= 122) || c === 0xe9 || c === 0x4e2d);

function signsOf(e, flags) {
  if (e.type === 'Character') return range(e.value, e.value, flags);
  if (e.type === 'CharacterClassRange') return range(e.min.value, e.max.value, flags);
  if (e.type === 'CharacterSet') {
    if (e.kind === 'any') return flags.includes('s') ? ALL : ALL & ~NEW_LINE;
    const set = e.kind === 'digit' ? DIGIT : e.kind === 'space' ? SPACE : e.kind === 'word' ? WORD : /^(?:L|Letter|Alpha)/.test(e.value ?? e.key ?? '') ? LETTER : /^(?:N|Nd|Number)$/.test(e.value ?? e.key ?? '') ? DIGIT : null;
    if (set === null) throw new Unknown();
    return e.negate ? ALL & ~set : set;
  }
  if (e.type === 'CharacterClass') {
    const set = e.elements.reduce((all, x) => all | signsOf(x, flags), 0n);
    return e.negate ? ALL & ~set : set;
  }
  throw new Unknown();
}
class Unknown extends Error {}

const ranges = new Map();
function range(from, to, flags) {
  const key = from * 0x200000 + to + (flags.includes('i') ? 0.5 : 0);
  if (!ranges.has(key)) {
    const other = (c) => (c >= 65 && c <= 90 ? c + 32 : c >= 97 && c <= 122 ? c - 32 : c);
    const isIn = (c) => c >= from && c <= to;
    if (ranges.size > 5000) ranges.clear();
    ranges.set(key, setOf((c) => isIn(c) || (flags.includes('i') && isIn(other(c)))));
  }
  return ranges.get(key);
}

// --- Places and arrows ---
// An open end is { at, only, edge }: the place, which signs may come next, and whether a word has to begin or end there.
function read(pattern, flags) {
  const tree = parser.parsePattern(pattern, 0, pattern.length, { unicode: flags.includes('u'), unicodeSets: flags.includes('v') });
  const places = []; // { signs, isWord, node, next: Map(place → { only, ways }) }
  const loops = []; // { node, places: Set }
  const splits = /\\b/i.test(pattern); // Then every place reads either signs of words or other signs.
  let isAnchored = true;

  const add = (signs, node) => {
    if (places.length >= MOST_PLACES) throw new Unknown();
    places.push({ signs, isWord: (signs & WORD) !== 0n, node, next: new Map() });
    return places.length - 1;
  };
  const placesFor = (signs, node) => {
    const parts = splits ? [signs & WORD, signs & ~WORD].filter((s) => s !== 0n) : [signs];
    return (parts.length ? parts : [0n]).map((s) => ({ at: add(s, node), only: ALL, edge: 0 }));
  };
  const connect = (ends, starts) => {
    for (const a of ends) for (const b of starts) {
      const from = places[a.at];
      const edge = a.edge || b.edge;
      if (edge && (from.isWord !== places[b.at].isWord) !== (edge > 0)) continue;
      const only = a.only & b.only & places[b.at].signs;
      const before = from.next.get(b.at);
      if (before) from.next.set(b.at, { only: before.only | only, ways: (before.only & only) !== 0n ? before.ways + 1 : before.ways });
      else from.next.set(b.at, { only, ways: 1 });
    }
  };
  const EMPTY = { starts: [], ends: [], canBeEmpty: true, only: ALL, edge: 0 };

  function sequence(elements, build) {
    let all = EMPTY;
    for (const e of elements) {
      const part = build(e);
      connect(all.ends, part.starts);
      // What stands before an empty part can go on to what comes behind it.
      const pass = (list, by) => list.map((x) => ({ at: x.at, only: x.only & by.only, edge: x.edge || by.edge }));
      all = {
        starts: [...all.starts, ...(all.canBeEmpty ? pass(part.starts, all) : [])],
        ends: [...part.ends, ...(part.canBeEmpty ? pass(all.ends, part) : [])],
        canBeEmpty: all.canBeEmpty && part.canBeEmpty,
        only: all.only & part.only,
        edge: all.edge || part.edge,
      };
    }
    return all;
  }
  const oneOf = (list) => ({
    starts: list.flatMap((x) => x.starts), ends: list.flatMap((x) => x.ends), canBeEmpty: list.some((x) => x.canBeEmpty), only: ALL, edge: 0,
  });

  function build(e) {
    if (isGroup(e)) return e.alternatives.length === 1 ? sequence(e.alternatives[0].elements, build) : oneOf(e.alternatives.map((a) => sequence(a.elements, build)));
    if (e.type === 'Assertion') return assertion(e);
    if (e.type === 'Quantifier') return repeat(e);
    if (e.type === 'Backreference') return simple(placesFor(0n, e));
    return simple(placesFor(signsOf(e, flags), e));
  }
  const simple = (list) => ({ starts: list, ends: list, canBeEmpty: false, only: ALL, edge: 0 });

  function assertion(e) {
    if (e.kind === 'word') return { ...EMPTY, edge: e.negate ? -1 : 1 };
    if (e.kind === 'lookbehind' && isInRepeat(e)) throw new Unknown();
    if (e.kind !== 'lookahead') return EMPTY;
    // (?!x) says which signs may come next. (?!<<) is read as (?!<), so that nothing is reported that cannot happen.
    const signs = firstSigns(e, flags);
    if (!e.negate && isInRepeat(e) && !isOneSign(e)) throw new Unknown(); // (?=…x) looks further ahead than this can follow.
    return signs === null ? EMPTY : { ...EMPTY, only: e.negate ? ALL & ~signs : signs };
  }

  function repeat(q) {
    if (q.max === 0) return EMPTY;
    if (isMany(q)) {
      const from = places.length;
      const part = build(q.element);
      connect(part.ends, part.starts);
      if (places.length > from) loops.push({ node: q, from, to: places.length });
      return { ...part, canBeEmpty: part.canBeEmpty || q.min === 0, only: ALL, edge: 0 };
    }
    // x{1,3} is x(x(x)?)?
    const count = Math.min(q.max, 6);
    const min = Math.min(q.min, count);
    let first = null;
    let before = null;
    const ends = [];
    let canBeEmpty = min === 0;
    for (let i = 1; i <= count; i++) {
      const part = build(q.element);
      if (before) connect(before.ends, part.starts);
      first ??= part;
      if (part.canBeEmpty) canBeEmpty = true;
      if (i >= min || part.canBeEmpty) ends.push(...part.ends);
      before = part;
    }
    return { starts: first.starts, ends, canBeEmpty, only: ALL, edge: 0 };
  }

  const whole = tree.alternatives.map((a) => {
    const part = sequence(a.elements, build);
    if (!startsAtFront(a) && !flags.includes('y')) isAnchored = false;
    return { part, atFront: startsAtFront(a) };
  });
  // Without ^ the search begins again at every sign of the text.
  let start = null;
  if (!isAnchored || (flags.includes('m') && whole.some((w) => w.atFront))) {
    start = add(ALL, null);
    places[start].isWord = false;
    connect([{ at: start, only: ALL, edge: 0 }], [{ at: start, only: ALL, edge: 0 }]);
    for (const w of whole) if (!w.atFront) connect([{ at: start, only: ALL, edge: 0 }], w.part.starts.map((s) => ({ ...s, edge: 0 })));
    if (flags.includes('m') && whole.some((w) => w.atFront)) {
      const line = add(NEW_LINE, null);
      connect([{ at: start, only: ALL, edge: 0 }], [{ at: line, only: ALL, edge: 0 }]);
      for (const w of whole) if (w.atFront) connect([{ at: line, only: ALL, edge: 0 }], w.part.starts.map((s) => ({ ...s, edge: 0 })));
    }
  }
  return { places, loops, start };
}

const isOneSign = (group) => group.alternatives.every((a) => a.elements.length === 1 && /^Character/.test(a.elements[0].type));
const isInRepeat = (node) => {
  for (let n = node.parent; n; n = n.parent) if (n.type === 'Quantifier' && isMany(n)) return true;
  return false;
};

// Which signs a group can begin with, or null when it can also be empty.
function firstSigns(group, flags) {
  let all = 0n;
  for (const { elements } of group.alternatives) {
    let isOpen = true;
    for (const e of elements) {
      if (e.type === 'Assertion') return null;
      const of = e.type === 'Quantifier' ? e.element : e;
      if (of.type === 'Backreference') return null;
      const signs = isGroup(of) ? firstSigns(of, flags) : signsOf(of, flags);
      if (signs === null) return null;
      all |= signs;
      if (e.type !== 'Quantifier' || e.min > 0) {
        isOpen = false;
        break;
      }
    }
    if (isOpen) return null;
  }
  return all;
}

const startsAtFront = (alternative) => {
  const first = alternative.elements[0];
  if (first?.type === 'Assertion') return first.kind === 'start';
  return Boolean(first && isGroup(first) && first.alternatives.every(startsAtFront));
};

// Something after the repeat has to match too. Only then does the engine go back and try the other ways.
function canFailAfter(node) {
  for (let child = node, n = node.parent; n; child = n, n = n.parent) {
    if (n.type !== 'Alternative') continue;
    const after = n.elements.slice(n.elements.indexOf(child) + 1);
    if (after.some((e) => (e.type === 'Assertion' ? e.kind !== 'start' : !canBeEmpty(e)))) return true;
  }
  return false;
}
function canBeEmpty(e) {
  if (e.type === 'Quantifier') return e.min === 0 || canBeEmpty(e.element);
  if (isGroup(e)) return e.alternatives.some((a) => a.elements.every(canBeEmpty));
  return e.type === 'Assertion';
}

// Two different ways through a loop that read the same text and end at the same place: each round doubles the work.
function hasTwoWays({ places }, inside, budget) {
  for (const p of inside) for (const [q, arrow] of places[p].next) if (inside.has(q) && arrow.ways > 1 && arrow.only !== 0n) return true;
  const size = places.length;
  const forward = new Set();
  const backward = new Map(); // pair → pairs that lead to it
  const queue = [...inside].map((p) => p * size + p);
  for (const pair of queue) forward.add(pair);
  for (let i = 0; i < queue.length; i++) {
    const pair = queue[i];
    const [a, b] = [Math.floor(pair / size), pair % size];
    for (const [c, one] of places[a].next) if (inside.has(c)) for (const [d, two] of places[b].next) {
      if (!inside.has(d) || (one.only & two.only) === 0n) continue;
      if (--budget.steps < 0) throw new Unknown();
      const to = c * size + d;
      if (!backward.has(to)) backward.set(to, []);
      backward.get(to).push(pair);
      if (!forward.has(to)) {
        forward.add(to);
        queue.push(to);
      }
    }
  }
  const seen = new Set([...inside].map((p) => p * size + p));
  const back = [...seen];
  for (let i = 0; i < back.length; i++) for (const from of backward.get(back[i]) ?? []) {
    if (Math.floor(from / size) !== from % size) return true;
    if (!seen.has(from)) {
      seen.add(from);
      back.push(from);
    }
  }
  return false;
}

// Whether a text exists that loop A can read, that leads from A to B, and that loop B can read as well. Then the border between them can be anywhere.
function hasOpenBorder({ places }, A, B, budget) {
  const size = places.length;
  for (const a of A) for (const b of B) {
    const goal = (a * size + b) * size + b;
    const seen = new Set([(a * size + a) * size + b]);
    const queue = [...seen];
    for (let i = 0; i < queue.length; i++) {
      const rest = Math.floor(queue[i] / size);
      const [x, m, y] = [Math.floor(rest / size), rest % size, queue[i] % size];
      for (const [x2, one] of places[x].next) if (A.has(x2)) for (const [y2, three] of places[y].next) {
        const both = one.only & three.only;
        if (!B.has(y2) || both === 0n) continue;
        for (const [m2, two] of places[m].next) {
          if (--budget.steps < 0) throw new Unknown();
          if ((both & two.only) === 0n) continue;
          const to = (x2 * size + m2) * size + y2;
          if (to === goal) return true;
          if (!seen.has(to)) {
            seen.add(to);
            queue.push(to);
          }
        }
      }
    }
  }
  return false;
}

const known = new Map();
function analyse(pattern, flags) {
  const key = `${flags}/${pattern}`;
  if (known.has(key)) return known.get(key);
  if (known.size > 5000) known.clear();
  const answer = { endless: null, long: null };
  known.set(key, answer);
  if (pattern.length > 2000 || !/[+*}]/.test(pattern)) return answer;
  const budget = { steps: MOST_STEPS };
  try {
    const all = read(pattern, flags);
    // Only the outermost loops: everything inside one of them belongs together.
    const outer = all.loops.filter((l) => !all.loops.some((o) => o !== l && o.from <= l.from && o.to >= l.to && (o.to - o.from > l.to - l.from || all.loops.indexOf(o) > all.loops.indexOf(l))));
    const list = outer.map((l) => ({ node: l.node, inside: new Set(Array.from({ length: l.to - l.from }, (_, i) => l.from + i)) }));
    answer.endless = list.find((l) => canFailAfter(l.node) && hasTwoWays(all, l.inside, budget))?.node.raw ?? null;
    if (!answer.endless) {
      const degrees = [];
      const before = all.start === null ? [] : [{ inside: new Set([all.start]), degree: 1 }];
      for (const l of list) {
        const counts = l.node.max >= LONG ? 1 : 0;
        const degree = counts + Math.max(0, ...before.filter((a) => hasOpenBorder(all, a.inside, l.inside, budget)).map((a) => a.degree));
        before.push({ inside: l.inside, degree });
        if (counts && degree > 1 && canFailAfter(l.node)) degrees.push({ part: l.node.raw, degree });
      }
      answer.long = degrees.sort((a, b) => b.degree - a.degree)[0] ?? null;
    }
  } catch (err) {
    if (!(err instanceof Unknown) && !(err instanceof SyntaxError)) throw err; // Not a valid pattern, or one that is too large to look through.
  }
  return answer;
}

// The part of a pattern that gets twice as slow with every sign, as text, or null.
export const slowPart = (pattern, flags = '') => analyse(pattern, flags).endless;

// { part, degree } of a pattern that is only slow on very long text: 2 when a text of double length takes four times as long, 3 when it takes eight times as long.
export const slowOnLongText = (pattern, flags = '') => analyse(pattern, flags).long;
