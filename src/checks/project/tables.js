// How the database tables are made: two accounts with the same email address, money in types that round, links without an index, and code that empties everything.
import { MONEY_NAME } from '../names.js';
import { closing, replaceComments, splitArguments, withoutComments } from '../text/reading.js';

const plain = (name) => (name ?? '').replace(/^[\s"'`[:]+|["'`\]\s]+$/g, '').split('.').at(-1).replace(/^["'`[]+/, '');
export const key = (name) => plain(name).toLowerCase().replace(/_/g, '');
export const singular = (name) => key(name).replace(/ies$/, 'y').replace(/(ss|us)$/, '$1').replace(/([^su])s$/, '$1');
const ACCOUNTS = /^(?:app|auth|site|shop|my|tbl)?(?:user|account|customer|member|admin|student|teacher|employee|client|patient|seller|buyer|login|person)(?:account|login|model|data|info|entity)?$/;
const ROUNDS = /^(?:float\d*|double(?:\s*precision)?|real)\b/i;
const PASSWORDS = ['password', 'passwordhash', 'hashedpassword', 'encryptedpassword', 'passworddigest', 'passwd', 'pass', 'pwd', 'hash'];

// How many letters fit into a column: VARCHAR(50), String(80), length: 60, max_length=128
const ROOM = /\b(?:n?(?:var)?char(?:acter)?2?(?:\s+varying)?|string|unicode)\s*\(\s*(?:["']\w+["']\s*,\s*)?(?:length\s*=\s*)?(\d+)\s*[),]|\b(?:max_?length|length|size)\s*[=:]\s*(\d+)|@db\.\w*Char\((\d+)\)|\b(?:MaxLength|StringLength)\((\d+)/i;
const roomIn = (text) => { const m = ROOM.exec(text); return m ? Number(m.slice(1).find(Boolean)) : null; };
// How long the hash of a password is
const HASHES = [
  [/\bPASSWORD_ARGON2|\bargon2\b|\bArgon2PasswordEncoder\b/i, 97, 'Argon2'],
  [/\bpassword_hash\s*\((?![^;]{0,200}ARGON2)/, 60, 'password_hash()'],
  [/\bmake_password\s*\(/, 88, 'make_password()'],
  [/\bPasswordEncoderFactories\b|\bDelegatingPasswordEncoder\b/, 68, 'the password encoder'],
  [/\bPasswordHasher</, 84, 'PasswordHasher'],
  [/(?<![\w.])generate_password_hash\s*\([^)\n]*pbkdf2/, 103, 'generate_password_hash()'],
  [/(?<![\w.])generate_password_hash\s*\((?![^)\n]*pbkdf2)/, 162, 'generate_password_hash()'],
  [/\bbcrypt(?:js)?\b(?!\w*[-_]\w*strategy)|\bBCrypt\w*\b/i, 60, 'bcrypt'],
];

// Every table that some file describes: { name, columns: Map(key → { name, type, unique, index, link, line }), file, line, auto, code }.
// auto: the database makes an index for every link by itself. code: the text that describes the columns. isSql: from a CREATE TABLE. isUnclear: some columns could not be read
export function tablesOf(project) {
  const tables = [];
  const extras = []; // Indexes that are set somewhere else: { table, columns, unique }
  for (const file of project.files) {
    if (file.isTest || file.isExample || file.text.length > 600_000) continue;
    const read = READERS[file.lang];
    if (read) read(file, (t) => tables.push({ file: file.path, ...t }), (x) => extras.push(x), project);
    if (file.lang !== 'sql' && /\bcreate\s+table\b/i.test(file.text)) readSql(file, (t) => tables.push({ file: file.path, ...t }), (x) => extras.push(x));
  }
  for (const x of extras) for (const t of tables) if (singular(t.name) === singular(x.table)) mark(t, x);
  return tables;
}

function mark(table, { columns, unique, isBound }) {
  if (isBound) {
    const own = table.columns.get(key(columns[0]));
    if (own) own.isBound = true;
    return;
  }
  if (unique && columns.length > 1) for (const c of columns) { const own = table.columns.get(key(c)); if (own) own.pair = columns; }
  const first = table.columns.get(key(columns[0]));
  if (!first) return;
  first.index = true;
  if (unique && columns.length === 1) first.unique = true;
}

const READERS = {
  sql: (file, add, extra) => readSql(file, add, extra),
  schema: readPrisma,
  javascript: readScript,
  typescript: readScript,
  python: readPython,
  php: readLaravel,
  ruby: readRails,
  java: readJava,
  kotlin: readJava,
  csharp: readDotnet,
  go: readGorm,
};

// --- SQL ---
function readSql(file, add, extra) {
  const blank = (m) => m.replace(/[^\n]/g, ' ');
  // In code, the text can be joined from several parts: "CREATE TABLE users (" + "id INTEGER, " + …
  const written = file.lang === 'sql' ? file.text : file.text.replace(/(["'`])\s*[+.]\s*\1|(["'])[ \t]*\\?\r?\n[ \t]*\2/g, blank);
  const text = replaceComments(written, /--[^\n]*/g, blank);
  const isMysql = /ENGINE\s*=|AUTO_INCREMENT|\bmysql/i.test(file.text);
  const cols = (list) => splitArguments(list).map((c) => plain(c.replace(/\(\d+\)|\s+(?:asc|desc)\b/gi, '')));
  for (const m of text.matchAll(/\bcreate\s+table\s+(?:if\s+not\s+exists\s+)?([\w."'`[\]]+)\s*\(/gi)) {
    const open = m.index + m[0].length - 1;
    const end = closing(text, open);
    if (end < 0) continue;
    const columns = new Map();
    const table = { name: plain(m[1]), columns, line: file.lineAt(m.index), auto: isMysql, isSql: true, code: text.slice(open, end + 1) };
    let at = open + 1;
    const later = [];
    for (const part of splitArguments(text.slice(open + 1, end))) {
      const found = text.indexOf(part, at);
      const index = found < 0 ? at : found;
      at = index + part.length;
      const rule = /^(?:constraint\s+\S+\s+)?(primary\s+key|unique|foreign\s+key|(?:unique\s+)?(?:key|index)|check|exclude|fulltext)\b/i.exec(part);
      if (rule) {
        const inside = /\(([^()]*(?:\(\d+\)[^()]*)*)\)/.exec(part);
        if (/^foreign/i.test(rule[1])) later.push(() => { const c = columns.get(key(inside?.[1])); if (c) c.link = c.isBound = true; });
        else if (inside && !/^check|^exclude/i.test(rule[1])) later.push(() => mark(table, { columns: cols(inside[1]), unique: /^(primary|unique)/i.test(rule[1]) }));
        continue;
      }
      const c = /^(["'`[]?[\w$]+["'`\]]?)\s+([\s\S]+)$/.exec(part);
      if (c) columns.set(key(c[1]), { name: plain(c[1]), type: c[2], unique: /\bunique\b|\bprimary\s+key\b/i.test(c[2]), index: /\bunique\b|\bprimary\s+key\b/i.test(c[2]), link: /\breferences\b/i.test(c[2]), isBound: /\breferences\b/i.test(c[2]), room: roomIn(c[2]), line: file.lineAt(index) });
      else table.isUnclear = true;
    }
    for (const act of later) act();
    if (columns.size) add(table);
  }
  for (const m of text.matchAll(/\bcreate\s+(unique\s+)?index\b[^;(]*?\bon\s+(?:only\s+)?([\w."'`[\]]+)[^;(]*\(((?:[^();]|\([^();]*\))*)\)/gi)) extra({ table: plain(m[2]), columns: cols(m[3].replace(/\blower\(\s*([^()]+)\)/i, '$1')), unique: Boolean(m[1]) });
  for (const m of text.matchAll(/\balter\s+table\s+(?:only\s+)?([\w."'`[\]]+)([^;]*)/gi)) {
    for (const a of m[2].matchAll(/\badd\s+(?:constraint\s+\S+\s+)?foreign\s+key\b[^(,]*\(([^()]*)\)/gi)) extra({ table: plain(m[1]), columns: cols(a[1]), isBound: true });
    for (const a of m[2].matchAll(/\badd\s+(?:constraint\s+\S+\s+)?(primary\s+key|unique(?:\s+(?:key|index))?|key|index)\b[^(,]*\(([^()]*(?:\(\d+\)[^()]*)*)\)/gi)) extra({ table: plain(m[1]), columns: cols(a[2]), unique: /^(primary|unique)/i.test(a[1]) });
  }
}

// --- Prisma ---
function readPrisma(file, add) {
  const auto = /provider\s*=\s*"(mysql|mongodb)"/.test(file.text);
  for (const m of file.text.matchAll(/^model\s+(\w+)\s*\{([\s\S]*?)^\}/gm)) {
    const columns = new Map();
    const table = { name: m[1], columns, line: file.lineAt(m.index), auto, code: m[2] };
    const start = m.index + m[0].indexOf('{') + 1;
    for (const c of m[2].matchAll(/^[ \t]*(\w+)[ \t]+(\w+)([?\]\[]*)([^\n]*)$/gm)) if (!c[3].includes('[')) columns.set(key(c[1]), { name: c[1], type: c[2], unique: /@(unique|id)\b/.test(c[4]), index: /@(unique|id)\b/.test(c[4]), room: roomIn(c[4]), line: file.lineAt(start + c.index + c[0].search(/\S/)) });
    for (const c of m[2].matchAll(/@relation\([^)]*fields:\s*\[\s*(\w+)/g)) { const own = columns.get(key(c[1])); if (own) own.link = true; }
    for (const c of m[2].matchAll(/@@(unique|index|id)\(\s*(?:fields:\s*)?\[([^\]]*)\]/g)) mark(table, { columns: c[2].split(',').map((x) => x.replace(/\(.*$/, '').trim()), unique: c[1] !== 'index' });
    add(table);
  }
}

// --- Mongoose, Sequelize, TypeORM, Drizzle ---
function readScript(file, add, extra) {
  if (!/Schema\(|sequelize|DataTypes|@Entity\(|(?:pg|mysql|sqlite)Table\(/i.test(file.text)) return;
  const text = withoutComments(file.text, file.lang);
  const shape = (open, name, more = {}) => {
    const end = closing(text, open);
    if (end < 0) return;
    const columns = new Map();
    let at = open + 1;
    for (const part of splitArguments(text.slice(open + 1, end))) {
      const found = text.indexOf(part, at);
      const index = found < 0 ? at : found;
      at = index + part.length;
      const c = /^["']?(\w+)["']?\s*:\s*([\s\S]+)$/.exec(part);
      if (!c) continue;
      const isUnique = /\bunique\s*:(?!\s*false)|\.unique\(|\bprimaryKey\b/.test(c[2]);
      columns.set(key(c[1]), { name: c[1], type: /\b(FLOAT|DOUBLE|REAL)\b/.exec(c[2])?.[1] ?? /\b(real|doublePrecision|double|float)\(/.exec(c[2])?.[1]?.replace('P', ' p') ?? '', unique: isUnique, index: isUnique || /\bindex\s*:(?!\s*false)/.test(c[2]), link: /\breferences\b/.test(c[2]), ref: /\bref\s*:/.test(c[2]), room: more.mongo ? null : roomIn(c[2]), line: file.lineAt(index) });
    }
    if (columns.size) add({ name, columns, line: file.lineAt(open), auto: false, code: text.slice(open, end + 1), ...more });
    return end;
  };
  // const userSchema = new Schema({ … }), and mongoose.model('User', userSchema)
  for (const m of text.matchAll(/(?:\b(\w+)\s*(?::[^=\n]+)?=\s*)?new\s+(?:mongoose\.)?Schema\s*(?:<[^>(]*>)?\(\s*\{/g)) {
    const open = m.index + m[0].length - 1;
    const model = m[1] && new RegExp(`\\bmodel\\s*(?:<[^>(]*>)?\\(\\s*["'](\\w+)["']\\s*,\\s*${m[1]}\\b`).exec(text)?.[1];
    const name = model ?? (m[1] ?? '').replace(/_?schema$/i, '');
    if (name) shape(open, name, { mongo: true, auto: true });
    if (m[1]) for (const x of text.matchAll(new RegExp(`\\b${m[1]}\\.index\\(\\s*\\{([^}]*)\\}\\s*(?:,\\s*(\\{[^}]*\\}))?`, 'g'))) extra({ table: name, columns: x[1].split(',').map((c) => plain(c.split(':')[0])).filter(Boolean), unique: /unique\s*:\s*true/.test(x[2] ?? '') });
    if (m[1] && new RegExp(`\\b${m[1]}\\.plugin\\(\\s*(?:passportLocalMongoose|uniqueValidator)`).test(text)) for (const c of ['email', 'username']) extra({ table: name, columns: [c], unique: true });
  }
  for (const m of text.matchAll(/\.define\(\s*["'](\w+)["']\s*,\s*\{|\b(\w+)\.init\(\s*\{/g)) {
    const end = shape(m.index + m[0].length - 1, m[1] ?? m[2]);
    const rest = end ? text.slice(end, end + 1500) : '';
    for (const x of rest.matchAll(/\{[^{}]*\bfields\s*:\s*\[([^\]]*)\][^{}]*\}/g)) extra({ table: m[1] ?? m[2], columns: x[1].split(',').map(plain), unique: /unique\s*:\s*true/.test(x[0]) });
  }
  for (const m of text.matchAll(/\b(?:pg|mysql|sqlite)Table\(\s*["'](\w+)["']\s*,\s*\{/g)) {
    const end = shape(m.index + m[0].length - 1, m[1]);
    for (const x of (end ? text.slice(end, end + 1500) : '').matchAll(/\b(uniqueIndex|unique|index)\([^)]*\)\s*\.on\(([^)]*)\)/g)) extra({ table: m[1], columns: x[2].split(',').map(plain), unique: x[1] !== 'index' });
  }
  // @Entity() class User { @Column({ unique: true }) email: string }
  if (/@Entity\(/.test(text)) for (const m of text.matchAll(/@Entity\([^)]*\)([\s\S]{0,400}?)\bclass\s+(\w+)[^{]*\{/g)) {
    const open = m.index + m[0].length - 1;
    const end = closing(text, open);
    if (end < 0) continue;
    const columns = new Map();
    for (const c of text.slice(open + 1, end).matchAll(/((?:@\w+\((?:[^()]|\([^()]*\))*\)\s*){1,20})(?:(?:public|private|readonly)\s+)*(\w+)[?!]?\s*:\s*(\w+)/g)) {
      const isUnique = /unique\s*:\s*true|@PrimaryGeneratedColumn|@PrimaryColumn|@Index\([^)]{0,300}unique/.test(c[1]);
      columns.set(key(c[2]), { name: c[2], type: /["'](float\d?|double(?: precision)?|real)["']/i.exec(c[1])?.[1] ?? '', unique: isUnique, index: isUnique || /@Index\(/.test(c[1]), room: roomIn(c[1].replace(/@M(?:ax|in)Length\([^)]*\)/g, '')), line: file.lineAt(open + 1 + c.index) });
    }
    if (columns.size) add({ name: m[2], columns, line: file.lineAt(m.index), auto: false, code: text.slice(open, end + 1) });
    for (const x of m[1].matchAll(/@(Unique|Index)\(\s*(?:["']\w+["']\s*,\s*)?\[([^\]]*)\]([^)]*)\)/g)) extra({ table: m[2], columns: x[2].split(',').map(plain), unique: x[1] === 'Unique' || /unique\s*:\s*true/.test(x[3]) });
  }
}

// --- Django and SQLAlchemy ---
function readPython(file, add, extra) {
  if (!/models\.|Column\(|mapped_column\(|SQLModel/.test(file.text)) return;
  const text = withoutComments(file.text, 'python');
  const parts = [...text.matchAll(/^class\s+(\w+)\s*\(([^()]*)\)\s*:/gm)];
  parts.forEach((m, i) => {
    if (!/Model|Base\b|DeclarativeBase|SQLModel/.test(m[2]) || /AbstractUser|AbstractBaseUser|ModelForm|ModelSerializer|ModelAdmin|BaseModel/.test(m[2])) return;
    const from = m.index + m[0].length;
    const body = text.slice(from, parts[i + 1]?.index ?? text.length).split(/^(?=\S)/m)[0];
    const columns = new Map();
    for (const c of body.matchAll(/^[ \t]+(\w+)[ \t]*(?::[^=\n]+)?=[ \t]*((?:\w+\.)*(?:Column|mapped_column|Field|\w+Field|ForeignKey))\(([\s\S]*?)\)[ \t]*$/gm)) {
      const isUnique = /\b(?:unique|primary_key)\s*=\s*True/.test(c[3]);
      const type = /FloatField$/.test(c[2]) ? 'float' : /^\s*(?:["']\w+["']\s*,\s*)?(?:\w+\.)*(Float|REAL|DOUBLE\w*|Double)\b/.exec(c[3])?.[1] ?? '';
      columns.set(key(c[1]), { name: c[1], type, unique: isUnique, index: isUnique || /\bindex\s*=\s*True|db_index\s*=\s*True/.test(c[3]) || /models\./.test(c[2]), link: /ForeignKey\(/.test(c[3]), room: roomIn(`${c[2].split('.').at(-1)}(${c[3]})`), line: file.lineAt(from + c.index + c[0].search(/\S/)) });
    }
    if (columns.size) add({ name: m[1], columns, line: file.lineAt(m.index), auto: /mysql/i.test(file.text), code: body });
    for (const x of body.matchAll(/\b(UniqueConstraint|Index)\(([^)]*)\)/g)) { const cols = [...x[2].matchAll(/["'](\w+)["']/g)].map((c) => c[1]); extra({ table: m[1], columns: x[1] === 'Index' ? cols.slice(1) : cols.filter((c) => columns.has(key(c))), unique: x[1] === 'UniqueConstraint' || /unique\s*=\s*True/.test(x[2]) }); }
  });
}

// --- Laravel ---
function readLaravel(file, add, extra) {
  if (!/Blueprint\s+\$table/.test(file.text)) return;
  const text = withoutComments(file.text, 'php');
  for (const m of text.matchAll(/Schema::(create|table)\(\s*["'](\w+)["'][\s\S]*?\{/g)) {
    const open = m.index + m[0].length - 1;
    const end = closing(text, open);
    if (end < 0) continue;
    const body = text.slice(open + 1, end);
    const columns = new Map();
    for (const c of body.matchAll(/\$table->(\w+)\(\s*["'](\w+)["']([^;]*);/g)) {
      if (/^(unique|index|foreign|primary|dropColumn|dropUnique|renameColumn|dropIndex|dropForeign)$/.test(c[1])) {
        if (/^(unique|index)$/.test(c[1])) extra({ table: m[2], columns: [c[2]], unique: c[1] === 'unique' });
        continue;
      }
      const isUnique = /->unique\(/.test(c[3]);
      columns.set(key(c[2]), { name: c[2], type: /^(float|double)$/.test(c[1]) ? c[1] : '', unique: isUnique, index: isUnique || /->index\(|->constrained\(/.test(c[3]) || /^foreignIdFor/.test(c[1]), room: roomIn(c[0]), line: file.lineAt(open + 1 + c.index) });
    }
    for (const c of body.matchAll(/\$table->(unique|index)\(\s*\[([^\]]*)\]/g)) extra({ table: m[2], columns: c[2].split(',').map(plain), unique: c[1] === 'unique' });
    if (m[1] === 'create' && columns.size) add({ name: m[2], columns, line: file.lineAt(m.index), auto: true, code: body });
    else for (const c of columns.values()) if (ROUNDS.test(c.type)) add({ name: m[2], columns: new Map([[key(c.name), c]]), line: c.line, auto: true, isPart: true });
  }
}

// --- Rails ---
function readRails(file, add, extra, project) {
  if (!/create_table|add_index|add_column/.test(file.text)) return;
  // db/schema.rb holds the tables as they are now. The migrations tell how they came to be.
  if (/(^|\/)db\/migrate\//.test(file.path) && project.byPath.has(file.path.replace(/db\/migrate\/.*$/, 'db/schema.rb'))) return;
  const text = withoutComments(file.text, 'ruby');
  const names = (list) => [...list.matchAll(/[:"'](\w+)/g)].map((c) => c[1]);
  for (const m of text.matchAll(/^([ \t]*)create_table\s*\(?\s*[:"'](\w+)[^\n]*\bdo\s*\|(\w+)\|([\s\S]*?)^\1end\b/gm)) {
    const from = m.index + m[0].length - 'end'.length - m[4].length - m[1].length;
    const columns = new Map();
    for (const c of m[4].matchAll(new RegExp(`\\b${m[3]}\\.(\\w+)\\s*\\(?\\s*([^\\n]*)$`, 'gm'))) {
      if (c[1] === 'index') {
        extra({ table: m[2], columns: names(c[2].split(/,\s*(?:name|unique|using|where)\b/)[0]), unique: /unique:\s*true/.test(c[2]) });
        continue;
      }
      if (/^(timestamps|check_constraint)$/.test(c[1])) continue;
      const line = file.lineAt(from + c.index);
      for (const name of names(c[2].split(/,\s*\w+:/)[0])) {
        const full = /^(references|belongs_to)$/.test(c[1]) ? `${name}_id` : name;
        const isUnique = /unique:\s*true/.test(c[2]);
        columns.set(key(full), { name: full, type: /^(float|double)$/.test(c[1]) ? c[1] : '', unique: isUnique, index: isUnique || /index:(?!\s*false)/.test(c[2]) || (/^(references|belongs_to)$/.test(c[1]) && !/index:\s*false/.test(c[2])), link: /_id$/.test(full), line });
      }
    }
    if (columns.size) add({ name: m[2], columns, line: file.lineAt(m.index), auto: false });
  }
  for (const m of text.matchAll(/\badd_index\s*\(?\s*[:"'](\w+)["']?\s*,\s*(\[[^\]]*\]|[:"']\w+["']?)([^\n]*)/g)) extra({ table: m[1], columns: names(m[2]), unique: /unique:\s*true/.test(m[3]) });
}

// --- JPA, Entity Framework and GORM. Only the accounts matter here: wrong types for money are found in the code itself. ---
const fieldsOf = (text, open, pattern, file, read) => {
  const end = closing(text, open);
  const columns = new Map();
  if (end > 0) for (const c of text.slice(open + 1, end).matchAll(pattern)) { const { name, unique } = read(c); columns.set(key(name), { name, type: '', unique, index: unique, room: roomIn(c[0]), line: file.lineAt(open + 1 + c.index + c[0].search(/\S/)) }); }
  return columns;
};

function readJava(file, add, extra) {
  if (!/@(Entity|Document)\b/.test(file.text)) return;
  const text = withoutComments(file.text, 'java');
  for (const m of text.matchAll(/@(?:Entity|Document)\b([\s\S]{0,600}?)\bclass\s+(\w+)([^{(]*)([({])/g)) {
    const open = m.index + m[0].length - 1;
    const pattern = file.lang === 'java' ? /((?:@\w+(?:\((?:[^()]|\([^()]*\))*\))?\s*){0,20})(?:private|protected|public)\s+(?:final\s+)?[\w<>.[\]]+\s+(\w+)\s*(?:=[^;]*)?;/g : /((?:@(?:\w+:)?\w+(?:\((?:[^()]|\([^()]*\))*\))?\s*){0,20})(?:private\s+|lateinit\s+|override\s+)*(?:var|val)\s+(\w+)\s*:/g;
    const columns = fieldsOf(text, open, pattern, file, (c) => ({ name: c[2], unique: /unique\s*=\s*true|@(?:\w+:)?(?:Id|NaturalId|Unique\w*)\b/.test(c[1]) }));
    if (columns.size) add({ name: m[2], columns, line: file.lineAt(m.index), auto: true });
    for (const x of m[1].matchAll(/@UniqueConstraint\([^)]{0,300}?columnNames\s*=\s*[{[]?([^)}\]]*)|@Index\(([^)]{0,300}?unique\s*=\s*true[^)]{0,300})\)/g)) extra({ table: m[2], columns: (x[1] ?? /columnList\s*=\s*"([^"]*)"/.exec(x[2])?.[1] ?? '').split(',').map(plain).filter(Boolean), unique: true });
  }
}

function readDotnet(file, add, extra, project) {
  if (!/\bDbSet</.test(project.codeText)) return;
  const text = withoutComments(file.text, 'csharp');
  for (const m of text.matchAll(/((?:\[[^\]\n]{0,300}\]\s*){0,20})(?:public\s+)?(?:(?:sealed|partial)\s+){0,3}class\s+(\w+)\b[^{;]{0,500}\{/g)) {
    if (!new RegExp(`\\bDbSet<\\s*${m[2]}\\s*>`).test(project.codeText)) continue;
    const columns = fieldsOf(text, m.index + m[0].length - 1, /((?:\[[^\]\n]{0,300}\]\s*){0,20})public\s+(?:virtual\s+|required\s+)*[\w<>?.[\]]+\s+(\w+)\s*\{\s*get/g, file, (c) => ({ name: c[2], unique: /\[Key\b/.test(c[1]) }));
    if (columns.size) add({ name: m[2], columns, line: file.lineAt(m.index), auto: true });
    for (const x of m[1].matchAll(/\bIndex\(([^\n]*?)IsUnique\s*=\s*true/g)) extra({ table: m[2], columns: [...x[1].matchAll(/nameof\((?:\w+\.)?(\w+)\)|"(\w+)"/g)].map((c) => c[1] ?? c[2]), unique: true });
  }
  // modelBuilder.Entity<User>().HasIndex(u => u.Email).IsUnique(), and builder.HasIndex(…) in a class for one table.
  for (const x of text.matchAll(/\.(?:HasIndex|HasAlternateKey)\(([^;]*?)\)([^;]{0,200})/g)) {
    if (!/HasAlternateKey/.test(x[0]) && !/\.IsUnique\(\s*(?:true)?\s*\)/.test(x[0])) continue;
    const table = [...text.slice(0, x.index).matchAll(/\bEntity(?:TypeBuilder|TypeConfiguration)?<\s*(\w+)\s*>/g)].at(-1)?.[1];
    if (table) extra({ table, columns: [...x[1].matchAll(/\.(\w+)|"(\w+)"/g)].map((c) => c[1] ?? c[2]), unique: true });
  }
}

function readGorm(file, add) {
  if (!/\bgorm\b/.test(file.text)) return;
  const text = withoutComments(file.text, 'go');
  for (const m of text.matchAll(/\btype\s+(\w+)\s+struct\s*\{/g)) {
    const open = m.index + m[0].length - 1;
    const body = text.slice(open, closing(text, open) + 1);
    if (!/\bgorm\.Model\b|`[^`]*\bgorm:/.test(body)) continue;
    const columns = fieldsOf(text, open, /^[ \t]*(\w+)[ \t]+[*\w.[\]]+[ \t]*(`[^`]*`)?[ \t]*$/gm, file, (c) => ({ name: c[1], unique: /\b(unique|unique_?index|primary_?key)\b/i.test(c[2] ?? '') }));
    if (columns.size) add({ name: m[1], columns, line: file.lineAt(m.index), auto: true });
  }
}

// --- What the tables get wrong ---
const EMPTIES = [
  [/^(javascript|typescript)$/, /\.sync\(\s*\{[^{}]*\bforce\s*:\s*true/g, 'sync({ force: true }) throws all tables away first'],
  [/^(javascript|typescript|json)$/, /(?:(["'])dropSchema\1|(?<![\w"'])dropSchema)\s*:\s*true\b/g, 'dropSchema: true throws all tables away first'],
  [/^python$/, /^[ \t]*(?:\w+\.)*(?:metadata\.)?drop_all\(/gm, 'drop_all() throws all tables away'],
  [/^csharp$/, /\.EnsureDeleted(?:Async)?\(/g, 'EnsureDeleted() throws the database away'],
  [/^go$/, /\.Migrator\(\)\.DropTable\(|\.DropTableIfExists\(/g, 'All rows of these tables are thrown away'],
];
const RUNS_BY_HAND = /seed|migrat|script|reset|fixture|setup|init_?db|create_?(?:db|tables)|console|manage|cli\b|tools?\//i;

function emptiesIn(file) {
  if (file.isTest || file.isExample || RUNS_BY_HAND.test(file.path)) return null;
  for (const [lang, pattern, note] of EMPTIES) {
    if (!lang.test(file.lang)) continue;
    const code = file.lang === 'json' ? file.text : withoutComments(file.text, file.lang);
    const m = pattern[Symbol.matchAll](code).next().value;
    if (m) return { line: file.lineAt(m.index + m[0].search(/\S/)), note, isSure: !/\btest\b|NODE_ENV|FORCE|RESET|IsDevelopment|--\w+/i.test(code.slice(Math.max(0, m.index - 300), m.index)) };
  }
  return null;
}

// The one way in which the app hashes passwords, or null: { length, by, isSure }
function hashOf(project) {
  const code = project.codeText;
  if (/\b(?:md5|sha1|sha256|sha512)\s*\([^;\n]{0,60}pass/i.test(code) || project.files.some((f) => f.lang === 'sql' && /\b(?:modify|change|alter\s+column)\b[^;,]*\bpass/i.test(f.text))) return null;
  const found = HASHES.filter(([pattern]) => pattern.test(code));
  if (found.length !== 1) return null;
  const others = /mysql|mariadb|postgres|psycopg|\bpg\b|sqlserver|mssql|DATABASE_URL/i.test(code) || project.files.some((f) => f.lang === 'sql');
  if (/sqlite/i.test(code) && !others) return null; // SQLite does not count letters.
  let [[, length, by]] = found;
  if (length === 162 && /\bwerkzeug\s*[=~]=\s*(?:[01]\.|2\.[0-2]\b)/i.test(project.packageText)) length = 103; // Older versions made shorter ones.
  return { length, by, isSure: !/sqlite/i.test(code) && length !== 162 };
}
const TOO_SHORT = {
  title: 'The hashed passwords do not fit into the database',
  why: 'A hash always has the same length, no matter how short the password is. Some databases cut off what does not fit, and then nobody can log in. Others refuse it, and then nobody can sign up.',
  fix: 'Give the column room for 255 letters. That is enough for every kind of hash.',
  example: 'ALTER TABLE users MODIFY password VARCHAR(255) NOT NULL;',
};

const known = new WeakMap();
export const tablesIn = (project) => known.get(project) ?? known.set(project, tablesOf(project)).get(project);

export default {
  id: 'tables',
  surface: 'Database tables',
  fields: ['reliability', 'performance'],
  notApplicable: 'No file describes database tables.',
  applies: (project) => tablesIn(project).length > 0 || project.files.some((f) => emptiesIn(f)),

  async run({ project, report }) {
    const tables = tablesIn(project);
    for (const file of project.files) {
      const found = emptiesIn(file);
      if (found) report({ rule: 'database-emptied', file: file.path, line: found.line, certainty: found.isSure ? 'likely' : 'potential', note: found.note });
    }
    // The same table can be described more than once: in a migration and in a model.
    const isSet = (t, name, what) => tables.some((x) => singular(x.name) === singular(t.name) && x.columns.get(name)?.[what]);
    const told = new Set();
    const hash = hashOf(project);
    for (const t of tables) {
      for (const c of t.columns.values()) {
        if (MONEY_NAME.test(c.name) && ROUNDS.test(c.type)) report({ rule: 'money-rounding', file: t.file, line: c.line, certainty: 'likely', note: `"${c.name}" of ${t.name} is a ${c.type.split(/[\s(]/)[0].toLowerCase()}` });
        if (c.link && !t.auto && !c.index && key(c.name) !== `${singular(t.name)}id` && !isSet(t, key(c.name), 'index')) once(t, c, 'column-no-index', `"${c.name}" of ${t.name}`);
        if (t.mongo && c.ref && !c.index && !isSet(t, key(c.name), 'index') && new RegExp(`\\b${t.name}\\.(?:find|findOne|countDocuments|deleteMany|updateMany)\\(\\s*\\{\\s*["']?${c.name}\\b`).test(project.codeText)) once(t, c, 'column-no-index', `"${c.name}" of ${t.name}`);
      }
      const name = singular(t.name);
      if (!ACCOUNTS.test(name) || t.isPart || !PASSWORDS.some((p) => t.columns.has(p))) continue;
      const short = PASSWORDS.map((p) => t.columns.get(p)).find((c) => c?.room);
      if (hash && short && short.room < hash.length && !tables.some((x) => singular(x.name) === name && x.columns.get(key(short.name))?.room >= hash.length)) {
        once(t, short, 'login-never-works', `"${short.name}" of "${t.name}" has room for ${short.room} letters, but what ${hash.by} gives is ${hash.length} letters long`, hash.isSure ? 'confirmed' : 'likely', TOO_SHORT);
      }
      const by = ['email', 'emailaddress', 'mail', 'username', 'login'].map((n) => t.columns.get(n)).filter(Boolean);
      if (by.length && !by.some((c) => isSet(t, key(c.name), 'unique'))) once(t, by[0], 'email-not-unique', by[0].pair ? `Only ${by[0].pair.join(' and ')} together are unique in "${t.name}". The same "${by[0].name}" can still be used twice` : `Nothing in "${t.name}" stops two accounts with the same "${by[0].name}"`);
    }
    function once(t, c, rule, note, certainty = 'likely', more = {}) {
      const k = `${rule}|${singular(t.name)}|${key(c.name)}`;
      if (told.has(k)) return;
      told.add(k);
      report({ rule, file: t.file, line: c.line, certainty, note, ...more });
    }
  },
};
