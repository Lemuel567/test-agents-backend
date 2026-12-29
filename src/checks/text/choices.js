// answer in "ABCD" also lets "AB" through, and an answer with nothing in it: every piece of a text is "in" that text. A list was meant.

/** Whether a text stands for a list of single letters: "ABCD", "abcde", "12345", "YN" */
export const isListOfLetters = (text) => /^(?:[A-Z]{2,10}|[a-z]{2,10}|\d{2,10})$/.test(text) && new Set(text).size === text.length;
export const choiceNote = (text, how) => `"${text.slice(0, 2)}" and an empty answer pass as well. Compare with a list: ${how([...text].slice(0, 6).map((c) => `"${c}"`).join(', '))}`;

const ONE_LETTER = /\[\s*(?:0|-1|:\s*1|0\s*:\s*1)\s*\]\s*$/;
const PYTHON = /^([^]*?)\s(?:not\s+)?in\s+[rub]?(["'])(\w{2,10})\2(?!\s*[.[%+])/;

/** code: one line of Python. around: the function it stands in. Gives a note, or null. */
export function choiceInPython(code, around) {
  const m = PYTHON.exec(code);
  if (!m || !isListOfLetters(m[3]) || /\bfor\s+\w+\s*$/.test(m[1])) return null;
  const left = m[1].split(/\b(?:if|elif|while|and|or|not|return|assert)\s+/).at(-1).trim().replace(/^\((?![^()]*\))/, '');
  const name = /^[A-Za-z_]\w*/.exec(left)?.[0];
  if (!name || ONE_LETTER.test(left) || /^(?:len|ord|chr|str\.|type)\b/.test(left)) return null;
  const made = name === 'request' ? left : new RegExp(`(?:^|\\n)[ \\t]*${name}[ \\t]*(?::[^=\\n]+)?=(?!=)[ \\t]*([^\\n]*(?:\\n[ \\t]+[^\\n=]*[\\])}][^\\n]*)?)`).exec(around)?.[1] ?? '';
  if (!/\brequest\b|\bself\.(?:request|data)\b|\bcleaned_data\b/.test(made) || ONE_LETTER.test(made.trim())) return null;
  if (new RegExp(`\\bfor\\s+(?:\\w+\\s*,\\s*)?${name}\\s+in\\b|\\blen\\(\\s*${left.replace(/[$.*+?^{}()|[\]\\]/g, '\\$&')}\\s*\\)`).test(around)) return null;
  return choiceNote(m[3], (list) => `(${list})`);
}

const PHP = /\b(?:stri?pos|str_contains|stri?str)\s*\(\s*(["'])(\w{2,10})\1\s*,\s*(\$(\w+)(?:\[[^\]]*\]|->\w+)*)\s*\)/;

/** code: one statement of PHP. whole: the file it stands in. */
export function choiceInPhp(code, whole) {
  const m = PHP.exec(code);
  if (!m || !isListOfLetters(m[2]) || ONE_LETTER.test(m[3])) return null;
  const name = m[4];
  const made = /^_(?:POST|GET|REQUEST)$/.test(name) ? m[3] : new RegExp(`\\$${name}\\s*=(?!=)\\s*([^;]*)`).exec(whole)?.[1] ?? '';
  if (!/\$_(?:POST|GET|REQUEST)\b|\$request\b/.test(made) || /\bsubstr\s*\(/.test(made) || ONE_LETTER.test(made.trim())) return null;
  if (new RegExp(`\\b(?:mb_)?strlen\\(\\s*\\$${name}\\b|\\bas\\s+(?:\\$\\w+\\s*=>\\s*)?\\$${name}\\b`).test(whole)) return null;
  return choiceNote(m[2], (list) => `in_array($answer, [${list}], true)`);
}
