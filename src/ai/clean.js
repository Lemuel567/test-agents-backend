// Prepares files for an AI model: hides passwords, keys and data about people, and leaves out what only takes up room, such as styling.
// Every row keeps the number of its line, so that an answer about it can be found again in the real file.
import { maskFor } from '../engine/mask.js';

const EMAIL = /(?<![\w.+-])[\w.+-]{1,64}@((?:[a-z\d-]{1,63}\.){1,4}[a-z]{2,12})\b/gi;
const MADE_UP = /^(?:example\.(?:com|org|net)|test\.com|email\.com|domain\.com)$/i;
const PHONE = /(?<![\w.+])\+\d{1,3}[ ().-]{0,2}(?:\d[ ().-]{0,2}){7,11}\d(?!\w)|(?<=["'`>])0\d{9,10}(?=["'`<])/g;
const LONGEST_ROW = 700;
const ONLY_A_LINE = /^[\s/*#|=_~-]+$/;

// Colours, distances and drawings. They fill up to half of a page and say nothing about how the app works.
const STYLING = [
  [/\s(?:className|class)="[^"{}<>]{24,}"/g, ''], [/\sclassName=\{(?:"[^"]*"|'[^']*'|`[^`$]*`)\}/g, ''], [/(\sclassName=\{`)[^`]{60,}?(\$\{)/g, '$1… $2'],
  [/\sstyle="[^"{}<>]{30,}"/g, ''], [/\sstyle=\{\{[^{}]{30,}\}\}/g, ''],
  [/(\s(?:d|points|transform|viewBox)=")[^"]{40,}"/g, '$1…"'],
  [/\bdata:[\w/+.-]+;base64,[\w+/=]{40,}/g, 'data:…'],
];

// The rows of a table that somebody saved: names, addresses, marks. Only the first one stays, without its values.
function withoutTableRows(rows) {
  const out = [];
  let isInside = false;
  let isFirst = true;
  for (const row of rows) {
    const starts = /\bVALUES\b/i.exec(row.text);
    if (!isInside && !starts) {
      out.push(row);
      continue;
    }
    const [head, tail] = starts && !isInside ? [row.text.slice(0, starts.index + 6), row.text.slice(starts.index + 6)] : ['', row.text];
    isFirst ||= !isInside;
    const values = tail.replace(/'(?:[^'\\]|\\.|'')*'/g, "'…'").replace(/\b\d+(?:\.\d+)?\b/g, '0');
    if (head || isFirst) out.push({ ...row, text: `${head}${values.length > 200 ? `${values.slice(0, 200)}…` : values}` });
    if (values.trim()) isFirst = false;
    isInside = !/;\s*$/.test(tail);
  }
  return out;
}

// A long list of questions, countries or colours says enough with its first entries.
const STRINGS = /(["'`])(?:(?!\1)[^\\]|\\.)*\1/g;
const DOES_SOMETHING = /\b(?:def|function|class|if|for|foreach|while|return|import|require|const|let|var|public|private|func|fn|end)\b|=>|\w\(/;
const LONG_LIST = 40;
const KEPT_ENTRIES = 12;
function withoutLongLists(rows) {
  const isEntry = ({ text }) => {
    const rest = text.replace(STRINGS, '').replace(/(?:^|\s)(?:#|\/\/).*$/, '');
    return /^[\s\w.,:;{}[\]()+-]*$/.test(rest) && !DOES_SOMETHING.test(rest);
  };
  const out = [];
  for (let i = 0; i < rows.length;) {
    let end = i;
    while (end < rows.length && isEntry(rows[end])) end++;
    if (end - i > LONG_LIST) out.push(...rows.slice(i, i + KEPT_ENTRIES), { line: rows[i + KEPT_ENTRIES].line, text: `… (${end - i - KEPT_ENTRIES} more lines like these)` });
    else out.push(...rows.slice(i, Math.max(end, i + 1)));
    i = Math.max(end, i + 1);
  }
  return out;
}

// What stands between <style> and </style>
function withoutStyles(rows) {
  let isInside = false;
  return rows.filter(({ text }) => {
    const was = isInside;
    const [opens, closes] = [text.lastIndexOf('<style'), text.lastIndexOf('</style')];
    if (opens > closes) isInside = true;
    else if (closes >= 0) isInside = false;
    return !was || (closes >= 0 && /[^\s>]/.test(text.slice(closes + 7)));
  });
}

// people: email address → the made-up one that stands for it everywhere in this app
export function clean(file, { secrets = [], people = new Map() } = {}) {
  const standIn = (address, domain) => {
    if (MADE_UP.test(domain)) return address;
    const key = address.toLowerCase();
    return people.get(key) ?? people.set(key, `person${people.size + 1}@example.com`).get(key);
  };
  const text = maskFor(file.lang)(file.text, secrets).replace(EMAIL, standIn).replace(PHONE, '+000000000');
  const lines = text.split('\n');
  // Lines that are empty or only draw a line, such as //======, are left out.
  let rows = lines.map((line, i) => ({ line: i + 1, text: line.trimEnd() })).filter((row) => row.text && !(ONLY_A_LINE.test(row.text) && /[=*_~#-]{5}/.test(row.text)));
  if (file.lang === 'sql') rows = withoutTableRows(rows);
  if (/^(html|template|php|vue|svelte|astro)$/.test(file.lang)) rows = withoutStyles(rows);
  if (file.isCode) rows = withoutLongLists(rows);
  // PHP sends such a line to the visitor. Without this note, nothing would show that it is there.
  if (/^(?:[ \t]*\r?\n)+[ \t]*<\?php/.test(file.text)) rows.unshift({ line: 1, text: '(This file begins with an empty line, before <?php)' });
  for (const row of rows) {
    if (row.text.length > 40) for (const [find, put] of STYLING) row.text = row.text.replace(find, put);
    if (row.text.length > LONGEST_ROW) row.text = `${row.text.slice(0, LONGEST_ROW)}…`;
  }
  return rows;
}
