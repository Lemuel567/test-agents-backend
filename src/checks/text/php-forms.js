// Forms and the PHP pages that take them: both sides have to use the same names, and the same way to send them.
import { hasFrameworkPages } from '../project/php-systems.js';
import { parsePage, withoutTemplateCode } from '../web/examine.js';
import { closest } from './python-lookups.js';

const PAGES = /^(?:php|html|template)$/;
const FIELD = /^(?:input|select|textarea|button)$/;
const known = new WeakMap();

/**
 * The forms of a page: [{ line, isPost, goesTo, names, isOpen, isTaken }]
 *   goesTo: 'here', 'admin/save.php', or null when only the running page knows it. names: of its fields and buttons, isOpen: some are only known while the page runs, isTaken: a script handles it
 * stray: names of fields outside of all forms
 */
export function formsOf(file) {
  return partsOf(file).forms;
}

function partsOf(file) {
  if (!known.has(file)) known.set(file, read(file));
  return known.get(file);
}

function read(file) {
  const out = { forms: [], stray: new Set(), isOpen: false };
  if (!PAGES.test(file.lang) || !/<(?:form|input|select|textarea|button)\b/i.test(file.text)) return out;
  const { elements, source, text } = parsePage(withoutTemplateCode(file.text), file.text);
  // Between <form> and </form>. The browser goes by the text as well: in a table, the fields do not stand inside of the form.
  const placeOf = (el) => el.node.sourceCodeLocation.startOffset;
  const written = (el, name) => { const at = el.node.sourceCodeLocation.attrs?.[name]; return at ? /^[^=]*=\s*["']?([^]*?)["']?$/.exec(text.slice(at.startOffset, at.endOffset))?.[1] ?? '' : null; };
  const byId = new Map();
  for (const el of elements) {
    if (el.tag !== 'form') continue;
    const from = placeOf(el);
    const end = source.slice(from).search(/<\/form\b/i);
    const form = { line: el.line, isPost: /post/i.test(el.attrs.method ?? ''), goesTo: goalOf(written(el, 'action') ?? ''), names: new Set(), isOpen: /<\?/.test(written(el, 'method') ?? ''), isTaken: Object.keys(el.attrs).some((k) => /^(?:on\w+|@|v-|x-|hx-|wire:|data-(?:ajax|remote))/i.test(k)), from, to: end < 0 ? Infinity : from + end };
    out.forms.push(form);
    if (el.attrs.id) byId.set(el.attrs.id, form);
  }
  for (const el of elements) {
    if (!FIELD.test(el.tag)) continue;
    const name = written(el, 'name');
    const at = placeOf(el);
    const form = byId.get(el.attrs.form) ?? out.forms.findLast((f) => f.from < at && at < f.to);
    if (name === null) continue;
    const plain = name.replace(/\[.*$/, '').trim();
    if (/<\?|\{\{|<%/.test(plain)) { if (form) form.isOpen = true; else out.isOpen = true; } else if (plain) (form ? form.names : out.stray).add(plain);
  }
  return out;
}

// Where action="…" leads
function goalOf(action) {
  const text = action.trim();
  if (/^(?:#.*|\?.*|)$/.test(text)) return 'here';
  if (/<\?/.test(text)) {
    if (/PHP_SELF|SCRIPT_NAME|REQUEST_URI/.test(text)) return 'here';
    const rest = text.replace(/<\?[^]*?\?>/g, '').replace(/[?#][^]*$/, '').trim();
    return /[\w-]+\.php$/.test(rest) && !/\w<\?|\?>\w/.test(text.replace(/[?#][^]*$/, '')) ? rest.replace(/^\/+/, '') : null;
  }
  if (/^(?:[a-z][\w+.-]*:|\/\/)/i.test(text) || /\{\{|<%/.test(text)) return null;
  const path = text.replace(/[?#][^]*$/, '');
  return /\.(?:php\d?|phtml)$/i.test(path) ? path : null;
}

/** world: createPhpWorld(). Runs after all files were read. */
export function checkPhpForms({ world, project }, report) {
  if (hasFrameworkPages(project) || project.incomplete || world.infos.some((i) => i.setsLoader || i.loadsPackages && i.classes.length)) return;
  const files = project.files.filter((f) => PAGES.test(f.lang) && !f.isTest && !f.isExample);
  const scripts = scriptsOf(project);
  // echo "<input name='$field'>": then nobody can say which names there are.
  const inCode = new Set();
  let isOpen = false;
  for (const f of files) {
    if (f.lang !== 'php') continue;
    const bare = withoutTemplateCode(f.text);
    for (const m of f.text.matchAll(/\bname\s*=\s*\\?["']?\s*([\w-]*)([^\w-]?)/gi)) {
      if (bare[m.index] === f.text[m.index]) continue;
      if (m[1]) inCode.add(m[1]);
      else if (/["'${.]/.test(m[2]) && /<(?:input|select|textarea|button)\b[^<>]*$/i.test(f.text.slice(Math.max(0, m.index - 300), m.index))) isOpen = true;
    }
  }

  // --- Which page each form goes to
  const goals = new Map(); // info of a page → [{ form, file }]
  const loose = new Set(inCode);
  const pagesOf = shownBy(world);
  for (const file of files) {
    const { forms, stray, isOpen: hasOpen } = partsOf(file);
    if (hasOpen) isOpen = true;
    for (const name of stray) loose.add(name);
    const isScripted = scripts.takesForms || /\bserialize(?:Array)?\s*\(|\bFormData\s*\(|\bpreventDefault\b/.test(file.text);
    const own = world.infoOf(file);
    for (const form of forms) {
      const to = form.goesTo === null ? [] : form.goesTo === 'here' ? (own ? pagesOf(own) : []) : find(form.goesTo, file, own);
      if (isScripted || form.isTaken) form.isTaken = true;
      if (form.isTaken || !to.length) for (const name of form.names) loose.add(name);
      if (form.isOpen && !to.length) isOpen = true;
      for (const page of to) (goals.get(page) ?? goals.set(page, []).get(page)).push({ form, file });
    }
  }

  // The file behind action="save.php"; a piece such as menu.php is shown by pages in other folders, too.
  function find(path, file, own) {
    const parts = path.replace(/^(?:\.\/)+/, '').split('/');
    for (const dir of [file.dir, ...(own ? pagesOf(own).map((i) => i.file.dir) : [])]) {
      const full = path.startsWith('/') ? [] : (dir ?? '').split('/').filter(Boolean);
      for (const p of parts) if (p === '..') full.pop(); else if (p) full.push(p);
      const found = world.byPath.get(full.join('/'));
      if (found) return [found];
    }
    const end = parts.filter((p) => p !== '..' && p).join('/');
    return world.infos.filter((i) => i.file.path === end || i.file.path.endsWith(`/${end}`));
  }

  const told = new Set();
  const once = (key, act) => { if (told.has(key)) return; told.add(key); act(); };
  const nameOf = (info) => info.file.path.split('/').at(-1);

  for (const [page, list] of goals) {
    const code = [...world.loadedWith(page)];
    if (code.some((i) => i.isUnclear)) continue;
    const takes = code.flatMap((i) => i.takes.map((t) => ({ ...t, info: i })));
    const whole = (from) => code.some((i) => i.whole.has(from));

    // --- 1. The form sends with GET, and the page looks into $_POST, or the other way round
    for (const { form, file } of list) {
      if (form.isTaken || form.isOpen) continue;
      const [mine, other] = form.isPost ? ['_POST', '_GET'] : ['_GET', '_POST'];
      const wanted = takes.filter((t) => form.names.has(t.key));
      if (!wanted.length || whole(mine) || wanted.some((t) => t.from !== other)) continue;
      // Another form or a link sends the same names in the right way.
      if (list.some((x) => x.form !== form && x.form.isPost !== form.isPost && [...form.names].some((n) => x.form.names.has(n)))) continue;
      if (other === '_GET' && wanted.every((t) => linked(t.key, page))) continue;
      once(`${file.path}:${form.line}`, () => report({ rule: 'form-not-read', file: file.path, line: form.line, certainty: 'confirmed', note: form.isPost ? `This form sends with POST, but ${nameOf(wanted[0].info)} looks for "${wanted[0].key}" in $_GET` : `This form has no method="post", but ${nameOf(wanted[0].info)} looks for "${wanted[0].key}" in $_POST` }));
    }

    // --- 2. The page waits for a name that nobody sends
    if (isOpen || list.some((x) => x.form.isOpen)) continue;
    const sent = new Set(list.filter((x) => x.form.isPost).flatMap((x) => [...x.form.names]));
    if (!sent.size) continue;
    const isSent = (name) => sent.has(name) || loose.has(name) || scripts.sends(name);
    const missing = [];
    for (const t of takes) {
      if (t.from !== '_POST' || !t.key || isSent(t.key)) continue;
      if (t.info !== page && pagesOf(t.info).some((p) => p !== page && (goals.get(p) ?? []).some((x) => x.form.names.has(t.key)))) continue; // Another page that loads this file has the field.
      if (!t.isPage && files.some((f) => partsOf(f).forms.some((x) => x.names.has(t.key)))) continue;
      if (t.isAsked && !t.isQuestion) continue; // $page = $_POST['page'] ?? 1
      if (t.under.some((n) => n !== t.key && !isSent(n))) continue; // The question around it is told already.
      if (!missing.some((m) => m.key === t.key)) missing.push(t);
    }
    for (const t of missing.slice(0, 4)) {
      const near = closest(t.key, [...sent]);
      once(`${t.info.file.path}:${t.key}`, () => report({ rule: 'form-not-read', file: t.info.file.path, line: t.line, certainty: near ? 'confirmed' : 'likely', note: `The page looks for "${t.key}", but no form sends it${near ? `. There is a field "${near}"` : ''}` }));
    }
  }

  // <a href="edit.php?id=5"> sends a name to the page as well.
  function linked(name, page) {
    const pattern = new RegExp(`${nameOf(page).replace(/\W/g, '\\$&')}\\?(?:[^"'\\s<>]*&(?:amp;)?)?${name.replace(/\W/g, '\\$&')}=`);
    return files.some((f) => pattern.test(f.text));
  }
}

// The pages on which people see the code of a file: itself, or all that load it.
function shownBy(world) {
  const cache = new Map();
  return (info) => {
    if (cache.has(info)) return cache.get(info);
    const out = [];
    const seen = new Set();
    const waiting = [info];
    while (waiting.length) {
      const now = waiting.pop();
      if (seen.has(now)) continue;
      seen.add(now);
      const by = world.loadersOf(now);
      if (!by.length || now === info) out.push(now);
      waiting.push(...by.map((l) => l.info));
    }
    cache.set(info, out);
    return out;
  };
}

// What the scripts of the app send: fetch(…, { body: JSON.stringify({ title }) }), data: { title: … }, "title=" + title
function scriptsOf(project) {
  const parts = [];
  for (const f of project.files) {
    if (f.isTest) continue;
    if (/^(?:javascript|typescript|vue|svelte|java|kotlin|dart|swift|csharp|python)$/.test(f.lang)) parts.push(f.text);
    else if (PAGES.test(f.lang)) for (const m of f.text.matchAll(/<script\b[^>]*>([^]*?)<\/script>/gi)) parts.push(m[1]);
  }
  const code = parts.join('\n');
  const cache = new Map();
  return {
    takesForms: project.files.some((f) => f.lang === 'javascript' && !f.isTest && /\bserialize(?:Array)?\s*\(|\bFormData\s*\(/.test(f.text)),
    sends(name) {
      if (!cache.has(name)) {
        const n = name.replace(/\W/g, '\\$&');
        cache.set(name, new RegExp(`append\\(\\s*["'\`]${n}["'\`]|["'\`]?(?<![\\w$.])${n}["'\`]?\\s*:(?!:)|[{,]\\s*${n}\\s*[,}]|[?&"'\`]${n}=|\\bname\\s*=\\s*\\\\?["']${n}\\b|\\["${n}"\\]|\\['${n}'\\]|\\bname["']?\\s*[,:]\\s*["']${n}["']`).test(code));
      }
      return cache.get(name);
    },
  };
}
