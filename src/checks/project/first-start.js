// What only shows when the app runs somewhere else than on the computer where it was written: missing tables, accounts that nobody has, addresses that begin with a folder, and packages that nobody lists.
import { pythonNames, STANDARD } from '../text/python-known.js';
import { shortened } from '../unfinished/words.js';
import { queriesIn, schemaOf } from './queries.js';
import { singular } from './tables.js';

const startsApp = (f) => /(?:^|\/)(?:Procfile|(?:docker-)?compose[\w.-]*\.ya?ml|render\.ya?ml|railway\.(?:json|toml)|fly\.toml|nixpacks\.toml)$/i.test(f.path);
const usual = (project) => project.files.filter((f) => !f.isTest && !f.isExample);

export default {
  id: 'running',
  surface: 'Whether the app also runs on another computer',
  fields: ['setup', 'reliability'],
  notApplicable: 'The app has no Python or PHP code and no file that starts it on a server.',
  applies: (project) => project.files.some((f) => /^(?:python|php|docker)$/.test(f.lang)) || project.all.some(startsApp),

  async run({ project, report, cannot }) {
    findDevelopmentServers(project, report);
    if (project.incomplete) return cannot?.('The app is too large to read all of it, so nobody can say what is missing');
    findFirstStart(project, report);
  },
};

function findFirstStart(project, report) {
  findMissingList(project, report);
  findTablesAtHome(project, report);
  if (project.files.some((f) => f.lang === 'php' && !f.isTest)) {
    findFolderNames(project, report);
    findEmptyLogins(project, report);
    findMissingTables(project, report);
  }
}

// ---- import flask, and no requirements.txt

const LISTS = /(?:^|\/)(?:[\w.-]*requirements[\w.-]*(?:\.(?:txt|in|pip))?|pyproject\.toml|setup\.(?:py|cfg)|Pipfile(?:\.lock)?|poetry\.lock|uv\.lock|environment[\w.-]*\.ya?ml|conda[\w.-]*\.ya?ml|pdm\.lock|constraints\.txt)$|(?:^|\/)requirements\//i;
function findMissingList(project, report) {
  const python = usual(project).filter((f) => f.lang === 'python');
  if (!python.length || [...project.paths].some((p) => LISTS.test(p)) || project.all.some((f) => /\bpip3?\s+install\s+(?!-r\b|--upgrade\s+pip\b)[a-z]/i.test(f.text) && /docker|\.sh$|\.ya?ml$|readme|\.md$/i.test(f.path))) return;
  // One small helper in an app of another language is not the app.
  const code = usual(project).filter((f) => f.isCode && f.lang !== 'css');
  if (python.length * 3 < code.length && !python.some((f) => /^(?:app|main|manage|server|wsgi|asgi|run|bot)\.py$/.test(f.name))) return;
  const own = new Set(project.files.filter((f) => f.lang === 'python').flatMap((f) => f.path.replace(/\.py$/, '').split('/')));
  const found = new Map();
  for (const f of python) {
    for (const { name, line } of pythonNames(f)) if (!STANDARD.has(name) && !own.has(name) && !found.has(name)) found.set(name, { file: f.path, line });
  }
  if (!found.size) return;
  const [[, first]] = found;
  const names = [...found.keys()];
  report({ rule: 'no-package-list', file: first.file, line: first.line, certainty: 'confirmed', note: `The code uses ${names.slice(0, 5).join(', ')}${names.length > 5 ? ` and ${names.length - 5} more` : ''}` });
}

// ---- if __name__ == '__main__': db.create_all(), which a real server never runs

const MAKES_TABLES = /\bcreate_all\s*\(|\bcreate_tables\s*\(|\bcreate\s+table\b/i;
const IS_APP = /=\s*(?:flask\.)?(?:Flask|FastAPI|Quart|Sanic|Starlette|Bottle)\s*\(/;
function findTablesAtHome(project, report) {
  const python = usual(project).filter((f) => f.lang === 'python');
  if (!python.some((f) => IS_APP.test(f.text)) || !python.some((f) => MAKES_TABLES.test(f.text))) return;
  // "flask db upgrade" and other tools make them on the server.
  if ([...project.paths].some((p) => /(?:^|\/)(?:migrations|alembic)\/|(?:^|\/)alembic\.ini$/.test(p)) || project.all.some((f) => (startsApp(f) || f.lang === 'docker' || /\.sh$/.test(f.path)) && /\bpython3?\s+(?:-m\s+)?[\w./]+|\bcreate_all\b|\binit[-_]db\b/.test(f.text))) return;
  const parts = python.map((f) => ({ f, ...partsOf(f) }));
  // The functions that make the tables: def init_db(): db.create_all()
  const makers = new Set(parts.flatMap(({ functions }) => functions.filter((fn) => MAKES_TABLES.test(fn.text)).map((fn) => fn.name)));
  if (parts.some(({ functions }) => functions.some((fn) => makers.has(fn.name) && (fn.isMarked || /^(?:create|make|build|get)_?app|factory|lifespan|startup/i.test(fn.name))))) return;
  const makes = (text) => /\bcreate_all\s*\(|\bcreate_tables\s*\(/.exec(text) ?? (makers.size ? new RegExp(`(?<![\\w.])(?:\\w+\\.)?(?:${[...makers].join('|')})\\s*\\(`).exec(text) : null) ?? /\bcreate\s+table\b/i.exec(text);
  // Anywhere else, it may well run on the server too.
  if (parts.some(({ first, functions }) => makes(first) || functions.some((fn) => !makers.has(fn.name) && makes(fn.text)))) return;
  for (const { f, atHome } of parts) {
    const found = atHome && IS_APP.test(f.text) && /\.run\s*\(/.test(atHome.text) ? makes(atHome.text) : null;
    if (!found) continue;
    report({ rule: 'no-database-setup', file: f.path, line: f.lineAt(atHome.at + found.index), certainty: 'likely', note: `${shortened(found[0].replace(/\s*\($/, '()'), 40)} only runs with "python ${f.name}"`, title: 'The tables are only made on your own computer',
      why: 'A real server such as gunicorn loads the app without the part under if __name__ == "__main__". There, the first page that needs the database stops with "no such table".',
      fix: 'Make the tables where the app itself is made, or with a command that you run once on the server.', example: 'app = Flask(__name__)\ndb.init_app(app)\nwith app.app_context():\n    db.create_all()' });
    return;
  }
}

// What runs when the file is loaded, its functions, and the part under if __name__ == '__main__':
function partsOf(file) {
  const functions = [];
  let first = '';
  let atHome = null;
  let inside = null; // { indent, add(line) }
  let isMarked = false;
  let at = 0;
  for (const line of file.lines) {
    const code = line.replace(/^(\s*)#.*$/, '$1');
    const indent = code.search(/\S/);
    if (inside && indent >= 0 && indent <= inside.indent && !/^\s*[)\]}]/.test(code)) inside = null;
    const def = inside ? null : /^\s*(?:async\s+)?def\s+(\w+)/.exec(code);
    if (def) {
      const fn = { name: def[1], text: '', isMarked };
      functions.push(fn);
      inside = { indent, add: (t) => { fn.text += t; } };
    } else if (!inside && /^if\s+__name__\s*==\s*["']__main__["']/.test(code)) {
      atHome = { at, text: '' };
      inside = { indent: 0, add: (t) => { atHome.text += t; } };
    }
    if (indent >= 0) isMarked = /^\s*@/.test(code);
    if (inside) inside.add(`${line}\n`); else first += `${code}\n`;
    at += line.length + 1;
  }
  return { functions, first, atHome };
}

// ---- header('Location: /my-school/index.php'), where "my-school" is only the folder on one computer

const ROOTED = /\b(?:href|src|action)\s*=\s*(["'])\/([\w][\w .%-]*)\/([^"'<>?#${}]*)|\bLocation:\s*()\/([\w][\w .%-]*)\/([^"'<>?#${}]*)|\blocation(?:\.href)?\s*=\s*(["'])\/([\w][\w .%-]*)\/([^"'<>?#${}]*)/gi;
function findFolderNames(project, report) {
  if (project.all.some((f) => /(?:^|\/)(?:\.htaccess|web\.config|nginx[\w.-]*\.conf|[\w.-]*vhosts?\.conf)$/i.test(f.path) && /RewriteBase\s+\/\w|\balias\b|\blocation\s+\/\w/i.test(f.text)) || project.hasPackage('laravel-mix') || /laravel\/framework|symfony\/|slim\/slim|codeigniter4/i.test(project.packageText)) return;
  const folders = new Set([...project.paths].flatMap((p) => p.toLowerCase().split('/').slice(0, -1)));
  const files = new Map();
  for (const p of project.paths) files.set(p.toLowerCase(), p);
  const found = new Map();
  for (const f of usual(project)) {
    if (!/^(?:php|html|javascript)$/.test(f.lang)) continue;
    for (const m of f.text.matchAll(ROOTED)) {
      const folder = decode(m[2] ?? m[5] ?? m[8]).trim();
      const rest = decode(m[3] ?? m[6] ?? m[9] ?? '');
      if (!folder || folders.has(folder.toLowerCase()) || /^(?:assets|static|cdn|images?|img|css|js|api|public|storage|uploads?|wp-\w+)$/i.test(folder)) continue;
      // Only when the rest is a page of this app: /my-school/login.php, and there is a login.php
      const target = rest.replace(/^\/+/, '').toLowerCase();
      if (!/\.(?:php|html?|css|js|png|jpe?g|svg|gif)$/.test(target) || ![...files.keys()].some((p) => p === target || p.endsWith(`/${target}`))) continue;
      const own = found.get(folder) ?? found.set(folder, { count: 0, file: f.path, line: f.lineAt(m.index), rest }).get(folder);
      own.count++;
    }
  }
  const [first] = [...found].sort((a, b) => b[1].count - a[1].count);
  if (first) report({ rule: 'works-only-in-folder', file: first[1].file, line: first[1].line, certainty: 'likely', note: `"/${shortened(first[0], 40)}/" stands in ${first[1].count === 1 ? 'an address' : `${first[1].count} addresses`}, but the app has no such folder` });
}
const decode = (text) => { try { return decodeURIComponent(text ?? ''); } catch { return text ?? ''; } };

// ---- A login that reads a table which nothing ever fills

const ACCOUNTS = /^(?:tbl|app|sys)?(?:admin(?:istrator)?|user|account|login|staff|teacher|librarian|manager|employee|member|customer|student)(?:login|account|user|detail|info|tbl|s)?$/;
function findEmptyLogins(project, report) {
  const schema = schemaOf(project);
  if (!schema) return;
  const words = project.all.map((f) => f.text);
  for (const f of usual(project)) {
    if (f.lang !== 'php' || !/\$_SESSION\b/.test(f.text) || !/\$_POST\b/.test(f.text)) continue;
    for (const { text, line } of queriesIn(f)) {
      const m = /^\s*select\b[^;]*?\bfrom\s+[`"[]?(\w+)[`"\]]?[^;]*?\bwhere\b/i.exec(text);
      const table = m && schema.tables.get(m[1].toLowerCase());
      if (!table?.columns || !ACCOUNTS.test(singular(table.name)) || ![...table.columns.keys()].some((c) => /pass|pwd/.test(c))) continue;
      const near = f.lines.slice(line - 1, line + 40).join('\n');
      if (!/pass/i.test(near) || !/\$_SESSION\s*\[/.test(near)) continue;
      // Any place that puts something in: code, SQL, a guide
      const fills = new RegExp(`\\b(?:insert\\s+(?:ignore\\s+)?into|replace\\s+into|copy)\\s+[\`"\\[]?(?:\\w+[\`"\\]]?\\.[\`"\\[]?)?${table.name}\\b|\\binsert\\w*\\(\\s*['"]${table.name}['"]`, 'i');
      if (words.some((w) => fills.test(w)) || words.some((w) => /\binsert\s+into\s+["'`]?\s*(?:\$|["'`]\s*\.\s*\$|\{\$)/i.test(w))) continue;
      report({ rule: 'nobody-can-log-in', file: f.path, line, certainty: 'confirmed', note: `The login reads "${table.name}", but nothing in the app ever puts an account in it` });
      return;
    }
  }
}

// ---- Queries, but nothing says which tables there are

const MAKES = /\bcreate\s+table\b|\bSchema::create\(|\bcreateTable\(|\bphinx\b|\bdoctrine\/(?:orm|migrations)|\billuminate\/database|CREATE\s+DATABASE/i;
function findMissingTables(project, report) {
  if (project.all.some((f) => MAKES.test(f.text)) || [...project.paths].some((p) => /\.(?:sql|sqlite3?|db|dump|mwb)(?:\.\w+)?$/i.test(p)) || /wordpress|joomla|drupal/i.test(project.packageText)) return;
  if (project.files.some((f) => /\bWP_Query\b|\bwp_enqueue_|\bdefined\(\s*'ABSPATH'/.test(f.text))) return;
  const tables = new Set();
  let first = null;
  for (const f of usual(project)) {
    if (f.lang !== 'php') continue;
    for (const { text, line } of queriesIn(f)) {
      const m = /^\s*(?:select\b[^;]*?\bfrom|insert\s+into|update|delete\s+from)\s+[`"[]?([a-z_]\w*)/i.exec(text);
      if (!m || /^(?:information_schema|dual|set|where)$/i.test(m[1])) continue;
      tables.add(m[1].toLowerCase());
      first ??= { file: f.path, line };
    }
  }
  if (first) report({ rule: 'no-database-setup', ...first, certainty: 'confirmed', note: `The code uses ${tables.size === 1 ? 'the table' : `${tables.size} tables:`} ${[...tables].slice(0, 6).map((t) => `"${t}"`).join(', ')}${tables.size > 6 ? ' …' : ''}` });
}

// ---- CMD ["npm", "run", "dev"]

const FOR_DEVELOPERS = [
  [/\b(?:npm|yarn|pnpm|bun)\s+(?:run\s+)?(?:dev|develop|start:dev|serve:dev)\b/, 'node'],
  [/\b(?:npx\s+)?nodemon\b/, 'node'],
  [/\b(?:npx\s+)?(?:vite|next\s+dev|nuxt\s+dev|ng\s+serve|react-scripts\s+start|vue-cli-service\s+serve|webpack-dev-server|webpack\s+serve)(?!\s+(?:build|preview))\b/, 'node'],
  [/\bmanage\.py\s+runserver\b|\bdjango-admin\s+runserver\b/, 'django'],
  [/\bflask\s+(?:--\S+\s+)*run\b/, 'flask'],
  [/\bfastapi\s+dev\b|\buvicorn\b[^\n]*\s--reload\b/, 'fastapi'],
  [/\bartisan\s+serve\b|\bphp\s+-S\s/, 'php'],
];
const BETTER = {
  node: '# package.json: "build" makes the pages, "start" runs the finished app\nRUN npm run build\nCMD ["npm", "start"]',
  django: 'CMD ["gunicorn", "shop.wsgi", "--bind", "0.0.0.0:8000"]',
  flask: 'CMD ["gunicorn", "app:app", "--bind", "0.0.0.0:8000"]',
  fastapi: 'CMD ["uvicorn", "main:app", "--host", "0.0.0.0", "--port", "8000"]',
  php: 'FROM php:8.4-apache\nCOPY . /var/www/html',
};
const IS_LOCAL = /(?:^|[/._-])(?:dev|development|local|test|testing|override|debug|example|sample)(?:[/._-]|$)/i;

function findDevelopmentServers(project, report) {
  for (const f of project.all) {
    if (f.isTest || f.isExample || IS_LOCAL.test(f.path)) continue;
    const command = f.lang === 'docker' ? lastCommand(f) : /(?:^|\/)Procfile$/i.test(f.path) ? commandOf(f, /^[ \t]*web[ \t]*:[ \t]*(.+)$/m) : /(?:^|\/)render\.ya?ml$/i.test(f.path) ? commandOf(f, /^[ \t-]*startCommand[ \t]*:[ \t]*(.+)$/m) : /(?:^|\/)(?:railway|fly|nixpacks)\.(?:json|toml)$/i.test(f.path) ? commandOf(f, /["']?(?:startCommand|cmd|app)["']?\s*[:=]\s*["']([^"'\n]+)["']/) : null;
    if (!command) continue;
    const found = FOR_DEVELOPERS.find(([pattern]) => pattern.test(command.text)) ?? ownStart(project, f, command.text);
    if (!found) continue;
    report({ rule: 'development-server', file: f.path, line: command.line, certainty: f.lang === 'docker' && project.all.some((x) => /(?:docker-)?compose[\w.-]*\.ya?ml$/i.test(x.path)) ? 'likely' : 'confirmed', note: shortened(command.text, 80), example: BETTER[found[1]] });
  }
}
// "npm start", and package.json says "start": "nodemon server.js"
function ownStart(project, file, command) {
  const script = /^(?:npm|yarn|pnpm|bun)\s+(?:run\s+)?(start|serve)\b/.exec(command)?.[1];
  const says = script && project.packageFor(file.path)?.json?.scripts?.[script];
  return says ? FOR_DEVELOPERS.find(([pattern]) => pattern.test(says)) ?? null : null;
}
function commandOf(file, pattern) {
  const m = pattern.exec(file.text);
  return m ? { text: m[1].trim(), line: file.lineAt(m.index + m[0].indexOf(m[1])) } : null;
}
// Only the last part of a Dockerfile is what runs in the end, and only its last command counts.
function lastCommand(file) {
  const from = [...file.text.matchAll(/^[ \t]*FROM\b.*$/gim)].at(-1);
  if (!from || /\bAS\s+(?:dev|development|local|test)\w*/i.test(from[0])) return null;
  const m = [...file.text.slice(from.index).matchAll(/^[ \t]*(?:CMD|ENTRYPOINT)[ \t]+((?:[^\n\\]|\\[^\n]|\\\n)+)/gim)].at(-1);
  if (!m) return null;
  return { text: m[1].replace(/\\\n/g, ' ').replace(/^\[|\]\s*$/g, '').replace(/["']\s*,\s*["']/g, ' ').replace(/^\s*["']|["']\s*$/g, '').trim(), line: file.lineAt(from.index + m.index + m[0].search(/\S/)) };
}
