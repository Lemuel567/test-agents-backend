// Python statements as a tree: every "if", "for" or "with" knows the lines that stand inside of it.

const BLOCK = /^(?:async\s+)?(if|elif|else|for|while|try|except|finally|with|def|class)\b/;
const SOFT = /^(match|case)\s+(?![=.,:)\]]|(?:[-+*\/%|&^<>@]{1,2}=?|in|is|and|or|not|if|else)\s)/; // They may also be ordinary names.

// Where the colon stands that opens a block, or -1. Colons in brackets, those of a lambda and := do not count.
export function colonAt(bare) {
  let depth = 0;
  let lambdas = 0;
  for (let i = 0; i < bare.length; i++) {
    const c = bare[i];
    if (c === '(' || c === '[' || c === '{') depth++;
    else if (c === ')' || c === ']' || c === '}') depth--;
    else if (depth > 0) continue;
    else if (c === 'l' && !/[\w.]/.test(bare[i - 1] ?? ' ') && /^lambda\b/.test(bare.slice(i, i + 7))) lambdas++;
    else if (c === ':' && bare[i + 1] !== '=') {
      if (!lambdas) return i;
      lambdas--;
    }
  }
  return -1;
}

export const wordOf = (text) => BLOCK.exec(text)?.[1] ?? SOFT.exec(text)?.[1] ?? null;

/**
 * The statements of one depth: { line, at, word, text, code, head, asks, body }.
 * text: without what stands in quotes. head: "if a ==    " of a block, without the colon, and asks: the same with its texts. at: the place in the list of lines.
 */
export function statements(lines, from = 0, to = lines.length) {
  const out = [];
  for (let i = from; i < to;) {
    const l = lines[i];
    let end = i + 1;
    while (end < to && lines[end].indent > l.indent) end++;
    const lead = l.bare.length - l.bare.trimStart().length;
    const text = l.bare.trim();
    const code = l.code.slice(lead).trimEnd();
    const word = wordOf(text);
    const colon = word ? colonAt(text) : -1;
    const rest = colon < 0 ? '' : text.slice(colon + 1).trim();
    const own = { line: l.line, at: i, word: colon < 0 ? null : word, text, code, head: colon < 0 ? text : text.slice(0, colon), asks: colon < 0 ? code : code.slice(0, colon), body: end > i + 1 ? statements(lines, i + 1, end) : [] };
    // if a: return b
    if (rest) own.body = [{ line: l.line, at: i, word: null, text: rest, code: code.slice(colon + 1).trim(), head: rest, asks: code.slice(colon + 1).trim(), body: [] }];
    out.push(own);
    i = end;
  }
  return out;
}

// All statements, also those inside of others. Functions and classes inside of a function stay closed.
export function* inside(list) {
  for (const s of list) {
    yield s;
    if (s.word !== 'def' && s.word !== 'class') yield* inside(s.body);
  }
}

// Whether the line stands in a try that catches errors. lines: those of one function.
export function isTried(lines, index) {
  let { indent } = lines[index];
  for (let k = index - 1; k >= 0 && indent > 0; k--) {
    if (lines[k].indent >= indent) continue;
    indent = lines[k].indent;
    if (/^\s*try\s*:/.test(lines[k].bare)) return true;
  }
  return false;
}
