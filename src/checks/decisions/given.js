// Which rows of the database an address gives back, and with which fields:
// res.json(await Question.find()) gives everything about every question, .select('title') only the titles.
import { singular, tablesIn } from '../project/tables.js';
import { closing, splitArguments } from '../text/reading.js';
import { choiceIn, valueAt } from './sent.js';

const SCRIPT = /^(?:javascript|typescript)$/;
const MOST_STEPS = 500; // for one function
const DEEPEST = 9;

const knownTables = new WeakMap();
const knownRows = new WeakMap();

/** The tables of an app by their name in the singular: { name, fields, hidden, links } */
export function namedTables(project) {
  if (knownTables.has(project)) return knownTables.get(project);
  const out = new Map();
  const all = tablesIn(project);
  for (const t of all) {
    const id = singular(t.name);
    const entry = out.get(id) ?? { name: t.name, fields: new Set(), hidden: new Set(), links: new Map(), tables: [] };
    out.set(id, entry);
    entry.tables.push(t);
    for (const c of t.columns.values()) entry.fields.add(c.name);
    const code = t.code ?? '';
    const file = project.byPath?.get(t.file)?.text ?? '';
    // questions: [{ question: String, correctAnswer: String }] in a table of quizzes
    if (t.mongo) for (const m of code.matchAll(/["']?(\w+)["']?\s*:/g)) if (!/^(?:type|required|default|ref|enum|unique|index|min|max|trim|lowercase|uppercase|select|validate|validator|message|get|set|minlength|maxlength|match|alias|immutable|sparse)$/.test(m[1])) entry.fields.add(m[1]);
    // questions: [questionSchema]
    for (const m of code.matchAll(/\b(\w+?)_?schema\b/gi)) for (const x of all) if (x !== t && x.mongo && singular(x.name) === singular(m[1])) for (const c of x.columns.values()) entry.fields.add(c.name);
    for (const m of code.matchAll(/\b(\w+)\s*:\s*(?:\[\s*)?\{[^{}]*\bref\s*:\s*["'](\w+)["']/g)) entry.links.set(m[1].toLowerCase(), singular(m[2]));
    for (const m of code.matchAll(/^[ \t]*(\w+)[ \t]+([A-Z]\w*)(?:\[\]|\?)?(?=\s|$)/gm)) if (all.some((x) => x.name === m[2])) entry.links.set(m[1].toLowerCase(), singular(m[2]));
    // Fields that never go out: password: { type: String, select: false }, @Exclude() password, delete ret.password
    for (const f of entry.fields) if (new RegExp(`\\b${f}["']?\\s*:\\s*\\{[^{}]*\\bselect\\s*:\\s*false|\\bdelete\\s+\\w+(?:\\.${f}\\b|\\[\\s*["']${f}["'])|@Column\\([^()]*\\bselect\\s*:\\s*false[^()]*\\)\\s*(?:\\w+\\s+)*${f}\\b|@Exclude\\([^()]*(?:\\([^()]*\\))?[^()]*\\)\\s*(?:@\\w+\\([^()]*\\)\\s*)*(?:\\w+\\s+)*${f}\\b|\\bexclude\\s*:\\s*\\[[^\\]]*["']${f}["']|\\b${f}\\s*:\\s*(?:undefined|0|false)\\b`).test(`${code}\n${file.length < 60_000 ? file : ''}`)) entry.hidden.add(f);
  }
  // class User extends Model { protected $hidden = ['password']; }
  for (const file of project.files) {
    const list = file.lang === 'php' && /\$hidden\s*=\s*(?:\[|array\()([^\])]*)/.exec(file.text)?.[1];
    const entry = list && out.get(singular(/\bclass\s+(\w+)/.exec(file.text)?.[1] ?? ''));
    if (entry) for (const m of list.matchAll(/["'](\w+)["']/g)) entry.hidden.add(m[1]);
  }
  knownTables.set(project, out);
  return out;
}

/**
 * Every group of rows that a function sends out: { table, many, index, has(field) }
 * table: what namedTables() knows about it. has: whether this field goes out as well.
 */
export function rowsGiven(fn, project) {
  if (!knownRows.has(fn)) knownRows.set(fn, readRows(fn, project));
  return knownRows.get(fn);
}

// --- What goes out ---
const SENDS = {
  script: /\.\s*(?:json|jsonp|send|end)\s*\(|\b(?:ctx|context|res)\.body\s*=(?!=)\s*/g,
  python: /\b(?:jsonify|JsonResponse|JSONResponse|Response|json\.dumps|ORJSONResponse)\s*\(/g,
  php: /\bjson_encode\s*\(|->json\s*\(/g,
};
const OTHER_ANSWER = /^(?:render\w*|redirect\w*|view|url_for|Redirect\w*|abort|HttpResponse\w*|TemplateResponse|send_\w+|next|null|None|undefined|true|false)\b/;

function piecesOf(fn) {
  const kind = SCRIPT.test(fn.lang) ? 'script' : fn.lang;
  const out = [];
  if (!SENDS[kind]) return out;
  for (const m of fn.bare.matchAll(SENDS[kind])) {
    const from = m.index + m[0].length;
    if (!m[0].endsWith('(')) { out.push({ code: valueAt(fn.text, from), index: m.index }); continue; }
    const end = closing(fn.bare, from - 1);
    const args = end < 0 ? [] : splitArguments(fn.text.slice(from, end));
    // jsonify(questions=rows, total=5) names what it sends.
    if (kind === 'python') for (const a of args) out.push({ code: a.replace(/^\w+\s*=(?!=)\s*/, ''), index: m.index });
    else if (args[0]) out.push({ code: args[0], index: m.index });
  }
  if (!out.length) for (const m of fn.bare.matchAll(/(?:\breturn\s+|=>\s*(?=[\w$]))(?=[\w$[{(])/g)) {
    const code = valueAt(fn.text, m.index + m[0].length);
    if (!OTHER_ANSWER.test(code)) out.push({ code, index: m.index });
  }
  return out;
}

// --- Names and what they were given ---
function placesIn({ text, lang }) {
  const places = new Map();
  const add = (name, value, index, more = {}) => {
    const key = name.replace(/^\$/, '');
    if (!places.has(key)) places.set(key, []);
    if (places.get(key).length < 6 && value) places.get(key).push({ value, index, ...more });
  };
  const after = (m) => valueAt(text, m.index + m[0].length);
  if (SCRIPT.test(lang)) {
    for (const m of text.matchAll(/\b(?:const|let|var)\s*(\{[^=;]{1,800}\}|\[[^=;]{1,200}\])\s*(?::[^=;\n]{1,120})?=(?![=>])\s*/g)) {
      const value = after(m);
      const names = splitArguments(m[1].slice(1, -1));
      const taken = [];
      names.forEach((part, i) => {
        const rest = /^\.\.\.\s*(\w+)$/.exec(part);
        if (rest) return add(rest[1], value, m.index, { without: taken });
        const p = /^(\w+)\s*(?::\s*(\w+))?/.exec(part);
        if (!p) return;
        taken.push(p[1]);
        // const [rows] = await pool.query(…) gives the rows; const { data } = await … gives them as well.
        if (m[1][0] === '[') { if (i === 0) add(p[1], value, m.index); } else add(p[2] ?? p[1], value, m.index, { member: p[1] });
      });
    }
    for (const m of text.matchAll(/\bfor\s*(?:await\s*)?\(\s*(?:const|let|var)\s+(\w+)\s+of\s+/g)) add(m[1], after(m), m.index);
    for (const m of text.matchAll(/([\w$.]+)\.forEach\(\s*(?:async\s*)?(?:function\s*)?\(?\s*(\w+)/g)) add(m[2], m[1], m.index);
    for (const m of text.matchAll(/\b(\w+)\.(?:push|unshift)\(\s*/g)) add(m[1], valueAt(text, m.index + m[0].length), m.index);
  }
  if (lang === 'python') {
    for (const m of text.matchAll(/^[ \t]*for[ \t]+(\w+)[ \t]+in[ \t]+([^\n]+?):[ \t]*$/gm)) add(m[1], m[2], m.index);
    for (const m of text.matchAll(/\b(\w+)\.append\(\s*/g)) add(m[1], after(m), m.index);
  }
  if (lang === 'php') {
    for (const m of text.matchAll(/\bforeach\s*\(\s*([^()]{1,120}(?:\([^()]*\))?[^()]{0,40}?)\s+as\s+(?:\$\w+\s*=>\s*)?\$(\w+)\s*\)/g)) add(m[2], m[1], m.index);
    for (const m of text.matchAll(/\$(\w+)(?:\s*\[[^\]=;]{0,60}\])\s*=(?![=>])\s*/g)) add(m[1], after(m), m.index);
  }
  for (const m of text.matchAll(/(?<![\w$.>)\]])\$?(\w+)[ \t]*(?::[ \t]*[A-Za-z][\w<>[\]., |?]{0,80}?)?[ \t]*=(?![=>~])\s*/g)) add(m[1], after(m), m.index);
  return places;
}

// --- Following one piece of code ---
const PASSES = /^(?:filter|sort|slice|reverse|toSorted|toReversed|toArray|lean|exec|toObject|toJSON|get|concat|limit|skip|flat|collation|cursor|populate|where|orderBy|order_by|order|all|first|one|one_or_none|first_or_404|get_or_404|take|offset|items|data|rows|docs|recordset|recordsets|results?|list|toList|collect|values|sortBy|shuffle|latest|with|fetchall|fetchone|fetchmany|fetchAll|fetch|fetch_all|fetch_assoc|fetch_array|fetch_object|dataValues|_doc|execute|query|then|eq|order|single|maybeSingle|distinct|join|innerJoin|leftJoin|on|and|or|gt|lt|gte|lte|in|desc|asc|tojson|objects|unique|scalars|options|select_from|paginate|content)$/;
const ENDS = /^(?:length|size|count|some|every|includes|reduce|join|indexOf|findIndex|has|total|sum|id|_id|pk)$/;
const CARRIES = /^(?:shuffle\w*|\w*shuffled?|sample|sorted|dict|list|tuple|reversed|array_\w+|array|iterator_to_array|compact|JSON|parse|stringify|Object|assign|structuredClone|cloneDeep|Array|from|plain\w*|clone\w*|jsonable_encoder|serialize\w*|serializers|loads|dumps|collect|response|\w*[sS]huffle|mysqli_fetch_all|mysqli_fetch_assoc|mysqli_fetch_array|mysqli_fetch_object|success\w*|ok|\w*[rR]esponse|\w*[rR]esult)$/;
const FINDS = /^(?:find|findOne|findById|findAll|findMany|findFirst|findUnique|findByPk|findAndCountAll|findAndCount|findOrFail|findFirstOrThrow|findUniqueOrThrow|findOneOrFail|findOneBy|findBy|aggregate|paginate|all|get|first|filter|filter_by|where|values|objects|query|select|toArray|orderBy|order_by|with|inRandomOrder|limit|latest|scan)$/;
const ONE = /^(?:findOne|findById|findFirst|findUnique|findByPk|findOrFail|findFirstOrThrow|findUniqueOrThrow|findOneOrFail|findOneBy|first|one|one_or_none|get_or_404|first_or_404|fetchone|fetch|fetch_assoc|fetch_object|single|maybeSingle|mysqli_fetch_assoc)$/;
const SQL_READ = /\bselect\s+([\s\S]{1,1500}?)\s+from\s+([\s\S]{1,400}?)(?=\bwhere\b|\border\s+by\b|\bgroup\s+by\b|\blimit\b|[;"]|'\s*[,);]|`|$)/gi;

function readRows(fn, project) {
  const pieces = piecesOf(fn);
  if (!pieces.length) return [];
  const tables = namedTables(project);
  const { text, lang } = fn;
  const places = placesIn(fn);
  let steps = 0;

  const tableOf = (name) => tables.get(singular((name ?? '').replace(/(?<=\w)_?(?:Models?|Repository|Repo|Collection|Table|Schema|Entity|DAO|Dao)$/, '')));
  // delete question.correctAnswer, question.pop("correct_answer"), unset($q['correct_answer'])
  const isRemoved = (f) => new RegExp(`(?:\\bdelete\\s+|\\bdel\\s+|\\bunset\\()\\s*[\\w$.[\\]'">-]{0,60}?\\b${f}\\b|\\.pop\\(\\s*["']${f}["']|\\b${f}["'\\]]{0,2}\\s*(?:=|:|=>)\\s*(?:undefined|null|None)\\b|\\bomit\\([^)]*["']${f}["']|makeHidden\\([^)]*["']${f}["']`).test(text);
  const make = (table, more) => ({ table, many: true, has: (f) => table.fields.has(f) && !table.hidden.has(f) && !isRemoved(f), ...more });
  const onlyWith = (set, test) => ({ ...set, has: (f) => test(f) && set.has(f) });
  const same = (a, b) => a.replace(/_/g, '').toLowerCase() === b.replace(/_/g, '').toLowerCase();

  // Which rows an SQL text reads.
  function fromSql(code) {
    const out = [];
    for (const m of code.matchAll(SQL_READ)) {
      const used = [...m[2].matchAll(/(?:^|\bjoin\b|,)\s*[`"[\]]?(?:\w+\.)?[`"[]?(\w+)[`"\]]?(?:\s+(?:as\s+)?(?!on\b|join\b|left\b|right\b|inner\b|outer\b|cross\b|using\b|where\b|natural\b)(\w+))?/gi)].map((x) => ({ table: tableOf(x[1]), names: [x[1], x[2]].filter(Boolean) }));
      if (/\bcount\s*\(|\bsum\s*\(|\bavg\s*\(/i.test(m[1]) && !/,/.test(m[1])) continue;
      for (const u of used) {
        if (!u.table) continue;
        const columns = m[1].split(',').map((c) => c.trim().replace(/^distinct\s+/i, ''));
        const all = columns.some((c) => c === '*' || u.names.some((n) => c.toLowerCase() === `${n.toLowerCase()}.*`));
        const set = make(u.table, { many: !/\blimit\s+1\b/i.test(code) });
        out.push(all ? set : onlyWith(set, (f) => columns.some((c) => new RegExp(`^(?:[\`"[]?(\\w+)[\`"\\]]?\\.)?[\`"[]?${f}[\`"\\]]?(?:\\s|$)`, 'i').test(c) && (!/^\W?\w+\W?\./.test(c) || u.names.some((n) => c.replace(/[`"[\]]/g, '').toLowerCase().startsWith(`${n.toLowerCase()}.`))))));
      }
    }
    return out;
  }

  const isSql = (code) => /\bselect\b[\s\S]+\bfrom\b/i.test(code);
  // The SQL that stands last before this place: cursor.execute("SELECT …")  …  rows = cursor.fetchall()
  function lastSql(at) {
    const before = text.slice(0, at);
    const from = before.toLowerCase().lastIndexOf('select ');
    if (from < 0) return [];
    const quote = /(["'`]{1,3})[^"'`]{0,40}$/.exec(before.slice(0, from))?.[1]?.[0];
    const rest = text.slice(from, from + 2500);
    const end = quote ? rest.indexOf(quote) : -1;
    return fromSql(end < 0 ? rest : rest.slice(0, end));
  }

  function read(code, at, env = {}, depth = 0) {
    if (++steps > MOST_STEPS || depth > DEEPEST) return [];
    let e = code.trim().replace(/^(?:(?:await|new|return)\s+|\(\s*(?:array|object)\s*\)\s*)+/, '').replace(/\s+as\s+[\w<>[\]., |&{}:;?]+$/, '').replace(/[;!\s]+$/, '');
    while (e.startsWith('(') && closing(e, 0) === e.length - 1) e = e.slice(1, -1).trim();
    if (!e || /^(?:["'`!\d-]|not\b)/.test(e)) return [];
    const next = (x, more = env) => read(x, at, more, depth + 1);
    const choice = choiceIn(e);
    if (choice && !/^\{/.test(e)) return [...next(choice.yes), ...next(choice.no)];
    const by = operatorIn(e);
    if (by) return by.sign === '||' || by.sign === '??' ? by.parts.flatMap((p) => next(p)) : by.sign === '&&' ? next(by.parts.at(-1)) : [];
    const whole = closing(e, 0) === e.length - 1;
    if (e[0] === '{' && whole) return splitArguments(e.slice(1, -1)).flatMap((p) => next(valueOfPart(p)));
    if ((e[0] === '[' && whole) || /^array\s*\(/i.test(e)) {
      const inner = e.slice(e.search(/[[(]/) + 1, -1);
      const each = /^([\s\S]+?)\s+for\s+(\w+)\s+in\s+([\s\S]+?)(?:\s+if\s+[\s\S]+)?$/.exec(inner);
      if (each) return next(each[1], { ...env, [each[2]]: next(each[3]) });
      return splitArguments(inner).flatMap((p) => next(valueOfPart(p)));
    }
    // (await Question.find()).map(…)
    if (e[0] === '(' && closing(e, 0) > 0) return apply(next(e.slice(1, closing(e, 0))), linksOf(e.slice(closing(e, 0) + 1)) ?? [{ name: '' }], next, env);
    return follow(linksOf(e), at, env, depth, next);
  }

  // Question.find({ … }).select('title').map((q) => q.title)
  function follow(links, at, env, depth, next) {
    if (!links?.length) return [];
    const [first] = links;
    const own = first.name.replace(/^\$/, '');
    // db.query("SELECT …"), and db.query(sql)
    const at0 = links.findIndex((l) => l.args !== undefined && (isSql(l.args) || splitArguments(l.args).slice(0, 2).some((a) => /^\$?\w+$/.test(a) && (places.get(a.replace('$', '')) ?? []).some((p) => isSql(p.value) && !/\bfetch/i.test(p.value)))));
    if (at0 >= 0) {
      const { args } = links[at0];
      const sql = isSql(args) ? args : splitArguments(args).flatMap((a) => (places.get(a.replace('$', '')) ?? []).map((p) => p.value)).filter(isSql).join('\n');
      return apply(fromSql(sql), links.slice(at0 + 1), next, env);
    }
    if (Object.hasOwn(env, own)) return apply(first.args === undefined ? env[own] : [], links.slice(1), next, env);
    const mine = places.get(own);
    // rows = cursor.fetchall(), $rows = $stmt->fetchAll(), mysqli_fetch_all($result)
    const fetches = links.findIndex((l) => l.args !== undefined && /^(?:fetch\w*|get_result|mysqli_fetch\w*|pg_fetch\w*|sqlite_fetch\w*)$/i.test(l.name));
    if (fetches >= 0 && !links.slice(0, fetches).some((l) => tableOf(l.name))) return apply(lastSql(at).map((s) => ({ ...s, many: s.many && !ONE.test(links[fetches].name) })), links.slice(fetches + 1), next, env);
    if (mine && first.args === undefined) {
      const sets = mine.flatMap((p) => {
        const found = read(p.value, p.index, env, depth + 1);
        const part = p.member && !PASSES.test(p.member) && !tableOf(p.member) ? found.map((s) => (s.table.fields.has(p.member) ? onlyWith(s, (f) => same(f, p.member)) : s)) : found;
        return p.without ? part.map((s) => onlyWith(s, (f) => !p.without.some((w) => same(w, f)))) : part;
      });
      if (sets.length || !tableOf(own)) return apply(sets, links.slice(1), next, env);
    }
    const found = search(links, next);
    if (found) return apply(found.sets, links.slice(found.to), next, env);
    // shuffle(questions), dict(row), JSON.parse(JSON.stringify(quiz))
    const call = links.find((l) => l.args !== undefined);
    if (call && links.slice(0, links.indexOf(call) + 1).every((l) => CARRIES.test(l.name))) return apply(splitArguments(call.args).flatMap((a) => next(a.replace(/^\w+\s*=(?!=)\s*/, ''))), links.slice(links.indexOf(call) + 1), next, env);
    // QuestionSerializer(questions, many=True).data
    if (lang === 'python' && call === first && /Serializer$/.test(first.name)) return serialized(first.name);
    return [];
  }

  // The table that a chain of calls searches, and which of its fields it asks for.
  function search(links, next) {
    for (let i = 0; i < links.length - 1; i++) {
      const l = links[i];
      const quoted = l.args !== undefined && /^\s*["'`](\w+)["'`]\s*$/.exec(l.args)?.[1];
      const table = l.args === undefined ? tableOf(l.name) : quoted && /^(?:collection|table|from|knex|db|model|into|select_from)$/.test(l.name) ? tableOf(quoted) : null;
      const isFrom = !table && l.name === 'from' && l.args !== undefined && tableOf(l.args.trim()); // db.select().from(questions)
      if (isFrom) return { sets: chosen([make(isFrom)], links.slice(0, i)), to: i + 1 };
      if (!table) continue;
      const verb = links.findIndex((x, k) => k > i && x.args !== undefined);
      if (verb < 0 || !links.slice(i + 1, verb + 1).some((x) => FINDS.test(x.name))) return null;
      const chain = links.slice(i + 1);
      const isOne = chain.some((x) => ONE.test(x.name));
      if (/^(?:find|filter|map)$/.test(chain[0].name) && isFunction(chain[0].args ?? '')) return null; // questions.find((q) => …) on a list
      const plain = make(table, { many: !isOne });
      const sets = chosen([plain], chain, table);
      // .populate('questions'), include: { questions: true }, $lookup: { from: 'questions' }
      for (const x of chain) for (const link of linkedIn(x, table)) sets.push(link);
      const stop = chain.findIndex((x) => x.name === 'map' || (ENDS.test(x.name) && x.name !== 'join') || (x.args === undefined && !PASSES.test(x.name)));
      return { sets, to: stop < 0 ? links.length : i + 1 + stop };
    }
    return null;
  }

  // Keeps the fields that a search asks for: .select('title'), attributes: ['title'], select: { title: true }, { title: 1 }
  function chosen(sets, chain) {
    const asked = [];
    for (const x of chain) {
      if (x.args === undefined || x.name === 'populate' || x.name === 'with') continue;
      const args = splitArguments(x.args);
      if (/^(?:select|only|values|values_list|project|projection)$/.test(x.name)) { if (args.length && !isFunction(x.args)) asked.push(x.args); } else if (/^(?:get|all|first)$/.test(x.name) && /^\s*\[/.test(x.args)) asked.push(x.args);
      else if (/^find/.test(x.name)) {
        for (const m of x.args.matchAll(/\b(select|attributes|projection|omit|fields|columns)\s*:\s*/g)) if (depthAt(x.args, m.index) === 1) asked.push(`${m[1] === 'omit' ? 'exclude:' : ''}${valueAt(x.args, m.index + m[0].length)}`);
        if (args.length > 1 && /^["'{]/.test(args[1]) && !/^\{\s*(?:select|attributes|projection|lean|limit|sort|skip|new|where|include)\b/.test(args[1])) asked.push(args[1]);
      } else if (x.name === 'aggregate') for (const m of x.args.matchAll(/\$(project|unset)\s*:\s*/g)) asked.push(`${m[1] === 'unset' ? 'exclude:' : ''}${valueAt(x.args, m.index + m[0].length)}`);
    }
    return asked.reduce((all, what) => all.map((s) => onlyWith(s, (f) => isAsked(what, f))), sets);
  }

  function linkedIn({ name, args }, table) {
    const out = [];
    if (args === undefined) return out;
    const add = (path, asked) => {
      const linked = tables.get(table.links.get(path.toLowerCase()) ?? '') ?? tableOf(path);
      if (!linked) return;
      const set = make(linked);
      out.push(asked ? onlyWith(set, (f) => isAsked(asked, f)) : set);
    };
    if (name === 'populate') {
      const parts = splitArguments(args);
      const text0 = /^["'`]([\w. ]+)["'`]$/.exec(parts[0] ?? '');
      if (text0) for (const p of text0[1].split(/\s+/)) add(p.split('.')[0], parts[1]);
      for (const m of args.matchAll(/\bpath\s*:\s*["'](\w+)["']/g)) add(m[1], /\bselect\s*:\s*(["'][^"']*["']|\{[^{}]*\})/.exec(args.slice(m.index, m.index + 300))?.[1]);
    }
    // Post::with(['user:id,name', 'comments'])
    if (name === 'with' && lang === 'php') for (const m of args.matchAll(/["'](\w+)(?::([\w,]+))?["']/g)) add(m[1], m[2] && `[${m[2].split(',').map((f) => `'${f}'`).join(', ')}]`);
    for (const m of args.matchAll(/\binclude\s*:\s*/g)) {
      const value = valueAt(args, m.index + m[0].length);
      if (value[0] === '{') for (const p of splitArguments(value.slice(1, -1))) { const x = /^(\w+)\s*:\s*([\s\S]+)$/.exec(p); if (x && !/^false/.test(x[2])) add(x[1], /\bselect\s*:\s*(\{[^{}]*\})/.exec(x[2])?.[1]); }
      else for (const p of splitArguments(value.replace(/^\[|\]$/g, ''))) add(/\bmodel\s*:\s*(?:\w+\.)*(\w+)/.exec(p)?.[1] ?? /^(?:\w+\.)*(\w+)$/.exec(p)?.[1] ?? '', /\battributes\s*:\s*(\[[^\]]*\]|\{[^{}]*\})/.exec(p)?.[1]);
    }
    if (name === 'aggregate') for (const m of args.matchAll(/\$lookup\s*:\s*\{[^{}]*\bfrom\s*:\s*["'](\w+)["']/g)) {
      const asked = [...args.slice(m.index).matchAll(/\$project\s*:\s*/g)].map((x) => valueAt(args.slice(m.index), x.index + x[0].length)).at(-1);
      add(m[1], asked);
    }
    return out;
  }

  // class QuestionSerializer(ModelSerializer): class Meta: model = Question; fields = '__all__'
  function serialized(name) {
    const code = project.ask(`serializer ${name}`, (all) => new RegExp(`^class ${name}\\b[\\s\\S]{0,3000}?(?=^\\S|(?![\\s\\S]))`, 'm').exec(all)?.[0] ?? '');
    const table = tableOf(/\bmodel\s*=\s*(?:\w+\.)*(\w+)/.exec(code)?.[1] ?? '');
    if (!table) return [];
    const list = /\bfields\s*=\s*(["']__all__["']|[[(][^\])]*[\])])/.exec(code)?.[1];
    const left = /\bexclude\s*=\s*([[(][^\])]*[\])])/.exec(code)?.[1];
    const isIn = (f) => new RegExp(`["']${f}["']`);
    return [onlyWith(make(table), (f) => (list && !/__all__/.test(list) ? isIn(f).test(list) : !left || !isIn(f).test(left)) && !new RegExp(`\\b${f}\\s*=\\s*[^\\n]*write_only\\s*=\\s*True|["']${f}["']\\s*:\\s*\\{[^{}]*write_only["']\\s*:\\s*True`).test(code))];
  }

  // What comes after the rows: .map((q) => …), .questions, [0], .length
  function apply(sets, links, next, env) {
    let out = sets;
    for (const l of links) {
      if (!out.length) return out;
      const { name, args } = l;
      if (args === undefined) {
        if (/^\d+$/.test(name)) out = out.map((s) => ({ ...s, many: false }));
        else if (out.some((s) => s.table.fields.has(name) && !s.table.links.has(name.toLowerCase())) && !/^questions$/i.test(name)) out = out.map((s) => onlyWith(s, (f) => same(f, name)));
        else if (ENDS.test(name)) return [];
        else if (!PASSES.test(name) && !/^questions$/i.test(name)) return [];
        continue;
      }
      if (name === 'map' || name === 'then' || name === 'flatMap') { out = mapped(args, out, next, env); continue; }
      if (/^(?:to_?dict|serialize|as_?dict|to_?json)$/.test(name) && lang === 'python') {
        const code = project.ask(`method ${name}`, (all) => [...all.matchAll(new RegExp(`^([ \\t]*)def ${name}\\b[\\s\\S]{0,1500}?(?=^\\1\\S|(?![\\s\\S]))`, 'gm'))].map((m) => m[0]).join('\n'));
        out = out.map((s) => onlyWith(s, (f) => new RegExp(`self\\.${f}\\b|__table__|__dict__|asdict`).test(code)));
        continue;
      }
      if (ENDS.test(name) || !PASSES.test(name)) return [];
      if (ONE.test(name)) out = out.map((s) => ({ ...s, many: false }));
    }
    return out;
  }

  // (q) => ({ id: q.id, title: q.title }), ({ correctAnswer, ...rest }) => rest
  function mapped(args, sets, next, env) {
    const cb = splitArguments(args)[0] ?? '';
    const m = /^(?:async\s+)?(?:function\s*\w*\s*)?(?:\(\s*(\{[\s\S]*?\}|\w+)[^()]*?\)|(\w+))\s*(?::[^=]{1,40})?(?:=>)?\s*([\s\S]*)$/.exec(cb);
    if (!m) return sets;
    const own = { ...env };
    if (m[1]?.startsWith('{')) {
      const taken = [];
      for (const p of splitArguments(m[1].slice(1, -1))) {
        const rest = /^\.\.\.\s*(\w+)$/.exec(p);
        const x = /^(\w+)\s*(?::\s*(\w+))?/.exec(p);
        if (rest) own[rest[1]] = sets.map((s) => onlyWith(s, (f) => !taken.some((t) => same(t, f))));
        else if (x) taken.push(x[1]), own[x[2] ?? x[1]] = sets.map((s) => onlyWith(s, (f) => same(f, x[1])));
      }
    } else own[m[1] ?? m[2]] = sets;
    const body = m[3].trim();
    if (!body.startsWith('{')) return next(body, own);
    return [...body.matchAll(/\breturn\s+/g)].flatMap((r) => next(valueAt(body, r.index + r[0].length), own));
  }

  return pieces.flatMap(({ code, index }) => read(code, index).map((s) => ({ ...s, index })));
}

const isFunction = (code) => /^\s*(?:async\s*)?(?:function\b|\w+\s*=>|\([^()]*\)\s*(?::[^=]{1,40})?=>|\(\s*\{)/.test(code);

// Whether a list of fields asks for this one: 'title -answer', { answer: 0 }, ['title'], { exclude: ['answer'] }
function isAsked(what, field) {
  const one = `(?:\\w+\\.)*${field}`;
  if (/^\s*\{?\s*exclude\s*:/.test(what)) return !new RegExp(`\\b${one}\\b`, 'i').test(what);
  if (/^\s*["'`]\s*\*?\s*["'`]\s*$/.test(what)) return true;
  if (new RegExp(`-\\s*${one}\\b|["']?${one}["']?\\s*:\\s*(?:0|false)\\b`, 'i').test(what)) return false;
  if (new RegExp(`(?<![\\w.-])\\+?["'\`]?${one}\\b`, 'i').test(what)) return true;
  // Only fields that are left out: '-password', { password: 0 }, '+password'
  const isOnlyWithout = /^\s*["'`]\s*(?:[-+][\w.]+\s*)+["'`]\s*$/.test(what) || (/^\s*\{/.test(what) && /:\s*(?:0|false)\b/.test(what) && !/:\s*(?:1|true|["'$])/.test(what));
  return isOnlyWithout || /["'`(,\s]\*["'`,\s)]/.test(what) || /^\s*\w+\s*$/.test(what);
}

function depthAt(code, index) {
  let depth = 0;
  for (let i = 0; i < index; i++) if ('([{'.includes(code[i])) depth++; else if (')]}'.includes(code[i])) depth--;
  return depth;
}

// question: q.text, "question": q["text"], 'question' => $q['text'], ...q, **q, q
function valueOfPart(part) {
  const spread = /^(?:\.\.\.|\*\*)\s*([\s\S]+)$/.exec(part);
  if (spread) return spread[1];
  const pair = /^(?:["'`][^"'`]*["'`]|\[?[\w$.]+\]?)\s*(?:=>|:(?!:))\s*([\s\S]+)$/.exec(part);
  return pair ? pair[1] : part;
}

const OPERATOR = /\|\||&&|\?\?|===?|!==?|<=|>=|(?<![-=])>(?!>)|<(?=\s)|\bin\b|\bor\b|\band\b|(?<=\s)[-+*/%](?=\s)/y;

// The first operator that stands outside of all brackets: { sign, parts }
function operatorIn(code) {
  const parts = [];
  let sign = null;
  let from = 0;
  let depth = 0;
  for (let i = 0; i < code.length; i++) {
    const c = code[i];
    if (c === '"' || c === "'" || c === '`') { for (i++; i < code.length && code[i] !== c; i++) if (code[i] === '\\') i++; continue; }
    if ('([{'.includes(c)) depth++;
    else if (')]}'.includes(c)) depth--;
    else if (!depth) {
      OPERATOR.lastIndex = i;
      const m = OPERATOR.exec(code);
      if (!m) continue;
      const found = m[0] === 'or' ? '||' : m[0] === 'and' ? '&&' : m[0];
      sign ??= found;
      if (found !== sign) return { sign: '', parts: [] };
      parts.push(code.slice(from, i));
      i += m[0].length - 1;
      from = i + 1;
    }
  }
  return sign && { sign, parts: [...parts, code.slice(from)] };
}

// "Question.find({ … }).lean()" → [{ name: 'Question' }, { name: 'find', args: '{ … }' }, { name: 'lean', args: '' }]
function linksOf(code) {
  const out = [];
  let i = 0;
  while (i < code.length && out.length < 40) {
    const space = /^\s*/.exec(code.slice(i, i + 200))[0].length;
    i += space;
    if (i >= code.length) break;
    if (code[i] === '[' || code[i] === '(') {
      const end = closing(code, i);
      if (end < 0) return null;
      const inner = code.slice(i + 1, end).trim();
      if (code[i] === '(') { if (!out.length || out.at(-1).args !== undefined) return null; out.at(-1).args = inner; } else out.push({ name: /^["'`]?([\w$]+)["'`]?$/.exec(inner)?.[1] ?? '' });
      i = end + 1;
      continue;
    }
    const m = /^(?:(?:\?\.|\.|->|::)\s*)?(\$?[\w$]+)(?:\s*<[^<>()]{0,80}>(?=\())?/.exec(code.slice(i, i + 160));
    if (!m || (out.length && !/^(?:\?\.|\.|->|::)/.test(m[0]))) {
      if (code.startsWith('?.', i)) { i += 2; continue; }
      return null;
    }
    out.push({ name: m[1] });
    i += m[0].length;
  }
  return out;
}
