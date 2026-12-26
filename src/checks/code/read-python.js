// Reads Python for follow.js. Blocks that are only indented become blocks like { } in the other languages.
import { grouped } from './trees.js';
import { checkDepth, plainOf } from './words.js';

const OPENS = /^(if|elif|else|for|while|try|except|finally|with|def|class)$/;
const NEVER_INSIDE = /^(def|class|import|return|while|try|with|raise|elif|except|finally)$/; // A line like this shows that a bracket before it was never closed.
const MOST_WORDS = 20_000; // A longer statement is data. Only its beginning is read.
const WRAPS = /^(Optional|Annotated|Union|Required|NotRequired|ClassVar|Final|[lL]ist|Sequence|Iterable|Iterator|[sS]et|[fF]rozen[sS]et|[tT]uple|[tT]ype|Mapped|Awaitable)$/;
const LIKE_A_NUMBER = /^(date|datetime|time|timedelta|Literal|Decimal|(?:Positive|Negative|NonNegative|NonPositive|Strict)(?:Int|Float|Bool)|UUID\d?|IPv[46]\w*|\w*ObjectId)$/;

export function pythonStatements(words, text) {
  const list = Object.assign([], { blocks: [] });
  const open = []; // Blocks that may go on: { block, indent }. Every line that is indented more than their head belongs to them.
  let end = 0;
  const add = (items) => {
    const s = { items, start: items[0].s, level: open.length, seq: null };
    list.push(s);
    return s;
  };
  const addAll = (items) => splitAt(items, ';').forEach(add);
  const close = (block) => {
    block.to = list.length;
    block.e = Math.max(end, block.e);
  };
  for (const line of linesOf(words)) {
    const indent = indentOf(text, line[0].s);
    while (open.length && indent <= open.at(-1).indent) close(open.pop().block);
    const items = joined(grouped(line));
    if (items[0].v === 'async' && items.length > 1) items.shift();
    const at = colonOf(items, open.at(-1)?.isMatch);
    if (at < 0) addAll(items);
    else {
      const [word] = items;
      const s = add([/^(match|case)$/.test(word.v) ? { ...word, isKey: true } : word, ...items.slice(1, at)]);
      s.start = line[0].s;
      const block = { t: 'block', v: '{', s: items[at].s, e: items[at].e, from: list.length, to: list.length, owner: s };
      list.blocks.push(block);
      s.items.push(block);
      open.push({ block, indent, isMatch: word.v === 'match' });
      if (at < items.length - 1) { // if name: return
        addAll(items.slice(at + 1));
        end = items.at(-1).e;
        close(open.pop().block);
      }
    }
    end = line.at(-1).e;
  }
  while (open.length) close(open.pop().block);
  return list;
}

// Words that belong to one statement: up to the end of a line, unless a bracket is open.
function* linesOf(words) {
  let line = [];
  let depth = 0;
  for (const w of words) {
    if (w.nl && line.length && (!depth || (w.t === 'id' && NEVER_INSIDE.test(w.v)))) {
      yield line;
      line = [];
      depth = 0;
    }
    if (w.t === 'op' && /^[([{]$/.test(w.v)) checkDepth(++depth);
    else if (w.t === 'op' && /^[)\]}]$/.test(w.v) && depth) depth--;
    if (line.length < MOST_WORDS) line.push(w);
  }
  if (line.length) yield line;
}

function indentOf(text, at) {
  let from = at;
  while (from > 0 && text[from - 1] !== '\n') from--;
  let width = 0;
  for (let i = from; i < at; i++) width = text[i] === '\t' ? (Math.floor(width / 8) + 1) * 8 : width + 1;
  return width;
}

// The colon that opens a block, as in "if name:". -1 when the statement has no block.
function colonOf(items, isInMatch) {
  const [w] = items;
  if (w.t !== 'id' || !(OPENS.test(w.v) || w.v === 'match' || (w.v === 'case' && isInMatch))) return -1;
  let lambdas = 0;
  for (let i = 1; i < items.length; i++) {
    const x = items[i];
    if (x.t === 'id' && x.v === 'lambda') lambdas++;
    if (x.t !== 'op' || x.v !== ':') continue;
    if (lambdas) lambdas--;
    else return w.v === 'match' && (i < 2 || i < items.length - 1) ? -1 : i; // "match" can also be an ordinary name.
  }
  return -1;
}

// "a" "b" is one text.
function joined(items) {
  const out = [];
  for (const w of items) {
    if (w.items) w.items = joined(w.items);
    const last = out.at(-1);
    if (w.t === 'str' && last?.t === 'str') out[out.length - 1] = { ...last, e: w.e, parts: [...last.parts.slice(0, -1), last.parts.at(-1) + w.parts[0], ...w.parts.slice(1)] };
    else out.push(w);
  }
  return out;
}

function splitAt(items, sign) {
  const out = [[]];
  for (const w of items) if (w.t === 'op' && w.v === sign) out.push([]); else out.at(-1).push(w);
  return out.filter((x) => x.length);
}
const signAt = (items, sign) => items.findIndex((w) => w.t === 'op' && w.v === sign);

// def find(self, name: str = "") -> list, class Order(Base)
export function pythonHead(items) {
  const [word, name] = items;
  const block = items.at(-1);
  if (word?.t !== 'id' || !/^(def|class)$/.test(word.v) || name?.t !== 'id' || block.t !== 'block') return null;
  const group = items.find((w) => w.t === 'group' && w.v === '(');
  if (word.v === 'class') {
    const bases = splitAt(group?.items ?? [], ',').filter((p) => signAt(p, '=') < 0).map((p) => p.findLast((w) => w.t === 'id')?.v).filter(Boolean);
    return { kind: 'class', word: bases.some((b) => /Enum$/.test(b)) ? 'enum' : 'class', name: name.v, bases, block };
  }
  const arrow = signAt(items, '->');
  return { kind: 'function', name: name.v, params: group?.items ?? [], block, isPublic: true, type: arrow < 0 ? '' : typeIn(items.slice(arrow + 1, -1)) };
}

export function pythonParams(items) {
  const out = [];
  for (const p of splitAt(items, ',')) {
    const stars = p[0].t === 'op' ? p[0].v : '';
    const name = p[stars ? 1 : 0];
    if (name?.t !== 'id') continue; // A lone * or /
    const equals = signAt(p, '=');
    const colon = signAt(p, ':');
    out.push({ name: name.v, type: colon < 0 ? '' : typeIn(p.slice(colon + 1, equals < 0 ? undefined : equals)), notes: [], stars });
  }
  return out;
}

// Optional[int], int | None, Annotated[int, Path()] and "int" are all int.
function typeIn(items) {
  const [first] = splitAt(items, '|').filter((p) => !(p.length === 1 && p[0].v === 'None'));
  if (!first) return '';
  if (first[0].t === 'str') return named(/(\w+)\W*$/.exec(plainOf(first[0]).split(/[|,]/)[0])?.[1] ?? '');
  const last = first.findLast((w) => w.t === 'id');
  const inside = first.at(-1).t === 'group' ? first.at(-1).items : [];
  if (last && inside.length && WRAPS.test(last.v)) return typeIn(splitAt(inside, ',')[0]);
  return named(last?.v ?? '');
}
const named = (type) => (LIKE_A_NUMBER.test(type) ? 'Date' : type);

// name: str = "x" and name = "x", in a class or outside of everything
export function pythonField(items) {
  const [name, sign] = items;
  if (name?.t !== 'id' || sign?.t !== 'op' || !/^[:=]$/.test(sign.v)) return null;
  const equals = signAt(items, '=');
  return { name: name.v, type: sign.v === ':' ? typeIn(items.slice(2, equals < 0 ? undefined : equals)) : '', value: equals < 0 ? null : items.slice(equals + 1) };
}
