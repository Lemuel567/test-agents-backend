// The pages that a Python app shows: whether the file is there, and whether its links and forms fit the addresses.
import { text } from './python-about.js';
import { plain } from './python-code.js';
import { wrongDjangoLink, wrongFlaskLink } from './python-lookups.js';
import { addressesOf, isFlask } from './python-names.js';
import { checkPageValues } from './python-page-values.js';
import { brief, callsIn } from './reading.js';

const SHOWS = /(?:^|\.)(?:render_template|stream_template|render|render_to_string|render_to_response|TemplateResponse|get_template)$/;
const IS_PAGE = /^[\w./ -]+\.(?:html?|jinja2?|j2|txt|xml)$/i;
const FILLED_IN = /\bDictLoader\b|\bFunctionLoader\b|\bPackageLoader\b|\bModuleLoader\b/;

export function checkPages(own) {
  const { project, files } = own;
  if (project.incomplete || !files.some((i) => /\b(?:flask|quart|django|fastapi|starlette|jinja2)\b/i.test(i.file.text))) return;
  const shown = pagesShown(own);
  const templates = project.files.filter((f) => /^(?:html|template)$/.test(f.lang) && !f.isTest && !f.isExample && !f.isLive && /(?:^|\/)templates?\//i.test(f.path)).map((file) => ({ file, text: withoutNotes(file.text) }));
  checkFiles(own, shown, templates);
  checkPageValues(own, shown, templates);
  for (const t of templates) {
    checkNames(own, t);
    checkForms(own, t, shown);
  }
}

// {# … #} and {% raw %} … {% endraw %} are not worked through. An HTML comment is.
const withoutNotes = (code) => code.replace(/\{#[^]*?#\}|\{%-?\s*(raw|verbatim|comment)\b[^]*?\{%-?\s*end\1\b/g, (m) => m.replace(/[^\n]/g, ' '));

// render_template("notes.html"), render(request, "notes.html"), template_name = "notes.html"
function pagesShown({ files }) {
  const out = [];
  for (const info of files) {
    if (!/render|template/i.test(info.file.text)) continue;
    const fnAt = (i) => info.functions.findLast((f) => f.start <= i && i < f.end) ?? null;
    info.lines.forEach((l, i) => {
      if (!/render|template/i.test(l.code) || /^\s*(?:@|from\b|import\b)/.test(l.code)) return;
      const add = (name, call = null) => { if (name && IS_PAGE.test(name) && !name.startsWith('.')) out.push({ info, line: l.line, fn: fnAt(i), name, call }); };
      for (const c of callsIn(l.code, SHOWS)) add(c.args.map((a) => text(a.replace(/^(?:template_name|name)\s*=\s*/, ''))).find((n) => n && IS_PAGE.test(n)), c);
      add(/^\s*template_name\s*=\s*["']([^"']+)["']\s*$/.exec(l.code)?.[1] ?? /\bas_view\([^()]*\btemplate_name\s*=\s*["']([^"']+)["']/.exec(l.code)?.[1]);
    });
  }
  return out;
}

// ---- A page that is not there
function checkFiles({ project, files, report }, shown, templates) {
  if (project.ask('makes its pages by itself', (code) => FILLED_IN.test(code))) return;
  const paths = [...project.paths];
  const flat = new Map(paths.map((p) => [p.toLowerCase(), p]));
  const folders = new Set(paths.flatMap((p) => /(?:^|\/)templates?\/([^/]+)\//i.exec(p)?.[1] ?? []));
  const isOwnFolder = (name) => folders.has(name) || paths.some((p) => new RegExp(`(?:^|/)${plain(name)}/(?:views|models|apps|admin)\\.py$`).test(p));
  const inFlask = files.some((i) => isFlask(i) && /\bFlask\(/.test(i.file.text)) && !project.ask('looks for pages elsewhere', (code) => /template_folder|jinja_loader|FileSystemLoader|ChoiceLoader|root_path|\bTEMPLATES\b/.test(code));
  const told = new Set();
  const look = (name, at, how) => {
    if (told.has(`${at.file} ${name}`) || /^(?:admin|registration|django|rest_framework|debug_toolbar)\//.test(name)) return;
    const found = paths.filter((p) => p === name || p.endsWith(`/${name}`));
    let note = null;
    if (!found.length) {
      const first = name.includes('/') ? name.split('/')[0] : null;
      if (first && !isOwnFolder(first)) return; // A package may bring it along.
      const other = flat.get(name.toLowerCase()) ?? paths.find((p) => p.toLowerCase().endsWith(`/${name.toLowerCase()}`));
      const elsewhere = other ? null : paths.find((p) => p.split('/').at(-1) === name.split('/').at(-1) && /(?:^|\/)templates?\//i.test(p));
      note = other ? `The file is called "${brief(other, 60)}", and on most servers capital letters count` : `"${brief(name, 60)}" does not exist${elsewhere ? `. There is "${brief(elsewhere, 60)}"` : ''}`;
    } else if (how === 'flask' && inFlask && !found.some((p) => /(?:^|\/)templates\//.test(p))) {
      note = /(?:^|\/)templates\//i.test(found[0]) ? `The folder is called "${/(?:^|\/)(templates)\//i.exec(found[0])[1]}". On most servers capital letters count, so it has to be "templates"` : `The file is at "${brief(found[0], 60)}", but Flask only looks in the folder "templates"`;
    }
    if (!note) return;
    told.add(`${at.file} ${name}`);
    report({ rule: 'page-not-there', ...at, certainty: 'confirmed', note });
  };
  for (const { info, line, name } of shown) look(name, { file: info.path, line }, isFlask(info) ? 'flask' : null);
  for (const { file, text: code } of templates) {
    for (const m of code.matchAll(/\{%-?\s*(?:extends|include|import|from)\s+(["'])([^"'\n]+)\1(\s+ignore\s+missing)?/g)) if (!m[3] && IS_PAGE.test(m[2]) && !m[2].startsWith('.')) look(m[2], { file: file.path, line: file.lineAt(m.index) });
  }
}

// ---- {{ url_for("notes") }} and {% url 'notes' %} in a page
function checkNames({ project, flask, django, report }, { file, text: code }) {
  const tell = (index, wrong) => { if (wrong) report({ rule: 'unknown-page-name', file: file.path, line: file.lineAt(index), certainty: wrong.sure ? 'confirmed' : 'likely', note: wrong.note, ...wrong.more }); };
  if (flask) for (const m of code.matchAll(/\{\{[^]*?\}\}|\{%[^]*?%\}/g)) {
    if (m[0].includes('url_for')) for (const c of callsIn(m[0], /^url_for$/)) tell(m.index, wrongFlaskLink(flask, c.args, project));
  }
  if (django) for (const m of code.matchAll(/\{%-?\s*url\s+(["'])([\w:-]+)\1((?:"[^"]*"|'[^']*'|[^%"']|%(?!\}))*)%\}/g)) {
    const rest = (m[3].replace(/\s+as\s+\w+\s*$/, '').match(/(?:[^\s"']|"[^"]*"|'[^']*')+/g) ?? []).filter((x) => x !== '-');
    const keys = rest.map((x) => /^(\w+)=/.exec(x)?.[1]).filter(Boolean);
    tell(m.index, wrongDjangoLink(django, m[2], { keys, count: rest.length - keys.length }));
  }
}

// ---- Forms: Django wants its code in them, and Flask only takes POST where the function says so.
// Template code can hold quotes and brackets of its own. Without them, the tag can be read.
const quiet = (code) => code.replace(/\{\{[^]*?\}\}|\{%[^]*?%\}/g, (m) => m.replace(/[^\n]/g, '_'));
const attribute = (tag, name) => new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s"'>]+))`, 'i').exec(tag);
const BY_SCRIPT = /\bonsubmit\b|\bhx-(?:post|put|boost)\b|\bdata-(?:remote|ajax)\b/i;
function checkForms(own, { file, text: code }, shown) {
  if (!/<form\b/i.test(code)) return;
  const flat = quiet(code);
  for (const m of flat.matchAll(/<form\b(?:[^>"']|"[^"]*"|'[^']*')*>/gi)) {
    const method = attribute(m[0], 'method');
    if (!/^\s*post\s*$/i.test(method?.slice(1).find((x) => x !== undefined) ?? '')) continue;
    const found = attribute(m[0], 'action');
    const from = found ? m.index + found.index + found[0].indexOf(found.slice(1).find((x) => x !== undefined) ?? '') : 0;
    const value = found?.slice(1).find((x) => x !== undefined) ?? '';
    const form = { file, line: file.lineAt(m.index), tag: m[0], action: value ? code.slice(from, from + value.length).trim() : '', body: code.slice(m.index, flat.toLowerCase().indexOf('</form', m.index) < 0 ? code.length : flat.toLowerCase().indexOf('</form', m.index)), page: code };
    if (/^(?:https?:)?\/\/|^mailto:|^javascript:/i.test(form.action)) continue;
    const by = shown.filter((s) => file.path === s.name || file.path.endsWith(`/${s.name}`));
    if (own.django) checkCode(own, form, by);
    else if (own.flask) checkTaken(own, form, by);
  }
}

const HAS_CODE = /csrf_token|csrf_input|csrfmiddlewaretoken|\{%-?\s*crispy\b/;
function checkCode({ project, files, django, report }, form, by) {
  if (HAS_CODE.test(form.body) || /\{%-?\s*block\b/.test(form.body) || /X-CSRF-?Token|csrftoken/i.test(form.page) || (BY_SCRIPT.test(form.tag) && !form.action)) return;
  // {% include "fields.html" %} may bring it.
  const parts = [...form.body.matchAll(/\{%-?\s*include\s+(["'])([^"'\n]+)\1/g)].map((m) => project.files.find((f) => f.path.endsWith(`/${m[2]}`)));
  if (parts.some((f) => !f || HAS_CODE.test(f.text)) || /\{%-?\s*include\s+\w/.test(form.body)) return;
  const settings = files.filter((i) => /^MIDDLEWARE(?:_CLASSES)?\s*[+=]/m.test(i.file.text));
  if (settings.length && !settings.some((i) => /CsrfViewMiddleware/.test(i.file.text.replace(/#.*$/gm, '')))) return;
  if (project.ask('switches the form code off', (all) => /\bcsrf_exempt\b/.test(all))) {
    const named2 = /\{%-?\s*url\s+["']([\w:-]+)["']/.exec(form.action)?.[1];
    const views = named2 ? (django.names.get(named2) ?? []).map((p) => p.view.split('.').at(-1)) : by.map((s) => s.fn?.name).filter(Boolean);
    const isExempt = (name) => files.some((i) => new RegExp(`csrf_exempt\\s*\\(\\s*(?:\\w+\\.)?${plain(name)}\\b`).test(i.file.text) || i.functions.some((f) => f.name === name && f.decorators.some((d) => /csrf_exempt/.test(d))) || i.classes.some((c) => c.name === name && /csrf_exempt/.test(i.lines.slice(Math.max(0, c.start - 3), c.end).map((l) => l.code).join('\n'))));
    if (!views.length || views.some(isExempt)) return;
  }
  report({
    rule: 'dead-form', file: form.file.path, line: form.line, certainty: 'confirmed', note: '{% csrf_token %} is missing in it',
    title: 'Django refuses this form', severity: 'high',
    why: 'Django only takes a form that brings its one-time code along. It protects people from forms on other websites. Without it, everybody who clicks the button sees "Forbidden (403). CSRF verification failed".',
    fix: 'Write {% csrf_token %} right behind the tag that opens the form.', example: '<form method="post">\n  {% csrf_token %}\n  {{ form.as_p }}\n  <button>Save</button>\n</form>',
  });
}

function checkTaken({ project, app, flask, files, report }, form, by) {
  if (BY_SCRIPT.test(form.tag) || /addEventListener\(\s*["']submit|\.(?:submit|on\(\s*["']submit["'])\(|onsubmit\s*=/.test(form.page)) return;
  const link = callsIn(form.action, /^url_for$/)[0];
  const tidy = (p) => `/${p}`.replace(/\/{2,}/g, '/').replace(/(?<=.)\/$/, '');
  const routes = project.pythonRoutes ?? [];
  let methods = null; // What the address takes
  let where = null;
  if (link) {
    where = text(link.args[0]);
    methods = flask.names.get(where)?.map((x) => x.methods);
  } else if (/^\/[\w/-]*$/.test(form.action)) {
    where = form.action;
    methods = routes.filter((r) => tidy(r.path) === tidy(form.action)).map((r) => new Set(r.methods));
  } else if (!form.action) {
    const fns = [...new Map(by.filter((s) => s.fn).map((s) => [s.fn, s])).values()];
    if (fns.length !== 1 || !addressesOf(fns[0].fn).length) return;
    where = fns[0].fn.name;
    methods = addressesOf(fns[0].fn).map((a) => a.methods);
  }
  if (!methods?.length || methods.some((x) => !x || [...x].some((m) => /^(?:POST|ALL)$/.test(m)))) return;
  // Another function may take POST at the same address.
  const paths = new Set(link ? flask.names.get(where).map((x) => x.path) : form.action ? [form.action] : files.flatMap((i) => i.functions).filter((f) => f.name === where).flatMap((f) => addressesOf(f).map((a) => a.path)));
  if ([...paths].some((p) => p === null || routes.some((r) => (tidy(r.path) === tidy(p) || tidy(r.path).endsWith(tidy(p))) && r.methods.some((m) => /^(?:POST|ALL)$/.test(m))))) return;
  report({ rule: 'method-not-allowed', file: form.file.path, line: form.line, certainty: 'confirmed', note: `The form sends POST, but "${brief(where)}" only takes ${[...new Set(methods.flatMap((x) => [...x]))].join(' and ')}` });
}
