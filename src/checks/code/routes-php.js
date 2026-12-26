// The addresses of Laravel, Lumen and Slim apps, and of apps with a small router.
import { AUTH } from './about.js';
import { checksWhereLoaded } from './laravel-checks.js';
import { phpClasses } from './php-classes.js';
import { dialectOf, isCheck, readList, textsIn } from './php-lists.js';
import { codeOf } from './text.js';
import { valuesOf } from './trees.js';

export function phpRoutes(project, add) {
  const php = phpClasses(project);
  const lists = php.files.map((file) => ({ file, dialect: dialectOf(file, project) })).filter((x) => /^(?:laravel|lumen|slim|router)$/.test(x.dialect ?? ''));
  if (!lists.length) return;
  const provider = project.files.filter((f) => /RouteServiceProvider\.php$|bootstrap\/app\.php$/.test(f.path)).map((f) => f.text).join('\n');
  const around = everywhere(project, php);
  const whereLoaded = checksWhereLoaded(project);

  for (const { file, dialect } of lists) {
    const name = file.path.split('/').at(-1).replace('.php', '').replace(/[^\w-]/g, '');
    const isOwn = dialect === 'router';
    const isWatched = isOwn && asksFirst(php.read(file));
    const prefix = dialect === 'slim' || isOwn ? '' : new RegExp(`prefix\\(\\s*['"]([^'"]+)['"]\\s*\\)(?:(?!;)[\\s\\S]){0,200}?routes/${name}\\.php`).exec(provider)?.[1] ?? (name === 'api' && dialect === 'laravel' ? 'api' : '');
    const guards = dialect === 'laravel' ? whereLoaded(file.path).filter((n) => isCheck(n, file, php, project)) : [];
    readList(file, dialect, { php, project, prefix, guards }, (r) => {
      const { fn } = r;
      if (r.page) return;
      // class UpdateArticle extends FormRequest { function authorize() { … } }: Laravel asks it first.
      const forms = (fn?.params ?? []).map((p) => (/^\??[A-Z\\]/.test(p.type) ? php.find(p.type.replace(/^\?/, ''), fn.info.file) : null)).map((c) => c && php.methodOf(c, 'authorize')).filter(Boolean);
      const start = r.cls && dialect !== 'laravel' ? php.methodOf(r.cls, '__construct') : null;
      const outer = around.filter((a) => a.covers(r.path));
      add(fn ?? r.closure, {
        method: r.method, path: r.path, file: file.path, line: r.line, isOpen: r.isOpen, place: { raw: r.raw, limited: r.limited, isSlim: dialect === 'slim' },
        before: [...forms, ...(start ? [start] : []), ...(fn ? php.calledBy(fn, { self: r.cls }) : [])],
        guards: [...outer.filter((a) => !a.isDoubtful).map((a) => a.name), ...r.guards], central: r.isOpen || isWatched || outer.some((a) => a.isDoubtful),
      });
    });
  }
  php.forgetValues();
}

// A check at the top of the file with the addresses runs before all of them.
function asksFirst(info) {
  const top = info.statements.filter((s) => !s.inside).map((s) => info.text.slice(s.items[0]?.s ?? s.end, s.end)).filter((code) => !/^(?:abstract\s+|final\s+)?(?:class|trait|interface)\b|\b(?:function|fn)\b/.test(code)).join('\n');
  return AUTH.test(top) || /\b(?:auth|login|session)\w*\.php['"]/i.test(top);
}

const known = new WeakMap();
/** Files that a small router opens for an address: 'notes/destroy.php' → [{ method, path, guards }] */
export function pagesInLists(project) {
  if (known.has(project)) return known.get(project);
  const out = new Map();
  known.set(project, out);
  const php = phpClasses(project);
  for (const file of php.files) {
    if (dialectOf(file, project) !== 'router') continue;
    readList(file, 'router', { php, project }, (r) => {
      const page = r.page?.replace(/^(?:\.{0,2}\/)+/, '');
      const to = page && php.files.filter((f) => f.path === page || f.path.endsWith(`/${page}`)).sort((a, b) => a.path.length - b.path.length)[0];
      if (to) out.set(to.path, [...(out.get(to.path) ?? []), { method: r.method, path: r.path, guards: r.guards }]);
    });
  }
  return out;
}

// Slim: $app->add(new JwtAuthentication(['path' => '/api', 'ignore' => ['/api/login']])). Lumen: $app->middleware([Authenticate::class])
function everywhere(project, php) {
  const out = [];
  for (const file of php.files) {
    const isLumen = /(^|\/)bootstrap\/app\.php$/.test(file.path) && /\$app->middleware\(/.test(file.text);
    if (!isLumen && !(/\$app\s*->\s*add(?:Middleware)?\s*\(/.test(file.text) && /\bSlim\\|"slim\/slim"/.test(`${file.text}${project.packageText}`))) continue;
    const info = php.read(file);
    for (const s of info.statements) {
      const v = valuesOf(s, info).find((x) => x.op === undefined && x.kind === 'name');
      const step = v?.name === '$app' && v.steps.length === 1 && (isLumen ? /^middleware$/ : /^add(?:Middleware)?$/).test(v.steps[0].name) ? v.steps[0] : null;
      if (step?.args?.length !== 1) continue;
      const given = step.args[0].find((x) => x.kind === 'new');
      const settings = given?.args.flatMap((a) => a.find((x) => x.kind === 'group' && x.name === '[')?.args ?? []) ?? [];
      const textsOf = (label) => settings.filter((a) => a.label === label).flatMap(textsIn);
      for (const name of given ? [given.name] : textsIn(step.args[0])) {
        if (!isCheck(name, file, php, project)) continue;
        const cls = php.find(name, file);
        const fn = cls ? ['process', '__invoke', 'handle'].map((m) => php.methodOf(cls, m)).find(Boolean) : null;
        // Its own code may leave some addresses out.
        const isDoubtful = settings.some((a) => /^(?:rules|before|secure)$/.test(a.label ?? '')) || (fn ? /getPath\(|getUri\(|->is\(|in_array/.test(codeOf(fn)) || !AUTH.test(codeOf(fn)) : false);
        const [only, free] = [textsOf('path'), [...textsOf('ignore'), ...textsOf('passthrough'), ...textsOf('except')]];
        const isUnder = (path) => (p) => path === p || path.startsWith(`${p.replace(/\/$/, '')}/`);
        out.push({ name: `${name.split('\\').at(-1)}`, isDoubtful, covers: (path) => (!only.length || only.some(isUnder(path))) && !free.some(isUnder(path)) });
      }
    }
  }
  return out;
}
