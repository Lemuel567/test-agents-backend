// Finds the function that a call runs: in the same file, or in another file of the app.
import { ancestor, isFunction, keyName, pathOf, propName, unwrap } from './ast.js';

export function createCallFinder({ taint, file, project }) {
  const { importOf, findVariable } = taint;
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

  const meaning = (node) => {
    const def = node?.type === 'Identifier' ? findVariable(node)?.defs[0] : null;
    return /^(?:FunctionName|ClassName)$/.test(def?.type ?? '') ? def.node : unwrap(def?.node?.init) ?? null;
  };
  // The function itself, also inside asyncHandler(async () => { … }) or cache(async () => { … })
  const functionIn = (node) => {
    const n = unwrap(node);
    if (isFunction(n)) return n;
    const inner = n?.type === 'CallExpression' ? unwrap(n.arguments.find((a) => isFunction(unwrap(a)))) : null;
    return inner ?? null;
  };

  // The function of this file: placeOrder(…), this.place(…), orders.place(…) where orders = { place() { … } } or new Orders()
  function ownFunction(callee) {
    const c = unwrap(callee);
    if (c?.type === 'Identifier') return functionIn(meaning(c));
    const name = c?.type === 'MemberExpression' ? propName(c) : null;
    if (!name) return null;
    const on = unwrap(c.object);
    let holder = on.type === 'ThisExpression' ? ancestor(c, (n) => n.type === 'ClassBody')?.parent : meaning(on);
    if (holder?.type === 'NewExpression') holder = meaning(unwrap(holder.callee));
    const parts = holder?.type === 'ObjectExpression' ? holder.properties : /^Class/.test(holder?.type ?? '') ? holder.body.body : [];
    return functionIn(parts.find((p) => p.value && keyName(p) === name)?.value);
  }

  return { isInApp, targetOf, ownFunction };
}

export const lastName = (name) => (name === '*' ? 'default' : name.split('.').at(-1));

// Finds the file that really holds what an import names, through files that only pass it on: { path, name }
export function createLocator(project, facts) {
  return function locate(from, module, name, depth = 0) {
    const file = project.resolveImport(from, module);
    if (!file || file.isTest) return null;
    const [first, ...rest] = name.split('.');
    const links = depth < 4 ? facts.get(file.path)?.passedOn ?? [] : [];
    for (const link of links) {
      if (link.as !== first && link.as !== '*') continue;
      const inner = link.as === '*' ? [first, ...rest] : [link.name, ...rest].filter((n, i) => i || (n !== '*' && n !== 'default') || !rest.length);
      const found = locate(file.path, link.module, inner.join('.'), depth + 1);
      if (found && (link.as !== '*' || facts.get(found.path)?.exports[lastName(name)])) return found;
    }
    return { path: file.path, name: lastName(name) };
  };
}
