// Mistakes with which Python refuses a whole file: a missing colon, lines that are not indented, = instead of ==, and texts that never end.
import { colonAt, wordOf } from './python-tree.js';
import { brief } from './reading.js';

const NEEDS_COLON = /^(?:(?:async\s+)?(?:def|for|with|if|elif|while|try|except|finally|else)|class)\b/;
const KEYWORD = /^(?:if|elif|else|for|while|with|try|except|finally|def|class|return|raise|import|from|global|nonlocal|del|assert|pass|break|continue|yield|await|async|not|lambda|match|case|type|print|exec)$/;
const JOINS = /^(?:and|or|not|in|is|if|else|for|async|as|from|import)$/;
const PAIR = { ')': '(', ']': '[', '}': '{' };

/**
 * Gives [{ line, note }]. Only what is certain counts: after the first mistake, the rest of a file is hard to read.
 * isNew: the app needs Python 3, where print is a function.
 */
export function mistakesIn({ file, lines, unclosed, openText }, { isNew }) {
  if (/^[ \t]*\{[%{#]/m.test(file.text)) return []; // A template that turns into Python later
  if (openText && !(unclosed < openText)) return [{ line: openText, note: 'The text that begins here has no closing quote' }];
  if (unclosed) return [{ line: unclosed, note: 'A bracket that opens here is never closed' }];
  const out = [];
  const usesTabs = lines.some((l) => /^ *\t/.test(l.code)); // How deep a tab goes is hard to say.
  const depths = [0];
  for (let i = 0; i < lines.length && out.length < 3; i++) {
    const l = lines[i];
    const text = l.bare.trim();
    const tell = (note, line = l.line) => out.push({ line, note });
    const wrong = strayBracket(text);
    if (wrong) {
      tell(wrong);
      break;
    }
    // --- How deep the lines stand
    const before = lines[i - 1];
    const opened = before && opensBlock(before.bare.trim());
    if (!usesTabs) {
      if (l.indent > depths.at(-1)) {
        if (!opened) {
          tell(before ? 'This line stands too far to the right. Nothing above it opens a block' : 'The first line must not be indented');
          break;
        }
        depths.push(l.indent);
      } else {
        while (l.indent < depths.at(-1)) depths.pop();
        if (l.indent !== depths.at(-1)) {
          tell('The spaces in front of this line fit no line above it');
          break;
        }
      }
    }
    if (opened && l.indent <= before.indent) {
      tell(`Nothing stands inside of "${brief(before.code, 50)}". The lines that belong to it have to be indented`, before.line);
      break;
    }
    if (i === lines.length - 1 && opensBlock(text)) tell(`Nothing stands inside of "${brief(l.code, 50)}"`);

    // --- The statement itself
    if (/^else\s+if\b/.test(text)) {
      tell('Python writes "elif" instead of "else if"');
      continue;
    }
    const word = NEEDS_COLON.exec(text)?.[0].replace(/^async\s+/, '');
    if (word) {
      const colon = colonAt(text);
      if (colon < 0) {
        tell(`The colon at the end of "${brief(l.code, 50)}" is missing`);
        continue;
      }
      if (/^(?:if|elif|while)$/.test(word) && hasLoneEqual(text.slice(0, colon))) tell('One = stores a value. To compare, write ==');
      if (/^(?:else|elif|except|finally)$/.test(word) && !belongs(lines, i, word)) tell(`This "${word}" belongs to nothing above it`);
      continue;
    }
    const [, first, second] = /^([A-Za-z_]\w*)[ \t]+([A-Za-z_]\w*|["'\d])/.exec(text) ?? [];
    if (!first || JOINS.test(second) || (l.strings?.length && /["']/.test(second) && /^[rbuft]{1,2}$/i.test(first))) continue;
    if (/^(?:print|exec)$/.test(first)) {
      if (isNew) tell(`Python 3 needs brackets: ${first}(…)`);
    } else if (!KEYWORD.test(first)) tell(`Python does not know "${brief(first, 30)}" as a word that begins a line. Is it misspelled?`);
  }
  return out;
}

function opensBlock(text) {
  if (!wordOf(text)) return false;
  const colon = colonAt(text);
  return colon >= 0 && !text.slice(colon + 1).trim();
}

function hasLoneEqual(head) {
  let depth = 0;
  for (let i = 0; i < head.length; i++) {
    if ('([{'.includes(head[i])) depth++;
    else if (')]}'.includes(head[i])) depth--;
    else if (head[i] === '=' && depth === 0 && head[i + 1] !== '=' && !/[=!<>:]/.test(head[i - 1])) return true;
  }
  return false;
}

// A closing bracket without its opening one
function strayBracket(text) {
  const open = [];
  for (const c of text) {
    if ('([{'.includes(c)) open.push(c);
    else if (PAIR[c]) {
      if (!open.length) return `This ${c} closes a bracket that was never opened`;
      if (open.pop() !== PAIR[c]) return `This ${c} does not fit the bracket that was opened before it`;
    }
  }
  return null;
}

const BEFORE = { else: /^(?:if|elif|for|while|try|except)$/, elif: /^(?:if|elif)$/, except: /^(?:try|except)$/, finally: /^(?:try|except|else)$/ };
function belongs(lines, i, word) {
  const { indent } = lines[i];
  for (let k = i - 1; k >= 0; k--) {
    if (lines[k].indent > indent) continue;
    return lines[k].indent === indent && BEFORE[word].test(wordOf(lines[k].bare.trim()) ?? '');
  }
  return false;
}
