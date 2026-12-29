// Small slips that are hard to see: a loop that takes one step too many, numbers that are sorted as text, a text where a function belongs, and questions without a right answer.
import { isWithout } from '../quizzes.js';
import { calleeName, isFunction, keyName, pathOf, propName, receiverOf, shorten, staticString, unwrap, walk } from './ast.js';

const SORT = {
  title: 'Numbers are sorted as if they were words', why: 'Without a rule of its own, sort() compares texts, letter by letter. So 10 comes before 9, and 100 before 20.',
  fix: 'Tell sort() to compare the numbers.', example: 'marks.sort((a, b) => a - b)',
};
const LOOP = {
  title: 'A loop takes one step too many', why: 'The last entry of a list has the number length - 1. With <=, the loop also asks for the entry behind it. That one is undefined, so the page shows nonsense or stops with an error.',
  fix: 'Use < instead of <=.', example: 'for (let i = 0; i < list.length; i++) { … }',
};
const TEXT = {
  title: 'A click ends in an error', why: 'React expects a function here, but gets a text. HTML allows onclick="save()", React does not. The click stops with an error, and nothing happens.',
  fix: 'Hand over the function itself, in curly brackets.', example: '<button onClick={() => save()}>Save</button>',
};

export function smallSlipRules({ src, hit, side, text, taint }) {
  const definition = (id) => taint.findVariable(id)?.defs?.[0] ?? null;
  // [10, 9], marks.map(Number), ids.map((x) => parseInt(x, 10))
  function holdsNumbers(node, depth = 0) {
    const n = unwrap(node);
    if (n?.type === 'ArrayExpression') {
      const values = n.elements.map((e) => { const u = unwrap(e); return u?.type === 'Literal' && typeof u.value === 'number' ? u.value : u?.type === 'UnaryExpression' && u.operator === '-' ? -1 : null; });
      if (values.length < 2 || values.includes(null)) return null;
      const sorted = [...values].sort((a, b) => a - b).join();
      return [...values].map(String).sort().join() === sorted ? null : 'confirmed';
    }
    if (n?.type === 'CallExpression' && calleeName(n) === 'map') {
      const fn = unwrap(n.arguments[0]);
      if (fn?.type === 'Identifier' && /^(?:Number|parseInt|parseFloat)$/.test(fn.name)) return 'likely';
      const body = isFunction(fn) && fn.body.type !== 'BlockStatement' ? unwrap(fn.body) : null;
      return body?.type === 'CallExpression' && /^(?:Number|parseInt|parseFloat|Math\.(?:round|floor|ceil|abs|max|min))$/.test((pathOf(body.callee) ?? []).join('.')) ? 'likely' : null;
    }
    if (n?.type === 'CallExpression' && calleeName(n) === 'filter' && receiverOf(n)) return holdsNumbers(receiverOf(n), depth + 1);
    if (n?.type !== 'Identifier' || depth > 3) return null;
    const def = definition(n);
    return def?.type === 'Variable' && def.node.init && def.node.id.type === 'Identifier' ? holdsNumbers(def.node.init, depth + 1) : null;
  }

  return {
    'ForStatement'(node) {
      const t = unwrap(node.test);
      const start = node.init?.type === 'VariableDeclaration' ? node.init.declarations[0] : null;
      if (t?.type !== 'BinaryExpression' || t.operator !== '<=' || start?.id.type !== 'Identifier' || unwrap(start.init)?.value !== 0 || unwrap(t.left).name !== start.id.name) return;
      const length = unwrap(t.right);
      if (length?.type !== 'MemberExpression' || propName(length) !== 'length') return;
      const list = src.getText(length.object);
      const name = start.id.name;
      let reads = null;
      let isGuarded = false;
      walk(node.body, (n) => {
        if (n.type === 'MemberExpression' && n.computed && src.getText(n.object) === list && unwrap(n.property).name === name) {
          const p = n.parent;
          if (p.type === 'IfStatement' || p.type === 'LogicalExpression' || (p.type === 'UnaryExpression' && p.operator === '!') || (p.type === 'AssignmentExpression' && p.left === n) || (p.type === 'BinaryExpression' && /undefined|null/.test(src.getText(p))) || (p.type === 'ConditionalExpression' && p.test === n) || p.optional) isGuarded = true;
          else reads ??= n;
        }
        if (n.type === 'BinaryExpression' && src.getText(n).replace(/\s/g, '').includes(`${name}===${list}.length`.replace(/\s/g, ''))) isGuarded = true;
      });
      if (reads && !isGuarded) hit('broken-logic', t, 'confirmed', `${shorten(list, 30)}[${name}] is undefined in the last round`, undefined, LOOP);
    },
    'CallExpression'(node) {
      if (calleeName(node) !== 'sort' || node.arguments.length || !receiverOf(node)) return;
      const sure = holdsNumbers(receiverOf(node));
      if (sure) hit('broken-logic', node, sure, shorten(src.getText(node), 60), undefined, SORT);
    },
    'JSXAttribute'(node) {
      if (!/^on[A-Z]\w+$/.test(node.name.name ?? '') || !/^[a-z]/.test(src.getText(node.parent.name))) return;
      const says = staticString(node.value);
      if (says !== null && says.trim()) hit('will-crash', node, 'confirmed', `${node.name.name}="${shorten(says, 40)}"`, undefined, TEXT);
    },
    'ObjectExpression'(node) {
      const wrong = side === 'server' && !/option|choice/i.test(text) ? null : questionIn(node);
      if (wrong) hit('answer-not-in-options', node, 'confirmed', wrong);
    },
    'Literal'(node) {
      if (node.value !== 'upload_preset' || side === 'server' || /\bsignature\b/.test(text) || !/cloudinary/i.test(text)) return;
      hit('open-upload-preset', node, 'likely');
    },
    'Property'(node) {
      if (!/^(?:upload_?[pP]reset)$/.test(keyName(node) ?? '') || side === 'server' || /\bsignature\b|uploadSignature|signatureEndpoint/.test(text) || !/cloudinary/i.test(text)) return;
      hit('open-upload-preset', node, 'likely');
    },
  };

  function questionIn(node) {
    const read = new Map();
    for (const p of node.properties) {
      if (p.type !== 'Property') return null;
      const value = unwrap(p.value);
      const key = keyName(p);
      if (!key) continue;
      if (value.type === 'ArrayExpression') {
        const list = value.elements.map((e) => valueOf(unwrap(e)));
        if (!list.includes(undefined)) read.set(key, list);
      } else {
        const v = valueOf(value);
        if (v !== undefined) read.set(key, v);
      }
    }
    const siblings = node.parent.type === 'ArrayExpression' ? node.parent.elements.filter((e) => e?.type === 'ObjectExpression') : [node];
    const countsFromZero = () => siblings.some((s) => s.properties.some((p) => p.type === 'Property' && /answer|correct|solution/i.test(keyName(p) ?? '') && unwrap(p.value).value === 0));
    return isWithout(read, countsFromZero);
  }
  function valueOf(n) {
    if (n?.type === 'Literal' && /^(?:string|number|boolean)$/.test(typeof n.value)) return n.value;
    if (n?.type === 'ObjectExpression') return Object.fromEntries(n.properties.flatMap((p) => (p.type === 'Property' && unwrap(p.value).type === 'Literal' ? [[keyName(p), unwrap(p.value).value]] : [])));
    return staticString(n) ?? undefined;
  }
}
