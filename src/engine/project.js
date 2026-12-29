// The app being checked, held in memory. Nothing from it is ever run or written to disk.
import semver from 'semver';
import { replaceComments } from '../checks/text/reading.js';
import { cutEndless } from './endless.js';
import { CODE_LANGUAGES, isExamplePath, isTestPath, LANGUAGE_NAMES, languageOf, languageOfFirstLine, notHandWritten, TRANSLATIONS, unreadLanguage } from './files.js';
import { createIgnore } from './gitignore.js';
import { createResolver } from './resolve.js';

// public/assets/libs/tinymce/package.json belongs to a library, not to the app.
const IN_LIBRARIES = /(^|\/)(?:assets|public|static|resources|webapp|webcontent|web|www\w*|webroot|js|dist|themes?)\/(?:[^/]+\/)*?(?:libs?|plugins?|vendors?|third-?party)\/[^/]+\//i;

export class SourceFile {
  #lines = null;
  #starts = null;

  // text: what is in the file. With isMade, it was put together by SENTINEL and stays as it is.
  constructor(path, text, { isMade = false } = {}) {
    this.path = path;
    // Lines end with \r\n on Windows. All checks expect \n.
    Object.assign(this, isMade ? { text, data: [], gaps: [] } : cutEndless(text.includes('\r') ? text.replace(/\r\n?/g, '\n') : text));
    this.lang = languageOf(path);
    if (this.lang === 'other' && text.startsWith('#!') && !/\.\w+$/.test(path)) this.lang = languageOfFirstLine(text);
    if (this.lang === 'other' && (/\.inc$/i.test(path) ? /<\?php\b/i : /^\s*<\?php\b/i).test(text)) this.lang = 'php'; // includes/database.inc
    this.isTest = isTestPath(path);
    this.isExample = isExamplePath(path);
    this.isCode = CODE_LANGUAGES.has(this.lang);
  }

  get name() {
    return this.path.slice(this.path.lastIndexOf('/') + 1);
  }

  get dir() {
    const cut = this.path.lastIndexOf('/');
    return cut < 0 ? '' : this.path.slice(0, cut);
  }

  get lines() {
    this.#lines ??= this.text.split(/\r\n|\r|\n/);
    return this.#lines;
  }

  // 1-based line number of a position in the text.
  lineAt(offset) {
    if (!this.#starts) {
      this.#starts = [0];
      for (const m of this.text.matchAll(/\r\n|\r|\n/g)) this.#starts.push(m.index + m[0].length);
    }
    let low = 0;
    let high = this.#starts.length - 1;
    while (low < high) {
      const mid = (low + high + 1) >> 1;
      if (this.#starts[mid] <= offset) low = mid;
      else high = mid - 1;
    }
    return low + 1;
  }

  // The number an editor shows for a line, also when empty lines above it were left out.
  shownLine(line) {
    return this.gaps.reduce((n, gap) => (this.lineAt(gap.index) <= line ? n + gap.count : n), line);
  }
}

const PACKAGE_LISTS = /(^|\/)(pom\.xml|build\.gradle(\.kts)?|libs\.versions\.toml|[^/]+\.(cs|fs|vb)proj|Directory\.Packages\.props|packages\.config|go\.mod|Gemfile|composer\.json|requirements[\w.-]*\.txt|pyproject\.toml|Pipfile)$/i;

function parseJson(text) {
  try {
    return JSON.parse(text.replace(/^\uFEFF/, ''));
  } catch {
    return null;
  }
}

// Every language with its lines, the most used one first. A shell script is not read, but is no program either.
function countLanguages(files) {
  const languages = new Map();
  for (const f of files) {
    const known = LANGUAGE_NAMES[f.lang];
    const name = known ?? (f.lang === 'other' ? unreadLanguage(f.path, f.text) : null);
    if (!name) continue;
    const entry = languages.get(name) ?? { name, lines: 0, isRead: Boolean(known) && f.lang !== 'shell' };
    entry.lines += f.path.endsWith('.ipynb') ? linesInNotebook(f.text) : f.lines.filter((l) => l.trim()).length;
    languages.set(name, entry);
  }
  return [...languages.values()].filter((l) => l.lines > 0).sort((a, b) => b.lines - a.lines);
}

// Only the code that somebody typed. The rest of the file is what it printed.
function linesInNotebook(text) {
  const cells = parseJson(text)?.cells;
  return Array.isArray(cells) ? cells.filter((c) => c?.cell_type === 'code').flatMap((c) => [c.source].flat().join('').split('\n')).filter((l) => l.trim()).length : 0;
}

export class Project {
  #code = null;
  #lists = null;
  #answers = new Map();
  #resolve = null;
  #languages = null;
  hidden = new Map(); // path → the passwords that a check met there, as { line, value }

  // texts: { path, text }. For what a live site hands out, also: url, isBuilt (a packed script that was made readable again), isPacked (the script as it came), isLive (a page), isMade.
  // packages: name → version, when no package.json lists them
  constructor({ name, origin, texts, assets = [], copies = [], copied = [], copiedFiles = new Map(), skippedFolders = [], notes = [], incomplete = false, packages = null }) {
    this.name = name;
    this.origin = origin;
    this.assets = assets;
    this.skippedFolders = skippedFolders;
    this.skippedFiles = [];
    this.notes = notes;
    this.incomplete = incomplete; // True when the app was too large to read completely.
    this.all = [];
    this.files = [];
    // select2.js next to select2.min.js came from somebody else, unless a package.json shows that the smaller one is made here.
    const given = new Set([...texts, ...assets].map((f) => f.path));
    const makers = [...given].filter((p) => /(^|\/)package\.json$/.test(p) && !IN_LIBRARIES.test(p)).map((p) => p.slice(0, -'package.json'.length));
    const hasTools = (p) => makers.some((dir) => p.startsWith(dir));
    // public/js/plugins/slider/package.json: the whole folder came from somebody else.
    const strangers = [...given].filter((p) => /(^|\/)(?:package\.json|bower\.json|LICEN[CS]E(?:\.\w+)?)$/i.test(p) && IN_LIBRARIES.test(p)).map((p) => p.slice(0, p.lastIndexOf('/') + 1));
    const isStranger = (p) => /\.(?:m?js|cjs|css)$/i.test(p) && strangers.some((dir) => p.startsWith(dir));
    const hasTwin = (p) => /\.(?:js|css)$/i.test(p) && given.has(p.replace(/\.(\w+)$/, '.min.$1')) && !hasTools(p);
    for (const { path, text, url = null, isBuilt = false, isPacked = false, isLive = false, isMade = false } of texts) {
      const file = new SourceFile(path, text, { isMade: isMade || isBuilt || isPacked });
      if (url) Object.assign(file, { url, isBuilt, isPacked, isLive, isTest: false, isExample: false });
      const reason = isPacked ? 'compressed file' : isBuilt || isLive ? null : copiedFiles.get(path) ?? notHandWritten(path, file.text, hasTools(path)) ?? (hasTwin(path) || isStranger(path) ? 'copy of a library' : null);
      this.all.push(file);
      if (reason === TRANSLATIONS) file.text = ''; // Thousands of them would fill the memory of a small server.
      if (reason) this.skippedFiles.push({ path, reason });
      else this.files.push(file);
    }
    // Well-known libraries in folders that are left out otherwise. Only their version matters.
    this.copies = copies.map(({ path, text }) => new SourceFile(path, text));
    this.copied = copied; // Libraries and systems for PHP that were put into the app by hand. See copied.js.
    this.byPath = new Map(this.all.map((f) => [f.path, f]));
    this.paths = new Set([...this.byPath.keys(), ...assets.map((a) => a.path)]);
    this.isIgnored = createIgnore(this.all.filter((f) => f.name === '.gitignore'));
    this.packages = this.files
      .filter((f) => f.name === 'package.json')
      .map((file) => ({ file, dir: file.dir, json: parseJson(file.text) }))
      .filter((p) => p.json && typeof p.json === 'object' && !Array.isArray(p.json))
      .sort((a, b) => a.dir.length - b.dir.length);
    if (packages && !this.packages.length) this.packages.push({ file: new SourceFile('package.json', '{}'), dir: '', json: { dependencies: packages } });
    this.byUrl = new Map(this.files.filter((f) => f.url).map((f) => [f.url, f.path]));
  }

  // Where an import leads: { kind, path?, actual? }. See resolve.js.
  resolve(from, module) {
    this.#resolve ??= createResolver(this);
    return this.#resolve(from, module);
  }

  resolveImport(from, module) {
    const found = this.resolve(from, module);
    return (found.kind === 'file' && this.byPath.get(found.path)) || null;
  }

  // Any file that was read, for showing its lines.
  fileAt(path) {
    return this.byPath.get(path) ?? this.copies.find((f) => f.path === path) ?? null;
  }

  // The report blanks out this value wherever it shows these lines, for whatever reason.
  hideInReport(path, line, value) {
    (this.hidden.get(path) ?? this.hidden.set(path, []).get(path)).push({ line, value });
  }

  hiddenNear(path, line) {
    return (this.hidden.get(path) ?? []).filter((h) => Math.abs(h.line - line) <= 12).map((h) => h.value);
  }

  ofLanguage(...langs) {
    return this.files.filter((f) => langs.includes(f.lang));
  }

  // The package.json that applies to a file: the closest one above it.
  packageFor(path) {
    let best = null;
    for (const p of this.packages) if (p.dir === '' || path.startsWith(`${p.dir}/`)) best = p;
    return best;
  }

  dependenciesOf(pkg) {
    const j = pkg?.json ?? {};
    return { ...j.peerDependencies, ...j.optionalDependencies, ...j.devDependencies, ...j.dependencies };
  }

  hasPackage(...names) {
    return this.packages.some((p) => {
      const deps = this.dependenciesOf(p);
      return names.some((n) => Object.hasOwn(deps, n));
    });
  }

  // First number of the version range, such as 4 for "^4.18.2". Null when unknown.
  majorVersion(name, path = '') {
    const range = this.dependenciesOf(this.packageFor(path))[name] ?? this.packages.map((p) => this.dependenciesOf(p)[name]).find(Boolean);
    const m = /(\d+)(?:\.|$)/.exec(String(range ?? ''));
    return m ? Number(m[1]) : null;
  }

  // Whether the version on the package list starts below another one: "^4.17.4" is older than "4.17.12".
  isOlder(name, than, path = '') {
    const range = this.dependenciesOf(this.packageFor(path))[name] ?? this.packages.map((p) => this.dependenciesOf(p)[name]).find(Boolean);
    const version = semver.coerce(String(range ?? ''));
    return Boolean(version && semver.lt(version, than));
  }

  // Code without its comments, for questions about the app as a whole.
  get codeText() {
    this.#code ??= this.files
      .filter((f) => f.isCode && !f.isTest)
      .map((f) => (/^(python|ruby|shell)$/.test(f.lang) ? f.text.replace(/^[ \t]*#.*$/gm, '') : replaceComments(f.text, /^[ \t]*\/\/.*$|\s\/\/ .*$/gm, () => '')))
      .join('\n');
    return this.#code;
  }

  // The package lists of all languages but JavaScript, as one text.
  get packageText() {
    return this.packageTextFor('');
  }

  // The same, but only the lists that apply to one file: those in the closest folder above it that has any.
  packageTextFor(path) {
    this.#lists ??= this.all.filter((f) => !f.isTest && PACKAGE_LISTS.test(f.path)).map((f) => ({ dir: f.path.slice(0, f.path.lastIndexOf('/') + 1), text: f.text }));
    const above = path ? this.#lists.filter((l) => path.startsWith(l.dir)) : [];
    const closest = Math.max(...above.map((l) => l.dir.length));
    return (above.length ? above.filter((l) => l.dir.length === closest) : this.#lists).map((l) => l.text).join('\n');
  }

  ask(name, question) {
    if (!this.#answers.has(name)) this.#answers.set(name, question(this.codeText));
    return this.#answers.get(name);
  }

  // Whether passwords are turned into slow hashes anywhere.
  get hashesPasswords() {
    return this.ask('hash', (code) => /\b(bcrypt|bcryptjs|argon2?|scrypt|pbkdf2)\w*\.\w+\(|\.hash(Sync)?\(|scrypt(Sync)?\(|pbkdf2(Sync)?\(|password_hash\(|make_password|generate_password_hash|set_password|create_user\(|Hash::make|(?<!NoOp)PasswordEncoder\b|PasswordHasher|Rfc2898DeriveBytes|\bUserManager<|has_secure_password|(?:BCrypt|Argon2|SCrypt)::Password|bcrypt\.GenerateFromPassword|pwd_context|auth\.(signUp|createUser)|createUserWithEmailAndPassword|better-auth|NextAuth/i.test(code));
  }

  // The same, or a function of the app with such a name: Password(text).get_hashed_password()
  get hashesSomehow() {
    return this.hashesPasswords || this.ask('own hash', (code) => /(?<!def )(?<!function )\b\w*(?:hash(?:ed)?_?pass|pass(?:word|wd)?_?hash|(?:encrypt|encode|digest)(?:ed)?_?pass)\w*\s*\(/i.test(code));
  }

  // Whether password hashes are left out when users are read from the database.
  get hidesPasswords() {
    return this.ask('hide', (code) => /passw\w*['"]?\s*:\s*\{[^}]*select:\s*false|toJSON[\s\S]{0,400}passw|delete\s+\w+\.passw|omit:\s*\{\s*passw|defaultScope[\s\S]{0,80}passw/i.test(code));
  }

  // Whether records hold fields that give power or money, such as a role or a balance.
  get hasPowerFields() {
    return this.ask('power', (code) => /\b(role|roles|isAdmin|is_admin|admin|balance|credits?|isVerified|is_verified|permissions?|isPremium|plan)\b['"]?\s*[:=]\s*(\{|\[|String|Boolean|Number|DataTypes|Column|models?\.|Enum|Sequelize|Schema|\w+\.(string|boolean|enum))/.test(code))
      || this.files.some((f) => f.lang === 'schema' && /\b(role|isAdmin|balance|credits)\b/.test(f.text));
  }

  languageStats() {
    this.#languages ??= countLanguages(this.files);
    return this.#languages;
  }
}
