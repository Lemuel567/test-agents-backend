// Compares elements with selectors, such as ".menu > li a[data-id]". Only the parts that say which element is meant are looked at.

const PART = /([a-zA-Z][\w-]*|\*)|#((?:[\w-]|\\.|[^\x00-\x7f])+)|\.((?:[\w-]|\\.|[^\x00-\x7f])+)|\[\s*([\w:.-]+)\s*(?:([~|^$*]?=)\s*("[^"]*"|'[^']*'|[^\]\s]+)\s*[iIsS]?\s*)?\]|::?[\w-]+(?:\((?:[^()]|\([^()]*\))*\))?/y;
const plain = (text) => text.replace(/\\(.)/g, '$1');

// → [[{ tag, id, classes, attributes, by }]]: the choices, each with its parts from left to right. by: how a part hangs on the one before it. Null when it cannot be read.
export function parseSelector(text) {
  const choices = [];
  for (const choice of splitChoices(text)) {
    const parts = [];
    let by = ' ';
    let at = 0;
    const s = choice.trim();
    if (!s) return null;
    while (at < s.length) {
      const gap = /\s*([>+~])\s*|\s+/y;
      gap.lastIndex = at;
      const between = parts.length || at ? gap.exec(s) : null;
      if (between?.[0]) {
        by = between[1] ?? ' ';
        at = gap.lastIndex;
        continue;
      }
      const part = { tag: null, id: null, classes: [], attributes: [], by };
      const from = at;
      for (;;) {
        PART.lastIndex = at;
        const m = PART.exec(s);
        if (!m) break;
        at = PART.lastIndex;
        if (m[1]) part.tag = m[1] === '*' ? null : m[1].toLowerCase();
        else if (m[2]) part.id = plain(m[2]);
        else if (m[3]) part.classes.push(plain(m[3]));
        else if (m[4]) part.attributes.push({ name: m[4].toLowerCase(), how: m[5] ?? null, value: m[6]?.replace(/^(["'])([\s\S]*)\1$/, '$2') ?? null });
        if (at >= s.length) break;
      }
      if (at === from) return null;
      parts.push(part);
      by = ' ';
    }
    choices.push(parts);
  }
  return choices;
}

// Commas inside :is(…) and [data-x="a,b"] do not count.
function splitChoices(text) {
  const out = [];
  let depth = 0;
  let from = 0;
  for (let i = 0; i < text.length; i++) {
    if (/[([]/.test(text[i])) depth++;
    else if (/[)\]]/.test(text[i])) depth--;
    else if (text[i] === ',' && depth <= 0) {
      out.push(text.slice(from, i));
      from = i + 1;
    }
  }
  out.push(text.slice(from));
  return out;
}

const HOW = {
  '=': (a, b) => a === b,
  '~=': (a, b) => a.split(/\s+/).includes(b),
  '|=': (a, b) => a === b || a.startsWith(`${b}-`),
  '^=': (a, b) => a.startsWith(b),
  '$=': (a, b) => a.endsWith(b),
  '*=': (a, b) => a.includes(b),
};

export const classesOf = (el) => (el.attrs.class ?? '').split(/\s+/).filter(Boolean);

function fits(el, part) {
  if (part.tag && el.tag !== part.tag) return false;
  if (part.id && el.attrs.id !== part.id) return false;
  const classes = part.classes.length ? classesOf(el) : null;
  if (part.classes.some((c) => !classes.includes(c))) return false;
  return part.attributes.every((a) => a.name in el.attrs && (!a.how || HOW[a.how](el.attrs[a.name], a.value)));
}

function fitsFrom(el, parts, i) {
  if (!fits(el, parts[i])) return false;
  if (i === 0) return true;
  if (parts[i].by === '>') return Boolean(el.parent) && fitsFrom(el.parent, parts, i - 1);
  if (parts[i].by === ' ') {
    for (let up = el.parent; up; up = up.parent) if (fitsFrom(up, parts, i - 1)) return true;
    return false;
  }
  const row = el.parent?.children ?? [];
  const before = row.slice(0, row.indexOf(el));
  return (parts[i].by === '+' ? before.slice(-1) : before).some((b) => fitsFrom(b, parts, i - 1));
}

// Whether the selector means this element. parsed: from parseSelector().
export const isMeant = (el, parsed) => parsed.some((parts) => fitsFrom(el, parts, parts.length - 1));
