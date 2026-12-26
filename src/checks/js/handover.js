// Input often travels: a route hands it to a service, which hands it to the database.
// This finds which function in which other file receives it, and what functions in other files give back.
import { keyName, pathOf, unwrap } from './ast.js';
import { createCallFinder, createLocator } from './calls.js';

// Collects the calls in one file that hand input to another file, in facts.calls. facts.asks holds every function of another file
// that is used, and facts.gives what the functions of this file give back.
export function handoverRules({ taint, facts, file, project, side, text }) {
  const { importOf, handover, answerOf, namesOf, isHanded, isRequest } = taint;
  const isShared = /\bexports?\b/.test(text);
  const readsAddress = side !== 'server' && /\blocation\b|\breferrer\b|\bURL\b|useSearchParams|useParams/.test(text);
  const { isInApp, targetOf } = createCallFinder({ taint, file, project });

  const look = (node, to) => {
    if (!to?.module || !isInApp(to.module)) return;
    facts.asks.set(`${to.module}#${to.name}`, to);
    const args = node.arguments.map(handover);
    if (args.some(Boolean)) facts.calls.push({ ...to, args, line: node.loc.start.line });
  };
  // Working out every answer would take long. It only matters for functions that input arrives at, or that read it themselves.
  const mayRead = (fn) => readsAddress || (side !== 'browser' && fn.params.some((p) => p.type === 'ObjectPattern' || isRequest(p) || /^(?:ctx|context|c|event)$/.test(p.name ?? '')));
  const keep = (fn) => {
    const names = isShared ? namesOf(fn) : [];
    if (!names.some(isHanded) && !(names.length && mayRead(fn))) return;
    const about = answerOf(fn);
    if (about?.own) about.own = { ...about.own, via: about.own.via ?? { file: file.path, line: fn.loc.start.line } };
    for (const name of names) facts.gives[name] = about;
  };
  return {
    'FunctionDeclaration:exit': keep,
    'FunctionExpression:exit': keep,
    'ArrowFunctionExpression:exit': keep,
    'CallExpression'(node) {
      if (node.callee.name !== 'require') look(node, targetOf(node.callee));
    },
    'NewExpression'(node) {
      if (node.arguments.length) look(node, { ...importOf(node.callee), name: 'constructor' });
    },
    // Files that only pass on what other files offer.
    'ExportNamedDeclaration'(node) {
      if (node.source) for (const s of node.specifiers) facts.passedOn.push({ as: s.exported.name ?? s.exported.value, module: node.source.value, name: s.local.name ?? s.local.value });
    },
    'ExportAllDeclaration'(node) {
      facts.passedOn.push({ as: node.exported ? (node.exported.name ?? node.exported.value) : '*', module: node.source.value, name: '*' });
    },
    'AssignmentExpression'(node) {
      const path = pathOf(node.left);
      const at = path?.[0] === 'exports' ? 1 : path?.[0] === 'module' && path[1] === 'exports' ? 2 : 0;
      if (!at || path.length > at + 1) return;
      const right = unwrap(node.right);
      if (right.type === 'ObjectExpression' && path.length === at) {
        for (const p of right.properties) {
          const from = importOf(p.type === 'Property' ? p.value : p.argument);
          if (from && (p.type !== 'Property' || keyName(p))) facts.passedOn.push({ as: p.type === 'Property' ? keyName(p) : '*', ...from });
        }
      } else if (importOf(right)) facts.passedOn.push({ as: path[at] ?? '*', ...importOf(right) });
    },
  };
}

// Keeps track of what each function in the app is given by other files, and what it gives back.
export function createLinks(project, facts) {
  const given = new Map(); // path → Map(function → [{ whole, props }, …])
  const checked = new Map(); // path → Set(functions that only run after a schema looked at the request)
  const find = createLocator(project, facts);
  const places = new Map();
  const locate = (from, module, name) => {
    const key = `${from}#${module}#${name}`;
    if (!places.has(key)) places.set(key, find(from, module, name));
    return places.get(key);
  };

  // Remembers a value unless something at least as open is known already.
  function add(slot, key, taint, path, line) {
    const known = slot[key];
    const flags = (t) => t.clean.split(' ').filter(Boolean);
    if (known && flags(known).every((f) => flags(taint).includes(f))) return false;
    slot[key] = { ...taint, via: taint.via ?? { file: path, line } };
    return true;
  }

  // Which functions give back something else than before: Set(path#name)
  const told = new Map();
  function newAnswers(paths) {
    const names = new Set();
    for (const path of paths) {
      for (const [name, about] of Object.entries(facts.get(path)?.gives ?? {})) {
        const now = about ? JSON.stringify(about) : '';
        if ((told.get(`${path}#${name}`) ?? '') === now) continue;
        told.set(`${path}#${name}`, now);
        names.add(`${path}#${name}`);
      }
    }
    return names;
  }

  // The files that get input back from these functions.
  function waitingFor(names) {
    const files = new Set();
    for (const [path, { asks, calls }] of names.size ? facts : []) {
      for (const { module, name } of asks.values()) {
        const to = locate(path, module, name);
        if (!to || to.path === path || !names.has(`${to.path}#${to.name}`)) continue;
        const about = facts.get(to.path)?.gives[to.name];
        if (about?.own || about?.by.some(({ index }) => calls.some((c) => c.module === module && c.name === name && c.args[index]))) files.add(path);
      }
    }
    return files;
  }

  return {
    locate,
    // answers: what a function of another file gives back. Undefined when it is not known, null when it is nothing from outside.
    of: (path) => ({
      given: given.get(path),
      checked: checked.get(path),
      answers(module, name) {
        const to = locate(path, module, name);
        return to ? facts.get(to.path)?.gives[to.name] : undefined;
      },
    }),
    // Takes in what these files hand over and give back. Returns the files that have to be read again.
    next(paths) {
      const all = [...paths];
      return new Set([...all.flatMap((path) => [...this.addCalls(path)]), ...waitingFor(newAnswers(all))]);
    },
    // Handlers in other files that sit behind a schema. Returns the files they are in.
    addChecked(path) {
      const files = new Set();
      for (const r of facts.get(path)?.routes ?? []) {
        const to = r.validated && r.handler.module ? locate(path, r.handler.module, r.handler.name) : null;
        if (!to) continue;
        if (!checked.has(to.path)) checked.set(to.path, new Set());
        checked.get(to.path).add(to.name);
        files.add(to.path);
      }
      return files;
    },
    // Takes in what a file hands over. Returns the files that now receive something new.
    addCalls(path) {
      const files = new Set();
      for (const call of facts.get(path)?.calls ?? []) {
        const to = locate(path, call.module, call.name);
        if (!to || to.path === path) continue;
        if (!given.has(to.path)) given.set(to.path, new Map());
        const functions = given.get(to.path);
        if (!functions.has(to.name)) functions.set(to.name, []);
        const slots = functions.get(to.name);
        call.args.forEach((arg, i) => {
          if (!arg) return;
          slots[i] ??= { props: null };
          if (arg.whole && add(slots[i], 'whole', arg.whole, path, call.line)) files.add(to.path);
          for (const [key, t] of Object.entries(arg.props ?? {})) if (add(slots[i].props ??= {}, key, t, path, call.line)) files.add(to.path);
        });
      }
      return files;
    },
  };
}

