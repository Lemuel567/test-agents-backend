// Small helpers for the pieces of a script, as acorn reads them.
export const name = (text) => ({ type: 'Identifier', name: text });
export const literal = (value) => ({ type: 'Literal', value });
export const block = (body) => ({ type: 'BlockStatement', body });
export const statement = (expression) => ({ type: 'ExpressionStatement', expression });

export const isFunction = (n) => /^(?:ArrowFunctionExpression|FunctionExpression|FunctionDeclaration)$/.test(n?.type ?? '');
export const textIn = (n) => (n?.type === 'Literal' && typeof n.value === 'string' ? n.value : n?.type === 'TemplateLiteral' && n.quasis.length === 1 ? n.quasis[0].value.cooked : null);
export const keyOf = (p) => (p.computed ? null : p.key.type === 'Identifier' ? p.key.name : p.key.type === 'Literal' ? String(p.key.value) : null);

// (0, r.jsx)(…), Object(r.jsx)(…) and r.jsx(…) call the same function.
export function calleeOf(call) {
  const c = call.callee;
  if (c.type === 'SequenceExpression') return c.expressions.at(-1);
  return c.type === 'CallExpression' && c.callee.type === 'Identifier' && c.callee.name === 'Object' && c.arguments.length === 1 ? c.arguments[0] : c;
}

// Goes through everything inside a node and puts what `change` returns in its place, from the inside out.
export function rebuild(node, change) {
  for (const key of Object.keys(node)) {
    const value = node[key];
    if (!value || typeof value !== 'object') continue;
    if (Array.isArray(value)) {
      for (let i = 0; i < value.length; i++) if (value[i] && typeof value[i].type === 'string') value[i] = rebuild(value[i], change);
    } else if (typeof value.type === 'string') node[key] = rebuild(value, change);
  }
  return change(node) ?? node;
}
