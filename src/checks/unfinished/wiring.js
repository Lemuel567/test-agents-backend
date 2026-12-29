// Which elements of a page the scripts look for, and what they do when someone clicks them. Kept as facts, for the pages that load the script.
import { calleeName, getProp, isFunction, keyName, pathOf, propName, receiverOf, staticString, unwrap, walk } from '../js/ast.js';
import { createEffects } from './effects.js';
import { createJudge } from './sign-in.js';

const HAS_PAGE = /\b(?:document|window|jQuery|addEventListener|onclick|onsubmit|querySelector|getElementById|closest|classList)\b|\$\(/;
const JQUERY_EVENT = /^(?:click|dblclick|submit|change|keyup|keydown|keypress|input|mousedown|mouseup|touchstart|touchend|tap)$/;
const BY = { getElementById: 'id', getElementsByClassName: 'class', getElementsByTagName: 'tag', getElementsByName: 'name', querySelector: 'css', querySelectorAll: 'css', closest: 'css', matches: 'css', webkitMatchesSelector: 'css', contains: 'class', hasClass: 'class' };
const JQUERY_SEARCH = /^(?:find|children|siblings|parents|parent|filter|is|not|has|next|prev|closest)$/;
const EACH = /^(?:forEach|map|each|filter|some|every|find)$/;

// unread: the code of scripts that could not be read, for example because a template puts values into them.
export const noWiring = () => ({ listeners: [], lookups: [], functions: {}, unread: '' });

export function wiringRules({ src, taint, facts, side, text }) {
  facts.wiring = noWiring();
  if (side === 'server') return {};
  const { listeners, lookups, functions } = facts.wiring;
  const effects = createEffects({ find: taint.findVariable, src });
  const { judge } = createJudge({ src, find: taint.findVariable, effects });
  const isInModule = src.ast.sourceType === 'module';
  const does = (given) => {
    const fn = effects.functionBehind(given);
    const opens = judge(fn);
    const code = fn ? codeBehind(fn) : null;
    return {
      ...effects.effectsOf(given), ...(opens && { letsIn: opens }),
      // prevents: event.preventDefault(). refuses: return false, which is enough for onsubmit="return send()" and for jQuery. null: nobody knows.
      prevents: code === null ? null : /\bpreventDefault\b|\breturnValue\s*=\s*false/.test(code), refuses: code === null ? null : /\breturn\s*\(?\s*(?:false|!1)\b/.test(code),
      // What is stored is still there when the page loads again, and .submit() sends the form on purpose.
      survives: code !== null && /\b(?:local|session)Storage\b|\bdocument\.cookie\b|\bindexedDB\b|\.(?:requestS|s)ubmit\(\)/.test(code),
    };
  };
  // The code of a function and of those that it calls
  function codeBehind(fn, seen = new Set()) {
    if (seen.has(fn) || seen.size > 12) return '';
    seen.add(fn);
    let out = src.getText(fn);
    walk(fn.body, (n) => {
      const other = n.type === 'CallExpression' ? effects.functionBehind(n.callee) : null;
      if (other) out += `\n${codeBehind(other, seen)}`;
      return true;
    });
    return out;
  }
  const definition = (id) => taint.findVariable(id)?.defs?.[0] ?? null;
  if (!HAS_PAGE.test(text)) return { 'Program:exit': (program) => collectFunctions(program) };
  const heard = [];
  const looked = [];
  const mentioned = new Set();
  const kept = new Map(); // this.button = document.querySelector(…)
  const used = new Set();

  // Fixed text, or the fixed beginning of it: '#item-' + id
  function given(node) {
    const n = unwrap(node);
    const whole = staticString(n);
    if (whole !== null) return { value: whole, isLoose: false };
    if (n?.type === 'TemplateLiteral') return { value: n.quasis[0].value.cooked ?? '', isLoose: true };
    if (n?.type === 'BinaryExpression' && n.operator === '+') return { value: given(n.left).value, isLoose: true };
    if (n?.type === 'Identifier' && effects.isConstant(n)) return { value: effects.wordsIn(n), isLoose: false };
    return { value: '', isLoose: true };
  }

  const isJquery = (call) => /^(?:\$|jQuery)$/.test(calleeName(call) ?? '') && unwrap(call.callee).type === 'Identifier';

  // The element that a call looks for: { by, value, isLoose }, or null.
  function lookupIn(call) {
    const name = calleeName(call);
    const on = receiverOf(call);
    if (isJquery(call) && call.arguments.length) {
      const own = taint.findVariable(unwrap(call.callee))?.defs.length ? throughHelper(call) : null; // const $ = (id) => document.getElementById(id)
      if (own) return own;
      const first = unwrap(call.arguments[0]);
      if (isFunction(first) || /^(?:document|window|this)$/.test(src.getText(first))) return null;
      const g = given(first);
      return /^\s*</.test(g.value) || (g.isLoose && !g.value) ? null : { by: 'css', ...g };
    }
    if (name && Object.hasOwn(BY, name) && on && call.arguments.length) {
      if (name === 'contains' && propName(on) !== 'classList') return null;
      return { by: BY[name], ...given(call.arguments[0]) };
    }
    if (on && JQUERY_SEARCH.test(name ?? '') && call.arguments.length === 1 && staticString(call.arguments[0]) !== null) return { by: 'css', ...given(call.arguments[0]) };
    return unwrap(call.callee)?.type === 'Identifier' ? throughHelper(call) : null;
  }

  // const byId = (id) => document.getElementById(id);  byId('buy')
  function throughHelper(call) {
    const fn = effects.functionBehind(call.callee);
    if (!fn || !fn.params.length || fn.params[0].type !== 'Identifier') return null;
    const body = fn.body.type === 'BlockStatement' ? unwrap(fn.body.body.find((s) => s.type === 'ReturnStatement')?.argument) : unwrap(fn.body);
    if (body?.type !== 'CallExpression' || !Object.hasOwn(BY, calleeName(body) ?? '') || unwrap(body.arguments[0])?.name !== fn.params[0].name) return null;
    return { by: BY[calleeName(body)], ...given(call.arguments[0]) };
  }

  // Which elements a value stands for: a list of { by, value, isLoose }, 'page' for the whole page, or null when that is unclear.
  function placesOf(node, depth = 0) {
    const n = unwrap(node);
    if (!n || depth > 8) return null;
    if (n.type === 'CallExpression') {
      const found = lookupIn(n);
      if (found) {
        used.add(n);
        return [found];
      }
      const name = calleeName(n);
      if (isJquery(n)) return /^(?:document|window)$/.test(src.getText(n.arguments[0] ?? n)) ? 'page' : placesOf(n.arguments[0], depth + 1);
      if (name === 'createElement') return [];
      if (/^(?:from|slice|filter|item|at|eq|first|last|concat|addClass|removeClass|on|off|css|attr|show|hide|each)$/.test(name ?? '')) return placesOf(name === 'from' ? n.arguments[0] : receiverOf(n), depth + 1);
      return null;
    }
    if (n.type === 'ArrayExpression') {
      const all = n.elements.map((e) => placesOf(e?.type === 'SpreadElement' ? e.argument : e, depth + 1));
      return all.every(Array.isArray) ? all.flat() : null;
    }
    if (n.type === 'LogicalExpression') return placesOf(n.left, depth + 1) ?? placesOf(n.right, depth + 1);
    if (n.type === 'Identifier') {
      if (/^(?:document|window|self|globalThis)$/.test(n.name)) return 'page';
      const def = definition(n);
      if (!def) return [{ by: 'id', value: n.name, isLoose: false }]; // Browsers know every id as a name: buy.onclick = …
      if (def.type === 'Variable') {
        const loop = def.parent?.parent;
        if (loop?.type === 'ForOfStatement' && loop.left === def.parent) return placesOf(loop.right, depth + 1);
        if (def.node.init && def.node.id.type === 'Identifier') return placesOf(def.node.init, depth + 1);
        // let button; … button = document.querySelector('#buy')
        const set = taint.findVariable(n)?.references.find((r) => r.writeExpr);
        return set && def.node.id.type === 'Identifier' ? placesOf(set.writeExpr, depth + 1) : null;
      }
      if (def.type === 'Parameter' && isFunction(def.node)) {
        const call = def.node.parent;
        const i = def.node.params.findIndex((p) => p === def.name);
        if (call?.type === 'CallExpression' && EACH.test(calleeName(call) ?? '') && i >= 0) return placesOf(receiverOf(call), depth + 1);
      }
      return null;
    }
    if (n.type === 'MemberExpression') {
      const path = pathOf(n);
      const name = propName(n);
      if (path && /^(?:document\.(?:body|documentElement)|window\.document)$/.test(path.join('.'))) return 'page';
      if (path?.[0] === 'document' && path[1] === 'forms' && path[2]) return [{ by: 'name', value: path[2], isLoose: false }];
      if (path?.[0] === 'document' && path.length === 2) return [{ by: 'name', value: path[1], isLoose: false }];
      if (path?.[0] === 'this' && kept.has(path.join('.'))) return placesOf(kept.get(path.join('.')), depth + 1);
      if (n.computed && !name) return placesOf(n.object, depth + 1); // buttons[i]
      if (n.computed || /^\d+$/.test(name ?? '')) return placesOf(n.object, depth + 1);
      const object = unwrap(n.object);
      if (object.type === 'Identifier' && name) {
        const init = unwrap(definition(object)?.type === 'Variable' ? definition(object).node.init : null);
        const own = init?.type === 'ObjectExpression' ? getProp(init, name) : null;
        if (own) return placesOf(own.value, depth + 1);
      }
      if (/^(?:parentElement|parentNode|firstElementChild|lastElementChild|nextElementSibling|previousElementSibling|children)$/.test(name ?? '')) return placesOf(object, depth + 1);
    }
    return null;
  }

  function listen(target, event, handler, inner = null, isStrict = false) {
    heard.push({ target, event: String(event ?? '').split(/[\s.]/)[0].toLowerCase(), handler, inner, isStrict });
  }

  function collectFunctions(program) {
    const add = (name, fn) => {
      if (name && isFunction(fn)) functions[name] = { ...does(fn), isInModule };
    };
    for (const statement of program.body) {
      const s = /^Export(?:Named|Default)Declaration$/.test(statement.type) && statement.declaration ? statement.declaration : statement;
      if (s.type === 'FunctionDeclaration') add(s.id?.name ?? 'default', s);
      else if (s.type === 'VariableDeclaration') for (const d of s.declarations) add(d.id.name, effects.functionBehind(d.init));
      else if (s.type === 'ExpressionStatement' && s.expression.type === 'AssignmentExpression') {
        const path = pathOf(s.expression.left);
        if (path?.[0] === 'window' && path.length === 2) add(path[1], effects.functionBehind(s.expression.right));
      }
      // Vue: export default { methods: { buy() {} } }
      const options = s.type === 'ObjectExpression' ? s : s.type === 'CallExpression' ? unwrap(s.arguments[0]) : null;
      for (const p of unwrap(getProp(options, 'methods')?.value)?.properties ?? []) if (p.type === 'Property') add(keyName(p), p.value);
    }
  }

  return {
    'CallExpression'(node) {
      const name = calleeName(node);
      const on = receiverOf(node);
      if (name === 'addEventListener') listen(on, staticString(node.arguments[0]), node.arguments[1], null, true);
      else if (name === 'on' && on && node.arguments.length >= 2) {
        const inner = node.arguments.length > 2 ? staticString(node.arguments[1]) : null;
        listen(on, staticString(node.arguments[0]), node.arguments.at(-1), inner);
      } else if (name === 'delegate' && on && node.arguments.length === 3) listen(on, staticString(node.arguments[1]), node.arguments[2], staticString(node.arguments[0]));
      else if (JQUERY_EVENT.test(name ?? '') && on && node.arguments.length === 1 && effects.functionBehind(node.arguments[0])) listen(on, name, node.arguments[0]);
      if (lookupIn(node)) looked.push(node);
      if (name === 'getAttribute' && staticString(node.arguments[0])) lookups.push({ by: 'css', value: `[${staticString(node.arguments[0])}]`, isLoose: false });
    },
    'AssignmentExpression'(node) {
      const left = unwrap(node.left);
      if (left.type !== 'MemberExpression') return;
      const name = propName(left) ?? '';
      const path = pathOf(left);
      if (/^on(?:click|submit|change|input|key\w+|mousedown|touchstart|pointerdown)$/.test(name)) listen(left.object, name.slice(2), node.right);
      if (path?.[0] === 'this') kept.set(path.join('.'), node.right);
    },
    // Selectors that go to a function of the app's own: on('click', '.buy', order)
    'Literal'(node) {
      const said = typeof node.value === 'string' && node.value.length < 120 ? node.value : '';
      if (!/(?:^|[\s>+~,(])[\w-]*[.#][a-z_][\w-]*/i.test(said) || /[/\\!?;{}]|\.(?:js|css|html?|png|jpe?g|svg|gif|json|com|org|net|php)\b|^#[\da-f]{3,8}$/i.test(said) || mentioned.has(said)) return;
      mentioned.add(said);
      lookups.push({ by: 'css', value: said, isLoose: false });
    },
    // e.target.id === 'buy', button.tagName == 'BUTTON'
    'BinaryExpression'(node) {
      if (!/^[=!]==?$/.test(node.operator)) return;
      const [a, b] = [unwrap(node.left), unwrap(node.right)];
      const [member, value] = a.type === 'MemberExpression' ? [a, staticString(b)] : [b, staticString(a)];
      const name = member.type === 'MemberExpression' ? propName(member) : null;
      if (!value || !name) return;
      if (name === 'id' || name === 'className' || name === 'name') lookups.push({ by: name === 'className' ? 'class' : name, value, isLoose: false });
      if (/^(?:tagName|nodeName|localName)$/.test(name)) lookups.push({ by: 'tag', value: value.toLowerCase(), isLoose: false });
    },
    'MemberExpression'(node) {
      const above = unwrap(node.object);
      if (above.type === 'MemberExpression' && propName(above) === 'dataset' && propName(node)) lookups.push({ by: 'css', value: `[data-${propName(node).replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)}]`, isLoose: false });
    },
    'Program:exit'(program) {
      collectFunctions(program);
      for (const { target, event, handler, inner, isStrict } of heard) {
        const places = inner ? [{ by: 'css', value: inner, isLoose: false }] : placesOf(target);
        const done = does(handler);
        // isStrict: only preventDefault() keeps the page where it is. For the others, "return false" does the same.
        listeners.push({ places: places === 'page' ? [] : places, isPage: places === 'page', event, done, stays: done.prevents === null ? null : done.prevents || (!isStrict && done.refuses) });
      }
      for (const node of looked) if (!used.has(node)) lookups.push(lookupIn(node));
    },
  };
}
