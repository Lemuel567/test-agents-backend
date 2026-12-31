// Parts of an app that must fit together, although they stand in different files: what a file hands out and what others ask for,
// names in addresses, models that point to each other, settings, and servers that never read what the pages send.
import { shorten } from '../js/ast.js';
import { findNextSlips } from './next-pages.js';
import { findMissingValues } from './ejs-values.js';
import { findMissingViews } from './views.js';

const SCRIPT = /^(?:javascript|typescript)$/;
const isScript = (f) => SCRIPT.test(f.lang) && !f.isTest && !/\.d\.[mc]?ts$/.test(f.path);

export default {
  id: 'fitting',
  surface: 'Whether the parts of the app fit together',
  fields: ['reliability'],
  notApplicable: 'The app has no JavaScript or TypeScript code.',
  isBuiltOnOthers: true, // It compares what the checks before it found out.
  applies: (project) => project.files.some(isScript) && (project.facts?.size ?? 0) > 0,

  async run({ project, report }) {
    findMissingNames(project, report);
    findLooseRouters(project, report);
    findWrongParams(project, report);
    findWrongModels(project, report);
    findUnreadSettings(project, report);
    findUnreadBodies(project, report);
    findMissingViews(project, report);
    findMissingValues(project, report);
    findNextSlips(project, report);
  },
};

// ---- import { Card } from './Card.jsx', where Card.jsx only has a default export

// Everything a file hands out, also what it only passes on: { names, kind } or null when that is not certain
function handedOut(project, path, seen = new Set()) {
  const out = project.facts.get(path)?.handsOut;
  if (!out?.isKnown || seen.has(path) || seen.size > 40) return null;
  seen.add(path);
  const names = new Set(out.names);
  for (const module of out.from) {
    const next = project.resolveImport(path, module);
    const more = next && isScript(next) ? handedOut(project, next.path, seen) : null;
    if (!more) return null;
    for (const n of more.names) if (n !== 'default') names.add(n);
  }
  return { names, kind: out.kind };
}

function findMissingNames(project, report) {
  for (const [path, f] of project.facts) {
    const file = project.byPath.get(path);
    if (!file || file.isTest || file.isExample || file.isBuilt) continue;
    const told = new Set();
    for (const { module, name, line, isUnused } of f.asksFor ?? []) {
      const there = project.resolveImport(path, module);
      if (!there || !isScript(there) || there.path === path || there.isBuilt) continue;
      const has = handedOut(project, there.path);
      if (!has || has.names.has(name) || (name === '*' && has.kind !== 'none')) continue;
      if (has.kind === 'commonjs' && name === 'default') continue; // The whole file is the default.
      const key = `${there.path} ${name}`;
      if (told.has(key)) continue;
      told.add(key);
      const from = there.path.split('/').at(-1);
      const others = [...has.names].filter((n) => n !== 'default');
      const how = has.kind === 'none' ? `${from} hands out nothing. It needs ${/\brequire\s*\(/.test(there.text) || name === '*' ? 'module.exports = …' : 'an export'}`
        : name === 'default' ? `${from} has no default export${others.length ? `. Write import { ${others[0]} } from …` : ''}`
          : `${from} does not hand out "${shorten(name, 40)}"${has.names.has('default') && !others.length ? `. Write import ${shorten(name, 40)} from …` : ''}`;
      // With require(), a missing name is just empty. The app only fails when something uses it.
      if (isUnused) report({
        rule: 'broken-import', file: path, line, certainty: 'confirmed', severity: 'low', note: `${how}, and nothing uses the name here`,
        title: 'A file asks for something that does not exist, but does not use it',
        why: 'Nothing breaks yet. It looks like something that was planned and never written, or like a leftover.',
        fix: 'Write the missing part and use it, or remove the name from this line.',
        example: "// controllers/users.js\nexports.removeUser = async (req, res) => { … };\n\n// routes/users.js\nrouter.delete('/:id', protect, removeUser);",
      });
      else report({
        rule: 'broken-import', file: path, line, certainty: 'confirmed', note: how,
        title: 'A file asks another one for something that it does not hand out',
        why: 'The name is missing in the other file. The app stops when it loads, or the value is empty and the code fails as soon as it uses it.',
        fix: 'Use the same name in both files. Something with "export default" is imported without curly brackets, and everything else with them.',
        example: "// Card.jsx\nexport default function Card() { … }\n\n// App.jsx\nimport Card from './Card.jsx'",
      });
    }
  }
}

// ---- A file with addresses that nobody connects with the server

const LOADS_BY_ITSELF = /\breaddir(?:Sync)?\(|\bglob(?:Sync|by)?\(|autoload|auto-?load|require\((?!\s*['"`])|import\((?!\s*['"`\/])|\brequire-?[dD]ir|consign|express-load|fileRouter|FileRouter/;
function findLooseRouters(project, report) {
  if (!/\bexpress\(|\bnew (?:Koa|Hono)\(/.test(project.codeText) || LOADS_BY_ITSELF.test(project.codeText)) return;
  const loose = new Map();
  for (const r of project.routes ?? []) {
    if (r.reached !== false || !r.file || !r.path) continue;
    (loose.get(r.file) ?? loose.set(r.file, []).get(r.file)).push(r);
  }
  for (const [path, routes] of loose) {
    const f = project.facts.get(path);
    const file = project.byPath.get(path);
    if (!f || !file || file.isTest || file.isExample || routes.length !== (project.routes ?? []).filter((r) => r.file === path).length) continue;
    if (!/\bRouter\(\s*|new Router\(/.test(file.text) || f.handsOut?.kind === 'none') continue;
    const isAsked = [...project.facts].some(([other, x]) => other !== path && x.imports.some((i) => project.resolveImport(other, i.source)?.path === path));
    const [first] = routes;
    report({ rule: 'route-never-reached', file: path, line: first.line, certainty: isAsked ? 'confirmed' : 'likely', note: `${isAsked ? 'Another file imports it, but never uses it' : 'No file connects it with the server'}, so ${routes.length === 1 ? `${first.method} ${first.path} does` : `its ${routes.length} addresses do`} not exist` });
  }
}

// ---- useParams().id, where the route is /items/:itemId

function findWrongParams(project, report) {
  const pages = [...project.facts].filter(([path]) => !project.byPath.get(path)?.isTest).map(([, f]) => f.pages).filter(Boolean);
  if (!pages.some((p) => p.hasRouter) || pages.some((p) => p.isOpen || p.linkProps.some((x) => x.startsWith('route:')))) return;
  const paths = pages.flatMap((p) => p.routes.map((r) => r.path));
  if (!paths.length || paths.some((p) => p.includes('**'))) return;
  const known = new Set(paths.flatMap((p) => [...p.matchAll(/:(\w+)/g)].map((m) => m[1])));
  for (const [path, f] of project.facts) {
    const file = project.byPath.get(path);
    if (!file || file.isTest || !/react-router|wouter|vue-router/.test(file.text)) continue;
    const wrong = (f.asksParams ?? []).find((a) => a.name !== '*' && !known.has(a.name));
    if (wrong) report({ rule: 'wrong-param', file: path, line: wrong.line, certainty: 'confirmed', note: `No route has ":${shorten(wrong.name, 30)}"${known.size ? `. They have ${[...known].slice(0, 4).map((k) => `":${shorten(k, 30)}"`).join(', ')}` : ''}`, fix: 'Use the same name in the route and in the page.', example: '<Route path="/items/:id" element={<Item />} />\n\nconst { id } = useParams()' });
  }
}

// ---- ref: 'user', where the model is called "User"

function findWrongModels(project, report) {
  if (!/\bmongoose\b/.test(project.codeText)) return;
  const models = new Set();
  const refs = [];
  let isOpen = false;
  for (const [path, f] of project.facts) {
    if (project.byPath.get(path)?.isTest) continue;
    for (const name of f.models ?? []) {
      if (name) models.add(name);
      else isOpen = true; // model(name, schema)
    }
    for (const r of f.refs ?? []) refs.push({ file: path, ...r });
  }
  if (!models.size) return;
  for (const { file, line, name } of refs) {
    if (models.has(name)) continue;
    const near = [...models].find((m) => m.toLowerCase().replace(/s$/, '') === name.toLowerCase().replace(/s$/, ''));
    if (!near && isOpen) continue;
    if (!/\bpopulate\(|\$lookup|autopopulate/.test(project.codeText)) continue;
    report({ rule: 'will-crash', file, line, certainty: near ? 'confirmed' : 'likely', note: near ? `It points to "${name}", but the model is called "${near}"` : `No model is called "${name}"`, title: 'A model points to another one under the wrong name', why: 'As soon as the app wants to load the linked entries, Mongoose stops with the error "Schema has not been registered for model".', fix: 'Write the name exactly as in mongoose.model(), with the same capital letters.', example: "mongoose.model('User', userSchema)\n\nauthor: { type: Schema.Types.ObjectId, ref: 'User' }" });
  }
}

// ---- Settings in .env that nothing reads

const READS_SETTINGS = /\bdotenv|--env-file|loadEnvFile|env_file|\benvFile|@nestjs\/config|\b(?:next|nuxt|vite|react-scripts|astro|remix|gatsby|wrangler|netlify|vercel|serverless|firebase|expo|quasar|rsbuild|parcel|turbo|nx|bunx?|deno|env-cmd|dotenvx|foreman|heroku|direnv|strapi|adonis|redwood|blitz|sails|feathers|directus|keystone|medusa|payload)\b|(?:source|\.|export)\s+\.env|config\(\s*\{\s*path/;
const NOT_OURS = /^(?:NODE_ENV|PORT|HOST|HOSTNAME|PWD|HOME|PATH|USER|SHELL|CI|DEBUG|TZ|LANG|TERM|npm_\w+|VERCEL\w*|RENDER\w*|RAILWAY\w*|AWS_\w+|GITHUB_\w+|DYNO)$/;
function findUnreadSettings(project, report) {
  const settings = project.all.find((f) => /^\.env(?:\.(?:example|sample|template|dist|local|development))?$/.test(f.name)) ?? null;
  const isListed = project.hasPackage('dotenv');
  if (!settings && !isListed) return;
  const elsewhere = project.all.filter((f) => /^(?:package\.json|[Dd]ockerfile.*|(?:docker-)?compose.*\.ya?ml|Procfile|Makefile|.*\.sh|ecosystem\.config\.\w+|nodemon\.json|\.nvmrc|\.envrc|vercel\.json|netlify\.toml)$/.test(f.name));
  // The word in a list of packages alone loads nothing.
  const texts = elsewhere.map((f) => (f.name === 'package.json' ? f.text.replace(/"(?:dotenv|dotenv-\w+)"\s*:\s*"[^"]*"/g, ' ') : f.text)).join('\n');
  if (READS_SETTINGS.test(`${project.codeText}\n${texts}`)) return;
  const written = settings ? new Set([...settings.text.matchAll(/^[ \t]*(?:export[ \t]+)?([A-Z][A-Z\d_]*)[ \t]*=/gm)].map((m) => m[1])) : null;
  for (const file of project.files) {
    if (!isScript(file) || /\.config\.\w+$/.test(file.name)) continue;
    for (const [i, text] of file.lines.entries()) {
      const name = /\bprocess\.env\.([A-Z][A-Z\d_]*)\b/.exec(text)?.[1];
      if (!name || NOT_OURS.test(name) || (written && !written.has(name))) continue;
      report({ rule: 'settings-not-loaded', file: file.path, line: i + 1, certainty: isListed ? 'confirmed' : 'likely', note: `${name} stays empty. ${isListed ? 'The package "dotenv" is installed, but no file loads it' : `Nothing loads ${settings.name.startsWith('.env.') ? '.env' : settings.name}`}` });
      return;
    }
  }
}

// ---- Servers that never read what people send

const READER = /\bexpress\s*\.\s*(?:json|urlencoded|text|raw)\s*\(|\bbody-?[pP]arser\b|\bmulter\b|formidable|busboy|express-fileupload|raw-body|getRawBody|co-body|koa-body|multiparty|\breq(?:uest)?\.on\(\s*['"`]data|\b(?:json|urlencoded)\s*\}\s*=\s*require\(\s*['"`]express|import\s*(?:\w+\s*,\s*)?\{[^}]*\b(?:json|urlencoded)\b[^}]*\}\s*from\s*['"`]express['"`]|for await\s*\(\s*const \w+ of req/;
const BODY = /\breq(?:uest)?\.body\b|\bbody\s*[,}][^\n=]{0,80}=\s*req(?:uest)?\s*[;\n]/;
function findUnreadBodies(project, report) {
  const { codeText } = project;
  if (!/\bexpress\s*\(\s*\)/.test(codeText) || /\b(?:NestFactory|createServer\(\s*\{|next\()/.test(codeText)) return;
  const servers = project.files.filter((f) => isScript(f) && /\breq(?:uest)?\b/.test(f.text));
  if (!READER.test(codeText)) {
    for (const f of servers) {
      const i = f.lines.findIndex((l) => BODY.test(l) && !/^\s*(?:\/\/|\*)/.test(l));
      if (i >= 0) return void report({ rule: 'body-not-read', file: f.path, line: i + 1, certainty: 'confirmed', note: 'Nothing on this server reads what is sent, so "req.body" is always empty. app.use(express.json()) is missing' });
    }
    return;
  }
  // app.use('/api', routes) above app.use(express.json())
  for (const [path, f] of project.facts) {
    const reads = f.uses.find((u) => !u.path && u.targets.some((t) => /^(?:express|bodyParser)\.json\(/.test(t.text ?? '')));
    if (!reads || project.byPath.get(path)?.isTest) continue;
    for (const u of f.uses) {
      if (u.router !== reads.router || u.line >= reads.line) continue;
      const to = u.targets.map((t) => (t.module ? project.resolveImport(path, t.module) : null)).find((x) => x && project.facts.get(x.path)?.routes.some((r) => /^(?:POST|PUT|PATCH)$/.test(r.method)));
      if (!to || !BODY.test(to.text) || READER.test(to.text)) continue;
      report({ rule: 'body-not-read', file: path, line: u.line, certainty: 'confirmed', note: `express.json() only comes in line ${reads.line}. The addresses in ${to.path.split('/').at(-1)} get an empty "req.body"` });
      break;
    }
  }
  // <form action="/names" method="post">, and the server only reads JSON
  if (/\burlencoded\b|\bmulter\b|formidable|busboy|express-fileupload|\bbodyParser\s*\(\s*\)/.test(codeText)) return;
  const posts = new Set((project.routes ?? []).filter((r) => r.method === 'POST' && r.reached !== false).map((r) => r.path));
  for (const page of project.files) {
    if (!/^(?:html|template)$/.test(page.lang) || /\bpreventDefault\b|\bhtmx\b|\bhx-post\b/.test(page.text)) continue;
    for (const m of page.text.matchAll(/<form\b[^>]*>/gi)) {
      const action = /\baction\s*=\s*["']([^"'<{]+)["']/i.exec(m[0])?.[1]?.replace(/[?#].*$/, '');
      if (!/\bmethod\s*=\s*["']?post/i.test(m[0]) || !action || !posts.has(action) || /\bonsubmit\b/i.test(m[0])) continue;
      report({ rule: 'body-not-read', file: page.path, line: page.text.slice(0, m.index).split('\n').length, certainty: 'confirmed', note: `A form sends its fields in another way than JSON, and the server of ${action} only reads JSON`, fix: 'Let the server read forms, too: app.use(express.urlencoded({ extended: false })).', example: 'app.use(express.json())\napp.use(express.urlencoded({ extended: false }))' });
      return;
    }
  }
}
