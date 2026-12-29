// The pages that a Node server shows with res.render(): whether each one is there.
import { posix } from 'node:path';
import { plain } from '../text/python-code.js';
import { brief } from '../text/reading.js';

const ENDINGS = { handlebars: ['.handlebars', '.hbs'], hbs: ['.hbs', '.handlebars'], jade: ['.jade', '.pug'] };

export function findMissingViews(project, report) {
  const { codeText } = project;
  if (project.incomplete || !/\bexpress\b/.test(codeText) || !/\.render\(/.test(codeText)) return;
  const engines = new Set([...codeText.matchAll(/\.set\(\s*["'`]view engine["'`]\s*,\s*(?:["'`]\.?([\w-]+)["'`]|([^)\n]+))/g)].map((m) => m[1] ?? null));
  if (engines.has(null) || engines.size > 1) return; // It is worked out elsewhere.
  const [engine] = engines;
  const paths = [...project.paths];
  const told = new Set();
  for (const [path, f] of project.facts) {
    const file = project.byPath.get(path);
    if (!file || file.isTest || file.isExample || file.isBuilt) continue;
    for (const { name: written, line } of f.views ?? []) {
      const name = written.replace(/^\/+|\/+$/g, '').trim();
      if (!/^[\w./ -]+$/.test(name) || name.startsWith('.') || told.has(`${path} ${name}`)) continue;
      told.add(`${path} ${name}`);
      const own = /\.(?:ejs|pug|jade|hbs|handlebars|html?|njk|twig|mustache|liquid)$/i.test(name);
      const at = { file: path, line };
      if (!own && !engine) {
        if (/\.engine\(|\bconsolidate\b|express-?react-views|\.set\(\s*[^"'`]/.test(codeText)) return;
        return void report({
          rule: 'page-not-there', ...at, certainty: 'confirmed', note: `Nothing says which kind of page "${brief(name)}" is`,
          title: 'The server does not know how to make its pages', why: 'res.render() needs a template engine. Without one, Express stops with "No default engine was specified", and visitors see an error.',
          fix: 'Say which engine makes the pages, and install its package.', example: "app.set('view engine', 'ejs')",
        });
      }
      const endings = own ? [''] : ENDINGS[engine] ?? [`.${engine}`];
      const wanted = endings.map((e) => name + e);
      if (paths.some((p) => wanted.some((w) => p === w || p.endsWith(`/${w}`)))) continue;
      const other = paths.find((p) => wanted.some((w) => `/${p}`.toLowerCase().endsWith(`/${w.toLowerCase()}`)));
      const elsewhere = other ? null : paths.find((p) => p.split('/').at(-1) === wanted[0].split('/').at(-1));
      report({ rule: 'page-not-there', ...at, certainty: 'confirmed', note: other ? `The file is called "${brief(other, 60)}", and on most servers capital letters count` : `"${brief(wanted[0], 60)}" does not exist${elsewhere ? `. There is "${brief(elsewhere, 60)}"` : ''}` });
    }
  }
  if (engine === 'ejs' || paths.some((p) => /\.ejs$/.test(p))) findMissingParts(project, report, paths);
}

// <%- include('partials/header') %>: EJS looks next to the page that asks for it, and then in the folder with the views.
function findMissingParts(project, report, paths) {
  const all = new Set(paths);
  for (const file of project.files) {
    if (!/\.ejs$/i.test(file.path) || file.isExample || file.isTest) continue;
    const seen = new Set();
    for (const m of file.text.replace(/<%#[^]*?%>/g, (x) => x.replace(/[^\n]/g, ' ')).matchAll(/<%[-=_]?\s*include\(?\s*(["'`])([\w./ -]+)\1/g)) {
      const name = m[2].trim();
      const full = /\.\w+$/.test(name) ? name : `${name}.ejs`;
      if (seen.has(full)) continue;
      seen.add(full);
      const last = full.replace(/^(?:\.{0,2}\/)+/, '');
      if (all.has(posix.join(posix.dirname(file.path), full)) || (!/^\.\.?\//.test(full) && paths.some((p) => new RegExp(`(?:^|/)views/${plain(last)}$`).test(p)))) continue;
      const near = paths.find((p) => p === last || p.endsWith(`/${last}`)) ?? paths.find((p) => p.split('/').at(-1) === last.split('/').at(-1));
      report({ rule: 'page-not-there', file: file.path, line: file.lineAt(m.index), certainty: 'confirmed', note: `It includes "${brief(full, 60)}", and there is no such file next to it${near ? `. There is "${brief(near, 60)}"` : ''}` });
    }
  }
}
