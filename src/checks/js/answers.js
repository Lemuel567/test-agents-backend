// What the functions of an app give back: input that they were handed, or input that they read themselves.
// { own, by, parts }: own is input the function reads, by says which of its values come back, parts knows the same for each field of an object.
import { calleeName, isFunction, keyName, unwrap, walk } from './ast.js';

const MOST_FUNCTIONS = 1500; // in one file
const DEEPEST = 8; // functions that call functions
const MOST_VALUES = 12;

// Everything a function can give back, as expressions.
export function answersIn(fn) {
  if (fn.body.type !== 'BlockStatement') return [fn.body];
  const found = [];
  walk(fn.body, (n) => {
    if (isFunction(n) || /^Class/.test(n.type)) return false;
    if (n.type === 'ReturnStatement' && n.argument) found.push(n.argument);
    return found.length < MOST_VALUES;
  });
  return found.flatMap(resolved);
}

// return new Promise((resolve) => { … resolve(value) … })
function resolved(node) {
  const n = unwrap(node);
  const fn = n?.type === 'NewExpression' && n.callee.name === 'Promise' ? unwrap(n.arguments[0]) : null;
  if (!isFunction(fn) || fn.params[0]?.type !== 'Identifier') return [node];
  const found = [];
  walk(fn.body, (c) => {
    if (c.type === 'CallExpression' && c.callee.type === 'Identifier' && c.callee.name === fn.params[0].name && c.arguments[0]) found.push(c.arguments[0]);
    return found.length < MOST_VALUES;
  });
  return found;
}

// The values of a function by name: [{ variable, index, key }]. key is the field when an object is unpacked: ({ id }) => …
function valuesOf(src, fn) {
  const found = [];
  for (const variable of src.getDeclaredVariables(fn)) {
    const def = variable.defs[0];
    if (def?.type !== 'Parameter') continue;
    const holds = (p) => p.range[0] <= def.name.range[0] && p.range[1] >= def.name.range[1];
    const index = fn.params.findIndex(holds);
    const param = fn.params[index]?.type === 'AssignmentPattern' ? fn.params[index].left : fn.params[index];
    if (!param) continue;
    const key = param.type === 'ObjectPattern' ? keyName(param.properties.find((p) => p.type === 'Property' && holds(p))) : null;
    if (param.type === 'ObjectPattern' && !key) continue;
    found.push({ variable, index, key });
  }
  return found;
}

// suppose(values, work): works something out as if variables held these values. open(node): the input in a value, unless it was checked.
export function createAnswers({ src, suppose, open }) {
  const known = new Map();
  const running = [];
  let isUnsure = false; // Something was asked about a function that is still being worked out.

  // Which fields an answer has, when every answer is written out as an object.
  function fieldsOf(values) {
    const fields = new Map();
    for (const value of values.map(unwrap)) {
      if (value.type === 'Literal' || (value.type === 'Identifier' && value.name === 'undefined')) continue;
      if (value.type !== 'ObjectExpression' || !value.properties.every((p) => p.type === 'Property' && keyName(p))) return null;
      for (const p of value.properties) fields.set(keyName(p), [...(fields.get(keyName(p)) ?? []), p.value]);
    }
    return fields.size && fields.size <= 40 ? fields : null;
  }

  function workOut(fn, given) {
    const values = answersIn(fn);
    if (!values.length) return null;
    const names = valuesOf(src, fn).slice(0, 10);
    const fields = fieldsOf(values);
    const nothing = [...(given ?? []), ...names.map(({ variable }) => [variable, null])];
    const least = (found) => found.reduce((a, b) => (a.clean.length <= b.clean.length ? a : b));
    const look = (nodes) => {
      const found = nodes.map(open).filter(Boolean);
      return found.length ? least(found) : null;
    };
    const about = { own: null, by: [], parts: fields ? Object.fromEntries([...fields.keys()].map((k) => [k, { own: null, by: [] }])) : null };
    suppose(new Map(nothing), () => {
      about.own = look(values);
      if (fields) for (const [k, nodes] of fields) about.parts[k].own = look(nodes);
    });
    for (const { variable, index, key } of names) {
      const mark = { kind: 'given', from: variable.name, clean: '' };
      suppose(new Map([...nothing, [variable, mark]]), () => {
        const add = (to, nodes) => {
          const t = look(nodes);
          if (t?.kind === 'given') to.push({ index, key, clean: t.clean.trim() });
        };
        add(about.by, values);
        if (fields && about.by.length) for (const [k, nodes] of fields) add(about.parts[k].by, nodes);
      });
    }
    return about.own || about.by.length ? about : null;
  }

  return function answerOf(fn, given = null) {
    if (running.includes(fn)) {
      isUnsure = true;
      return null;
    }
    if (known.has(fn)) return known.get(fn);
    if (known.size >= MOST_FUNCTIONS || running.length >= DEEPEST || calleeName(fn.parent) === 'require') return null;
    const before = isUnsure;
    isUnsure = false;
    running.push(fn);
    const about = workOut(fn, given);
    running.pop();
    // What was worked out in the middle of a circle, or for one place only, is not kept.
    if (!given && (!isUnsure || !running.length)) known.set(fn, about);
    isUnsure = running.length > 0 && (before || isUnsure);
    return about;
  };
}
