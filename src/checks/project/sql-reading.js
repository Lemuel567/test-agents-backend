// Reads one SQL query: the tables it asks, and the columns it names. Whatever is not surely a name is left out.
const TOKEN = /\s+|--[^\n]*|\/\*[^]*?\*\/|'(?:[^'\\]|\\.|'')*'|"(?:[^"\\]|\\.|"")*"|`[^`]*`|\[[\w $]+\]|\u0000+|\d[\w.]*|[@:#]{0,2}[\p{L}_$][\p{L}\w$]*|<=>|<>|!=|<=|>=|\|\||::|[^]/gu;
const KEYWORD = new Set('select from where and or not in is null like between exists case when then else end as on join inner left right full outer cross natural using group order by having limit offset fetch union all distinct top asc desc insert into values set update delete replace ignore default true false returning for with recursive interval current_timestamp current_date current_time current_user localtime localtimestamp unknown escape collate binary div mod xor regexp rlike ilike similar any some key duplicate conflict do nothing low_priority high_priority delayed quick sql_calc_found_rows sql_no_cache straight_join window over partition separator session_user nulls'.split(' '));
// Columns that every table has in some database, and names that stand for a new or an old row
const ALWAYS = new Set(['rowid', '_rowid_', 'oid', 'ctid', 'xmin', 'rownum', 'rank', 'rowcount', 'level']);
const NO_ALIAS = new Set(['new', 'old', 'excluded', 'inserted', 'deleted', 'values', 'dbo', 'public', 'main', 'temp', 'pg_catalog', 'information_schema', 'sys', 'mysql', 'dual']);
const SYSTEM = /^(?:information_schema|pg_\w+|sqlite_\w+|mysql|sys\w*|dual|performance_schema|all_\w+|user_tab\w*|v\$\w+|inserted|deleted)$/;
const COMPARES = /^(?:=|<>|!=|<|>|<=|>=|<=>|like|ilike|in|is|between|not|regexp|rlike)$/;

function tokensOf(sql) {
  const out = [];
  let line = 0;
  let isGlued = false;
  for (const [value] of sql.matchAll(TOKEN)) {
    if (/^(?:\s|--|\/\*)/.test(value)) isGlued = false;
    else {
      const c = value[0];
      const kind = c === '\u0000' ? 'hole' : c === "'" && value.length > 1 ? 'text' : c === '"' && value.length > 1 ? 'quoted' : (c === '`' || c === '[') && value.length > 1 ? 'name' : /[\p{L}_$]/u.test(c) ? 'word' : /\d/.test(c) ? 'number' : /^[@:#]+\w/.test(value) ? 'gap' : c === '?' ? 'gap' : 'sign';
      out.push({ kind, value: kind === 'name' ? value.slice(1, -1) : value, lower: kind === 'word' ? value.toLowerCase() : '', line, isGlued });
      isGlued = true;
    }
    line += value.split('\n').length - 1;
  }
  return out;
}

const isName = (t) => Boolean(t) && (t.kind === 'name' || (t.kind === 'word' && !KEYWORD.has(t.lower)));

/**
 * → { kind: 'select' | 'insert' | 'update' | 'delete', tables: [{ name, alias, line }], isOpen: some tables are only known while the app runs, or cannot be told
 *     columns: [{ name, of: alias or null, line }], given: { columns: how many, values: how many, line } }, or null when this is no query that can be read
 */
export function readQuery(sql) {
  const t = tokensOf(sql);
  const first = t[0]?.lower;
  if (!/^(?:select|insert|replace|update|delete)$/.test(first ?? '') || t.some((x) => x.kind === 'sign' && /^["'`{}\\]$/.test(x.value))) return null;
  const end = t.findIndex((x) => x.value === ';');
  if (end >= 0 && end < t.length - 1) return null; // Several queries in one text
  const out = { kind: first === 'replace' ? 'insert' : first, tables: [], columns: [], isOpen: false, given: null };
  const selects = t.filter((x) => x.lower === 'select').length;
  const isWhole = selects <= (first === 'select' ? 1 : 0) && !t.some((x) => /^(?:union|with|intersect|except)$/.test(x.lower));

  // --- Tables
  const taken = new Set(); // The places of table names, as in shop.users
  const asks = []; // Whether there is a SELECT or DELETE at this depth, so that FROM names a table and not a part of a function
  let depth = 0;
  for (let i = 0; i < t.length; i++) {
    const x = t[i];
    if (x.value === '(') asks[++depth] = false;
    else if (x.value === ')') depth--;
    else if (x.lower === 'select' || (x.lower === 'delete' && i === 0)) asks[depth] = true;
    else if ((x.lower === 'from' && asks[depth]) || x.lower === 'join' || (x.lower === 'into' && i < 5) || (x.lower === 'update' && i === 0)) i = tablesAt(i + 1, x.lower);
  }
  if (!out.tables.length || depth !== 0) return null;

  function tablesAt(from, word) {
    let i = from;
    while (/^(?:only|ignore|low_priority|lateral|table)$/.test(t[i]?.lower ?? '')) i++;
    for (;;) {
      if (t[i]?.value === '(') { out.hasInner = true; return i - 1; }
      const parts = [];
      while (t[i] && (isName(t[i]) || t[i].kind === 'quoted' || (parts.length && t[i].kind === 'word' && t[i - 1].value === '.'))) {
        taken.add(i);
        parts.push(t[i++]);
        if (t[i]?.value !== '.') break;
        i++;
      }
      const last = parts.at(-1);
      const isUnclear = !last || last.kind === 'quoted' || t[i]?.kind === 'hole' && t[i].isGlued || parts[0].isGlued && t[from - 1]?.kind === 'hole' || SYSTEM.test(parts[0].value.toLowerCase()) || (t[i]?.value === '(' && word !== 'into');
      if (isUnclear) {
        out.isOpen = true;
        if (!last) return i;
      }
      let alias = null;
      if (t[i]?.lower === 'as') i++;
      if (isName(t[i]) && word !== 'into') alias = t[i++].value;
      if (!isUnclear) out.tables.push({ name: last.value, alias, line: last.line });
      if (t[i]?.value !== ',' || word === 'join' || word === 'into') return i - 1;
      i++;
    }
  }

  if (!isWhole || out.hasInner) return out;
  const name = (token, of = null) => { if (!ALWAYS.has(token.value.toLowerCase())) out.columns.push({ name: token.value, of, line: token.line }); };
  // From this place to the next comma or the end: [first, behind the last]
  const until = (from, stop) => {
    let deep = 0;
    let i = from;
    for (; i < t.length; i++) {
      if (t[i].value === '(') deep++;
      else if (t[i].value === ')') { if (--deep < 0) break; } else if (!deep && (t[i].value === ',' || stop?.test(t[i].lower))) break;
    }
    return i;
  };
  // A name at `i`, alone or as u.name: { token, of, next }
  const nameAt = (i) => {
    if (!isName(t[i]) || t[i + 1]?.kind === 'hole' && t[i + 1].isGlued || t[i].isGlued && t[i - 1]?.kind === 'hole') return null;
    if (t[i + 1]?.value !== '.') return t[i + 1]?.value === '(' ? null : { token: t[i], of: null, next: i + 1 };
    const token = t[i + 2];
    if (!token || !(isName(token) || token.kind === 'word') || t[i + 3]?.value === '.' || t[i + 3]?.value === '(') return null;
    return { token, of: t[i].value, next: i + 3 };
  };

  // --- INSERT INTO notes (title, text) VALUES (?, ?)
  if (out.kind === 'insert') {
    const into = t.findIndex((x) => x.lower === 'into');
    let i = into + 1;
    while (t[i] && t[i].value !== '(' && !/^(?:values|set|select|default)$/.test(t[i].lower)) i++;
    if (t[i]?.value === '(') {
      let from = i + 1;
      let count = 0;
      let isSure = true;
      while (from < t.length) {
        const to = until(from);
        if (to === from + 1 && (isName(t[from]) || t[from].kind === 'word')) name(t[from]); else isSure = false;
        count++;
        i = to;
        if (t[to]?.value !== ',') break;
        from = to + 1;
      }
      if (isSure) out.given = { columns: count, values: null, line: t[into].line };
      i++;
    }
    if (/^values?$/.test(t[i]?.lower ?? '') && t[i + 1]?.value === '(') {
      let from = i + 2;
      let count = 0;
      for (;;) {
        const to = until(from);
        if (to > from) count++;
        if (t[to]?.value !== ',') break;
        from = to + 1;
      }
      const isOne = count === 1 && (t[i + 2]?.kind === 'hole' || t[i + 2]?.value === '?'); // VALUES ($all). In JavaScript, one ? can take a whole list.
      if (!isOne && count) out.given = { columns: out.given?.columns ?? null, values: count, line: t[i].line };
      else out.given = null;
    } else if (t[i]?.lower === 'set') setsAt(i + 1);
    else out.given = null;
    return out;
  }
  if (out.kind === 'update') { const at = t.findIndex((x) => x.lower === 'set'); if (at > 0) setsAt(at + 1); }

  // SET title = ?, text = ?
  function setsAt(from) {
    const STOP = /^(?:where|from|order|limit|returning|on|output)$/;
    let i = from;
    while (i < t.length) {
      const own = nameAt(i);
      if (own && t[own.next]?.value === '=') name(own.token, own.of);
      const to = until(i, STOP);
      if (t[to]?.value !== ',') return;
      i = to + 1;
    }
  }

  // --- SELECT id, u.name AS person
  const aliases = new Set();
  if (out.kind === 'select') {
    let i = 1;
    while (/^(?:distinct|all|sql_calc_found_rows|sql_no_cache|high_priority|straight_join)$/.test(t[i]?.lower ?? '')) i++;
    if (t[i]?.lower === 'top') i += t[i + 1]?.value === '(' ? 4 : 2;
    while (i < t.length) {
      const to = until(i, /^from$/);
      const own = nameAt(i);
      const alias = t[to - 1];
      const isPlain = own && (own.next === to || (own.next === to - 1 && isName(alias)) || (own.next === to - 2 && t[to - 2].lower === 'as'));
      if (isPlain) name(own.token, own.of);
      if (to - i > 1 && (alias.kind === 'word' || alias.kind === 'name') && t[to - 2].value !== '.') aliases.add(alias.value.toLowerCase());
      else if (to - i > 1 && /^(?:text|quoted)$/.test(alias.kind)) aliases.add(alias.value.slice(1, -1).toLowerCase());
      if (t[to]?.value !== ',') break;
      i = to + 1;
    }
  }

  // --- WHERE email = ? AND (role = 'admin' OR …), ON n.user_id = u.id, ORDER BY name
  let isAsking = false;
  const groups = []; // For each open bracket: whether it only groups conditions
  for (let i = 1; i < t.length; i++) {
    const x = t[i];
    const before = t[i - 1];
    if (x.value === '(') groups.push(isAsking && /^(?:where|and|or|not|on|having)$/.test(before.lower) || (before.value === '(' && groups.at(-1) === true));
    else if (x.value === ')') groups.pop();
    else if (/^(?:where|on|having)$/.test(x.lower)) isAsking = x.lower !== 'having';
    else if (/^(?:order|group|limit|returning)$/.test(x.lower)) isAsking = false;
    if (/^(?:order|group)$/.test(x.lower) && t[i + 1]?.lower === 'by' && !groups.length) {
      let from = i + 2;
      for (;;) {
        const to = until(from, /^(?:having|order|limit|offset|for|union|with|window)$/);
        const own = nameAt(from);
        if (own && (own.next === to || (own.next === to - 1 && /^(?:asc|desc)$/.test(t[to - 1].lower))) && !(own.of === null && aliases.has(own.token.value.toLowerCase()))) name(own.token, own.of);
        if (t[to]?.value !== ',') break;
        from = to + 1;
      }
    }
    if (!isAsking || groups.some((g) => !g) || !(/^(?:where|and|or|not|on)$/.test(before.lower) || (before.value === '(' && groups.length))) continue;
    const own = nameAt(i);
    if (own && COMPARES.test(t[own.next]?.lower || t[own.next]?.value) && !isBetween(i)) name(own.token, own.of);
  }
  // BETWEEN a AND b: the second value is no condition of its own.
  function isBetween(i) {
    return t[i - 1].lower === 'and' && t.slice(Math.max(0, i - 6), i - 1).some((x) => x.lower === 'between');
  }

  // --- u.name inside of functions and calculations
  for (let i = 0; i < t.length; i++) {
    if (t[i + 1]?.value !== '.' || t[i - 1]?.value === '.' || taken.has(i)) continue;
    const own = nameAt(i);
    if (own?.of && !NO_ALIAS.has(own.of.toLowerCase()) && !out.columns.some((c) => c.of === own.of && c.name === own.token.value)) name(own.token, own.of);
  }
  return out;
}
