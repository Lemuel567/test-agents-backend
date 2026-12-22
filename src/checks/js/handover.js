// Input often travels: a route hands it to a service, which hands it to the database.
// This finds which function in which other file receives it.
import { ancestor, keyName, pathOf, propName, unwrap } from './ast.js';

// Collects the calls in one file that hand input to another file, in facts.calls.
export function handoverRules({ taint, facts, file, project }) {
  const { importOf, findVariable, handover } = taint;
  const inApp = new Map();
  const isInApp = (module) => {
    if (!inApp.has(module)) inApp.set(module, Boolean(project.resolveImport(file.path, module)));
    return inApp.get(module);
  };

  // What an object is made of: new UserService(), Container.get(UserService) or createUsers(db).
  function kindOf(value) {
    const n = unwrap(value);
    if (n?.type === 'NewExpression') return importOf(n.callee);
    if (n?.type === 'AwaitExpression') return kindOf(n.argument);
    if (n?.type !== 'CallExpression' || n.callee.name === 'require') return null;
    return n.arguments.map((a) => (unwrap(a)?.type === 'Identifier' ? importOf(a) : null)).find((m) => m && isInApp(m.module)) ?? importOf(n.callee);
  }

  const typeOf = (node) => {
    const type = node?.typeAnnotation?.typeAnnotation;
    return type?.type === 'TSTypeReference' && type.typeName.type === 'Identifier' ? importOf(type.typeName) : null;
  };

  // this.users, where the class says what "users" is.
  function kindOfField(member) {
    const name = propName(member);
    const body = ancestor(member, (n) => n.type === 'ClassBody');
    for (const part of body?.body ?? []) {
      if (part.type === 'PropertyDefinition' && keyName(part) === name) return typeOf(part) ?? kindOf(part.value);
      if (part.type !== 'MethodDefinition' || part.kind !== 'constructor') continue;
      for (const p of part.value.params) {
        const own = p.type === 'TSParameterProperty' ? (p.parameter.left ?? p.parameter) : null;
        if (own?.name === name) return typeOf(own);
      }
      for (const s of part.value.body?.body ?? []) {
        const set = s.type === 'ExpressionStatement' && s.expression.type === 'AssignmentExpression' ? s.expression : null;
        if (pathOf(set?.left)?.join('.') !== `this.${name}`) continue;
        const from = unwrap(set.right);
        return kindOf(from) ?? (from.type === 'Identifier' ? importOf(from) ?? typeOf(findVariable(from)?.defs[0]?.name) : null);
      }
    }
    return null;
  }

  // Module and name of the function that a call runs.
  function targetOf(callee) {
    const direct = importOf(callee);
    if (direct) return direct;
    const c = unwrap(callee);
    const method = c?.type === 'MemberExpression' ? propName(c) : null;
    if (!method) return null;
    const on = unwrap(c.object);
    let kind = null;
    if (on.type === 'Identifier') {
      const def = findVariable(on)?.defs[0];
      kind = def?.type === 'Parameter' ? typeOf(def.name) : kindOf(def?.node?.init);
    } else if (on.type === 'MemberExpression' && on.object.type === 'ThisExpression') kind = kindOfField(on);
    else if (on.type === 'NewExpression') kind = kindOf(on);
    return kind && { module: kind.module, name: `${kind.name}.${method}` };
  }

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

const last = (name) => (name === '*' ? 'default' : name.split('.').at(-1));

// Keeps track of what each function in the app is given by other files.
export function createLinks(project, facts) {
  const given = new Map(); // path → Map(function → [{ whole, props }, …])
  const checked = new Map(); // path → Set(functions that only run after a schema looked at the request)

  // The file that really holds what an import names, through files that only pass it on.
  function locate(from, module, name, depth = 0) {
    const file = project.resolveImport(from, module);
    if (!file || file.isTest) return null;
    const [first, ...rest] = name.split('.');
    const links = depth < 4 ? facts.get(file.path)?.passedOn ?? [] : [];
    for (const link of links) {
      if (link.as !== first && link.as !== '*') continue;
      const inner = link.as === '*' ? [first, ...rest] : [link.name, ...rest].filter((n, i) => i || (n !== '*' && n !== 'default') || !rest.length);
      const found = locate(file.path, link.module, inner.join('.'), depth + 1);
      if (found && (link.as !== '*' || facts.get(found.path)?.exports[last(name)])) return found;
    }
    return { path: file.path, name: last(name) };
  }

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

