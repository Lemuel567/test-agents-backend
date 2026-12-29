// Apps whose data never leaves the browser it was typed into, although other people are meant to see it.
import { closing } from '../text/reading.js';

const SAVES = /\b(?:local|session)Storage\s*\.\s*setItem\(\s*(?:(["'`])([\w:./ -]{2,60})\1|([A-Za-z_$][\w$.]*))\s*,|\buse(?:Local|Session)\w*Storage\w*(?:<[^<>()]{0,80}(?:<[^<>()]{0,60}>)?[^<>()]{0,20}>)?\(\s*(["'`])([\w:./ -]{2,60})\4/g;
// Lists that belong to several people: whoever enters something is not the one who has to see it.
const PEOPLE = /^(?:registered|all|app|saved|stored|my)?(?:user|account|member|student|teacher|employee|customer|patient|client|tenant|resident)s(?:list|data|db)?$/;
const FOR_OTHERS = /^(?:my|all|saved|new|user|customer|contact|client|student|guest|room|table)?(?:order|booking|reservation|appointment|complaint|ticket|message|enquir(?:y|ie)|inquir(?:y|ie)|feedback|review|comment|application|registration|submission|vote|request|result|attendance|leave|announcement|notice|enrol?lment|testimonial)s?(?:list|data)?$/;
const FOR_ONE = /draft|cache|unsent|pending|offline|queue|last|recent|seen|read|dismissed|filter|sort|view|setting|pref|hidden|backup/i;
// Something that carries data to a server or an online database
const SENDS = /\b(?:fetch|\$fetch|ofetch)\(|\baxios\b|\$\.(?:post|get|ajax|getJSON)\(|XMLHttpRequest|\bfirebase\b|@supabase\/|createClient\(|appwrite|\bconvex\b|\bamplify\b|pocketbase|\btrpc\b|ApolloClient|useMutation\(|sendBeacon\(|new WebSocket\(|socket\.io|emailjs|\bky\b\.|superagent|['"]use server['"]|\baction\s*=\s*["'](?:https?:)?\/|method\s*=\s*["']post["']/i;

const keyOf = (name) => name.toLowerCase().replace(/^.*[:./]/, '').replace(/[^a-z0-9]+/g, '_');
// "hostel_users" → users. Many apps put their own name in front of each key.
const kinds = (name) => {
  const words = keyOf(name).split('_').filter((w) => w && !/^v?\d+$/.test(w));
  return [words.join(''), words.at(-1) ?? '', words.slice(-2).join('')];
};
const isShared = (name) => !FOR_ONE.test(name) && kinds(name.replace(/([a-z])([A-Z])/g, '$1_$2')).some((k) => PEOPLE.test(k) || FOR_OTHERS.test(k));

// A file that prepares the way to a server, but that no other file loads
const STARTS = /(^|\/)(?:page|layout|route|index|main|app|_app|middleware|entry[\w-]*|server)\.\w+$|(^|\/)(?:pages|routes|api)\/|\.(?:html?|php|vue|svelte|astro)$/i;
const isIdle = (file, files, project) => /^export\b/m.test(file.text) && !STARTS.test(file.path)
  && !files.some((f) => f !== file && (project.facts?.get(f.path)?.imports ?? []).some((i) => /^[./@~]/.test(i.source) && project.resolveImport(f.path, i.source)?.path === file.path));

export function findStranded(project, report) {
  const files = project.files.filter((f) => !f.isTest && !f.isExample && /^(?:javascript|typescript|html|vue|svelte|astro|php|template)$/.test(f.lang) && f.text.length < 3_000_000);
  for (const part of partsOf(files, project)) if (lookAt(part, project, report)) return;
}

// Each app in the upload by itself: a folder with its own package.json, and finished pages in public/ that have nothing to do with the app around them.
function partsOf(files, project) {
  const homes = [...new Set([...project.packages.map((p) => p.dir), ...files.filter((f) => /(^|\/)public\/[^/]+\/index\.html?$/.test(f.path)).map((f) => f.dir)])].filter(Boolean).toSorted((a, b) => b.length - a.length);
  const parts = Map.groupBy(files, (f) => homes.find((h) => f.path.startsWith(`${h}/`)) ?? '');
  // import { api } from '@shop/api': the other folder belongs to this app as well.
  const named = new Map(project.packages.filter((p) => p.json?.name).map((p) => [p.json.name, p.dir ?? '']));
  return [...parts].map(([home, own]) => {
    const others = new Set(own.flatMap((f) => (project.facts?.get(f.path)?.imports ?? []).map((i) => [...named.keys()].find((n) => i.source === n || i.source.startsWith(`${n}/`)))).filter((n) => n && named.get(n) !== home).map((n) => named.get(n)));
    // ../server/api.js, too
    const near = new Set(own.flatMap((f) => (project.facts?.get(f.path)?.imports ?? []).filter((i) => i.source.startsWith('.')).map((i) => project.resolveImport(f.path, i.source)).filter((t) => t && !own.includes(t))));
    return [...own, ...[...others].flatMap((d) => parts.get(d) ?? []), ...near];
  });
}

function lookAt(files, project, report) {
  if (!files.some((f) => /Storage/.test(f.text)) || files.some((f) => SENDS.test(f.text) && !isIdle(f, files, project))) return false;
  const found = new Map(); // Name of the list → where it is saved
  const keep = (name, file, index) => isShared(name) && !found.has(name) && found.set(name, { file, index });
  for (const file of files) {
    for (const m of file.text.matchAll(SAVES)) {
      const name = m[2] ?? m[5];
      if (name) {
        keep(name, file, m.index);
        continue;
      }
      // localStorage.setItem(USERS_KEY, …)
      const id = m[3];
      const value = new RegExp(String.raw`\b${id.split('.').at(-1).replace(/\W/g, '\\$&')}\s*[:=]\s*(["'\x60])([\w:./ -]{2,60})\1`).exec(file.text)?.[2];
      if (value) keep(value, file, m.index);
      else for (const c of callsThrough(file, m.index, id, files)) keep(c.name, c.file, c.index);
    }
  }
  if (!found.size) return false;
  const [first] = [...found.values()].toSorted((a, b) => a.file.path.localeCompare(b.file.path) || a.index - b.index);
  const names = [...found.keys()].slice(0, 5);
  report({ rule: 'data-in-one-browser', file: first.file.path, line: first.file.lineAt(first.index), certainty: 'likely', note: `Saved only in this browser: ${names.map((n) => `"${n}"`).join(', ')}` });
  return true;
}

// function save(key, data) { localStorage.setItem(key, …) }: the names stand where it is called.
function* callsThrough(file, index, id, files) {
  const before = file.text.slice(Math.max(0, index - 400), index);
  const maker = [...before.matchAll(/(?:function\s+([\w$]+)\s*(?:<[^<>()]{0,60}>)?|(?:const|let|var)\s+([\w$]+)\s*=\s*(?:async\s*)?(?:<[^<>()]{0,60}>)?)\(([^()]{0,200})\)|([\w$]+)\s*=\s*\(([^()]{0,200})\)\s*=>/g)].at(-1);
  const name = maker?.[1] ?? maker?.[2] ?? maker?.[4];
  const at = (maker?.[3] ?? maker?.[5] ?? '').split(',').findIndex((p) => new RegExp(String.raw`^\s*${id.replace(/\W/g, '\\$&')}\b`).test(p));
  if (!name || at < 0) return;
  const call = new RegExp(String.raw`(?<![\w$.]|function\s)${name.replace(/\W/g, '\\$&')}(?:<[^<>()]{0,60}>)?\(`, 'g');
  for (const f of files) {
    if (f !== file && !new RegExp(String.raw`\b(?:import|require)\b[^;]{0,300}\b${name.replace(/\W/g, '\\$&')}\b`).test(f.text)) continue;
    for (const m of f.text.matchAll(call)) {
      const open = m.index + m[0].length - 1;
      const end = closing(f.text, open);
      const given = f.text.slice(open + 1, end < 0 ? open + 200 : end).split(',')[at] ?? '';
      const text = /^\s*(["'`])([\w:./ -]{2,60})\1\s*$/.exec(given)?.[2];
      if (text) yield { name: text, file: f, index: m.index };
    }
  }
}
