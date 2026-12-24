// ASP.NET apps in which a file is an address: Razor Pages (Pages/Orders/Delete.cshtml), Blazor (@page "/orders") and Web Forms (DeleteOrder.aspx).
import { AUTH, describeText } from './about.js';
import { joined } from './paths.js';
import { cleanText } from './text.js';

const PAGE_FILE = /(?:^|\/)(?:Areas\/(\w+)\/)?Pages\/((?:[^/]+\/)*[^/]+)\.cshtml\.cs$/i;
const HANDLER = /^On(Get|Post|Put|Patch|Delete)(\w*?)(?:Async)?$/; // OnPostDeleteAsync
const CONVENTION = /\.(Authorize|AllowAnonymousTo)(Area)?(Folder|Page)\(\s*"([^"\n]{0,200})"(?:\s*,\s*"([^"\n]{0,200})")?/g;
const SENDS_AWAY = /Response\.Redirect\(|Server\.Transfer\(|RedirectToLoginPage\(|HttpUnauthorized|\b40[13]\b/;
const ASKS_IN_BLAZOR = /<AuthorizeView|AuthenticationState|AuthorizeAsync\(|\bUser\.(?:Identity|IsInRole)|NavigateTo\(\s*\$?"[^"\n]*log-?in/i;

// lineage: a class with the ones it is built on. guardNotes: the notes that ask for a login. everywhere: one rule for the whole app
export function pageRoutes(app, project, { lineage, guardNotes, everywhere }, add) {
  const infos = app.infos.filter((i) => i.lang === 'csharp');
  razorPages();
  blazorPages();
  webForms();

  function razorPages() {
    // options.Conventions.AuthorizeFolder("/Orders"), AuthorizeAreaPage("Identity", "/Account/Logout"), AllowAnonymousToPage("/Index")
    const rules = infos.flatMap((i) => [...i.text.matchAll(CONVENTION)]).map(([, kind, area, what, a, b]) => ({
      isOpen: kind !== 'Authorize', path: joined(a, area ? b : '').toLowerCase(), isFolder: what === 'Folder', role: area ? '' : b ?? '',
    }));
    const rulesFor = (page) => rules.filter((r) => r.path === page || (r.isFolder && (r.path === '/' || page.startsWith(`${r.path}/`))));
    for (const info of infos) {
      const at = PAGE_FILE.exec(info.file.path);
      if (!at) continue;
      const view = project.byPath.get(info.file.path.replace(/\.cs$/, ''))?.text ?? '';
      const template = /^[ \t]*@page\s+"([^"\n]*)"/m.exec(view)?.[1] ?? '';
      const page = joined(at[1], at[2]);
      const found = rulesFor(page.toLowerCase());
      for (const cls of info.classes) {
        const all = lineage(cls);
        if (!all.some((c) => c.bases.some((b) => /PageModel$/.test(b)))) continue;
        const isOpen = cls.notes.some((n) => n.name === 'AllowAnonymous') || found.some((r) => r.isOpen);
        const inView = /^[ \t]*@attribute\s+\[(Authorize[^\]\n]*)\]/m.exec(view)?.[1];
        const guards = isOpen ? [] : [...all.flatMap((c) => guardNotes(c.notes)), ...(inView ? [inView] : []), ...found.map((r) => (r.role ? `Authorize(${r.role})` : 'Authorize'))];
        for (const fn of cls.methods) {
          const m = HANDLER.exec(fn.name);
          if (!m || !fn.isPublic || fn.isStatic) continue;
          const path = template.startsWith('/') ? template : joined(page.replace(/\/Index$/i, ''), template);
          add(fn, { method: m[1].toUpperCase(), path: `${path}${m[2] ? `?handler=${m[2]}` : ''}`, file: info.file.path, line: fn.line, guards, central: isOpen || everywhere, isOpen });
        }
      }
    }
  }

  // Blazor shows and changes data in the page itself, so a page without [Authorize] is open, whatever its buttons do.
  function blazorPages() {
    const imports = project.files.filter((f) => /(?:^|\/)_Imports\.razor$/.test(f.path) && /^[ \t]*@attribute\s+\[Authorize\b/m.test(f.text)).map((f) => f.dir);
    const inBrowser = project.all.filter((f) => /\.csproj$/.test(f.path) && /BlazorWebAssembly/.test(f.text)).map((f) => f.dir); // These pages ask an API for everything.
    const isBelow = (path, dir) => dir === '' || path.startsWith(`${dir}/`);
    for (const file of project.files) {
      if (!/\.razor$/.test(file.path) || file.isTest || inBrowser.some((dir) => isBelow(file.path, dir))) continue;
      const paths = [...file.text.matchAll(/^[ \t]*@page\s+"([^"\n]*)"/gm)].map((m) => m[1]);
      if (!paths.length) continue;
      const code = `${file.text}\n${project.byPath.get(`${file.path}.cs`)?.text ?? ''}`;
      const note = /^[ \t]*@attribute\s+\[(Authorize[^\]\n]*|AllowAnonymous)\]/m.exec(code)?.[1];
      const isOpen = note === 'AllowAnonymous';
      const guards = note && !isOpen ? [note] : !isOpen && imports.some((dir) => isBelow(file.path, dir)) ? ['Authorize'] : [];
      const more = describeText(code.replace(/\b(?:Http|_?http\w*|\w*Client)\.\w+\(/g, '('));
      for (const path of paths) {
        add(null, { method: 'ALL', path, file: file.path, line: file.lineAt(file.text.indexOf('@page')), guards, isOpen, central: isOpen || everywhere, more: { ...more, auth: more.auth || ASKS_IN_BLAZOR.test(code) } });
      }
    }
  }

  function webForms() {
    const views = project.files.filter((f) => /\.(?:aspx|ashx|asmx)$/i.test(f.path));
    if (!views.length) return;
    const rules = loginRules(project);
    const roots = project.files.filter((f) => /(?:^|\/)(?:web\.config|global\.asax)$/i.test(f.path)).map((f) => f.dir).sort((a, b) => a.length - b.length);
    for (const file of views) {
      const head = /<%@\s*(?:Page|WebHandler|WebService)\b([^%]*)%>/i.exec(file.text)?.[1];
      const named = (key) => new RegExp(`\\b${key}\\s*=\\s*"([^"]*)"`, 'i').exec(head ?? '')?.[1] ?? '';
      const name = (named('Inherits') || named('Class')).split('.').at(-1);
      const list = app.classes.get(name) ?? [];
      const cls = list.find((c) => c.info.file.path === `${file.path}.cs`) ?? list.find((c) => !/\.designer\.cs$/i.test(c.info.file.path));
      if (head === undefined || !cls) continue;
      const root = roots.find((dir) => dir === '' || file.path.startsWith(`${dir}/`)) ?? '';
      const path = `/${file.path.slice(root ? root.length + 1 : 0)}`;
      const above = [...lineage(cls).slice(1), ...mastersOf(file)].map(textOf).join('\n');
      const config = rules.findLast((r) => file.path.toLowerCase() === r.at || r.at === '' || file.path.toLowerCase().startsWith(`${r.at}/`));
      const guards = [...(config?.guard ? [config.guard] : []), ...(AUTH.test(above) && SENDS_AWAY.test(above) ? ['login check'] : [])];
      const place = { file: cls.info.file.path, guards, isOpen: Boolean(config?.isOpen), central: Boolean(config?.isOpen) };
      const services = cls.methods.filter((fn) => fn.notes.some((n) => n.name === 'WebMethod')); // Orders.asmx/Delete, also in a page
      for (const fn of services) add(fn, { ...place, method: 'POST', path: joined(path, fn.name), line: fn.line });
      if (/\.asmx$/i.test(file.path)) continue;
      const code = services.reduce((t, fn) => t.replace(textOf(fn), ''), textOf(cls));
      add(null, { ...place, method: 'ALL', path, line: cls.line, more: describeText(code) });
    }
  }

  // MasterPageFile="~/Admin.Master": the page around a page
  function mastersOf(file) {
    const name = /\bMasterPageFile\s*=\s*"~?\/?([^"]*)"/i.exec(file.text.slice(0, 2000))?.[1];
    const code = name && infos.find((i) => i.file.path.toLowerCase().endsWith(`${name.split('/').at(-1)}.cs`.toLowerCase()));
    return code ? code.classes : [];
  }
}

function textOf({ info, from, to }) {
  const [first, last] = [info.statements[from], info.statements[to - 1]];
  return first && last ? cleanText(info).slice(first.start, last.end) : '';
}

// <authorization><deny users="?" /></authorization> in web.config, for the whole app, one folder or one page
function loginRules(project) {
  const out = [];
  for (const f of project.files) {
    if (!/(?:^|\/)web\.config$/i.test(f.path)) continue;
    const text = f.text.split('<!--').map((part, i) => (i ? part.split('-->').slice(1).join('-->') : part)).join('');
    const [rest, ...places] = text.split(/<location\b/i);
    const after = places.map((p) => p.split(/<\/location>/i).slice(1).join('')).join('');
    const keep = (at, part) => {
      const rule = ruleIn(part);
      if (rule) out.push({ at: at.toLowerCase(), ...rule });
    };
    keep(f.dir, `${rest}${after}`);
    for (const p of places) keep([f.dir, /\bpath\s*=\s*"([^"]*)"/i.exec(p.split('>')[0])?.[1] ?? ''].filter(Boolean).join('/').replace(/\/$/, ''), p.split(/<\/location>/i)[0]);
  }
  return out.sort((a, b) => a.at.length - b.at.length);
}

function ruleIn(text) {
  const list = text.split(/<authorization>/i)[1]?.split(/<\/authorization>/i)[0];
  if (!list) return null;
  const first = /<(allow|deny)\b([^<>]*)>/i.exec(list);
  if (!first) return null;
  if (/allow/i.test(first[1]) && /\busers\s*=\s*"\*"/i.test(first[2])) return { isOpen: true };
  const role = /<allow\b[^<>]*\broles\s*=\s*"([^"]*)"/i.exec(list)?.[1];
  return /<deny\b[^<>]*\busers\s*=\s*"[?*]"/i.test(list) ? { guard: role ? `role check (${role})` : 'login check' } : null;
}
