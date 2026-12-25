// Docker, Docker Compose and GitHub Actions files.
import { isDefaultSecret, looksLikeSecret, SECRET_FIELD } from '../secret-shapes.js';
import { findStoppedJobs } from './stopped-jobs.js';

export const DATABASE_PORTS = { 5432: 'PostgreSQL', 3306: 'MySQL', 27017: 'MongoDB', 6379: 'Redis', 9200: 'Elasticsearch', 1433: 'SQL Server', 11211: 'Memcached', 5984: 'CouchDB', 9042: 'Cassandra', 26257: 'CockroachDB', 8086: 'InfluxDB' };
export const isCompose = (f) => /(^|\/)(docker-)?compose[\w.-]*\.ya?ml$/i.test(f.path);
// Passwords that everyone uses for the database on their own computer.
const PRACTICE = /^(postgres|mysql|mongo|root|admin|rootpassword|password\w*|example|changeme|dev\w*|test\w*)$/i;
export const isWorkflow = (f) => /(^|\/)\.github\/(workflows|actions)\/.*\.ya?ml$/i.test(f.path);

// Many start scripts begin as root, to prepare a disk, and then go on as an ordinary user.
const LEAVES_ROOT = /^[ \t]*exec[ \t]+(?:gosu|su-exec|setpriv|runuser|chpst|s6-setuidgid)[ \t]+(?!(?:root|0)\b)/m;

export default {
  id: 'containers',
  surface: 'Docker and automation files',
  fields: ['security', 'reliability', 'setup'],
  notApplicable: 'The app has no Docker or GitHub Actions files.',
  applies: (project) => project.files.some((f) => f.lang === 'docker' || isCompose(f) || isWorkflow(f)),

  async run({ project, report }) {
    // Kubernetes and Docker Compose can choose the user as well.
    const setsUser = project.files.some((f) => f.lang === 'yaml' && !f.isTest && (/^[ \t-]*(?:runAsNonRoot:[ \t]*true|runAsUser:[ \t]*[1-9])/m.test(f.text) || (isCompose(f) && /^[ \t]+user:[ \t]*["']?(?!root\b|0\b)[\w$]/m.test(f.text))));
    const starters = project.files.filter((f) => /(?:\.sh|entrypoint[\w-]*)$/i.test(f.path) && LEAVES_ROOT.test(f.text)).map((f) => f.name);
    for (const file of project.files) {
      if (file.isTest) continue;
      const hit = (rule, line, certainty, note, secrets) => report({ rule, file: file.path, line, certainty, note, secrets });
      if (file.lang === 'docker') readDockerfile(file, hit, setsUser, starters);
      else if (isCompose(file)) readCompose(file, hit);
      else if (isWorkflow(file)) {
        readWorkflow(file, hit);
        findStoppedJobs(file, hit);
      }
    }
  },
};

// Joins lines that end in a backslash. Returns { line, word, rest }.
function instructions(file) {
  const out = [];
  let open = null;
  file.lines.forEach((text, i) => {
    if (/^\s*#/.test(text) || (!text.trim() && !open)) return;
    const more = /\\\s*$/.test(text);
    const part = text.replace(/\\\s*$/, ' ');
    if (open) open.text += part;
    else open = { line: i + 1, text: part };
    if (!more) {
      const m = /^\s*(\w+)\s+([\s\S]*)$/.exec(open.text);
      if (m) out.push({ line: open.line, word: m[1].toUpperCase(), rest: m[2].trim() });
      open = null;
    }
  });
  return out;
}

// "postgres:${VERSION:-17}" with its settings filled in. A name that nobody explains becomes "$".
export const fillIn = (text, valueOf) => text.replace(/\$\{?(\w+)(?::?-([^}]*))?\}?/g, (_, name, fallback) => valueOf(name) ?? fallback ?? '$');

// The FROM lines of a Dockerfile, with its settings (ARG) filled in: { line, image, base, isGuess }.
// base: the earlier part of the file that it builds on, if any. isGuess: a setting came from another file.
export function imagesIn(file, list = instructions(file), settings = new Map()) {
  const args = new Map();
  const parts = new Map();
  const out = [];
  for (const { line, word, rest } of list) {
    if (word === 'ARG') args.set(rest.split('=')[0].trim(), rest.split('=')[1]?.trim().replace(/^["']|["']$/g, ''));
    if (word !== 'FROM') continue;
    const m = /^(?:--\S+\s+)*(\S+)(?:\s+as\s+(\S+))?/i.exec(rest);
    const own = fillIn(m?.[1] ?? '', (name) => args.get(name));
    const image = own.includes('$') ? fillIn(m[1], (name) => args.get(name) ?? settings.get(name)) : own;
    const found = { line, image, base: parts.get(image) ?? null, isGuess: image !== own };
    out.push(found);
    if (m?.[2]) parts.set(m[2], found);
  }
  return out;
}

function readDockerfile(file, hit, setsUser, starters) {
  const list = instructions(file);
  const images = new Map(imagesIn(file, list).map((x) => [x.line, x]));
  let from = null;
  for (const { line, word, rest } of list) {
    if (word === 'FROM') {
      from = images.get(line);
      const { image, base } = from;
      const tag = /@sha256:/.test(image) ? 'pinned' : /:([^/:]+)$/.exec(image)?.[1];
      if (!base && image !== 'scratch' && !image.includes('$') && (!tag || tag === 'latest')) hit('docker-latest', line, 'confirmed', tag ? image : `${image} has no version`);
    }
    if (word === 'USER' && from) from.user = rest.split(/[:\s]/)[0];
    if (word === 'ENV' || word === 'ARG') {
      for (const m of rest.matchAll(/([A-Za-z_]\w*)(?:=|\s+)("[^"]*"|'[^']*'|\S+)/g)) {
        const value = m[2].replace(/^["']|["']$/g, '');
        if (SECRET_FIELD.test(m[1].toLowerCase()) && looksLikeSecret(value, m[1])) hit('docker-secret', line, 'confirmed', `${m[1]} is written out`, [value]);
      }
    }
    // The last word is the place it is copied to.
    if (/^(COPY|ADD)$/.test(word) && rest.replace(/[[\]",]/g, ' ').trim().split(/\s+/).slice(0, -1).some((w) => /(^|\/)\.env(\.(local|production|prod))?$/.test(w))) hit('docker-secret', line, 'confirmed', 'The .env file is copied into the image');
  }
  if (!from) return;
  // The user stays the same as in the part that it builds on.
  let set = from;
  while (!set.user && set.base) set = set.base;
  const last = set.user ?? '';
  if ((last && !/^(root|0)$/.test(last)) || /nonroot|unprivileged|rootless/i.test(set.image)) return;
  if (starters.some((name) => file.text.includes(name)) || list.some((x) => /^(ENTRYPOINT|CMD)$/.test(x.word) && LEAVES_ROOT.test(`exec ${x.rest.replace(/^exec\s+|[[\]",]/g, '')}`))) return;
  if (setsUser) hit('docker-root', from.line, 'potential', 'Another file of the app chooses the user for its containers. Check that it does so for this one too');
  else hit('docker-root', from.line, last ? 'confirmed' : 'likely', last ? undefined : 'No USER line was found');
}

function readCompose(file, hit) {
  const isLocal = /(dev|local|override|test|debug)/i.test(file.name);
  const lines = file.lines;
  lines.forEach((text, i) => {
    if (/^\s*#/.test(text)) return;
    const line = i + 1;
    if (/^\s*privileged:\s*true/.test(text)) hit('compose-privileged', line, 'confirmed', 'privileged: true');
    if (/\/var\/run\/docker\.sock/.test(text) && !/:ro\b/.test(text)) hit('compose-privileged', line, 'likely', 'The Docker control socket is shared with the container');
    if (/^\s*(network_mode|pid):\s*["']?host/.test(text)) hit('compose-privileged', line, 'potential', text.trim());
    if (/^\s*-\s*["']?(SYS_ADMIN|ALL)["']?\s*$/.test(text) && lines.slice(Math.max(0, i - 5), i).some((l) => /cap_add/.test(l))) hit('compose-privileged', line, 'likely', `cap_add: ${text.trim().slice(1).trim()}`);
    const port = /^\s*-\s*["']?(?:(0\.0\.0\.0|\[::\]):)?(?:\$\{[^}]*\}|(\d+)):(\d+)(?:\/tcp)?["']?\s*(#.*)?$/.exec(text);
    if (port && DATABASE_PORTS[port[3]]) hit('compose-open-database', line, isLocal ? 'potential' : 'likely', `${DATABASE_PORTS[port[3]]} on port ${port[2] ?? port[3]}`);
    // JWT_SECRET: ${JWT_SECRET:-dev}
    const spare = /\$\{(\w+):?-([^}\n]{3,200})\}/.exec(text);
    if (spare && isDefaultSecret(spare[1], spare[2]) && !(/PASS/i.test(spare[1]) && PRACTICE.test(spare[2]))) hit('default-secret', line, isLocal ? 'potential' : 'likely', `Used when ${spare[1]} is missing`, [spare[2]]);
    const setting = /^\s*(?:-\s*)?["']?([A-Za-z_][\w.]*)["']?\s*[:=]\s*(["']?)([^"'#\s]{4,})\2\s*$/.exec(text);
    if (setting && SECRET_FIELD.test(setting[1].toLowerCase()) && looksLikeSecret(setting[3], setting[1]) && !PRACTICE.test(setting[3])) hit('docker-secret', line, isLocal ? 'potential' : 'likely', `${setting[1]} is written out`, [setting[3]]);
  });
}

function readWorkflow(file, hit) {
  const text = file.text;
  const strangers = /pull_request_target|workflow_run|issue_comment/.test(text);
  let inRun = false;
  let runIndent = 0;
  file.lines.forEach((l, i) => {
    if (/^\s*#/.test(l)) return;
    const line = i + 1;
    const indent = l.length - l.trimStart().length;
    const run = /^(\s*)(?:-\s+)?(run|script):\s*(.*)$/.exec(l);
    if (run) {
      inRun = true;
      runIndent = indent;
    } else if (inRun && l.trim() && indent <= runIndent) inRun = false;
    const typed = /\$\{\{\s*(github\.(?:event\.(?:issue|pull_request|comment|review|discussion|head_commit|commits)[\w.[\]*]*\.(?:title|body|message|name|email|label|ref)|head_ref)|github\.event\.pull_request\.head\.ref)\s*\}\}/.exec(l);
    if (inRun && typed) hit('workflow-runs-strangers-code', line, 'likely', `${typed[1]} is written by others and becomes part of a command`);
    if (/pull_request_target/.test(text) && /ref:\s*\$\{\{\s*github\.event\.pull_request\.head\.(sha|ref)|ref:\s*\$\{\{\s*github\.head_ref/.test(l)) hit('workflow-runs-strangers-code', line, 'likely', 'It checks out a stranger\'s code while your secrets are available');
    const uses = /^\s*(?:-\s+)?uses:\s*["']?([\w.-]+)\/([\w./-]+)@([\w./-]+)/.exec(l);
    if (uses && !/^(actions|github)$/.test(uses[1]) && !/^[0-9a-f]{40}$/.test(uses[3])) {
      const isBranch = /^(main|master|latest|develop|HEAD)$/.test(uses[3]);
      if (isBranch || strangers || /secrets\./.test(text)) hit('workflow-unpinned-action', line, isBranch ? 'confirmed' : 'potential', `${uses[1]}/${uses[2]}@${uses[3]}`);
    }
  });
}
