// PHP pages that load a file which is not in the project: header.php was renamed, or only its owner has config/database.php.
const LOADS = /^\s*(?:include|require)(?:_once)?\b/;
// The folder it starts from: __DIR__, dirname(__FILE__), $_SERVER['DOCUMENT_ROOT']
const START = /__DIR__|\bdirname\s*\(\s*(?:__FILE__|__DIR__|dirname\s*\(\s*(?:__FILE__|__DIR__)\s*\))\s*(?:,\s*\d+\s*)?\)|\$_SERVER\s*\[[^\]]*\]/g;
const LOOKS_FIRST = /\b(?:file_exists|is_file|is_readable|stream_resolve_include_path)\s*\(/;
// Packages that a tool puts there, and parts of WordPress and other systems
const FROM_TOOLS = /(?:^|\/)(?:vendor|node_modules|bootstrap\/cache|storage\/framework|wp-(?:admin|includes|content))\/|(?:^|\/)(?:autoload|wp-[\w-]+)\.php$/i;
const NOT_YET = /^\s*(?:else\s*)?if\s*\(\s*!\s*isset\s*\(\s*\$(\w+)\s*\)\s*\)\s*\{?\s*$/;
const SETTINGS = /conf|setting|\benv|db|database|connect|conn|secret|credential|constants|local/i;

/** infos: every PHP file, as readPhp() gives it. */
export function findMissingFiles(infos, project, report) {
  const paths = [...project.paths];
  const missing = new Map(); // the end of the path → { info, s, path, isSure, count }
  for (const info of infos) {
    if (info.file.isTest || info.file.isExample) continue;
    info.list.forEach((s, i) => {
      if (!LOADS.test(s.code) || !s.strings.length) return;
      const rest = s.bare.replace(LOADS, '').replace(START, '');
      // A name in capitals is a folder that is set somewhere else: APP_ROOT . '/config.php'
      const isSure = !/\b[A-Z][A-Z\d_]+\b/.test(rest);
      if (/[^\s"'().;]/.test(rest.replace(/\b[A-Z][A-Z\d_]+\b/g, '')) || s.strings.some((q) => /\$|\{/.test(q.value))) return;
      const path = s.strings.map((q) => q.value).join('').replace(/\\/g, '/');
      if (!/\.(?:php|inc|phtml|html?)$/i.test(path) || FROM_TOOLS.test(path)) return;
      if (info.list.slice(Math.max(0, i - 3), i + 1).some((x) => LOOKS_FIRST.test(x.code))) return;
      const end = path.replace(/^(?:\.{0,2}\/)+/, '').replace(/\/{2,}|\/\.\//g, '/');
      const found = paths.filter((p) => `/${p}`.toLowerCase().endsWith(`/${end.toLowerCase()}`));
      if (found.some((p) => `/${p}`.endsWith(`/${end}`))) return;
      if (found.length === 1) return void report({ rule: 'wrong-case-import', file: info.file.path, line: s.line, certainty: 'confirmed', note: `It says "${end}", but the file is "${found[0].slice(-end.length)}"` });
      const known = missing.get(end);
      const spare = NOT_YET.exec(info.list[i - 1]?.code ?? '')?.[1] ?? null;
      if (known) Object.assign(known, { count: known.count + 1, spare: known.spare && spare });
      else missing.set(end, { info, s, isSure, spare, count: 1, full: fullPath(info.file.path, path) });
    });
  }
  for (const [end, { info, s, isSure, spare, count, full }] of missing) {
    if (isExplained(end, project)) continue;
    const name = end.split('/').at(-1);
    const more = count > 1 ? `, and ${count - 1} more ${count > 2 ? 'places load' : 'place loads'} it too` : '';
    const place = { rule: 'broken-import', file: info.file.path, line: s.line };
    if (project.isIgnored(full) || project.isIgnored(end)) report({
      ...place, certainty: 'likely', severity: 'medium', note: `"${end}" is left out by .gitignore${more}`,
      title: 'The app needs a file that only its owner has',
      why: 'Git leaves this file out, which is right when a password stands in it. But whoever gets the code cannot start the app, and nothing says what has to be in the file.',
      fix: `Add an example without the real values, such as ${name.replace(/(\.\w+)$/, '.example$1')}, and say in the README that people have to copy it.`,
    });
    else if (spare) report({ ...place, certainty: 'potential', note: `"${end}" is not in the project. It is only loaded when $${spare} has no value yet${more}` });
    else report({ ...place, certainty: isSure && !SETTINGS.test(name) ? 'confirmed' : 'likely', note: `"${end}" is not in the project${more}` });
  }
}

function fullPath(from, path) {
  const full = [];
  for (const part of [...from.split('/').slice(0, -1), ...path.split('/')]) if (part === '..') full.pop(); else if (part && part !== '.') full.push(part);
  return full.join('/');
}

const word = (name) => name.replace(/[$.*+?^{}()|[\]\\]/g, '\\$&');
// config.example.php is there to be copied, the README names the file, or the app writes it when it is set up.
function isExplained(end, project) {
  const name = end.split('/').at(-1);
  const stem = name.replace(/\.\w+$/, '').toLowerCase();
  if ([...project.paths].some((p) => { const n = p.split('/').at(-1).toLowerCase(); return n.startsWith(stem) && /example|sample|dist|default|template|tpl|copy/.test(n.slice(stem.length)); })) return true;
  // "Create config.php with …", or a piece of the file itself. Naming it is not enough.
  const near = new RegExp(`(?:creat|mak|cop|renam|add|writ|generat|new)\\w*[^\\n]{0,80}${word(name)}|${word(name)}[^]{0,400}(?:<\\?php|\\$\\w+\\s*=|\\bdefine\\(|mysqli|new PDO)`, 'i');
  if (project.all.some((f) => f.lang === 'docs' && near.test(f.text))) return true;
  return new RegExp(`(?:file_put_contents|fopen|copy|rename|touch)\\s*\\([^;]{0,200}${word(name)}`).test(project.codeText);
}
