// Some servers forget their files: what an app keeps in a folder there is gone after the next restart.
import { parse } from 'yaml';

const HOSTS = /^(?:render\.ya?ml|Procfile|vercel\.json|netlify\.toml|fly\.toml|app\.ya?ml|railway\.(?:json|toml)|nixpacks\.toml)$/i;
const ADDRESS_NAME = String.raw`(?:DATABASE|DB|POSTGRES\w*|MYSQL\w*|PG|MONGO\w*|SQLALCHEMY\w*|SQLITE\w*)_?(?:URL|URI|HOST|DSN|CONNECTION\w*|STRING|PATH|FILE)\b`;
const DATABASE_ADDRESS = new RegExp(String.raw`\b${ADDRESS_NAME}|dj_database_url`, 'i');
// os.environ.get("DATABASE_URL"), process.env.DB_PATH, env('DB_HOST')
const READS_ADDRESS = new RegExp(String.raw`(?:environ(?:\.get)?\s*[[(]|getenv\(|process\.env\.|process\.env\[|\bconfig\(|\benv(?:\.\w+)?\(|\bENV(?:\.fetch)?\s*[[(]|EnvironmentVariable\(|\$\{)\s*["'\x60]?(?:\w+_)?${ADDRESS_NAME}|dj_database_url`, 'i');

// Which kind of server runs this file, as far as the project tells: { name, isSure, setsDatabase } or null. A disk that stays makes everything fine.
function serverOf(project, path) {
  const near = project.all.filter((f) => HOSTS.test(f.name) && !f.isExample && path.startsWith(f.path.slice(0, -f.name.length)));
  const found = near.map((f) => read(f, project)).filter(Boolean);
  return found.some((h) => h.keeps) ? null : found.find((h) => h.isSure) ?? found[0] ?? null;
}

function read(file, project) {
  const text = file.text ?? '';
  const of = (name, isSure, more) => ({ name, isSure, file: file.path, ...more });
  if (/^render/i.test(file.name)) {
    let services;
    try {
      services = [parse(text, { logLevel: 'silent' })?.services ?? []].flat();
    } catch {
      return null;
    }
    const apps = services.filter((s) => /^(?:web|worker|pserv)$/.test(s?.type) && !/^static/.test(s?.runtime ?? s?.env ?? ''));
    if (!apps.length) return null;
    return of('Render', true, { keeps: apps.some((s) => s.disk), setsDatabase: DATABASE_ADDRESS.test(text), listsSettings: apps.some((s) => s.envVars) });
  }
  if (/^Procfile$/i.test(file.name)) return /^[ \t]*web\s*:/m.test(text) ? of('a server with a Procfile, such as Heroku,', true, { setsDatabase: true }) : null;
  if (/^vercel/i.test(file.name)) return of('Vercel', /@vercel\/(?:node|python|next)|"functions"|"\/?api\/|\bdest(?:ination)?"\s*:\s*"[^"]*\.(?:py|[cm]?[jt]s)"/.test(text) || /"next"\s*:/.test(project.packageText));
  if (/^netlify/i.test(file.name)) return of('Netlify', /\bfunctions\b/.test(text));
  if (/^fly/i.test(file.name)) return of('Fly.io', true, { keeps: /^[ \t]*\[\[?mounts?\]?\]/m.test(text) });
  if (/^app\./i.test(file.name)) return /^[ \t]*runtime\s*:\s*(?:python|nodejs|php|ruby|java|go)\d*/m.test(text) ? of('Google App Engine', true) : null;
  return of('Railway', false); // A volume is added on their website, so the code does not show it.
}

// A database in a file. The first group of a pattern, if any, is the name of the file.
const DATABASE_FILES = [
  { langs: /^(?:python|config|env|json|yaml)$/, re: /\bsqlite(?:\+\w+)?:\/\/\/(?!:memory:|file::memory:)/i },
  { langs: /^python$/, re: /\b(?:aio)?sqlite3?\.connect\((?!\s*["']:memory:)|django\.db\.backends\.sqlite3|\bSqliteDatabase\((?!\s*["']:memory:)/ },
  { langs: /^(?:javascript|typescript)$/, when: /better-sqlite3|\bsqlite3\b|node:sqlite|bun:sqlite/, re: /\bnew\s+(?:\w+\.)?Database(?:Sync)?\((?!\s*["'`](?::memory:|["'`]))|\bfilename\s*:\s*["'`](?!:memory:)/ },
  { langs: /^(?:javascript|typescript)$/, re: /\bdialect\s*:\s*["']sqlite|\bclient\s*:\s*["'](?:better-)?sqlite3/ },
  { langs: /^schema$/, re: /\bprovider\s*=\s*"sqlite"/ },
  { langs: /^go$/, re: /\bsql\.Open\(\s*"sqlite3?"\s*,(?!\s*":memory:)|\bsqlite\.Open\((?!\s*":memory:)/ },
  { langs: /^(?:java|kotlin|config|yaml)$/, re: /\bjdbc:(?:sqlite:(?!:memory:)|h2:file:)/ },
  { langs: /^csharp$/, re: /\bUseSqlite\(/ },
  { langs: /^php$/, re: /\bnew\s+PDO\(\s*["']sqlite:(?!:memory:)|\bnew\s+SQLite3\((?!\s*["']:memory:)/ },
];
const WRITES = /\binsert\s+(?:or\s+\w+\s+)?into\b|\bupdate\s+[\w"'`[\]]+\s+set\b|\.(?:save|add|create|insert|upsert|bulk_create|persist|insertMany|createMany)\s*\(/i;
const OTHER_DATABASE = /\blibsql\b|turso|django\.db\.backends\.(?:postgresql|mysql)|dj_database_url|\benv\.db\(/i;
const FROM_SETTINGS = /environ|getenv|process\.env|import\.meta\.env|\bconfig\(|\benv\(|\bENV\[|Environment\.|Configuration/;
const ASIDE = /(?:^|\/)(?:scripts?|tools?|migrations?|seed(?:er)?s?|fixtures|notebooks?|examples?|docs?)\/|(?:^|[/_.-])(?:dev|develop(?:ment)?|local|tests?|testing|seed\w*)(?:[/_.-]|$)/i;

// Pictures and other files that people send in
const UPLOADS = [
  { langs: /^(?:javascript|typescript)$/, re: /\bmulter\(\s*\{[^{}]{0,200}\bdest\s*:|\bmulter\.diskStorage\(|\.mv\(\s*(?:[`"']|path\.|uploadPath|\w*[pP]ath)/ },
  { langs: /^python$/, re: /\b\w*(?:file|image|photo|picture|upload|avatar|img|pic)\w*\.save\(\s*(?:os\.path\.join|\w*(?:path|folder|dir)\w*|UPLOAD|app\.config)|\bmodels\.(?:Image|File)Field\(/i },
  { langs: /^php$/, re: /\bmove_uploaded_file\s*\(/ },
  { langs: /^java$/, re: /\.transferTo\(/ },
];
const CLOUD_FILES = /cloudinary|aws-sdk|multer-s3|boto3|django-storages|\bstorages\.backends|firebase|google-cloud[/-]storage|google\.cloud|supabase|@vercel\/blob|azure[-/.]storage|imagekit|uploadthing|minio|gridfs|\bS3Client\b|backblaze|dropbox/i;

export function findForgottenFiles(project, report) {
  if (!project.all.some((f) => HOSTS.test(f.name))) return;
  const tell = (file, index, server, certainty, more = {}) => report({ rule: 'data-lost-on-restart', file: file.path, line: file.lineAt(index), certainty, ...more, note: `${server.file} runs the app on ${server.name.replace(/,$/, '')}${more.note ?? ', where files do not stay'}` });
  const usual = project.files.filter((f) => !f.isTest && !f.isExample && !ASIDE.test(f.path));
  const code = project.codeText;

  if (!OTHER_DATABASE.test(code) && (WRITES.test(code) || /\bmodels\.Model\b/.test(code))) for (const file of usual) {
    const found = DATABASE_FILES.filter((d) => d.langs.test(file.lang) && (!d.when || d.when.test(file.text))).map((d) => d.re.exec(file.text)).find(Boolean);
    const server = found && serverOf(project, file.path);
    if (!server) continue;
    const line = file.lines[file.lineAt(found.index) - 1] ?? '';
    // os.environ.get("DATABASE_URL", "sqlite:///shop.db"): the server may give a better one.
    const isFallback = READS_ADDRESS.test(code) || FROM_SETTINGS.test(line);
    if (isFallback && server.setsDatabase) continue;
    tell(file, found.index, server, server.isSure && !isFallback ? 'likely' : 'potential');
    break;
  }

  if (!CLOUD_FILES.test(project.packageText) && !CLOUD_FILES.test(code)) for (const file of usual) {
    const found = UPLOADS.filter((d) => d.langs.test(file.lang)).map((d) => d.re.exec(file.text)).find(Boolean);
    const server = found && serverOf(project, file.path);
    if (!server) continue;
    tell(file, found.index, server, server.isSure ? 'likely' : 'potential', {
      title: 'Files that people upload are gone after the next restart', severity: 'medium',
      why: 'They are saved in a folder of the app. On this kind of server, such files disappear each time the app restarts, goes to sleep or gets an update. The pages then show broken pictures.',
      fix: 'Save uploads with a service for files, such as Cloudinary, Supabase Storage or Amazon S3, and keep only their addresses in the database. Or add a disk that stays, and save them there.',
      example: null,
    });
    break;
  }
}
