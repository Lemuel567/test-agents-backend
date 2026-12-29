// Where the PHP code of a file begins and ends. A text such as '<?xml version="1.0"?>' does not end it.

// The place behind the ?> that ends the code, or the end of the file.
function endOf(text, from) {
  const step = /['"`]|\/\*|\/\/|#(?!\[)|<<<|\?>/g;
  step.lastIndex = from;
  for (let m = step.exec(text); m; m = step.exec(text)) {
    const at = m.index;
    let next = text.length;
    if (m[0] === '?>') return at + 2;
    if (m[0].length === 1 && m[0] !== '#') next = behindText(text, at, m[0]);
    else if (m[0] === '/*') {
      const end = text.indexOf('*/', at + 2);
      if (end >= 0) next = end + 2;
    } else if (m[0] === '<<<') {
      const name = /^<<<[ \t]*(['"]?)([A-Za-z_]\w*)\1[ \t]*\r?\n/.exec(text.slice(at, at + 200));
      if (!name) next = at + 3;
      else {
        const last = new RegExp(`\\n[ \\t]*${name[2]}\\b`, 'g');
        last.lastIndex = at + name[0].length - 1;
        const end = last.exec(text);
        if (end) next = end.index + end[0].length;
      }
    } else {
      // A comment ends with its line, or with the code.
      const line = text.indexOf('\n', at);
      const end = text.indexOf('?>', at);
      if (end >= 0 && (line < 0 || end < line)) return end + 2;
      if (line >= 0) next = line;
    }
    step.lastIndex = next;
  }
  return text.length;
}

function behindText(text, at, quote) {
  for (let end = text.indexOf(quote, at + 1); end >= 0; end = text.indexOf(quote, end + 1)) {
    let slashes = 0;
    while (text[end - 1 - slashes] === '\\') slashes++;
    if (slashes % 2 === 0) return end + 1;
  }
  return text.length;
}

/** All parts of PHP code: { from, inside, to, isEcho, isClosed }. any: also <? without the word php, and <?xml */
export function* phpParts(text, { any = false } = {}) {
  const opens = any ? /<\?(?:php\b|=)?/gi : /<\?(?:php\b|=)/gi;
  for (let m = opens.exec(text); m; m = opens.exec(text)) {
    const inside = m.index + m[0].length;
    const to = endOf(text, inside);
    yield { from: m.index, inside, to, isEcho: m[0] === '<?=', isClosed: to - 2 >= inside && text.startsWith('?>', to - 2) };
    opens.lastIndex = to;
  }
}
