// Whether somebody else could pick up the project: README, settings, start command, licence and what is stored.
import { withoutComments } from '../text/reading.js';

const KNOWN_SETTINGS = /^(NODE_ENV|PORT|HOST|HOME|PATH|USER|PWD|CI|DEBUG|TZ|LANG|SHELL|TERM|VERCEL\w*|NETLIFY\w*|RENDER\w*|RAILWAY\w*|HEROKU\w*|npm_\w+|NEXT_RUNTIME|NEXT_PHASE|ANALYZE|JEST_WORKER_ID|VITEST\w*|BROWSER|PUBLIC_URL|BASE_URL|MODE|DEV|PROD|SSR|FORCE_COLOR|NO_COLOR|APPDATA|LOCALAPPDATA|HOMEDRIVE|HOMEPATH|PROGRAMFILES|PROGRAMDATA|SYSTEMDRIVE|TMPDIR|TEMP|USERPROFILE|GITHUB_\w+|HTTPS?_PROXY|NO_PROXY|PLAYWRIGHT\w*|K_SERVICE|AWS_LAMBDA\w*|HOSTNAME|PYTHON\w*|VIRTUAL_ENV|WERKZEUG_\w+|FLASK_(ENV|DEBUG|APP|RUN_\w+)|SERVER_(NAME|PORT|SOFTWARE|PROTOCOL)|REMOTE_ADDR|REQUEST_\w+|DOCUMENT_ROOT|HTTP_\w+|DISPLAY|EDITOR|VISUAL|PAGER|COLUMNS|LINES|LOGNAME|USERNAME|COMPUTERNAME|SYSTEMROOT|WINDIR|COMSPEC|XDG_\w+|SSH_\w+|JAVA_HOME|GOPATH|BUNDLE_\w+|RAILS_\w+|RACK_ENV|MIX_ENV|DOTNET_\w+|ASPNETCORE_\w+|CODESPACE\w*|GITPOD\w*|CODESANDBOX\w*|COVERAGE\w*|NODE_(OPTIONS|PATH|APP_INSTANCE|V8_COVERAGE|TLS_REJECT_UNAUTHORIZED|EXTRA_CA_CERTS|USE_ENV_PROXY|NO_WARNINGS|DEBUG)|INIT_CWD|RUNNER_\w+|CIRCLE\w*|TRAVIS\w*|JENKINS\w*|GITLAB_\w+|BUILD_(NUMBER|ID)|EXPO_OS|JEST_\w+)$/;
const TEMPLATE_README = /This template provides a minimal setup to get React working in Vite|# Getting Started with Create React App|This is a \[Next\.js\]\([^)]*\) project bootstrapped with|This template should help get you started developing with Vue|Everything you need to build a Svelte project|This project was generated (?:with|using) \[Angular CLI\]|# Astro Starter Kit|A new Flutter project\.|Look at the \[Nuxt(?: 3)? documentation\]/;

const IN_PAGES = /\.(css|scss|sass|less|html?|jsx|tsx|vue|svelte|astro|php|erb|ejs|hbs|jsp|cshtml)$/i;

export default {
  id: 'docs',
  surface: 'Docs and setup files',
  fields: ['setup', 'performance'],
  applies: () => true,

  async run({ project, report }) {
    const names = [...project.paths];
    const code = project.files.filter((f) => f.isCode && !f.isTest);
    const hasCode = code.length > 0 || project.files.some((f) => f.lang === 'html');

    const readme = project.all.filter((f) => /^readme(\.\w+)?$/i.test(f.name)).sort((a, b) => a.path.split('/').length - b.path.split('/').length || a.path.length - b.path.length)[0];
    if (!readme || readme.path.split('/').length > 3) {
      if (hasCode) report({ rule: 'no-readme', certainty: 'confirmed' });
    } else {
      const words = readme.text.replace(/<[^<>]+>|!\[[^[\]]*\]\([^()]*\)/g, ' ').trim();
      if (TEMPLATE_README.test(readme.text)) {
        const extra = words.split(TEMPLATE_README)[0].length;
        report({ rule: 'template-readme', file: readme.path, line: 1, certainty: extra > 400 ? 'potential' : 'confirmed' });
      } else if (words.length < 60 || !/```|~~~|^( {4}|\t)\S|`[^`]*(npm|yarn|pnpm|bun|pip|python|docker|php|composer|go |cargo|mvn|gradle|flutter|dotnet|bundle|make|node)[^`]*`|\b(install\w*|run\w*|start\w*|set ?up|usage|how to|getting started|open|develop\w*|deploy\w*)\b/im.test(readme.text)) report({ rule: 'thin-readme', file: readme.path, line: 1, certainty: 'confirmed', note: words.length < 60 ? 'It is only a line or two' : undefined });
    }

    const hasDotFiles = names.some((p) => /(^|\/)\.[a-z]/i.test(p));
    if (hasCode && !names.some((p) => /(^|\/)\.gitignore$/.test(p)) && (project.packages.length || code.length > 5)) report({ rule: 'no-gitignore', certainty: project.origin === 'zip' && !hasDotFiles ? 'potential' : 'confirmed', note: project.origin === 'zip' && !hasDotFiles ? 'Files that start with a dot are sometimes left out of a ZIP, so check your project folder' : undefined });
    if (hasCode && !names.some((p) => /(^|\/)(un)?licen[cs]e(\.\w+)?$|(^|\/)copying(\.\w+)?$/i.test(p)) && !project.packages.some((p) => p.json.license && !/UNLICENSED|SEE LICENSE/i.test(String(p.json.license)))) report({ rule: 'no-licence', certainty: 'confirmed' });

    for (const f of project.skippedFolders) {
      const isStored = project.origin === 'github' && f.kind !== 'copied' && !/(^|\/)(vendor|third_party|\.yarn)$/i.test(f.path);
      if (isStored) report({ rule: 'installed-packages-included', file: `${f.path}/`, certainty: 'confirmed', note: `${new Intl.NumberFormat('en-US').format(f.files)} files` });
    }

    findSettings(project, report);
    findStartCommand(project, report);
    for (const a of project.assets) {
      if (/(^|\/)(docs?|(?:[^/]*[._-])?tests?|test[ _-]?data|design|\.github|screenshots?|fixtures?|examples?)\//i.test(a.path)) continue;
      const limit = a.kind === 'image' ? 700_000 : a.kind === 'media' ? 15_000_000 : Infinity;
      if (a.size > limit) report({ rule: 'large-image', file: a.path, certainty: 'confirmed', note: `${(a.size / 1_000_000).toFixed(1)} MB` });
    }
    for (const file of project.files) {
      if (file.isTest || file.isExample || !IN_PAGES.test(file.path)) continue;
      const largest = file.data.toSorted((a, b) => b.size - a.size)[0];
      if (largest?.size > 150_000) report({
        rule: 'large-image', file: file.path, line: file.lineAt(largest.index), certainty: 'confirmed', group: 'in the code', title: 'A large picture or font is written into the code',
        note: `About ${Math.round((largest.size * 0.75) / 1000)} KB`, fix: 'Save it as a file of its own and link to it. The page can then show up first, and the browser keeps the file for the next visit.',
      });
    }
  },
};

// env('NAME', 20), process.env.NAME || 'en', ENV.fetch('NAME') { 20 }: the app also starts without the setting.
const NO_VALUE = String.raw`(?!\s*(?:''|""|None|null|nil|undefined|false\s*\)\s*\|\||raise|throw|fail|abort|die|exit)(?![\w.]))`;
const SECOND_VALUE = new RegExp(String.raw`^\s*,${NO_VALUE}\s*\S`);
const OTHER_VALUE = new RegExp(String.raw`^\s*[)\]]?\s*(?:\|\||\?\?|\?:|\bor\b)${NO_VALUE}\s*\S|^\s*\)\s*(?:\{|do\b)`);

function findSettings(project, report) {
  const used = new Map();
  for (const file of project.files) {
    if (!file.isCode || file.isTest || file.isExample) continue;
    const text = withoutComments(file.text, file.lang);
    for (const m of text.matchAll(/(?:process\.env|import\.meta\.env|Bun\.env)(?:\.([A-Z][A-Z0-9_]+)\b|\[\s*['"]([A-Z][A-Z0-9_]+)['"]\s*\])|(?:os\.environ(?:\.get)?|os\.getenv|environ\.get|getenv|ENV\.fetch|ENV|Deno\.env\.get|System\.getenv|os\.Getenv|Environment\.GetEnvironmentVariable|\benv)\s*[([]\s*['"]([A-Z][A-Z0-9_]+)['"]/g)) {
      const name = m[1] ?? m[2] ?? m[3];
      // 'process.env.NAME' inside quotes is only a text.
      const before = text.slice(text.lastIndexOf('\n', m.index) + 1, m.index);
      if (!m[3] && [`'`, '"'].some((q) => before.split(q).length % 2 === 0)) continue;
      const rest = text.slice(m.index + m[0].length, m.index + m[0].length + 120);
      if ((m[3] && SECOND_VALUE.test(rest)) || OTHER_VALUE.test(rest)) continue;
      if (/_$/.test(name)) continue; // VITE_${name}
      if (!KNOWN_SETTINGS.test(name) && !used.has(name)) used.set(name, { file: file.path, line: file.lineAt(m.index) });
    }
  }
  if (!used.size) return;
  // Anything that is not program code can count as documentation: a sample .env, the README, Docker or hosting files.
  const written = project.all.filter((f) => !f.isCode && !(f.lang === 'env' && !/example|sample|template|dist/i.test(f.name)));
  const checked = /\b(z\.object|envalid|cleanEnv|Joi\.object|BaseSettings|env-var|createEnv)\b/.test(project.codeText);
  const isWritten = (pattern) => written.some((f) => pattern.test(f.text));
  const missing = [...used].filter(([name]) => !isWritten(new RegExp(`\\b${name}\\b`)));
  if (!missing.length) return;
  const example = ['# .env.example', ...missing.slice(0, 8).map(([name]) => `${name}=`)].join('\n');
  for (const [name, place] of missing) report({ rule: 'settings-not-documented', ...place, certainty: checked ? 'potential' : 'confirmed', note: name, example });
}

function findStartCommand(project, report) {
  for (const p of project.packages) {
    const deps = project.dependenciesOf(p);
    const isApp = ['express', 'fastify', 'koa', '@nestjs/core', 'next', 'react-scripts', 'vite', 'nuxt', '@angular/core', 'vue', 'react-dom', 'expo', 'astro', '@sveltejs/kit'].some((d) => d in deps);
    const isLibrary = p.json.exports || p.json.publishConfig || p.json.workspaces || (p.json.files && !p.json.private);
    if (isApp && !isLibrary && !['start', 'dev', 'serve', 'develop'].some((s) => p.json.scripts?.[s])) report({ rule: 'no-start-command', file: p.file.path, line: 1, certainty: 'confirmed' });
  }
}
