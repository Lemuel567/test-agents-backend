// The addresses of Symfony apps: #[Route] above a method, and who may open them. That stands above the method too, or in security.yaml.
import { parse } from 'yaml';
import { letsAllThrough } from './address-parts.js';
import { phpClasses } from './php-classes.js';
import { joined } from './paths.js';
import { written } from './read.js';

const VERBS = /\b(?:METHOD_)?(GET|POST|PUT|PATCH|DELETE)\b/g;
const HAS_ROUTES = /#\[\s*(?:[\w\\]+\\)?(?:Route|ApiResource|Get|Post|Put|Patch|Delete)\b|@(?:\w+\\)?(?:Route|ApiResource|Get|Post|Put|Patch|Delete)\s*\(/;
const REST = /^(?:Get|Post|Put|Patch|Delete)$/;
const PUBLIC = /PUBLIC_ACCESS|IS_AUTHENTICATED_ANONYMOUSLY|\bIS_ANONYMOUS\b/;
const EVERYBODY = /^(?:ROLE_USER|IS_AUTHENTICATED\w*|IS_REMEMBERED)$/; // Everybody with an account has these.
const ASKS_METHOD = /isMethod\(|getMethod\(|isMethodSafe|isSubmitted\(|isCsrfTokenValid\(|->request->(?:get|all|has)\(|getPayload\(/;
const RECORD = /^\??[A-Z\\](?!.*(?:Request|Response|Interface|Service|Manager|Repository|Factory|Helper|Security|Session|Logger|Mailer|Translator|Bus|Client|Handler|Provider|Form\w*|Validator|Serializer|User)$)/;
const ASKS = /\bsecurity\w*["']?\s*(?:=>|[:=])\s*("[^"]*"|'[^']*')/; // security: "is_granted('ROLE_USER')", or "security"="…" before version 3
const LIMIT = 400_000; // Characters

export function symfonyRoutes(project, add) {
  const php = phpClasses(project);
  const isSymfony = /"symfony\/(?:framework-bundle|symfony|routing)"/.test(project.packageText);
  const files = php.files.filter((f) => HAS_ROUTES.test(f.text) && (isSymfony || /\bSymfony\\|\bFOS\\|\bApiPlatform\\|\bSensio\\/.test(f.text)));
  const lists = project.files.filter((f) => /\.ya?ml$/.test(f.path) && /(^|\/)config\/(?:routes|routing)[\w/.-]*\.ya?ml$/.test(f.path) && f.text.length < LIMIT);
  if (!files.length) return;
  const apps = new Map(); // Folder of an app → its settings. A project can hold several.
  const appOf = (path) => {
    const root = [...roots].filter((r) => path.startsWith(r)).sort((a, b) => b.length - a.length)[0] ?? '';
    if (!apps.has(root)) apps.set(root, { ...rulesOf(project, root), prefixes: prefixesIn(lists.filter((f) => f.path.startsWith(root)), root), isWatched: watches(php, root) });
    return apps.get(root);
  };
  const roots = new Set(project.files.filter((f) => /(^|\/)(?:app\/)?config\/(?:packages\/)?security\.(?:ya?ml|php)$/.test(f.path)).map((f) => f.path.replace(/(?:app\/)?config\/(?:packages\/)?security\.\w+$/, '')));

  for (const file of files) {
    const app = appOf(file.path);
    for (const cls of php.read(file).classes) {
      const top = notesOf(cls, file);
      const outer = top.find((n) => n.name === 'Route');
      const base = joined(app.prefixes.of(file.path), outer ? routeIn(outer.text).path : '');
      const limits = outer ? limitedIn(outer.text) : [];
      const shared = checksIn(top);
      for (const fn of cls.methods) {
        const notes = notesOf(fn, file);
        const own = checksIn(notes);
        const older = notes.find((n) => n.name === 'Method')?.text; // @Method("POST")
        for (const n of notes) {
          if (n.name !== 'Route' && !(REST.test(n.name) && /\bFOS\\/.test(file.text))) continue;
          const { path, raw, methods, name } = routeIn(n.text);
          const place = { raw: joined(base, raw), limited: new Set([...limits, ...limitedIn(n.text)]), byOrder: false };
          const asked = REST.test(n.name) ? [n.name.toUpperCase()] : older ? verbsIn(older) : methods;
          for (const method of asked) send(fn, cls, { method, path: joined(base, path), name, place, checks: [...shared, ...own] }, app);
        }
      }
      // class OrderController { #[Route('/orders')] … __invoke() }
      const single = outer && !cls.methods.some((m) => notesOf(m, file).some((n) => n.name === 'Route')) ? php.methodOf(cls, '__invoke') : null;
      if (single) for (const method of routeIn(outer.text).methods) send(single, cls, { method, path: base, checks: [...shared, ...checksIn(notesOf(single, file))] }, app);
      for (const n of top) if (n.name === 'ApiResource') resource(cls, n, top, app, file);
    }
  }

  function send(fn, cls, { method, path, name = '', place, checks }, app) {
    const rule = app.ruleFor(method, path, name);
    const guards = [...rule.guards, ...checks.filter((c) => c.guard).map((c) => c.guard)];
    const isOpen = !guards.length && (rule.isOpen || checks.some((c) => c.isOpen));
    const { code, isOwned } = { code: written(fn.info, [fn.head.items[0], fn.head.items.at(-1)]), isOwned: checks.some((c) => c.isOwned) };
    add(fn, {
      method, path, place, file: fn.info.file.path, line: fn.line, guards, isOpen, central: isOpen || app.isWatched, before: php.calledBy(fn, { self: cls }),
      more: { asksMethod: ASKS_METHOD.test(code), ...(isOpen && { auth: false }), ...(isOwned && { owner: true, self: true }), ...(/\{\w/.test(path) && fn.params.some((p) => RECORD.test(p.type)) && { byId: true }) },
    });
  }

  // API Platform: #[ApiResource] above a record makes addresses that read, add, change and delete it.
  function resource(cls, note, top, app, file) {
    const name = /\bshortName\s*:\s*['"](\w+)/.exec(note.text)?.[1] ?? cls.name;
    const plural = name.replace(/(?<=[a-z\d])(?=[A-Z])/g, '_').toLowerCase().replace(/([^aeiou])y$/, '$1ie').replace(/(s|x|z|ch|sh)$/, '$1e') + 's';
    const listed = [...note.text.matchAll(/\bnew\s+(?:\w+\\)?(Get|GetCollection|Post|Put|Patch|Delete)\s*\(/g)].map((m) => ({ kind: m[1], text: argumentsAt(note.text, m.index + m[0].length) }));
    const beside = top.filter((n) => /^(?:Get|GetCollection|Post|Put|Patch|Delete)$/.test(n.name)).map((n) => ({ kind: n.name, text: n.text }));
    const older = olderOperations(note.text);
    const operations = listed.length || beside.length ? [...listed, ...beside] : older ?? ['GetCollection', 'Get', 'Post', 'Patch', 'Delete'].map((kind) => ({ kind, text: '' }));
    const rest = [...listed, ...(older ?? [])].reduce((text, o) => (o.text ? text.replace(o.text, () => '') : text), note.text);
    for (const { kind, text } of operations) {
      const method = kind === 'GetCollection' ? 'GET' : kind.toUpperCase();
      const isOne = /^(?:Get|Put|Patch|Delete)$/.test(kind);
      const given = /\buriTemplate\s*:\s*['"]([^'"]+)/;
      const path = (given.exec(text)?.[1] ?? (isOne ? null : given.exec(rest)?.[1]) ?? joined(plural, isOne ? '/{id}' : '')).replace(/\{\._format\}$/, '');
      const check = checkIn('Security', ASKS.exec(text)?.[1] ?? ASKS.exec(rest)?.[1] ?? '');
      const full = joined(app.prefixes.api, path);
      const rule = app.ruleFor(method, full, '');
      const guards = [...rule.guards, ...(check?.guard ? [check.guard] : [])];
      const isOwned = Boolean(check?.isOwned);
      add(null, {
        method, path: full, file: file.path, line: file.lineAt(note.at), guards, isOpen: rule.isOpen && !guards.length, central: app.isWatched || rule.isOpen,
        more: { known: true, writes: method !== 'GET', reads: true, byId: isOne, owner: isOwned, self: isOwned, role: false, auth: false },
      });
    }
  }
}

// Before version 3: itemOperations={"get", "delete"={"security"="…"}}
function olderOperations(text) {
  const out = [];
  for (const m of text.matchAll(/\b(item|collection)Operations["']?\s*(?:=>|[:=])\s*[{[]/g)) {
    const inside = argumentsAt(text, m.index + m[0].length, /[{[(]/, /[}\])]/);
    let depth = 0;
    for (const w of inside.matchAll(/["'](get|post|put|patch|delete)["']|[{[(]|[}\])]/gi)) {
      if (w[1]) {
        if (depth) continue;
        const own = /^\s*(?:=>|[:=])\s*[{[]/.exec(inside.slice(w.index + w[0].length));
        out.push({ kind: m[1] === 'collection' && /get/i.test(w[1]) ? 'GetCollection' : w[1][0].toUpperCase() + w[1].slice(1).toLowerCase(), text: own ? argumentsAt(inside, w.index + w[0].length + own[0].length, /[{[(]/, /[}\])]/) : '' });
      } else depth += /[{[(]/.test(w[0]) ? 1 : -1;
    }
  }
  return out.length ? out : null;
}

// Attributes, and the older annotations in the comment above: [{ name, text, at }]
function notesOf(item, file) {
  const { info, head } = item;
  const out = item.notes.map((n) => ({ name: n.name, text: n.items.length ? info.text.slice(n.items[0].s, n.items.at(-1).e) : '', at: n.s }));
  const before = file.text.slice(Math.max(0, head.items[0].s - 6000), head.items[0].s).trimEnd();
  const from = before.endsWith('*/') ? before.lastIndexOf('/**') : -1;
  if (from < 0) return out;
  const doc = before.slice(from).replace(/^[ \t]*\*(?!\/)/gm, ' ');
  for (const m of doc.matchAll(/@(?:\w+\\)?([A-Z]\w+)[ \t]*(\()?/g)) out.push({ name: m[1], text: m[2] ? argumentsAt(doc, m.index + m[0].length) : '', at: head.items[0].s });
  return out;
}

// The text up to the bracket that closes the one before `at`
function argumentsAt(text, at, opens = /\(/, closes = /\)/) {
  let depth = 1;
  let quote = '';
  for (let i = at; i < text.length; i++) {
    const c = text[i];
    if (quote) {
      if (c === '\\') i++;
      else if (c === quote) quote = '';
    } else if (c === '"' || c === "'") quote = c;
    else if (opens.test(c)) depth++;
    else if (closes.test(c) && --depth === 0) return text.slice(at, i);
  }
  return text.slice(at);
}

const verbsIn = (text) => [...text.matchAll(VERBS)].map((m) => m[1]);

// '/orders/{id}', name: 'order_delete', methods: ['POST']. The older way writes = and { }.
function routeIn(text) {
  const start = /^\s*(?:[[{]\s*["'][\w-]+["']\s*=>?\s*)?["']([^"']*)["']/.exec(text)?.[1] ?? /\bpath\s*[:=]\s*(?:[[{]\s*["'][\w-]+["']\s*=>?\s*)?["']([^"']*)["']/.exec(text)?.[1] ?? '';
  const asked = /\bmethods\s*[:=]\s*(\[[^\][]*\]|\{[^{}]*\}|["'][^"']*["']|[\w\\]+::METHOD_\w+)/.exec(text)?.[1];
  return { raw: start, path: start.replace(/\{(!?\w+)(?:<[^<>]*>)?(?:\?[^{}]*)?\}/g, '{$1}').replace(/\.\{_format\}$/, ''), methods: asked ? verbsIn(asked) : ['ALL'], name: /\bname\s*[:=]\s*["']([\w.-]+)/.exec(text)?.[1] ?? '' };
}

// requirements: ['id' => '\d+', 'page' => Requirement::POSITIVE_INT], or requirements={"id"="\d+"}
function limitedIn(text) {
  const inside = /\brequirements\s*[:=]\s*[[{]([^\][{}]{0,1000})/.exec(text)?.[1] ?? '';
  return [...inside.matchAll(/["'](\w+)["']\s*=>?\s*(?:["']([^"']*)["']|[\w\\]*Requirement::(\w+))/g)].filter((m) => (m[3] ? m[3] !== 'CATCH_ALL' : !letsAllThrough(m[2]))).map((m) => m[1]);
}

const checksIn = (notes) => notes.map((n) => (/^(?:IsGranted|Security)$/.test(n.name) ? checkIn(n.name, n.text) : null)).filter(Boolean);

// IsGranted('ROLE_ADMIN'), IsGranted('EDIT', subject: 'order'), Security("is_granted('ROLE_USER') and object.owner == user")
function checkIn(name, text) {
  if (!text) return null;
  if (PUBLIC.test(text)) return { isOpen: true };
  const roles = [...text.matchAll(/\b(?:ROLE|IS)_[A-Z_]+/g)].map((m) => m[0]); // 'ROLE_ADMIN' or User::ROLE_ADMIN
  const isOwned = name === 'IsGranted' ? /,\s*(?:subject\s*[:=]\s*)?["'[{n]/.test(text.replace(/\b(?:message|statusCode|exceptionCode)\s*[:=].*/s, '')) : /\bobject\b|\bprevious_object\b|===?\s*user\b|\buser\s*===?|is_granted\(\s*["'][^"']*["']\s*,/.test(text);
  const strong = roles.find((r) => !EVERYBODY.test(r)) ?? (roles.length ? null : /["']([\w.:-]{2,60})["']/.exec(text)?.[1]);
  return { guard: strong ? `${name}('${strong}')` : 'login check', isOwned };
}

// The folders that get a path in front of them: config/routes.yaml → { of(file path), api }
function prefixesIn(lists, root) {
  const folders = [];
  let api = '';
  let all = '';
  for (const file of lists) {
    const list = read(file);
    for (const entry of Object.values(list)) {
      if (!entry || typeof entry !== 'object' || !entry.resource) continue;
      const prefix = typeof entry.prefix === 'string' ? entry.prefix : typeof entry.prefix === 'object' ? String(Object.values(entry.prefix ?? {})[0] ?? '') : '';
      const resource = typeof entry.resource === 'string' ? entry.resource : String(entry.resource?.path ?? '');
      if (entry.type === 'api_platform') api = prefix;
      else if (resource === 'routing.controllers') all = prefix;
      else if (prefix && /ontroller/.test(resource)) folders.push({ folder: folderOf(file, resource, root), prefix });
    }
  }
  folders.sort((a, b) => b.folder.length - a.folder.length);
  return { api, of: (path) => folders.find((f) => f.folder && path.startsWith(f.folder))?.prefix ?? all };
}

// ../src/Controller/Admin/ next to config/routes.yaml, or @AppBundle/Controller/Admin
function folderOf(file, resource, root) {
  if (resource.startsWith('@')) return `${root}src/${resource.slice(1)}`;
  const out = file.path.split('/').slice(0, -1);
  for (const part of resource.split('/')) if (part === '..') out.pop(); else if (part && part !== '.' && !part.includes('*')) out.push(part);
  return out.join('/');
}

function read(file) {
  try {
    const all = parse(file.text, { logLevel: 'silent', strict: false, uniqueKeys: false, maxAliasCount: 100 });
    return all && typeof all === 'object' ? all : {};
  } catch {
    return {};
  }
}

// security.yaml: { path: ^/admin, roles: ROLE_ADMIN }. The first rule that fits counts.
function rulesOf(project, root) {
  const file = project.files.find((f) => f.path.startsWith(root) && /^(?:app\/)?config\/(?:packages\/)?security\.ya?ml$/.test(f.path.slice(root.length)) && f.text.length < LIMIT);
  const settings = file ? read(file).security ?? {} : {};
  const listIn = (x) => (Array.isArray(x) ? x : x && typeof x === 'object' ? Object.values(x) : []);
  const firewalls = listIn(settings.firewalls).filter((f) => f && typeof f === 'object');
  const open = firewalls.filter((f) => f.security === false && f.pattern).map((f) => patternOf(f.pattern));
  // Before version 5, a firewall without "anonymous" asked everybody for a login.
  const major = Number(/"symfony\/(?:security-bundle|symfony|framework-bundle)"\s*:\s*"[^\d"]{0,4}(\d+)/.exec(project.packageText)?.[1] ?? 6);
  const closed = major < 5 ? firewalls.filter((f) => f.security !== false && !('anonymous' in f) && !('lazy' in f) && Object.keys(f).some((k) => /login|basic|guard|jwt|oauth|token|digest|ldap/i.test(k))).map((f) => (f.pattern ? patternOf(f.pattern) : /^/)) : [];
  const rules = listIn(settings.access_control).filter((r) => r && typeof r === 'object' && !r.ips && !r.ip && !r.host).map((r) => {
    const roles = [r.roles ?? r.role ?? []].flat().map(String);
    const strong = roles.find((x) => !EVERYBODY.test(x) && !PUBLIC.test(x));
    return {
      pattern: r.path === undefined || r.path === null ? /^/ : patternOf(r.path), route: r.route ?? null, methods: [r.methods ?? r.method ?? []].flat().map((m) => String(m).toUpperCase()),
      isOpen: roles.length ? roles.every((x) => PUBLIC.test(x)) : !r.allow_if, guard: strong ? `access_control('${strong}')` : 'login check',
    };
  });

  const ruleFor = (method, path, name) => {
    const at = path.replace(/\{_locale\}/g, 'en').replace(/\{[^{}]*\}/g, '1').slice(0, 200);
    if (open.some((p) => p?.test(at))) return { guards: [], isOpen: true };
    for (const r of rules) {
      if (!r.pattern) return { guards: [], isOpen: true }; // A pattern that is too hard to judge
      if ((r.route && r.route !== name) || !r.pattern.test(at) || (r.methods.length && method !== 'ALL' && !r.methods.includes(method))) continue;
      return r.isOpen ? { guards: [], isOpen: true } : { guards: [r.guard], isOpen: false };
    }
    return { guards: closed.some((p) => p?.test(at)) ? ['login check'] : [], isOpen: false };
  };
  return { ruleFor };
}

// Patterns come from the app, so only simple ones are used: a complicated one could take forever.
function patternOf(text) {
  const source = String(text).replace(/^\{(.*)\}$/s, '$1').replace(/%[\w.]+%/g, '[^/]+'); // ^/(%app_locales%)/admin
  if (source.length > 300 || /\)[*+{]/.test(source) || (source.match(/[*+{]/g) ?? []).length > 3 || /\(\?[^:!=]|\\\d/.test(source)) return null;
  try {
    return new RegExp(source);
  } catch {
    return null;
  }
}

// A listener that looks at every request before a page does
const watches = (php, root) => php.files.some((f) => f.path.startsWith(root) && /KernelEvents::(?:REQUEST|CONTROLLER)\b|['"]kernel\.(?:request|controller)['"]|AsEventListener\b/.test(f.text) && /RequestEvent|ControllerEvent|GetResponseEvent|FilterControllerEvent/.test(f.text) && /AccessDenied|isGranted|getUser\(|getToken\(|Unauthorized/.test(f.text));
