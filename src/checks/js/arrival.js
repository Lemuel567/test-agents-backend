// Data that is used before it is there, or that arrives in a form that nobody can use.
import { ancestor, calleeName, enclosingFunction, getProp, hasSpread, isFunction, pathOf, propName, shorten, staticString, unwrap } from './ast.js';
import { createStates } from './states.js';

const OF_PROMISE = /^(?:then|catch|finally)$/;
// What can still be added to a question before it goes to the database: query.limit(20)
const OF_QUERY = /^(?:exec|orFail|select|sort|limit|skip|populate|lean|where|equals|and|or|nor|n?in|gte?|lte?|ne|all|exists|regex|size|slice|count\w*|cursor|session|set\w*|get\w*|hint|batchSize|collation|comment|maxTimeMS|read|clone|transform|merge|projection|distinct|explain|tailable|model|op|options|near\w*|within|geometry|box|circle|polygon|elemMatch|mod|intersects|pre|post|toConstructor|\$\w+|_\w+)$/;
const ASKS_MODEL = /^(?:find\w*|count\w*|exists|create|insertMany|update\w*|delete\w*|replaceOne|aggregate|distinct|bulkWrite)$/;
const REQUESTS = /^(?:get|post|put|patch|delete|request|head)$/;
const ONLY_LISTS = /^(?:map|filter|forEach|reduce|find|findIndex|some|every|slice|join|sort|push|pop|shift|unshift|splice|concat|flatMap|includes|indexOf|reverse|length)$/;
const NUMBERS = /(?:num(?:ber)?|price|total|amount|qty|quantity|sum|count|age|score|marks?|cost|tax|salary|balance|points|weight|height|width|length|bill|tip|rate|percent|value)s?\d*$/i;
const STORE = /\b(?:local|session)Storage\.getItem\(\s*(['"`])([^'"`]+)\1\s*\)/;

export function arrivalRules({ src, taint, hit, project, file, side, asyncExports }) {
  const { definition, stateOf, functionOf, isComponent } = createStates({ src, taint });
  const text = src.text;

  // --- What gives a promise ---
  function promiseOf(node) {
    const n = unwrap(node);
    if (n?.type !== 'CallExpression') return null;
    const callee = unwrap(n.callee);
    if (callee.type === 'Identifier') {
      if (callee.name === 'fetch' && !definition(callee)) return 'fetch()';
      const fn = functionOf(callee);
      if (fn) return fn.async && !fn.generator ? `${callee.name}()` : null;
      const from = taint.importOf(callee);
      return from && asyncExports?.(file.path, from.module, from.name) ? `${callee.name}()` : null;
    }
    const root = unwrap(callee.object);
    // User.find().select('name'), where User is a model of Mongoose
    let start = n;
    while (unwrap(start.callee).type === 'MemberExpression' && unwrap(unwrap(start.callee).object).type === 'CallExpression') start = unwrap(unwrap(start.callee).object);
    const model = unwrap(start.callee).type === 'MemberExpression' ? unwrap(unwrap(start.callee).object) : null;
    if (model?.type === 'Identifier' && /^[A-Z]/.test(model.name) && ASKS_MODEL.test(calleeName(start) ?? '') && !start.arguments.some((a) => isFunction(unwrap(a))) && isModel(model)) return `${model.name}.${calleeName(start)}()`;
    if (root?.type === 'Identifier' && REQUESTS.test(propName(callee) ?? '') && (taint.importOf(root)?.module === 'axios' || (root.name === 'axios' && !definition(root)))) return `${root.name}.${propName(callee)}()`;
    return null;
  }
  const models = new Map();
  function isModel(id) {
    if (!models.has(id.name)) {
      const from = taint.importOf(id);
      const init = unwrap(definition(id)?.node?.init);
      const there = from ? project.resolveImport(file.path, from.module)?.text ?? '' : init ? src.getText(init).slice(0, 300) : '';
      models.set(id.name, /\bmongoose\b/.test(from ? there : text) && /\bmodels?\s*(?:<[^>\n]*>)?\s*\(\s*['"`]|\bmongoose\.models\b/.test(there));
    }
    return models.get(id.name);
  }
  // if (user), !user, res.json(user): what happens to a promise that is taken for a value
  function usedAsValue(id) {
    let n = id;
    while (/^(?:ChainExpression|LogicalExpression)$/.test(n.parent.type) || (n.parent.type === 'UnaryExpression' && n.parent.operator === '!')) {
      if (n.parent.type === 'UnaryExpression') return 'always counts as "yes"';
      n = n.parent;
    }
    if (/^(?:IfStatement|ConditionalExpression)$/.test(n.parent.type) && n.parent.test === n) return 'always counts as "yes"';
    const call = id.parent.type === 'CallExpression' && id.parent.arguments[0] === id ? id.parent : id.parent.type === 'Property' && id.parent.parent.parent.type === 'CallExpression' && id.parent.parent.parent.arguments.includes(id.parent.parent) ? id.parent.parent.parent : null;
    return call && /^(?:json|send|render)$/.test(calleeName(call) ?? '') && /^res(?:p|ponse)?\b/.test(src.getText(call.callee)) ? 'is not there yet when it is sent' : null;
  }
  function checkWaiting(node) {
    if (node.id.type !== 'Identifier' || !node.init) return;
    const from = promiseOf(node.init);
    if (!from) return;
    const v = taint.findVariable(node.id);
    if (!v || v.references.filter((r) => r.isWrite()).length > 1) return;
    const isQuery = /^[A-Z]\w*\./.test(from);
    for (const r of v.references) {
      const m = r.identifier.parent;
      const how = r.isWrite() ? null : usedAsValue(r.identifier);
      if (how) return void hit('missing-await', r.identifier, 'confirmed', `Nothing waits for ${from}, so "${shorten(node.id.name, 30)}" ${how}`, undefined, { severity: 'high' });
      if (m.type !== 'MemberExpression' || m.object !== r.identifier) continue;
      const name = propName(m);
      if (!name || OF_PROMISE.test(name) || (isQuery && OF_QUERY.test(name)) || (m.parent.type === 'AssignmentExpression' && m.parent.left === m)) continue;
      hit('missing-await', m, 'confirmed', `Nothing waits for ${from}, so "${shorten(node.id.name, 30)}" has no "${shorten(name, 30)}" yet`, undefined, { severity: 'high' });
      return;
    }
  }

  // --- let items; fetch(…).then((d) => { items = d; }); items.map(…) ---
  function checkTooSoon(node) {
    if (node.id.type !== 'Identifier' || node.init || !/^(?:let|var)$/.test(node.parent.kind) || /^For(?:In|Of)Statement$/.test(node.parent.parent?.type)) return;
    const v = taint.findVariable(node.id);
    const home = enclosingFunction(node);
    const writes = v?.references.filter((r) => r.isWrite()) ?? [];
    if (writes.length !== 1) return;
    const [write] = writes;
    // It only gets its value in the answer of a request.
    const later = ancestor(write.identifier, (n) => isFunction(n) && n.parent?.type === 'CallExpression' && calleeName(n.parent) === 'then' && n.parent.arguments[0] === n);
    if (!later || enclosingFunction(later) !== home) return;
    const statement = ancestor(later, (n) => n.type === 'ExpressionStatement');
    if (!statement) return;
    for (const r of v.references) {
      const id = r.identifier;
      if (r.isWrite() || enclosingFunction(id) !== home || id.range[0] < statement.range[1]) continue;
      const isLoop = id.parent.type === 'ForOfStatement' && id.parent.right === id;
      if (!isLoop && !(id.parent.type === 'MemberExpression' && id.parent.object === id && !id.parent.optional)) continue;
      if (ancestor(id, (n) => /^(?:If|While)Statement$|^(?:Conditional|Logical)Expression$/.test(n.type), isFunction)) continue;
      return void hit('will-crash', id, 'confirmed', `"${shorten(id.name, 30)}" is still empty here. The answer of the request arrives later`);
    }
  }

  // --- JSON.parse(localStorage.getItem('cart')).push(…): null on the first visit ---
  const storeKey = (node) => {
    const n = unwrap(node);
    if (n?.type !== 'CallExpression' || src.getText(n.callee) !== 'JSON.parse') return null;
    const given = unwrap(n.arguments[0]);
    const whole = given?.type === 'CallExpression' ? src.getText(given) : null;
    return whole && new RegExp(`^(?:window\\.)?${STORE.source.slice(2)}$`).exec(whole)?.[2];
  };
  // Whether the app puts something there by itself, or looks first whether something is there.
  const isPrepared = (key) => {
    const name = key.replace(/[$.*+?^{}()|[\]\\]/g, '\\$&');
    return new RegExp(`setItem\\(\\s*['"\`]${name}['"\`]\\s*,\\s*(?:['"\`]\\s*[[{]|JSON\\.stringify\\(\\s*[[{]\\s*[\\]}])|(?:!|\\bif\\s*\\(|\\?\\?|===?|!==?|&&|\\|\\|)\\s*(?:window\\.)?(?:local|session)Storage\\.getItem\\(\\s*['"\`]${name}|getItem\\(\\s*['"\`]${name}['"\`]\\s*\\)\\s*(?:\\?[^.]|[!=]==?|&&|\\|\\||\\?\\?)`).test(text);
  };
  function checkStore(name, key, references, at) {
    if (isPrepared(key)) return;
    const word = name.replace(/\$/g, '\\$');
    // if (!cart), cart && …, cart ? … : …, cart = []
    if (new RegExp(`!${word}\\b|\\bif\\s*\\(\\s*${word}\\s*\\)|(?<![\\w$.])${word}\\s*(?:\\?[^.]|&&|\\|\\||[!=]==?)|(?:&&|\\|\\|)\\s*${word}\\b|(?<![\\w$.])${word}\\s*=(?!=)[^;\\n]*(?:\\[\\]|\\{\\})|typeof\\s+${word}\\b|isArray\\(\\s*${word}\\b`).test(text)) return;
    for (const r of references) {
      const id = r.identifier;
      const m = id.parent;
      const isLoop = m.type === 'ForOfStatement' && m.right === id;
      if (!isLoop && !(m.type === 'MemberExpression' && m.object === id && !m.optional)) continue;
      const part = isLoop ? null : propName(m);
      if (inTry(id)) continue;
      const isList = isLoop || ONLY_LISTS.test(part ?? '');
      return void hit('will-crash', at, isList ? 'confirmed' : 'likely', `Before anything is saved, "${shorten(key, 30)}" is empty and ${shorten(name, 30)} is null. ${isLoop ? 'A loop' : `"${shorten(part ?? '[…]', 20)}"`} on null stops with an error`);
    }
  }
  const inTry = (node) => Boolean(ancestor(node, (n) => n.type === 'TryStatement' && n.handler, isFunction));
  function checkStored(node) {
    if (!node.init) return;
    const key = storeKey(node.init);
    if (key && node.id.type === 'Identifier') return checkStore(node.id.name, key, taint.findVariable(node.id)?.references ?? [], node);
    // const [cart] = useState(JSON.parse(localStorage.getItem('cart')))
    if (node.id.type !== 'ArrayPattern' || calleeName(unwrap(node.init)) !== 'useState') return;
    const [value] = node.id.elements;
    const state = value?.type === 'Identifier' ? stateOf(value) : null;
    const first = state?.first ? storeKey(state.first) : null;
    if (first) checkStore(value.name, first, taint.findVariable(value)?.references ?? [], node);
  }

  // --- const [items, setItems] = useState(), and then items.map(…) in the first drawing ---
  function checkFirst(node) {
    const [value] = node.id.type === 'ArrayPattern' ? node.id.elements : [];
    const state = value?.type === 'Identifier' ? stateOf(value) : null;
    if (!state || !isComponent(state.fn) || state.fn.body.type !== 'BlockStatement') return;
    const { first } = state;
    const isNone = !first || (first.type === 'Literal' && first.value === null) || (first.type === 'Identifier' && first.name === 'undefined');
    const isObject = first?.type === 'ObjectExpression' && !first.properties.length;
    const isWord = first?.type === 'Literal' && (typeof first.value === 'string' || typeof first.value === 'number' || typeof first.value === 'boolean');
    if (!isNone && !isObject && !isWord) return;
    // An early "return <p>Loading…</p>" keeps the rest from running.
    const early = state.fn.body.body.find((s) => s.type === 'IfStatement' && /\breturn\b|\bthrow\b/.test(src.getText(s.consequent)));
    for (const r of taint.findVariable(value)?.references ?? []) {
      const id = r.identifier;
      const m = id.parent;
      if (m.type !== 'MemberExpression' || m.object !== id || m.optional || enclosingFunction(id) !== state.fn) continue;
      const part = propName(m);
      if (!part && !isNone) continue;
      if (!isNone && !(isWord ? /^(?:map|forEach|filter|reduce|find|some|every|push)$/ : ONLY_LISTS).test(part)) continue;
      if (isObject && part === 'length') continue; // undefined, and no error
      if (!isNone && !(m.parent.type === 'CallExpression' && m.parent.callee === m)) continue;
      if (early && early.range[0] < id.range[0]) continue;
      if (ancestor(id, (n) => /^(?:IfStatement|ConditionalExpression|LogicalExpression|TryStatement|SwitchCase)$/.test(n.type), isFunction)) continue;
      const holds = isNone ? 'nothing' : isObject ? '{}' : JSON.stringify(first.value);
      return void hit('will-crash', id, 'confirmed', `When the page opens, "${shorten(value.name, 30)}" holds ${holds}, and that has no "${shorten(part ?? '[…]', 30)}". Start with ${ONLY_LISTS.test(part ?? '') ? 'useState([])' : 'a value that has it'}, or wait until it is there`);
    }
  }

  // --- What fetch() sends ---
  const server = project.ask('what the server reads', (code) => ({
    json: /\bexpress\.json\(\s*\)|\bbodyParser\.json\(\s*\)|\brequest\.(?:get_json\(\s*\)|json\b)/.test(code),
    isKnown: /\bexpress\(\)|\bFlask\(/.test(code),
  }));
  function madeOf(node) {
    const n = unwrap(node);
    if (n?.type === 'ObjectExpression' || n?.type === 'ArrayExpression') return n;
    const def = n?.type === 'Identifier' ? definition(n) : null;
    if (def?.type !== 'Variable' || def.node.id.type !== 'Identifier' || taint.findVariable(n).references.filter((r) => r.isWrite()).length > 1) return null;
    const init = unwrap(def.node.init);
    return init?.type === 'ObjectExpression' || init?.type === 'ArrayExpression' ? init : null;
  }
  function checkBody(node) {
    if (!/^(?:window\.|globalThis\.)?fetch$/.test(src.getText(node.callee)) || (unwrap(node.callee).type === 'Identifier' && definition(unwrap(node.callee)))) return;
    const options = unwrap(node.arguments[1]);
    const body = getProp(options, 'body');
    if (!body) return;
    if (madeOf(body.value)) return void hit('body-not-read', body, 'confirmed', 'An object cannot be sent like this. The server only gets the text "[object Object]"');
    const headers = getProp(options, 'headers');
    if (hasSpread(options) || !/^JSON\.stringify\(/.test(src.getText(body.value))) return;
    if (headers && (unwrap(headers.value).type !== 'ObjectExpression' || hasSpread(unwrap(headers.value)) || /content-type/i.test(src.getText(headers.value)))) return;
    const to = staticString(node.arguments[0]) ?? src.getText(node.arguments[0]);
    const isElsewhere = /^['"`]?https?:\/\/(?!localhost|127\.|0\.0\.0\.0|\$\{)/.test(to);
    if (server.json && server.isKnown && !isElsewhere) hit('body-not-read', node, 'likely', 'The header does not say that this is JSON, so the server does not read it');
  }

  // --- total + e.target.value ---
  const isTyped = (node) => {
    const n = unwrap(node);
    if (n?.type === 'MemberExpression' && propName(n) === 'value') return /(?:^|\.)(?:target|currentTarget)$|getElementById\([^)]*\)$|querySelector\([^)]*\)$/.test(src.getText(unwrap(n.object)));
    if (n?.type !== 'Identifier') return false;
    const def = definition(n);
    if (def?.type === 'Variable' && def.node.id.type === 'Identifier' && def.node.init && taint.findVariable(n).references.filter((r) => r.isWrite()).length === 1) return unwrap(def.node.init).type === 'MemberExpression' && isTyped(def.node.init);
    const state = stateOf(n);
    return Boolean(state?.setter) && setsTyped(state);
  };
  // setAmount(e.target.value)
  const typedStates = new Map();
  function setsTyped(state) {
    if (!typedStates.has(state)) {
      typedStates.set(state, false);
      const setter = state.at.id.elements[1];
      const calls = (taint.findVariable(setter)?.references ?? []).map((r) => r.identifier.parent).filter((p) => p.type === 'CallExpression' && unwrap(p.callee)?.name === state.setter);
      typedStates.set(state, calls.length > 0 && calls.some((c) => { const a = unwrap(c.arguments[0]); return a?.type === 'MemberExpression' && propName(a) === 'value' && isTyped(a); }) && !calls.some((c) => /\bNumber\(|parse(?:Int|Float)\(|^\+|\*\s*1\b/.test(src.getText(c.arguments[0] ?? c))));
    }
    return typedStates.get(state);
  }
  const isNumber = (node) => {
    const n = unwrap(node);
    if (n?.type === 'Literal') return typeof n.value === 'number';
    if (n?.type === 'BinaryExpression') return /^[-*/%]$/.test(n.operator) || (n.operator === '+' && isNumber(n.left) && isNumber(n.right));
    if (n?.type === 'CallExpression') return /^(?:Number|parseInt|parseFloat|Math\.\w+|Number\.parse\w+)$/.test(src.getText(n.callee));
    if (n?.type !== 'Identifier') return false;
    const state = stateOf(n);
    if (state) return state.first?.type === 'Literal' && typeof state.first.value === 'number' && !setsTyped(state);
    const def = definition(n);
    return def?.type === 'Variable' && def.node.id.type === 'Identifier' && Boolean(def.node.init) && unwrap(def.node.init).type !== 'Identifier' && isNumber(def.node.init);
  };
  // <input id="a" type="number">
  const numberFields = project.ask('number fields', () => new Set(project.files.filter((f) => /^(?:html|template|php|vue|svelte)$/.test(f.lang)).flatMap((f) => [...f.text.matchAll(/<input\b[^>]*>/gi)].filter((m) => /\btype\s*=\s*["']?(?:number|range)\b/i.test(m[0])).map((m) => /\bid\s*=\s*["']([^"']+)/i.exec(m[0])?.[1]).filter(Boolean))));
  const isNumberField = (node) => {
    const n = unwrap(node);
    const origin = n?.type === 'Identifier' ? unwrap(definition(n)?.node?.init) ?? n : n;
    const id = /getElementById\(\s*['"`]([^'"`]+)|querySelector\(\s*['"`]#([^'"`\s]+)['"`]/.exec(src.getText(origin));
    if (id && numberFields.has(id[1] ?? id[2])) return true;
    const state = n?.type === 'Identifier' ? stateOf(n) : null;
    return state?.first?.type === 'Literal' && typeof state.first.value === 'number';
  };
  const named = (node) => NUMBERS.test((pathOf(node) ?? []).filter((p) => !/^(?:value|target|current)$/.test(p)).at(-1) ?? '');
  function checkSum(node) {
    const [left, right] = [node.left, node.right];
    if (node.operator !== (node.type === 'BinaryExpression' ? '+' : '+=')) return;
    const typed = isTyped(right) ? right : node.type === 'BinaryExpression' && isTyped(left) ? left : null;
    if (!typed) return;
    const other = typed === right ? left : right;
    const both = isTyped(other);
    const isSure = isNumber(other) || (both && (isNumberField(typed) || isNumberField(other)));
    if (!isSure && !(both && named(typed) && named(other))) return;
    hit('text-joined', node, isSure ? 'confirmed' : 'likely', `"${shorten(src.getText(typed), 40)}" is a text. 1 + "1" gives "11"`);
  }

  return {
    'VariableDeclarator'(node) {
      checkWaiting(node);
      if (side === 'server') return;
      checkTooSoon(node);
      checkStored(node);
      checkFirst(node);
    },
    'CallExpression'(node) {
      if (calleeName(node) === 'fetch') checkBody(node);
    },
    'BinaryExpression': (node) => { if (side !== 'server') checkSum(node); },
    'AssignmentExpression': (node) => { if (side !== 'server') checkSum(node); },
  };
}
