// Small helpers for reading JavaScript syntax trees.
const WRAPPERS = new Set(['ChainExpression', 'TSNonNullExpression', 'TSAsExpression', 'TSTypeAssertion', 'TSSatisfiesExpression']);

export function unwrap(node) {
  let n = node;
  while (n && WRAPPERS.has(n.type)) n = n.expression;
  return n;
}

export function isFunction(node) {
  return node?.type === 'FunctionDeclaration' || node?.type === 'FunctionExpression' || node?.type === 'ArrowFunctionExpression';
}

// Text of a string that never changes, or null.
export function staticString(node) {
  const n = unwrap(node);
  if (n?.type === 'Literal' && typeof n.value === 'string') return n.value;
  if (n?.type === 'TemplateLiteral' && n.expressions.length === 0) return n.quasis[0].value.cooked ?? '';
  return null;
}

/** What a plain value stands for: { value }, or null when only the running app knows it */
export function constantOf(node) {
  if (node?.type === 'Literal' && !node.regex) return { value: node.value };
  if (node?.type === 'Identifier' && node.name === 'undefined') return { value: undefined };
  if (node?.type === 'ArrayExpression' && node.elements.every((e) => e && e.type !== 'SpreadElement')) return { value: node.elements.map(() => null) };
  if (node?.type === 'ObjectExpression') return { value: {} };
  return null;
}

export function propName(member) {
  if (!member) return null;
  if (!member.computed) return member.property?.name ?? null;
  return staticString(member.property);
}

export function keyName(property) {
  if (!property?.key) return null;
  if (!property.computed && property.key.type === 'Identifier') return property.key.name;
  return property.key.type === 'Literal' ? String(property.key.value) : null;
}

// ['req', 'body', 'id'] for req.body.id, or null when a part is not a plain name.
export function pathOf(node) {
  const parts = [];
  let n = unwrap(node);
  while (n?.type === 'MemberExpression') {
    const name = propName(n);
    if (name === null) return null;
    parts.unshift(name);
    n = unwrap(n.object);
  }
  if (n?.type === 'Identifier') parts.unshift(n.name);
  else if (n?.type === 'ThisExpression') parts.unshift('this');
  else return null;
  return parts;
}

// Last name in a call: save for user.save(), fetch for fetch().
export function calleeName(call) {
  const c = unwrap(call?.callee);
  if (c?.type === 'Identifier') return c.name;
  return c?.type === 'MemberExpression' ? propName(c) : null;
}

export function receiverOf(call) {
  const c = unwrap(call?.callee);
  return c?.type === 'MemberExpression' ? unwrap(c.object) : null;
}

export function getProp(object, name) {
  const o = unwrap(object);
  return o?.type === 'ObjectExpression' ? o.properties.find((p) => p.type === 'Property' && keyName(p) === name) : undefined;
}

export function hasSpread(object) {
  return Boolean(object?.properties?.some((p) => p.type === 'SpreadElement' || p.type === 'ExperimentalSpreadProperty'));
}

export function isTrue(node) {
  const n = unwrap(node);
  return n?.type === 'Literal' && n.value === true;
}

export function isFalse(node) {
  const n = unwrap(node);
  return n?.type === 'Literal' && n.value === false;
}

export function enclosingFunction(node) {
  let n = node?.parent;
  while (n && !isFunction(n)) n = n.parent;
  return n ?? null;
}

// Nearest ancestor that satisfies `test`, not looking past `stop`.
export function ancestor(node, test, stop = () => false) {
  let n = node?.parent;
  while (n && !stop(n)) {
    if (test(n)) return n;
    n = n.parent;
  }
  return null;
}

// Whether an error thrown at `node` is caught inside the same function.
export function insideTry(node) {
  let child = node;
  let n = node.parent;
  while (n && !isFunction(n)) {
    if (n.type === 'TryStatement' && n.block === child && n.handler) return true;
    child = n;
    n = n.parent;
  }
  return false;
}

// Name a function was given: function save() {}, const save = () => {}, { save() {} }, exports.save = () => {}.
export function functionName(fn) {
  if (!fn) return null;
  if (fn.id?.name) return fn.id.name;
  const p = fn.parent;
  if (p?.type === 'VariableDeclarator' && p.id.type === 'Identifier') return p.id.name;
  if (p?.type === 'Property' || p?.type === 'MethodDefinition' || p?.type === 'PropertyDefinition') return keyName(p);
  if (p?.type === 'AssignmentExpression') return pathOf(p.left)?.at(-1) ?? null;
  return null;
}

// The code of a node with its comments blanked out, so that a commented-out fix does not count.
const withoutComments = new WeakMap();
export function codeOf(src, node) {
  if (!node) return '';
  if (!withoutComments.has(node)) {
    const [start] = node.range;
    let code = src.getText(node);
    for (const c of src.getCommentsInside(node)) code = code.slice(0, c.range[0] - start) + ' '.repeat(c.range[1] - c.range[0]) + code.slice(c.range[1] - start);
    withoutComments.set(node, code);
  }
  return withoutComments.get(node);
}

export function shorten(text, max = 60) {
  const one = text.replace(/\s+/g, ' ').trim();
  return one.length > max ? `${one.slice(0, max - 1)}…` : one;
}

// Visits every node below `root`. Return false from `visit` to leave a branch out.
export function walk(root, visit) {
  const stack = root ? [root] : []; // Such as the first argument of a call without any
  while (stack.length) {
    const node = stack.pop();
    if (visit(node) === false) continue;
    for (const key of Object.keys(node)) {
      if (key === 'parent' || key === 'loc' || key === 'range' || key === 'tokens' || key === 'comments') continue;
      const value = node[key];
      if (Array.isArray(value)) {
        for (let i = value.length - 1; i >= 0; i--) if (value[i] && typeof value[i].type === 'string') stack.push(value[i]);
      } else if (value && typeof value.type === 'string') stack.push(value);
    }
  }
}

/** What a variable surely holds at the place that uses it, from the lines above: list = text.split(','); send(list). null when that is not clear. */
export function heldAt(use, variable) {
  const writes = variable?.references.filter((r) => r.isWrite()) ?? [];
  if (writes.length === 1) return writes[0].writeExpr ?? null;
  for (let at = use; at?.parent && !isFunction(at); at = at.parent) {
    const list = /^(?:BlockStatement|Program)$/.test(at.parent.type) ? at.parent.body : at.parent.type === 'SwitchCase' ? at.parent.consequent : [];
    for (const line of list.slice(0, Math.max(0, list.indexOf(at))).reverse()) {
      const here = writes.filter((w) => w.identifier.range[0] >= line.range[0] && w.identifier.range[1] <= line.range[1]);
      if (!here.length) continue;
      const isSure = here.length === 1 && (line.type === 'VariableDeclaration' || (line.type === 'ExpressionStatement' && line.expression.type === 'AssignmentExpression' && line.expression.operator === '=' && line.expression.left === here[0].identifier));
      return isSure ? here[0].writeExpr ?? null : null;
    }
  }
  return null;
}
