// The function around a place in the code, in any language: { name, body, start }. Works with text only, so it is quick and never quite exact.
const HEADS = /(?:\bfunction\s*\*?\s*|\bdef\s+(?:self\.)?|\bfunc\s+(?:\([^()]*\)\s*)?|\bfun\s+)([\w$]+)|\b(?:const|let|var)\s+([\w$]+)\s*(?::[^=\n]{1,80})?=\s*(?:async\s*)?(?:function\b|\([^()\n]*\)\s*(?::[^=\n]{1,60})?=>|[\w$]+\s*=>)|(?:^|[\n;{])[ \t]*(?:(?:public|private|protected|internal|static|async|final|override|virtual)\s+)*(?:[\w<>[\],.?]+\s+)?([\w$]+)\s*\([^()\n]*\)\s*(?:throws\s+[\w, ]+)?\{|\b([\w$]+)\s*[:=]\s*(?:async\s*)?function\b/g;

export function functionAround(code, index) {
  const from = Math.max(0, index - 3000);
  const area = code.slice(from, index + 1500);
  let name = '';
  let start = Math.max(0, index - from - 800);
  let end = area.length;
  for (const m of area.matchAll(HEADS)) {
    const own = m[1] ?? m[2] ?? m[3] ?? m[4];
    if (/^(?:if|for|while|switch|catch|return|function|foreach|using|lock|do|else)$/.test(own ?? '')) continue;
    if (from + m.index <= index) {
      name = own ?? '';
      start = m.index;
    } else {
      end = m.index;
      break;
    }
  }
  return { name, body: area.slice(start, end), start: from + start };
}
