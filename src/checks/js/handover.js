// Input often travels: a route hands it to a service, which hands it to the database.
// This finds which function in which other file receives it.
import { keyName, pathOf, unwrap } from './ast.js';
import { createCallFinder, createLocator } from './calls.js';

// Collects the calls in one file that hand input to another file, in facts.calls.
export function handoverRules({ taint, facts, file, project }) {
  const { importOf, handover } = taint;
  const { isInApp, targetOf } = createCallFinder({ taint, file, project });

  const look = (node, to) => {
    if (!to?.module || !isInApp(to.module)) return;
    const args = node.arguments.map(handover);
    if (args.some(Boolean)) facts.calls.push({ ...to, args, line: node.loc.start.line });
  };
  return {
    'CallExpression'(node) {
      if (node.arguments.length && node.callee.name !== 'require') look(node, targetOf(node.callee));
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

// Keeps track of what each function in the app is given by other files.
export function createLinks(project, facts) {
  const given = new Map(); // path → Map(function → [{ whole, props }, …])
  const checked = new Map(); // path → Set(functions that only run after a schema looked at the request)
  const locate = createLocator(project, facts);

  // Remembers a value unless something at least as open is known already.
  function add(slot, key, taint, path, line) {
    const known = slot[key];
    const flags = (t) => t.clean.split(' ').filter(Boolean);
    if (known && flags(known).every((f) => flags(taint).includes(f))) return false;
    slot[key] = { ...taint, via: taint.via ?? { file: path, line } };
    return true;
  }

  return {
    of: (path) => ({ given: given.get(path), checked: checked.get(path) }),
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

