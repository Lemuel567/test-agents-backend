// Helpers for code that keeps what a page shows in a state: const [items, setItems] = useState([]).
import { calleeName, isFunction, unwrap, walk } from './ast.js';

const SHOWN = new Set(['JSXElement', 'JSXFragment']);
const PLAIN = new Set(['Literal', 'TemplateLiteral', 'AssignmentExpression', 'UpdateExpression', 'BinaryExpression', 'UnaryExpression', 'AwaitExpression', 'JSXElement', 'JSXFragment', 'NewExpression']);
// Functions of the browser and of well-known packages that give back nothing that could be called later.
const GIVES_NOTHING = /^(?:alert|confirm|prompt|fetch|print|console\.\w+|window\.(?:alert|confirm|prompt|open|print|scroll\w*|close)|(?:window\.)?location\.(?:reload|assign|replace)|(?:local|session)Storage\.(?:setItem|removeItem|clear)|(?:router|history|navigation|navigator)\.(?:push|replace|back|goBack|navigate|forward|pop|popToTop))$/;

export function createStates({ src, taint }) {
  const definition = (id) => taint.findVariable(id)?.defs?.[0] ?? null;

  // { name, setter, first, fn } for the value or the setter of a state, or null. first: what it holds in the beginning. fn: the component around it.
  const pairs = new Map();
  function pairOf(id) {
    const def = id?.type === 'Identifier' ? definition(id) : null;
    if (def?.type !== 'Variable' || def.node.id.type !== 'ArrayPattern') return null;
    if (!pairs.has(def.node)) {
      const init = unwrap(def.node.init);
      const [value, setter] = def.node.id.elements;
      const isState = init?.type === 'CallExpression' && calleeName(init) === 'useState';
      let first = isState ? unwrap(init.arguments[0]) ?? null : null;
      if (isFunction(first) && first.body.type !== 'BlockStatement') first = unwrap(first.body); // useState(() => [])
      pairs.set(def.node, isState ? { name: value?.type === 'Identifier' ? value.name : null, setter: setter?.type === 'Identifier' ? setter.name : null, first, fn: enclosing(def.node), at: def.node } : null);
    }
    return pairs.get(def.node);
  }
  const stateOf = (id) => { const p = pairOf(unwrap(id)); return p && p.name === unwrap(id).name ? p : null; };
  const setterOf = (id) => { const p = pairOf(unwrap(id)); return p && p.setter === unwrap(id).name ? p : null; };

  function enclosing(node) {
    let n = node?.parent;
    while (n && !isFunction(n)) n = n.parent;
    return n ?? null;
  }

  // The function that a name or a piece of code stands for, when it is written in this file: add, useCallback(() => …), this.add
  function functionOf(node) {
    const n = unwrap(node);
    if (isFunction(n)) return n;
    if (n?.type === 'CallExpression' && /^use(?:Callback|EffectEvent)$/.test(calleeName(n) ?? '')) return functionOf(n.arguments[0]);
    if (n?.type === 'CallExpression' && calleeName(n) === 'bind') return functionOf(n.callee.object);
    if (n?.type === 'MemberExpression' && n.object.type === 'ThisExpression' && !n.computed) {
      let body = n.parent;
      while (body && body.type !== 'ClassBody') body = body.parent;
      const member = body?.body.find((m) => m.key?.name === n.property.name);
      return isFunction(member?.value) ? member.value : null;
    }
    if (n?.type !== 'Identifier') return null;
    const def = definition(n);
    if (def?.type === 'FunctionName') return def.node;
    return def?.type === 'Variable' && def.node.id.type === 'Identifier' && def.node.init ? (unwrap(def.node.init).type === 'Identifier' ? null : functionOf(def.node.init)) : null;
  }

  // Whether a function may give back something that can be called later. When it is not certain, the answer is yes.
  function mayGiveFunction(fn, depth = 0) {
    if (fn.async) return false; // Such a function gives back a promise.
    if (fn.generator || depth > 3) return true;
    const isCallable = (value) => {
      const v = unwrap(value);
      if (!v || PLAIN.has(v.type)) return false;
      if (v.type === 'ConditionalExpression') return isCallable(v.consequent) || isCallable(v.alternate);
      if (v.type === 'LogicalExpression') return isCallable(v.left) || isCallable(v.right);
      if (v.type === 'CallExpression') return givesCallable(v, depth + 1);
      return !(v.type === 'Identifier' && v.name === 'undefined');
    };
    if (fn.body.type !== 'BlockStatement') return isCallable(fn.body);
    let found = false;
    walk(fn.body, (n) => {
      if (found || isFunction(n)) return false;
      if (n.type === 'ReturnStatement' && isCallable(n.argument)) found = true;
      return !found;
    });
    return found;
  }
  // The same for a call: add() gives nothing, once(fn) may give a function.
  function givesCallable(call, depth = 0) {
    const callee = unwrap(call.callee);
    if (callee.type === 'Identifier') {
      if (setterOf(callee)) return false;
      const def = definition(callee);
      if (!def) return !GIVES_NOTHING.test(callee.name);
      if (def.type === 'Variable' && /^(?:useNavigate|useDispatch|useSubmit)$/.test(calleeName(unwrap(def.node.init)) ?? '')) return false;
    } else if (GIVES_NOTHING.test(src.getText(callee)) && !definition(rootOf(callee))) return false;
    const fn = functionOf(callee);
    return fn ? mayGiveFunction(fn, depth) : true;
  }
  const rootOf = (member) => { let n = member; while (n.type === 'MemberExpression') n = unwrap(n.object); return n.type === 'Identifier' ? n : null; };

  // A function that draws something: its name begins with a capital letter, or it gives back elements.
  function isComponent(fn) {
    if (!fn) return false;
    const name = fn.id?.name ?? (fn.parent?.type === 'VariableDeclarator' ? fn.parent.id.name : fn.parent?.type === 'CallExpression' && fn.parent.parent?.type === 'VariableDeclarator' ? fn.parent.parent.id.name : null);
    if (/^[A-Z]/.test(name ?? '')) return true;
    if (!name && fn.parent?.type !== 'ExportDefaultDeclaration') return false;
    if (fn.body.type !== 'BlockStatement') return SHOWN.has(unwrap(fn.body).type);
    return fn.body.body.some((s) => s.type === 'ReturnStatement' && SHOWN.has(unwrap(s.argument)?.type));
  }

  return { definition, stateOf, setterOf, functionOf, mayGiveFunction, givesCallable, enclosing, isComponent };
}
