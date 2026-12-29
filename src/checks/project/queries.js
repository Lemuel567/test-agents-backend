// Compares the names in SQL queries with the tables that the app itself makes. In all languages: a query is a text that begins with SELECT, INSERT, UPDATE or DELETE.
import { closing, SQL, withoutComments } from '../text/reading.js';
import { closest } from '../text/python-lookups.js';
import { readQuery } from './sql-reading.js';
import { tablesIn } from './tables.js';

const LANGS = /^(?:php|javascript|typescript|vue|svelte|python|java|kotlin|csharp|go|ruby)$/;
const LONGEST = 6000;
// Tables that come from somewhere else than a CREATE TABLE. Then the SQL files do not tell everything.
const OTHER_MAKERS = /\bcreateTable\s*\(|\bcreate_table\b|\badd_column\b|\baddColumn\s*\(|\bSchema::(?:create|table)\b|\bdb\.create_all\(|\bcreate_all\(|\bAutoMigrate\(|\.sync\(\s*[{)]|\bCreateTable\s*[(<]|ddl-auto\s*[=:]\s*(?:update|create)|\bcreate\s+table\s+(?:if\s+not\s+exists\s+)?["'`]?\s*(?:["'`]\s*[.+]|\$|\{|%s)|\balter\s+table\s+["'`]?\s*(?:["'`]\s*[.+]|\$|\{|%s)/i;

// "Select a colour from the list" is a sentence for people, unless there really is such a table.
const isSentence = (text) => !/[*=?]|\b(?:SELECT|INSERT|UPDATE|DELETE|FROM|INTO|SET|WHERE|VALUES)\b/.test(text);

const COUNT = {
  title: 'A query saves another number of values than it has columns',
  why: 'Each column needs exactly one value. The database refuses the query, so nothing is ever saved.',
  fix: 'Write down the columns, and give one value for each of them.',
  example: "INSERT INTO notes (title, user_id) VALUES (?, ?)",
};
const CAPITALS = {
  title: 'The name of a table has other capital letters than in the database',
  why: 'On Windows, and so with XAMPP, MySQL does not care about capital letters in the names of tables. On the Linux servers of most hosting companies it does: there, the query finds no table, and the page fails as soon as the app is online.',
  fix: 'Write the name exactly as it stands in the database. The easiest way is to use small letters everywhere.',
  example: 'SELECT id, name FROM users',
};
const NO_TABLE = {
  title: 'A query uses a short name that stands for no table',
  why: 'The part in front of the dot has to be one of the tables of the same query, or the short name that it gets there. The database refuses the query.',
  fix: 'Give the table this short name behind FROM or JOIN, or use the name that it has there.',
  example: 'SELECT o.id, u.name FROM orders o JOIN users u ON u.id = o.user_id',
};

export default {
  id: 'queries',
  surface: 'Names of tables and columns in database queries',
  fields: ['reliability'],
  notApplicable: 'The app has no SQL queries, or no SQL file that makes its tables.',
  applies: (project) => schemaOf(project) !== null,

  async run({ project, report }) {
    const schema = schemaOf(project);
    const queries = [];
    for (const file of project.files) {
      if (!LANGS.test(file.lang) || file.isTest || file.isExample || !/\b(?:select|insert|update|delete)\b/i.test(file.text)) continue;
      for (const q of queriesIn(file)) {
        const query = readQuery(q.text);
        if (query && !(isSentence(q.text) && query.tables.some((t) => !schema.tables.has(t.name.toLowerCase())))) queries.push({ ...query, file, line: q.line });
      }
    }
    const used = new Set(queries.flatMap((q) => q.tables.map((t) => t.name.toLowerCase())));
    const unknown = [...used].filter((name) => !schema.tables.has(name));
    // When many tables are missing, the SQL files only show a part of the database.
    const knowsAll = unknown.length <= Math.max(1, used.size / 4);
    const told = new Set();
    const hit = (rule, q, line, certainty, note, key, more = {}) => {
      if (told.has(key)) return;
      told.add(key);
      report({ rule, file: q.file.path, line: q.line + line, certainty, note, ...more });
    };
    const makers = (table) => [...table.files].map((f) => f.split('/').at(-1));
    const asked = project.ask('tables and columns that the app looks for first', looksFirst);

    for (const q of queries) {
      const known = new Map(); // Short name → table
      let isSure = !q.isOpen && !q.hasInner;
      for (const t of q.tables) {
        const table = schema.tables.get(t.name.toLowerCase());
        known.set((t.alias ?? t.name).toLowerCase(), table ?? null);
        if (!table) {
          isSure = false;
          if (asked.has(t.name.toLowerCase())) continue;
          const near = closest(t.name, [...schema.tables.values()].map((x) => x.name));
          if (!knowsAll && !near) continue;
          hit('wrong-table-name', q, t.line, near ? 'confirmed' : 'likely', `No SQL file makes a table "${t.name}"${near ? `. There is "${near}"` : ''}`, `t:${t.name.toLowerCase()}`);
        } else {
          if (!table.columns) isSure = false;
          if (schema.isMysql && !table.names.has(t.name) && /[A-Z]/.test(t.name + table.name)) hit('wrong-table-name', q, t.line, 'likely', `"${t.name}" is called "${table.name}" in ${makers(table)[0]}`, `c:${t.name}`, CAPITALS);
        }
      }
      const tables = [...known.values()];
      for (const c of q.columns) {
        const name = c.name.toLowerCase();
        if (c.of) {
          const of = c.of.toLowerCase();
          if (!known.has(of)) {
            if (isSure) hit('wrong-table-name', q, c.line, 'confirmed', `"${c.of}.${c.name}": "${c.of}" is none of the tables of this query`, `a:${q.file.path}:${q.line}:${of}`, NO_TABLE);
            continue;
          }
          const table = known.get(of);
          if (table?.columns && !table.columns.has(name)) tell(q, c, [table]);
        } else if (isSure && tables.every((t) => t?.columns) && !tables.some((t) => t.columns.has(name))) tell(q, c, tables);
      }
      if (q.given?.values && q.tables.length === 1) {
        const [table] = tables;
        const { columns, values, line } = q.given;
        if (columns !== null && columns !== values) hit('will-crash', q, line, 'confirmed', `The query names ${columns} columns, but gives ${values} ${values === 1 ? 'value' : 'values'}`, `n:${q.file.path}:${q.line}`, COUNT);
        else if (columns === null && table?.count && table.count !== values) hit('will-crash', q, line, 'likely', `The query gives ${values} ${values === 1 ? 'value' : 'values'}, but "${table.name}" has ${table.count} columns`, `n:${q.file.path}:${q.line}`, COUNT);
      }
    }

    function tell(q, c, tables) {
      const near = closest(c.name, tables.flatMap((t) => [...t.columns.values()]));
      const [table] = tables;
      // The one that is there was asked for: this query is for a database that has the other name.
      if (tables.some((t) => asked.has(`${t.name}.${c.name}`.toLowerCase()) || (near && asked.has(`${t.name}.${near}`.toLowerCase())))) return;
      hit('wrong-table-name', q, c.line, near ? 'confirmed' : 'likely', `${tables.length === 1 ? `"${table.name}" has` : `${tables.map((t) => `"${t.name}"`).join(' and ')} have`} no column "${c.name}" in ${makers(table)[0]}${near ? `. There is "${near}"` : ''}`, `${tables.map((t) => t.name).join('+')}:${c.name.toLowerCase()}`);
    }
  },
};

// SHOW TABLES LIKE 'tags', SHOW COLUMNS FROM books LIKE 'discount': the code works with and without them. Gives "tags" and "books.discount".
function looksFirst(code) {
  const out = new Set();
  for (const [, name] of code.matchAll(/\bshow\s+(?:full\s+)?tables\s+(?:(?:from|in)\s+[\w`]+\s+)?like\s*\\?['"]([\w%]+)/gi)) out.add(name.toLowerCase());
  for (const [, table, column] of code.matchAll(/\bshow\s+(?:full\s+)?(?:columns|fields)\s+(?:from|in)\s+[`"]?(\w+)[`"]?\s+(?:like|where\s+`?field`?\s*=)\s*\\?['"]([\w%]+)/gi)) out.add(`${table}.${column}`.toLowerCase());
  return out;
}

// --- The tables that SQL in this project makes

const known = new WeakMap();
/** { tables: Map(name in small letters → { name, names, columns: Map(small letters → name) or null, count, files }), isMysql }, or null when nobody can say which tables there are */
export function schemaOf(project) {
  if (!known.has(project)) known.set(project, read(project));
  return known.get(project);
}

function read(project) {
  if (project.incomplete || !project.files.some((f) => LANGS.test(f.lang))) return null;
  const all = tablesIn(project);
  if (!all.length || all.some((t) => !t.isSql)) return null;
  // Copies of the database that are too large, or packed
  if (project.files.some((f) => f.lang === 'sql' && f.text.length > 600_000) || [...project.paths].some((p) => /\.(?:sql\.(?:gz|zip|bz2|xz)|dump|bak|mdf)$/i.test(p)) || project.all.some((f) => f.name.endsWith('.sql') && !project.byPath.has(f.path))) return null;
  if (project.files.some((f) => LANGS.test(f.lang) && !f.isTest && OTHER_MAKERS.test(f.text))) return null;
  const tables = new Map();
  const of = (name, file) => {
    const small = name.toLowerCase();
    const own = tables.get(small) ?? tables.set(small, { name, names: new Set(), columns: new Map(), count: null, files: new Set() }).get(small);
    own.names.add(name);
    own.files.add(file);
    return own;
  };
  for (const t of all) {
    const isNew = !tables.has(t.name.toLowerCase());
    const own = of(t.name, t.file);
    if (t.isUnclear) own.columns = null;
    if (own.columns) for (const c of t.columns.values()) own.columns.set(c.name.toLowerCase(), c.name);
    own.count = isNew ? t.columns.size : own.count === t.columns.size ? own.count : null;
  }
  for (const f of project.files) {
    if (f.isTest || !/\b(?:alter\s+table|create\s+[^;(]{0,80}?\bview|rename\s+table|create\s+(?:temporary\s+)?table)\b/i.test(f.text)) continue;
    const text = f.text.replace(/--[^\n]*/g, ' ');
    for (const m of text.matchAll(/\bcreate\s+(?:or\s+replace\s+)?(?:[\w=`@.'"%]+\s+){0,8}?view\s+(?:if\s+not\s+exists\s+)?([\w."`[\]]+)/gi)) of(plain(m[1]), f.path).columns = null;
    // Tables whose columns could not be read
    for (const m of text.matchAll(/\bcreate\s+(?:temporary\s+|temp\s+)?table\s+(?:if\s+not\s+exists\s+)?([\w."`[\]]+)/gi)) if (plain(m[1]) && !tables.has(plain(m[1]).toLowerCase())) of(plain(m[1]), f.path).columns = null;
    // CREATE TABLE copy AS SELECT …, CREATE TABLE copy LIKE notes
    for (const m of text.matchAll(/\bcreate\s+(?:temporary\s+|temp\s+)?table\s+(?:if\s+not\s+exists\s+)?([\w."`[\]]+)\s*(?:as\b|like\b|select\b|\(\s*(?:like|select)\b)/gi)) of(plain(m[1]), f.path).columns = null;
    for (const m of text.matchAll(/\brename\s+table\s+([\w."`[\]]+)\s+to\s+([\w."`[\]]+)/gi)) of(plain(m[2]), f.path).columns = null;
    for (const m of text.matchAll(/\balter\s+table\s+(?:if\s+exists\s+)?(?:only\s+)?([\w."`[\]]+)([^;]*)/gi)) {
      const table = of(plain(m[1]), f.path);
      const before = table.columns?.size;
      for (const a of m[2].matchAll(/\b(?:add(?:\s+column)?(?:\s+if\s+not\s+exists)?|change(?:\s+column)?\s+[\w`"[\]]+|rename\s+column\s+[\w`"[\]]+\s+to)\s+\(?\s*([`"[]?\w+[`"\]]?)/gi)) {
        const name = plain(a[1]);
        if (!/^(?:constraint|primary|unique|index|key|foreign|fulltext|check|column|partition|spatial)$/i.test(name)) table.columns?.set(name.toLowerCase(), name);
      }
      for (const a of m[2].matchAll(/\badd(?:\s+column)?\s*\(([^;]*)\)/gi)) for (const part of a[1].split(',')) { const name = plain(/^\s*([`"[]?\w+)/.exec(part)?.[1]); if (name) table.columns?.set(name.toLowerCase(), name); }
      if (table.columns?.size !== before) table.count = null;
      const to = /\brename\s+(?:to\s+|as\s+)?(?!column|index|key|to\b|as\b)([`"[]?\w+[`"\]]?)\s*$/i.exec(m[2])?.[1];
      if (to) of(plain(to), f.path).columns = null;
    }
  }
  // ALTER TABLE for a table that nobody makes: a part is missing.
  for (const t of tables.values()) if (t.columns && t.count === null && !all.some((x) => x.name.toLowerCase() === t.name.toLowerCase())) t.columns = null;
  return { tables, isMysql: project.ask('uses MySQL', (code) => /\bmysqli?_|new mysqli|mysql:host|mysql2?["'/]|jdbc:mysql|pymysql|MySQLdb|mysql\.connector|mysql:\/\//.test(code)) || project.files.some((f) => f.lang === 'sql' && /\bENGINE\s*=|AUTO_INCREMENT/i.test(f.text)) };
}
const plain = (name) => (name ?? '').replace(/["'`[\]]/g, '').split('.').at(-1);

// --- The queries in a file

/** { text, line }: parts that are only known later are the sign \u0000 */
export function* queriesIn(file) {
  let code = file.lang === 'php' ? onlyPhp(file.text) : file.text;
  code = withoutComments(code, file.lang);
  if (file.lang === 'php') code = code.replace(/^[ \t]*#(?!\[).*$/gm, (m) => ' '.repeat(m.length));
  for (const m of code.matchAll(/([A-Za-z$@]{0,2})("""|'''|["'`])\s*\(?\s*(?:select|insert|update|delete|replace)\b/gi)) {
    const start = m.index + m[1].length;
    const text = joined(code, start, file.lang);
    if (text && SQL.test(text)) yield { text, line: file.lineAt(start) };
  }
  // <<<SQL … SQL; in PHP and <<~SQL … SQL in Ruby
  for (const m of code.matchAll(/<<[<~-]?\s*["']?(\w+)["']?[^\n]*\n([^]{0,6000}?)\n[ \t]*\1\b/g)) if (/^(?:php|ruby)$/.test(file.lang) && SQL.test(m[2])) yield { text: withHoles(m[2], file.lang, '"', ''), line: file.lineAt(m.index) + 1 };
}

// HTML around the code can hold single quotation marks.
function onlyPhp(text) {
  const blank = (m) => m.replace(/[^\n]/g, ' ');
  return text.replace(/^[^]*?<\?(?:php\b|=)?/, blank).replace(/\?>[^]*?(?:<\?(?:php\b|=)?|$(?![^]))/g, (m) => `;${blank(m.slice(1))}`);
}

// The text at this place, and what is joined to it with + or .
function joined(code, start, lang) {
  let out = '';
  let i = start;
  for (let round = 0; round < 60 && out.length < LONGEST; round++) {
    const prefix = /^[A-Za-z$@]{0,2}(?=["'`])/.exec(code.slice(i, i + 3))?.[0] ?? (round ? '' : code.slice(Math.max(0, start - 2), start).replace(/[^A-Za-z$@]/g, ''));
    if (/["'`]/.test(code[i + (round ? prefix.length : 0)] ?? '')) {
      const at = i + (round ? prefix.length : 0);
      const sign = /^(?:"""|''')/.exec(code.slice(at, at + 3))?.[0] ?? code[at];
      const end = endOf(code, at, sign, lang);
      if (end < 0) return null;
      out += withHoles(code.slice(at + sign.length, end), lang, sign, round ? prefix : code.slice(Math.max(0, start - 2), start));
      i = end + sign.length;
    } else {
      // A value: up to the next sign that joins, or to the end of the statement
      let deep = 0;
      const from = i;
      for (; i < code.length && i < from + 1000; i++) {
        const c = code[i];
        if (/["'`]/.test(c)) { const end = endOf(code, i, c, lang); if (end < 0) return null; i = end; } else if (/[([{]/.test(c)) deep++;
        else if (/[)\]}]/.test(c)) { if (--deep < 0) break; } else if (!deep && (/[;,]/.test(c) || (lang === 'php' ? c === '.' && !/\w/.test(code[i + 1]) : c === '+'))) break;
      }
      out += '\u0000';
    }
    const next = (lang === 'php' ? /^\s*\.(?![=.])\s*/ : lang === 'python' ? /^\s*\+(?!=)\s*|^\s*\\?\n?\s*(?=[fFrRbBuU]{0,2}["'])/ : /^\s*\+(?!=)\s*/).exec(code.slice(i, i + 400));
    if (!next) return out;
    i += next[0].length;
  }
  return out;
}

function endOf(code, at, sign, lang) {
  for (let i = at + sign.length; i < code.length && i < at + LONGEST; i++) {
    if (code[i] === '\\' && !(lang === 'go' && sign === '`')) i++;
    else if (sign === '`' && lang !== 'go' && code.startsWith('${', i)) {
      const end = closing(code, i + 1);
      if (end < 0) return -1;
      i = end;
    } else if (code.startsWith(sign, i)) return i;
    else if (code[i] === '\n' && sign.length === 1 && /["']/.test(sign) && lang !== 'php' && lang !== 'ruby' && lang !== 'csharp') return -1;
  }
  return -1;
}

// "… WHERE id = $id": everything that comes from the code becomes \u0000.
function withHoles(text, lang, sign, prefix) {
  let out = text;
  const drop = (pattern) => { out = out.replace(pattern, '\u0000'); };
  if (lang === 'php' && sign === '"') drop(/\{\$[^{}]*\}|\$\{[^{}]*\}|\$\w+(?:\[[^\]\n]*\]|\??->\w+)?/g);
  else if (/^(?:javascript|typescript|vue|svelte)$/.test(lang) && sign === '`') out = withoutBraces(out, '${');
  else if (lang === 'python') { if (/f/i.test(prefix)) out = withoutBraces(out, '{'); else drop(/\{\w*\}|%\(\w+\)s/g); } else if (lang === 'kotlin') { out = withoutBraces(out, '${'); drop(/\$\w+/g); } else if (lang === 'csharp' && prefix.includes('$')) out = withoutBraces(out, '{');
  else if (lang === 'ruby' && sign === '"') out = withoutBraces(out, '#{');
  drop(/%[sdvq]\b/g);
  return out.replace(/\\(?:(["'`\\])|n|r|t|\n)/g, (m, c) => c ?? ' ');
}
function withoutBraces(text, open) {
  let out = '';
  let from = 0;
  for (let i = text.indexOf(open); i >= 0; i = text.indexOf(open, from)) {
    const end = closing(text, i + open.length - 1);
    if (end < 0) break;
    out += `${text.slice(from, i)}\u0000`;
    from = end + 1;
  }
  return out + text.slice(from);
}
