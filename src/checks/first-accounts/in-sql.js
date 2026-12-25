// Accounts that SQL puts into a table: INSERT INTO users (username, password) VALUES ('admin', 'admin')
import { closing, LONGEST, splitArguments } from '../text/reading.js';
import { isPlain, passwordOf, POWER, rankOf, textOf } from './easy.js';

const ROWS = 5000; // of one statement that are read
const PASSWORD = /^(?:(?:user|admin|login|account|acc|member|staff|emp|employee|student|std|teacher|cust|customer|client|plain|encrypted|hashed)_?|\w{1,3}_)?(?:pass(?:word|wd|w|code)?|pwd|kata_?sandi|senha|clave|contrasen[ai]\w?|mot_?de_?passe)(?:_?(?:hash|digest|md5))?\d?$/i;
const FOR_OTHERS = /^(?:db|ftp|api|smtp|mail|ssl)_/i;
const NAME = /^(?:\w+_)?(?:user_?name|user_?id|uname|login|e_?-?mail(?:_?(?:id|address))?|nick_?name|name|user|admin|account|handle|phone|mobile|matric\w*|index_?n\w*|reg_?no|nim|nip)$/i;
const HOLDER = /^(?:\?|%s|:\w+|\$\d+|@\w+|%\(\w+\)s)$/;
const isPasswordColumn = (column) => PASSWORD.test(column) && !FOR_OTHERS.test(column);
const unquoted = (name) => name.replace(/[`"'[\]\s\\]/g, '');
const tableName = (name) => unquoted(name).split('.').pop().toLowerCase();

/** The columns of every table, for INSERT INTO users VALUES (1, 'admin', 'admin'). */
export function tablesIn(texts) {
  const tables = new Map();
  for (const text of texts) {
    for (const m of text.matchAll(/\bcreate\s+table\s+(?:if\s+not\s+exists\s+)?([\w.`"[\]-]{1,120})\s*\(/gi)) {
      const open = m.index + m[0].length - 1;
      const end = closing(text.slice(open, open + LONGEST), 0);
      const columns = end < 0 ? [] : splitArguments(text.slice(open + 1, open + end)).map((c) => /^[`"[]?(\w+)/.exec(c)?.[1]);
      if (!tables.has(tableName(m[1]))) tables.set(tableName(m[1]), columns.filter((c) => c && !/^(?:primary|unique|key|index|constraint|foreign|check|fulltext)$/i.test(c)));
    }
  }
  return tables;
}

// Every row that goes into a table with passwords: { at, columns, values }
function* rowsOf(text, columnsOf) {
  for (const m of text.matchAll(/\binsert\s+(?:(?:or\s+)?ignore\s+)?into\s+([\w.`"[\]{}\\-]{1,120})\s*(?:\(([^()]{1,1500})\)\s*)?(?:values?\s*(?=\()|set\s)/gi)) {
    const start = m.index + m[0].length;
    if (/set\s$/i.test(m[0])) {
      const pairs = splitArguments(text.slice(start, start + 3000).split(/;|\n\s*\n/)[0]).map((p) => /^[`"[]?(\w+)[`"\]]?\s*=\s*([\s\S]+)$/.exec(p)).filter(Boolean);
      yield { at: m.index, columns: pairs.map((p) => p[1]), values: pairs.map((p) => p[2]) };
      continue;
    }
    const columns = m[2]?.split(',').map(unquoted) ?? columnsOf(tableName(m[1])) ?? [];
    if (!columns.some(isPasswordColumn)) continue;
    for (let n = 0, at = start; n < ROWS; n++) {
      const end = closing(text.slice(at, at + LONGEST), 0);
      if (end < 0) break;
      const values = splitArguments(text.slice(at + 1, at + end));
      yield { at, columns, values };
      if (values.some((v) => HOLDER.test(v))) yield* filledIn(text, at + end, columns, values);
      const next = /^\s*,\s*(?=\()/.exec(text.slice(at + end + 1, at + end + 200));
      if (!next) break;
      at += end + 1 + next[0].length;
    }
  }
}

// INSERT INTO users (name, password) VALUES (?, ?)  with ['admin', 'admin'] or setString(1, "admin") behind it
function* filledIn(text, from, columns, values) {
  const spots = values.flatMap((v, i) => (HOLDER.test(v) ? [i] : []));
  const near = text.slice(from, from + 1500);
  const fill = (given) => values.map((v, i) => (spots.includes(i) ? given[spots.indexOf(i)] ?? '' : v));
  for (const m of near.matchAll(/[([]/g)) {
    const end = closing(near, m.index);
    const given = end < 0 ? [] : splitArguments(near.slice(m.index + 1, end));
    if (given.length === spots.length && given.length > 1) yield { at: from + m.index, columns, values: fill(given) };
  }
  const set = [...near.matchAll(/\.set(?:String|Object)\(\s*(\d{1,2})\s*,\s*([^;\n]{1,160})\)\s*;/g)];
  if (set.length) {
    const last = set.find((m) => isPasswordColumn(columns[spots[m[1] - 1]] ?? '')) ?? set[0];
    yield { at: from + last.index, columns, values: fill(spots.map((_, i) => set.find((m) => Number(m[1]) === i + 1)?.[2])) };
  }
}

/** add(at, names, password, hasPower) for every account. onPlain(at): its password can be read by everybody. */
export function accountsInSql(text, columnsOf, add, onPlain = () => {}) {
  // In a program, quotes can be escaped, and a long statement is put together from several texts.
  const whole = text.replace(/(["'])[ \t]{0,80}[+.]?[ \t]{0,80}\r?\n[ \t]{0,200}[+.]?[ \t]{0,80}\1/g, (m) => m.replace(/[^\n]/g, ' ')).replace(/\\(["'])/g, ' $1');
  for (const { at, columns, values } of rowsOf(whole, columnsOf)) {
    const index = columns.findIndex(isPasswordColumn);
    if (index < 0 || values[index] === undefined) continue;
    const texts = values.map((v, i) => (i === index ? null : textOf(v ?? ''))).map((t) => (/[{}<>%]/.test(t ?? '') ? null : t));
    const named = columns.flatMap((c, i) => (texts[i] && NAME.test(c) ? [{ name: texts[i], rank: rankOf(c) + (/^\d+$/.test(texts[i]) ? 5 : 0) }] : []));
    if (!named.length) continue;
    if (isPlain(textOf(values[index]) ?? '')) onPlain(at);
    add(at, named.sort((a, b) => a.rank - b.rank).map((n) => n.name), passwordOf(values[index]), texts.some((t) => t && POWER.test(t)) || /admin/i.test(columns[index]));
  }
}
