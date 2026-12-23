// Things that make code harder to look after: copies, leftovers, huge files and unfinished merges.
import { textsIn, withoutComments } from '../text/reading.js';

const MANY = new Intl.NumberFormat('en-US');
const WINDOW = 12; // Lines that must match before a copy counts.
const HASH_COMMENT = /^(python|ruby|shell|yaml|config|docker|env|terraform)$/;

export default {
  id: 'upkeep',
  surface: 'How tidy the code is',
  fields: ['quality', 'reliability'],
  notApplicable: 'No program code was found.',
  applies: (project) => project.files.some((f) => f.isCode || f.lang === 'css' || f.lang === 'html'),

  async run({ project, report }) {
    for (const file of project.files) {
      if (file.lang === 'docs' || file.lang === 'lock') continue;
      const conflict = /^<{7} [^\n]*\n[\s\S]*?^={7}\r?\n[\s\S]*?^>{7} /m.exec(file.text);
      if (conflict) report({ rule: 'merge-conflict', file: file.path, line: file.lineAt(conflict.index), certainty: 'confirmed' });
      if (!file.isCode && file.lang !== 'css') continue;
      const code = file.lines.filter((l) => l.trim()).length;
      if (code > 1000 && !file.isTest && !isData(file)) report({ rule: 'huge-file', file: file.path, line: 1, certainty: 'confirmed', note: `${MANY.format(code)} lines` });
      if (file.isCode) readComments(file, report);
    }
    readTypeSettings(project, report);
    findCopies(project, report);
  },
};

// Long lists of values, such as translations or sample products.
function isData(file) {
  const lines = file.lines.filter((l) => l.trim());
  const plain = lines.filter((l) => /^\s*(["'\w$-]+\s*:\s*)?(["'`\d{[\]}(),-]|true|false|null)/.test(l)).length;
  return plain > lines.length * 0.85;
}

function readComments(file, report) {
  const mark = HASH_COMMENT.test(file.lang) ? /^\s*#(?!!)\s?(.*)$/ : /^\s*\/\/(?!\/)\s?(.*)$/;
  let run = [];
  const flush = (end) => {
    if (run.length >= 3) {
      const looksLikeCode = run.filter((l) => /[;{}]\s*$|^\s*(const|let|var|return|if|for|while|import|from|def|class|function|public|private|print|await|self\.)\b.*[=({:;]|^\s*[\w.]+\([^)]*\)\s*;?\s*$|^\s*<\/?[A-Za-z][^>]*>|=>|^\s*[\w.$[\]]+\s*=\s*[^=\s]/.test(l)).length;
      const isHeader = end - run.length < 3 || /eslint|prettier|copyright|licen[cs]e|@param|example|usage|e\.g\./i.test(run.join(' '));
      if (looksLikeCode >= Math.max(3, run.length * 0.6) && !isHeader) report({ rule: 'commented-out-code', file: file.path, line: end - run.length + 1, certainty: 'likely', note: `${run.length} lines` });
    }
    run = [];
  };
  file.lines.forEach((text, i) => {
    const m = mark.exec(text);
    if (m) run.push(m[1]);
    else flush(i);
    const todo = /(?:\/\/|#|\/\*|\*|<!--)\s*(?:@?)(TODO|FIXME|HACK|XXX)\b[:\s-]*(.{0,80})/.exec(text);
    if (todo && !file.isTest) report({ rule: 'todo-notes', file: file.path, line: i + 1, certainty: 'confirmed', note: `${todo[1]}: ${todo[2].replace(/\*\/|-->/g, '').trim()}`.replace(/: $/, '') });
    if (/(?:\/\/|\/\*)\s*@ts-(ignore|nocheck)/.test(text) && !file.isTest) report({ rule: 'type-checks-skipped', file: file.path, line: i + 1, certainty: 'confirmed', note: /nocheck/.test(text) ? 'The whole file is skipped' : '@ts-ignore' });
  });
  flush(file.lines.length);
  if (file.lang !== 'typescript' || file.isTest || /\.d\.ts$/.test(file.path)) return;
  let code = withoutComments(file.text, file.lang);
  const blanks = [];
  let from = 0;
  for (const { index, end } of textsIn(code, ['"', "'", '`'], { oneLine: true })) {
    blanks.push(code.slice(from, index), code.slice(index, end).replace(/[^\n]/g, ' '));
    from = end;
  }
  code = blanks.join('') + code.slice(from);
  const anys = [...code.matchAll(/(?::\s*|\bas\s+|<|,\s*|\|\s*)any\b(?=\s*(?:[\])},;=>|{\n]|$))/gm)];
  if (anys.length < 3) return; // One or two are often fair.
  for (const m of anys) report({ rule: 'type-checks-skipped', file: file.path, line: file.lineAt(m.index + m[0].length - 1), certainty: 'confirmed', note: '"any" is used as a type' });
}

function readTypeSettings(project, report) {
  for (const file of project.files) {
    if (!/^tsconfig(\.\w+)?\.json$/.test(file.name)) continue;
    const m = /"(strict|noImplicitAny|strictNullChecks)"\s*:\s*false/.exec(file.text);
    if (m) report({ rule: 'type-checks-skipped', file: file.path, line: file.lineAt(m.index), certainty: 'confirmed', note: `"${m[1]}" is switched off for the whole project` });
  }
}

// Lines that say something, without spacing. Imports, brackets and comments never count as a copy.
function meaningfulLines(file) {
  const out = [];
  let inBlock = false;
  file.lines.forEach((text, i) => {
    let l = text.trim();
    if (inBlock) {
      if (l.includes('*/')) inBlock = false;
      return;
    }
    if (/^(\/\*|<!--)/.test(l) && !/\*\/|-->/.test(l)) {
      inBlock = l.startsWith('/*');
      return;
    }
    l = l.replace(/\s+/g, ' ');
    if (l.length < 3 || /^(\/\/|#|\*|\/\*|<!--|import\b|from\b|export \{|export \*|use\b|using\b|package\b|require\b|const .*= require\(|@)/.test(l) || /^[\s{}()[\];,<>/]+$/.test(l) || /^(else|try|finally|end|break;?|return;?|default:|\} else \{|\} catch \(\w+\) \{|<\/\w+>)$/.test(l)) return;
    out.push({ line: i + 1, text: l });
  });
  return out;
}

function findCopies(project, report) {
  const files = project.files
    .filter((f) => (f.isCode || /^(css|html|template)$/.test(f.lang)) && !f.isTest && !f.isExample && !isData(f) && f.text.length < 400_000 && !/(^|\/)(migrations?|locales?|i18n|data|seeds?|components\/ui|generated|protos?)\//i.test(f.path))
    .map((file) => ({ file, lines: meaningfulLines(file) }));
  const seen = new Map(); // text of a window → first place
  let found = 0;
  for (const { file, lines } of files) {
    let skipTo = 0;
    for (let i = 0; i + WINDOW <= lines.length; i++) {
      const key = lines.slice(i, i + WINDOW).map((l) => l.text).join('\n');
      const first = seen.get(key);
      if (!first) {
        seen.set(key, { lines, file, at: i });
        continue;
      }
      if (i < skipTo || (first.file === file && i < first.at + WINDOW)) continue;
      // See how far both copies go on.
      let length = WINDOW;
      while (lines[i + length] && first.lines[first.at + length]?.text === lines[i + length].text && !(first.file === file && first.at + length >= i)) length++;
      skipTo = i + length;
      const varied = new Set(lines.slice(i, i + length).map((l) => l.text)).size;
      if (varied < WINDOW * 0.7) continue; // The same few lines over and over, such as table rows.
      const from = first.lines[first.at].line;
      report({
        rule: 'duplicate-code', file: file.path, line: lines[i].line, certainty: 'confirmed',
        note: `${length} lines are the same as in ${first.file === file ? 'this file' : first.file.path}, from line ${from}`,
      });
      if (++found >= 200) return;
    }
  }
}
