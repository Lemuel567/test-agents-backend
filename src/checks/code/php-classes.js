// The classes of a PHP app. A list of addresses only names a class and a method, so this finds the code behind the name.
import { createGuard } from '../guard.js';
import { readCode } from './read.js';
import { codeOf } from './text.js';

const NOTHING = { classes: [], statements: [], functions: [] };
const DECLARES = /^[ \t]*(?:(?:abstract|final|readonly)[ \t]+){0,3}(?:class|trait)[ \t]+(\w+)/gm;
const USES = /^[ \t]*use[ \t]+\\?([\w\\]{1,200}?)(?:\\\{([^{}]{0,2000})\}|[ \t]+as[ \t]+(\w+))?[ \t]*;/gm;
const MODIFIERS = /^(?:public|protected|private|readonly|static|\?)+/;
// $this->check(), $this->orders->place(), $this->orders()->place(), self::check(), Orders::place(), $orders->place()
const CALLS = /(\$?[A-Za-z_]\w*)(?:\??->|::)(?:(\w+)(\(\))?\??->)?(\w+)\s*\(/g;
const PLAIN_CALLS = /(?<![\w$>:\\])([a-z_]\w*)\s*\(/gi; // is_logged_in()
const FUNCTIONS = /^[ \t]*function[ \t]+&?(\w+)/gim;
const blank = (m) => m.replace(/[^\n]/g, ' ');
const known = new WeakMap(); // Project → its classes

export function phpClasses(project) {
  if (!known.has(project)) known.set(project, create(project));
  return known.get(project);
}

function create(project) {
  const guard = createGuard();
  const files = project.files.filter((f) => f.lang === 'php' && !f.isTest);
  const infos = new Map();
  const imports = new Map();
  const listed = (pattern) => {
    const out = new Map(); // Name → the files that have one
    for (const f of files) for (const m of f.text.matchAll(pattern)) out.set(m[1].toLowerCase(), [...(out.get(m[1].toLowerCase()) ?? []), f]);
    return out;
  };
  const places = listed(DECLARES);
  const helpers = listed(FUNCTIONS);

  // The values of all statements need a lot of memory. Whoever needs them later reads them again.
  const forgetValues = () => {
    for (const info of infos.values()) for (const s of info.statements) s.seq = s.parts = undefined;
  };

  const read = (file) => {
    if (!infos.has(file.path)) infos.set(file.path, guard.run(file.path, () => readCode(file, 'php', file.text.replace(/<\?php|\?>/g, blank))) ?? NOTHING);
    return infos.get(file.path);
  };

  // use App\Http\Controllers\Api\UserController as ApiUsers: the short name → the whole name
  const usesOf = (file) => {
    if (!imports.has(file.path)) {
      const out = new Map();
      for (const [, name, several, alias] of file.text.matchAll(USES)) {
        for (const one of several ? several.split(',').map((x) => `${name}\\${x.trim()}`) : [alias ? `${name} as ${alias}` : name]) {
          const [full, other] = one.split(/\s+as\s+/);
          out.set((other ?? full.split('\\').at(-1)).toLowerCase(), full);
        }
      }
      imports.set(file.path, out);
    }
    return imports.get(file.path);
  };

  // `from`: the file in which the name stands. Of two classes with the same name, the folders tell which one is meant.
  function find(name, from = null) {
    const [first, ...rest] = name.replace(/^\\/, '').split('\\');
    const start = from && !name.startsWith('\\') ? usesOf(from).get(first.toLowerCase()) : null;
    const full = [...(start ?? first).split('\\'), ...rest].filter(Boolean).reverse();
    const short = full[0]?.toLowerCase() ?? '';
    let best = null;
    let most = -1;
    for (const f of places.get(short) ?? []) {
      const parts = f.path.replace(/\.php$/i, '').split('/').reverse();
      let n = 0;
      while (n < full.length && parts[n]?.toLowerCase() === full[n].toLowerCase()) n++;
      if (n > most) [best, most] = [f, n];
    }
    return best ? read(best).classes.find((c) => c.name.toLowerCase() === short) ?? null : null;
  }

  // A function outside of all classes, when there is only one with that name
  function functionOf(name) {
    const all = [...new Set(helpers.get(name.toLowerCase()) ?? [])].flatMap((f) => read(f).functions.filter((fn) => !fn.cls && fn.name.toLowerCase() === name.toLowerCase()));
    return all.length === 1 ? all[0] : null;
  }

  // Traits: class OrderController { use AsksForLogin; … }
  const traitsOf = (cls) => {
    const block = cls.head.items.findLast((w) => w.t === 'block');
    cls.traits ??= cls.info.statements.slice(cls.from, cls.to).filter((s) => s.items[0]?.v === 'use' && s.inside === block).flatMap((s) => s.items.slice(1).filter((w) => w.t === 'id').map((w) => w.v));
    return cls.traits;
  };

  // A method of a class, or of a class or trait that it is built on
  function methodOf(cls, name, depth = 0) {
    const own = depth < 0 ? null : cls.methods.find((m) => m.name.toLowerCase() === name.toLowerCase()); // -1: parent::check()
    if (own || depth > 6) return own ?? null;
    for (const base of [...cls.bases, ...traitsOf(cls)]) {
      const other = find(base, cls.info.file);
      const found = other && other !== cls ? methodOf(other, name, depth + 1) : null;
      if (found) return found;
    }
    return null;
  }

  // The class behind $this->orders or $orders
  function classOf(name, fn, cls = fn.cls) {
    const { info } = fn;
    const { text } = info.file;
    const own = fn.params.find((p) => p.name === `$${name}`)?.type;
    const start = cls ? methodOf(cls, '__construct') : null;
    const given = start?.params.find((p) => p.name === `$${name}`)?.type.replace(MODIFIERS, '');
    const field = new RegExp(`(?:private|protected|public|readonly)\\s+\\??([A-Z][\\w\\\\]*)\\s+\\$${name}\\b`).exec(text)?.[1];
    const made = new RegExp(`(?:->|\\$)${name}\\s*=\\s*(?:new\\s+|model\\(\\s*['"]?)([A-Z][\\w\\\\]*)`).exec(text)?.[1];
    const type = [own, given, field, made].find((t) => t && /^\??[A-Z\\]/.test(t));
    if (type) return find(type.replace(/^\?/, ''), info.file);
    // CodeIgniter: $this->load->model('admin/Order_model', 'orders'). Without a name of its own, the class gives the name.
    const loaded = new RegExp(`->(?:model|library)\\(\\s*['"]([\\w/]+)['"]\\s*,\\s*(?:\\w+\\s*,\\s*)?['"]${name}['"]`).exec(text)?.[1];
    return find((loaded ?? name).split('/').at(-1));
  }

  // The app's own functions that a function calls, and what those call. `self`: the class it runs for, when that is built on fn's.
  function calledBy(fn, { self = fn.cls, depth = 2, seen = new Set([fn]) } = {}) {
    const add = (target, owner) => {
      if (!target || seen.has(target)) return;
      seen.add(target);
      if (depth > 1) calledBy(target, { self: owner, depth: depth - 1, seen });
    };
    const typeOf = (method) => (method && /^[A-Z]/.test(method.type) ? find(method.type, method.info.file) : null);
    for (const [, first, field, isCall, name] of codeOf(fn).matchAll(CALLS)) {
      if (seen.size > 20) break;
      const isOwn = /^(?:\$this|self|static|parent)$/.test(first);
      const getter = isCall && isOwn && self ? methodOf(self, field) : null; // $this->requireUser()->orders()
      const cls = field ? (!isOwn || !self ? null : isCall ? typeOf(getter) : classOf(field, fn, self)) : isOwn ? self : first.startsWith('$') ? classOf(first.slice(1), fn, self) : find(first, fn.info.file);
      add(getter, self);
      add(first === 'parent' && !field ? fn.cls && methodOf(fn.cls, name, -1) : cls && methodOf(cls, name), cls);
    }
    if (helpers.size) for (const [, name] of codeOf(fn).matchAll(PLAIN_CALLS)) if (helpers.has(name.toLowerCase()) && seen.size < 21) add(functionOf(name), null);
    return [...seen].slice(1);
  }

  return { files, read, find, functionOf, methodOf, classOf, calledBy, forgetValues };
}
