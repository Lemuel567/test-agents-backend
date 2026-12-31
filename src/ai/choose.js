// Chooses which files an AI model reads. The most telling ones come first: who may do what, what is saved, and what people click on.
import { clean } from './clean.js';

const READ = /^(javascript|typescript|vue|svelte|astro|html|template|php|python|ruby|java|kotlin|go|rust|csharp|swift|dart|scala|sql|schema)$/;
const SETUP = /(?:^|\/)(?:package\.json|composer\.json|requirements\.txt|docker-compose[\w.-]*\.ya?ml|Dockerfile|Procfile|render\.yaml|vercel\.json|netlify\.toml|firebase\.json|application[\w-]*\.(?:properties|ya?ml)|appsettings\.json|web\.config|\.htaccess|[\w.-]*rules(?:\.json)?|\.env\.(?:example|sample|template))$/i;
const TOOLS = /(?:^|\/)(?:(?:vite|tailwind|postcss|eslint|babel|jest|vitest|webpack|rollup|metro|commitlint|prettier|svelte|cypress|playwright|next-sitemap|craco)[\w.-]*\.(?:[cm]?[jt]s|json)|[\w.-]+\.d\.ts|reportWebVitals\.\w+|setupTests\.\w+|manage\.py|wsgi\.py|asgi\.py|service-?worker\.js)$/i;
const PARTS_OF_OTHERS = /(?:^|\/)components\/ui\/|(?:^|\/)(?:locales?|i18n|lang|translations?|icons?|fonts?|themes?|styles?)\//i;
const WORDS = [
  [30, /auth|log-?in|sign-?(?:in|up)|regist|session|passw|admin|role|permission|guard|middleware|polic|protected|secur/i],
  [22, /pay|order|cart|checkout|invoice|wallet|transfer|booking|reserv|vote|ballot|exam|quiz|result|score|grade|mark|message|chat|upload|user|account|profile|member|student|patient/i],
  [14, /route|controller|api|service|handler|resolver|action|view|server|app|main|config|setting|db|database|connect|model|schema|entit|repositor|store|context|hook|function/i],
];
const DOES = /\breq(?:uest)?\.(?:body|query|params|form|args|json|files?|data|GET|POST|input)\b|\$_(?:POST|GET|REQUEST|FILES|SESSION|COOKIE)\b|@(?:Request|Get|Post|Put|Delete|Patch)\w*|\bfetch\(|\baxios\b|\$\.(?:ajax|post|get)\(|onSubmit|<form\b|\blocalStorage\b|\bjwt\b|\bbcrypt|\bpassword\b|\b(?:SELECT|INSERT INTO|UPDATE|DELETE FROM)\b|\.(?:save|create|findOne|findById|update\w*|delete\w*|insert\w*|execute|query)\(/g;

const sizeOf = (rows) => rows.reduce((n, r) => n + r.text.length + 1, 0);

function weightOf(file, endpoints) {
  if (/^readme/i.test(file.name)) return file.dir ? 0 : 60;
  let weight = Math.min(30, 3 * (endpoints.get(file.path) ?? 0)) + (endpoints.has(file.path) ? 30 : 0);
  for (const [points, re] of WORDS) if (re.test(file.path)) weight += points;
  weight += Math.min(30, 3 * (file.text.match(DOES)?.length ?? 0));
  if (SETUP.test(file.path)) weight += 15;
  if (/(?:^|\/)migrations?\//i.test(file.path)) weight -= 15;
  if (TOOLS.test(file.path)) weight -= 60;
  if (PARTS_OF_OTHERS.test(file.path)) weight -= 50;
  return weight;
}

const CHECKS_PEOPLE = /(?:auth|session|role|permission|guard|middleware|polic(?:y|ies)|protect|secur|config)[\w-]*\.\w+$|(?:^|\/)middlewares?\//i;

// README files say what an app is meant to do. Everything else in the docs only takes up room.
const isWanted = (file) => !file.isTest && !file.isExample && !file.isPacked && (READ.test(file.lang) || SETUP.test(file.path) || (!file.dir && /^readme\.(?:md|txt|rst)$/i.test(file.name)));

// Server first, then pages, and inside of that by folder, so that what belongs together stays together.
const isPage = (file) => /^(vue|svelte|astro|html|template)$/.test(file.lang) || /\.[jt]sx$/.test(file.path) || /(?:^|\/)(?:client|frontend|public|static|assets|pages|components)\//i.test(file.path);
const inOrder = (a, b) => Number(!/^readme/i.test(a.file.name)) - Number(!/^readme/i.test(b.file.name)) || Number(isPage(a.file)) - Number(isPage(b.file)) || a.file.path.localeCompare(b.file.path);

// room: how many characters fit into one question. most: how many parts there may be.
// Returns { parts: [[{ file, rows, isCut }]], read, all }.
export function chooseFiles(projects, { room, most }) {
  const people = new Map();
  const endpoints = new Map();
  for (const project of projects) for (const e of project.endpoints ?? []) endpoints.set(e.file, (endpoints.get(e.file) ?? 0) + 1);
  const wanted = projects.flatMap((project) => project.files.filter(isWanted).map((file) => ({ file, project, weight: weightOf(file, endpoints) })));
  // With equal weight, short files come first, so that more of them fit.
  wanted.sort((a, b) => b.weight - a.weight || a.file.text.length - b.file.text.length);
  const chosen = [];
  let left = room * most;
  for (const { file, project, weight } of wanted) {
    if (weight < -20 && chosen.length) break;
    let rows = clean(file, { secrets: (project.hidden.get(file.path) ?? []).map((h) => h.value), people });
    if (!rows.length) continue;
    // One very long file should not take the place of all others.
    const largest = Math.min(left, /^readme/i.test(file.name) ? 3000 : room / 2);
    let size = sizeOf(rows);
    const isCut = size > largest;
    if (isCut) {
      if (largest < 2000) continue;
      size = 0;
      rows = rows.filter((r) => (size += r.text.length + 1) <= largest);
      size = sizeOf(rows);
    }
    chosen.push({ file, rows, isCut, size, weight });
    left -= size;
  }
  let parts = divide(chosen, room);
  // Some files are in every part, so there can be one part too many. Then the least telling files are left out.
  while (parts.length > most) {
    chosen.sort((a, b) => b.weight - a.weight).splice(-Math.max(1, Math.round(chosen.length / 20)));
    parts = divide(chosen, room);
  }
  return { parts, read: chosen.length, all: wanted.length };
}

const together = (list) => list.reduce((n, c) => n + c.size, 0);

function divide(chosen, room) {
  const sorted = chosen.toSorted(inOrder);
  // Each part costs three questions, so a little too much still goes into one.
  if (together(chosen) <= room * 1.15) return sorted.length ? [sorted] : [];
  // Each part gets the short files that check who is logged in. Without them it looks as if nobody did.
  const shared = [];
  let forShared = room / 5;
  for (const c of chosen) {
    if (shared.length >= 6 || c.size > forShared || c.size > 8000 || isPage(c.file) || !CHECKS_PEOPLE.test(c.file.path)) continue;
    shared.push(c);
    forShared -= c.size;
  }
  const parts = [];
  const sharedSize = together(shared);
  const others = sorted.filter((c) => !shared.includes(c));
  const count = Math.ceil(together(others) / (room - sharedSize));
  const evenSize = sharedSize + together(others) / count;
  let part = null;
  let size = 0;
  for (const c of others) {
    if (!part || size + c.size > room || (parts.length < count && size + c.size / 2 > evenSize)) {
      part = [...shared];
      size = sharedSize;
      parts.push(part);
    }
    part.push(c);
    size += c.size;
  }
  return parts.map((p) => p.toSorted(inOrder));
}
