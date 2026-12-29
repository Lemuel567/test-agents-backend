// Bugs that people often write in React: the page draws, but a part of it never works.
import { ancestor, calleeName, enclosingFunction, hasSpread, isFunction, keyName, propName, receiverOf, shorten, staticString, unwrap, walk } from './ast.js';
import { createStates } from './states.js';

const CHANGES = /^(?:push|pop|shift|unshift|splice|sort|reverse|fill|copyWithin)$/;
const SAME_LIST = /^(?:sort|reverse|fill|copyWithin)$/; // These give back the list that they changed.
const NEW_LENGTH = /^(?:push|unshift)$/;
const EFFECT = /^use(?:Layout)?Effect$/;
const REPEATS = /^(?:setInterval|addEventListener|on|subscribe|onmessage|onSnapshot)$/;
const LATER = /^(?:setTimeout|setInterval|requestAnimationFrame|addEventListener|on|once|subscribe|onSnapshot|onAuthStateChanged|observe|debounce|throttle)$/;
const TELLS = /^(?:console\.\w+|alert|toast(?:\.\w+)?|log|debug|print)$/;
const FROM_HTML = { class: 'className', for: 'htmlFor' };
const EVENTS = /^on(?:click|change|input|submit|keyup|keydown|keypress|focus|blur|mouseover|mouseout|mouseenter|mouseleave|load|dblclick)$/;
const RANDOM = /\b(?:Math\.random|Date\.now|(?:crypto\.)?randomUUID|uuid(?:v\d)?|v[14]|nanoid|cuid|createId|ulid|shortid(?:\.generate)?)\(\s*\)|\bnew Date\(\s*\)/;
// Elements that every browser knows. A component with one of these names cannot be told apart.
const ELEMENTS = new Set(`a abbr address animate area article aside audio b base bdi bdo blockquote body br button canvas caption circle cite code col colgroup data datalist dd defs del desc details dfn dialog div dl dt
  ellipse em embed fieldset figcaption figure filter footer form g h1 h2 h3 h4 h5 h6 head header hgroup hr html i iframe image img input ins kbd label legend li line link main map mark marker mask math menu meta meter
  nav noscript object ol optgroup option output p param path pattern picture polygon polyline pre progress q rect rp rt ruby s samp script search section select slot small source span stop strong style sub summary sup svg
  switch symbol table tbody td template text textarea tfoot th thead time title tr track tspan u ul use var video view wbr big center font marquee nobr strike tt`.split(/\s+/));
const kebab = (name) => name.includes('-');

export function reactSlipRules({ src, taint, hit, file }) {
  const text = src.text;
  const states = createStates({ src, taint });
  const { definition, stateOf, setterOf, functionOf, enclosing, isComponent } = states;
  const attribute = (el, name) => el.attributes.find((a) => a.type === 'JSXAttribute' && a.name.name === name);
  const valueOf = (a) => (a?.value?.type === 'JSXExpressionContainer' ? unwrap(a.value.expression) : a?.value ?? null);
  const isPreact = /['"](?:preact|solid-js|@builder\.io\/qwik|hono\/jsx|@stencil\/core)/.test(text);
  const refersTo = (id, name) => id?.type === 'Identifier' && id.name === name;

  // --- items.push(x); setItems(items) ---
  // The places in a function where the value behind these names is changed itself.
  function changesOf(body, names) {
    let found = null;
    walk(body, (n) => {
      if (found) return false;
      const target = n.type === 'CallExpression' && CHANGES.test(calleeName(n) ?? '') ? receiverOf(n)
        : n.type === 'AssignmentExpression' && unwrap(n.left).type === 'MemberExpression' ? unwrap(n.left).object
          : n.type === 'UpdateExpression' && unwrap(n.argument).type === 'MemberExpression' ? unwrap(n.argument).object
            : n.type === 'UnaryExpression' && n.operator === 'delete' && unwrap(n.argument).type === 'MemberExpression' ? unwrap(n.argument).object : null;
      let root = unwrap(target);
      while (root?.type === 'MemberExpression') root = unwrap(root.object);
      if (root?.type === 'Identifier' && names.has(root.name)) found = n;
      return !found;
    });
    return found;
  }
  // The state behind a value: items, or next in "const next = items".
  function sameAs(node, state) {
    const n = unwrap(node);
    if (n?.type !== 'Identifier') return null;
    if (stateOf(n) === state) return new Set([n.name]);
    const def = definition(n);
    const init = def?.type === 'Variable' && def.node.id.type === 'Identifier' ? unwrap(def.node.init) : null;
    const isOnly = taint.findVariable(n)?.references.filter((r) => r.isWrite()).length === 1;
    return isOnly && init?.type === 'Identifier' && stateOf(init) === state ? new Set([n.name, init.name]) : null;
  }
  function checkChange(node, state) {
    const given = unwrap(node.arguments[0]);
    if (!given) return;
    const say = (how) => hit('change-not-shown', node, 'confirmed', `${shorten(src.getText(node), 50)} ${how}`);
    if (given.type === 'CallExpression') {
      const on = receiverOf(given);
      const how = calleeName(given) ?? '';
      if (!on || !(SAME_LIST.test(how) || NEW_LENGTH.test(how)) || !sameAs(on, state)) return;
      return void say(NEW_LENGTH.test(how) ? `keeps a number: ${how}() gives back the new length, not the list` : `gets the same list: ${how}() changes it and gives it back`);
    }
    if (isFunction(given)) {
      // setItems((old) => { old.push(x); return old; })
      const old = given.params[0]?.type === 'Identifier' ? given.params[0].name : null;
      if (!old) return;
      const body = given.body;
      const last = body.type === 'BlockStatement' ? unwrap(body.body.find((s) => s.type === 'ReturnStatement')?.argument) : unwrap(body);
      if (refersTo(last, old) && changesOf(body, new Set([old]))) say(`gives back "${old}" itself, so React sees no change`);
      else if (last?.type === 'CallExpression' && SAME_LIST.test(calleeName(last) ?? '') && refersTo(receiverOf(last), old)) say('gives back the same list');
      return;
    }
    const names = sameAs(given, state);
    const fn = names && enclosingFunction(node);
    if (fn && changesOf(fn.body, names)) say('gets the same value again, so React sees no change');
  }

  // --- setItems([...items, x]); save(items) ---
  const isReset = (node) => {
    const n = unwrap(node);
    return !n || n.type === 'Literal' || (n.type === 'Identifier' && n.name === 'undefined') || (n.type === 'ArrayExpression' && !n.elements.length) || (n.type === 'ObjectExpression' && !n.properties.length)
      || (n.type === 'UnaryExpression' && n.operator === '!') || (n.type === 'TemplateLiteral' && !n.expressions.length);
  };
  function checkOld(node, state) {
    const statement = node.parent.type === 'AwaitExpression' ? node.parent.parent : node.parent;
    if (!state.name || isReset(node.arguments[0]) || statement.type !== 'ExpressionStatement' || statement.parent.type !== 'BlockStatement') return;
    if (enclosing(node) === state.fn) return; // While the page is drawn, that is another flaw.
    const rest = statement.parent.body.slice(statement.parent.body.indexOf(statement) + 1);
    const given = src.getText(node.arguments[0]);
    for (const s of rest) {
      let found = null;
      walk(s, (n) => {
        if (found || isFunction(n)) return false;
        if (n.type !== 'CallExpression' || !n.arguments.length || TELLS.test(src.getText(n.callee))) return true;
        const setter = setterOf(n.callee);
        if (setter && setter !== state) return true;
        for (const a of n.arguments) {
          walk(a, (x) => {
            if (isFunction(x)) return false;
            const p = x.parent;
            // save([...items, item]) works out the new value once more.
            if (/^(?:SpreadElement|BinaryExpression)$/.test(x.type)) return false;
            if (x.type === 'Identifier' && stateOf(x) === state && !(p.type === 'MemberExpression' && (p.property === x ? !p.computed : propName(p) !== 'length' && p.parent.type === 'CallExpression' && p.parent.callee === p)) && !(p.type === 'Property' && p.key === x && p.value !== x)) found ??= n;
            return !found;
          });
        }
        return !found;
      });
      if (!found) continue;
      const again = setterOf(found.callee) === state;
      // setN(n + 1); setN(n + 1)
      if (again && src.getText(found.arguments[0]) !== given) return;
      hit('old-value-used', found, again ? 'confirmed' : 'likely', again ? `Both calls count on from the same "${state.name}", so only one of them has an effect` : `"${state.name}" still holds the value from before ${state.setter}()`);
      return;
    }
  }

  // --- useEffect(() => { setInterval(() => setS(s + 1), 1000) }, []) ---
  function checkTimer(node, state) {
    if (!state.name || isFunction(unwrap(node.arguments[0]))) return;
    let uses = false;
    walk(node.arguments[0], (n) => { if (n.type === 'Identifier' && stateOf(n) === state && !(n.parent.type === 'MemberExpression' && n.parent.property === n && !n.parent.computed)) uses = true; return !uses; });
    if (!uses) return;
    const repeats = ancestor(node, (n) => isFunction(n) && n.parent?.type === 'CallExpression' && REPEATS.test(calleeName(n.parent) ?? '') && n.parent.arguments.includes(n));
    const effect = repeats && ancestor(repeats, (n) => isFunction(n) && n.parent?.type === 'CallExpression' && EFFECT.test(calleeName(n.parent) ?? '') && n.parent.arguments[0] === n);
    const needs = effect ? unwrap(effect.parent.arguments[1]) : null;
    if (needs?.type !== 'ArrayExpression' || needs.elements.some((e) => refersTo(unwrap(e), state.name))) return;
    if (state.fn !== enclosing(effect)) return;
    hit('old-value-used', node, 'confirmed', `This function always sees the first value of "${state.name}". Write ${state.setter}((old) => …)`);
  }

  // --- What starts itself again ---
  const isFresh = (state) => {
    const f = state.first;
    return !f || f.type === 'ArrayExpression' || f.type === 'ObjectExpression' || (f.type === 'Literal' && f.value === null) || (f.type === 'Identifier' && f.name === 'undefined');
  };
  // The states that a piece of code sets each time it runs. "from" is the code of the effect or the component.
  function setsAlways(root, component, depth = 0, seen = new Set()) {
    const found = [];
    const isGuard = (test) => {
      let is = false;
      walk(test, (n) => {
        if (n.type === 'Identifier' && !(n.parent.type === 'MemberExpression' && n.parent.property === n)) {
          const at = definition(n)?.node;
          if (!at || !(at.range[0] >= root.range[0] && at.range[1] <= root.range[1])) is ||= !/^(?:undefined|Array|Object|Number|String|Boolean)$/.test(n.name);
        }
        return !is;
      });
      return is;
    };
    const visit = (n) => {
      if (n.type === 'IfStatement' && isGuard(n.test)) return false;
      if (/^(?:ConditionalExpression|LogicalExpression)$/.test(n.type) && isGuard(n.test ?? n.left)) return false;
      if (n.type === 'ReturnStatement') return false; // What an effect gives back is for tidying up.
      if (isFunction(n) && n !== root) {
        const call = n.parent.type === 'CallExpression' ? n.parent : null;
        const name = call ? calleeName(call) ?? '' : '';
        // .then((d) => …) and (async () => { … })() belong to the same work.
        return Boolean(call) && (call.callee === n || (/^(?:then|finally)$/.test(name) && call.arguments[0] === n));
      }
      if (n.type !== 'CallExpression') return true;
      const name = calleeName(n) ?? '';
      if (LATER.test(name)) return false;
      const setter = setterOf(n.callee);
      if (setter) found.push({ state: setter, node: n, within: root });
      if (/^(?:then|finally)$/.test(name)) { const direct = setterOf(n.arguments[0]); if (direct) found.push({ state: direct, node: n, within: root }); }
      const called = !setter && unwrap(n.callee).type === 'Identifier' ? functionOf(n.callee) : null;
      if (called && depth < 2 && !seen.has(called) && called.range[0] >= component.range[0] && called.range[1] <= component.range[1]) found.push(...setsAlways(called, component, depth + 1, seen.add(called)).map((f) => ({ ...f, node: n })));
      return true;
    };
    // An early "if (items.length) return" keeps the rest from running.
    const statements = root.body?.type === 'BlockStatement' ? root.body.body : null;
    if (!statements) walk(root.body ?? root, visit);
    else {
      for (const s of statements) {
        if (s.type === 'IfStatement' && isGuard(s.test) && /\breturn\b/.test(src.getText(s.consequent))) break;
        walk(s, visit);
      }
    }
    return found;
  }
  const REQUEST = /\bfetch\w*\(|\baxios\b|\.(?:get|post|query|select|find|load|list)\w*\(|\bawait\b|\.then\(/;
  function checkEffect(node) {
    const fn = unwrap(node.arguments[0]);
    if (!isFunction(fn)) return;
    const component = enclosing(node);
    if (fn.async) hit('hook-rules', node, 'confirmed', 'The effect is an async function', undefined, { severity: 'low', title: 'An effect gives React a promise', why: 'React expects nothing or a function that tidies up. It prints an error, and what the effect starts is never stopped.', fix: 'Write the async function inside the effect and call it there.', example: 'useEffect(() => {\n  async function load() {\n    setItems(await getItems())\n  }\n  load()\n}, [])' });
    if (!component) return;
    const needs = unwrap(node.arguments[1]);
    if (needs && needs.type !== 'ArrayExpression') return;
    for (const { state, node: at, within } of setsAlways(fn, component)) {
      if (state.fn !== component || !isFresh(state)) continue;
      const isNeeded = needs?.elements.some((e) => refersTo(unwrap(e), state.name));
      if (needs && !isNeeded) continue;
      const asks = REQUEST.test(src.getText(fn)) || REQUEST.test(src.getText(within));
      const isNew = asks || [at.arguments[0]].some((a) => /^(?:Array|Object)Expression$/.test(unwrap(a)?.type ?? '') || (isFunction(unwrap(a)) && !refersTo(unwrap(unwrap(a).body), unwrap(a).params[0]?.name)) || (unwrap(a)?.type === 'CallExpression' && /^(?:map|filter|slice|concat|sort|from|of|keys|values|entries)$/.test(calleeName(unwrap(a)) ?? '')));
      if (!isNew) continue;
      hit('endless-loading', node, 'confirmed', needs ? `The effect depends on "${state.name}" and changes it, so it starts itself again` : `The effect has no list of what it depends on, so it runs after every drawing and sets "${state.name}" each time`);
      return;
    }
  }
  function checkDrawing(node, state) {
    const statement = node.parent.type === 'ExpressionStatement' ? node.parent : null;
    if (!statement || state.fn !== enclosing(node) || statement.parent !== state.fn.body || !isComponent(state.fn)) return;
    if (state.fn.body.body.some((s) => s.range[1] <= statement.range[0] && s.type === 'IfStatement' && /\breturn\b/.test(src.getText(s.consequent)))) return;
    hit('endless-loading', node, 'confirmed', `${state.setter}() runs each time the page is drawn, and makes React draw it again`);
  }
  // fetch(…).then(setItems) right in the component
  function checkRequest(node) {
    const component = enclosing(node);
    if (!component || node.parent !== component.body || !isComponent(component)) return;
    const e = unwrap(node.expression);
    if (e.type !== 'CallExpression' || setterOf(e.callee) || /^use[A-Z]/.test(calleeName(e) ?? '')) return;
    const found = setsAlways(e, component).find((f) => f.state.fn === component && isFresh(f.state));
    if (found) hit('endless-loading', node, 'confirmed', `This runs each time the page is drawn, and sets "${found.state.name}" anew each time`);
  }

  // --- setForm({ [e.target.name]: e.target.value }) ---
  function checkFields(node, state) {
    let given = unwrap(node.arguments[0]);
    if (isFunction(given)) given = given.body.type === 'BlockStatement' ? unwrap(given.body.body.find((s) => s.type === 'ReturnStatement')?.argument) : unwrap(given.body);
    const { first } = state;
    if (given?.type !== 'ObjectExpression' || first?.type !== 'ObjectExpression' || hasSpread(given) || hasSpread(first) || first.properties.length < 2) return;
    const isTyped = (n) => /\.(?:value|checked|files)\b|\bvalue\b/.test(src.getText(n));
    if (given.properties.length >= first.properties.length || !given.properties.length || !given.properties.every((p) => p.type === 'Property' && (p.computed || isTyped(p.value)))) return;
    const lost = first.properties.map(keyName).filter((k) => k && !given.properties.some((p) => !p.computed && keyName(p) === k));
    hit('fields-lost', node, 'confirmed', given.properties.some((p) => p.computed) ? `Only the field that changes is kept. The state has ${first.properties.length} fields` : `${lost.slice(0, 3).map((k) => `"${k}"`).join(', ')} ${lost.length === 1 ? 'is' : 'are'} gone after this`);
  }

  // --- Fields ---
  function checkField(node, tag) {
    if (!/^(?:input|textarea|select)$/.test(tag) || node.attributes.some((a) => a.type === 'JSXSpreadAttribute')) return;
    const typeAttribute = attribute(node, 'type');
    const type = typeAttribute ? staticString(valueOf(typeAttribute)) : '';
    if (type === null) return;
    const handler = attribute(node, 'onChange') ?? attribute(node, 'onInput');
    if (handler) return void checkHandler(valueOf(handler), handler);
    if (/^(?:hidden|submit|button|reset|image|file)$/.test(type) || ['readOnly', 'disabled', 'onClick', 'onChangeCapture', 'onBeforeInput', 'formAction'].some((n) => attribute(node, n))) return;
    const isTicked = /^(?:checkbox|radio)$/.test(type);
    const fixed = attribute(node, isTicked ? 'checked' : 'value');
    if (!fixed) return;
    const v = valueOf(fixed);
    if (v?.type === 'Identifier' && v.name === 'undefined') return;
    // <li onClick={toggle}><input type="checkbox" checked={done} /></li>
    if (ancestor(node, (n) => n.type === 'JSXElement' && n.openingElement !== node && n.openingElement.attributes.some((a) => a.type === 'JSXSpreadAttribute' || /^on(?:Click|Change|Input|PointerDown|MouseDown|KeyDown)$/.test(a.name?.name ?? '')), isFunction)) return;
    hit('field-frozen', node, 'confirmed', isTicked ? 'It has "checked", but no onChange' : 'It has "value", but no onChange');
  }
  // <input onChange={setName}> keeps the event, and e.value is always empty.
  function checkHandler(value, at) {
    const more = { severity: 'high', title: 'The field keeps the event instead of the text', why: 'React hands the function an event. The text that people type is in event.target.value, so what the app keeps here is of no use.', fix: 'Take the text out of the event.', example: '<input value={name} onChange={(event) => setName(event.target.value)} />' };
    if (value?.type === 'Identifier' && setterOf(value)) return void hit('broken-logic', at, 'confirmed', `${value.name}() gets the event, not the text`, undefined, more);
    const fn = functionOf(value);
    const event = fn?.params[0]?.type === 'Identifier' ? fn.params[0].name : null;
    if (!event) return;
    walk(fn.body, (n) => {
      if (n.type !== 'MemberExpression' || !refersTo(unwrap(n.object), event) || !/^(?:value|checked)$/.test(propName(n) ?? '') || taint.findVariable(unwrap(n.object))?.defs[0]?.node !== fn) return true;
      hit('broken-logic', n, 'confirmed', `"${event}.${propName(n)}" is always empty. Write ${event}.target.${propName(n)}`, undefined, more);
      return false;
    });
  }

  // --- <form onSubmit={save}> without preventDefault() ---
  const usesOwnForm = /import\s*\{[^}]*\bForm\b[^}]*\}\s*from\s*['"](?:react-bootstrap|reactstrap)['"]|import\s+Form\s+from\s*['"]react-bootstrap\/Form['"]/.test(text);
  function checkForm(node, tag) {
    if (tag !== 'form' && !(tag === 'Form' && usesOwnForm)) return;
    const onSubmit = attribute(node, 'onSubmit');
    if (!onSubmit || node.attributes.some((a) => a.type === 'JSXSpreadAttribute' || /^(?:action|method|target)$/.test(a.name?.name ?? ''))) return;
    const fn = functionOf(valueOf(onSubmit));
    if (fn && !stops(fn)) hit('page-reloads', onSubmit, 'confirmed', `${fn.id?.name ?? (fn.parent.type === 'VariableDeclarator' ? fn.parent.id.name : 'The function')} never calls preventDefault()`);
  }
  // Whether a function keeps the browser from sending the form, or hands the event to somebody who may do it.
  function stops(fn, depth = 0) {
    const code = src.getText(fn);
    if (/\bpreventDefault\b/.test(code)) return true;
    const event = fn.params[0];
    if (event && event.type !== 'Identifier') return true;
    let hands = false;
    walk(fn.body, (n) => {
      if (hands || n.type !== 'CallExpression') return !hands;
      const gets = event && n.arguments.some((a) => refersTo(unwrap(a), event.name));
      const next = functionOf(n.callee);
      if (gets && !next) hands = true;
      else if (next && next !== fn && depth < 3) hands = /\bpreventDefault\b/.test(src.getText(next)) || (Boolean(gets) && stops(next, depth + 1));
      return !hands;
    });
    return hands;
  }

  // --- Names ---
  const told = new Map();
  function checkNames(node, tag) {
    if (isPreact || !/^[a-z]/.test(tag) || kebab(tag)) return;
    for (const a of node.attributes) {
      const name = a.type === 'JSXAttribute' && a.name.type === 'JSXIdentifier' ? a.name.name : '';
      const isEvent = EVENTS.test(name);
      if (!isEvent && !Object.hasOwn(FROM_HTML, name)) continue;
      const known = told.get(name);
      if (known) known.count++;
      else told.set(name, { node: a, count: 1, isEvent });
    }
    const style = attribute(node, 'style');
    if (style && staticString(style.value) !== null) hit('will-crash', style, 'confirmed', 'React wants an object for "style", such as {{ color: \'red\' }}. With a text it stops');
  }
  function checkTag(node, tag) {
    if (!/^[a-z][A-Za-z0-9]*$/.test(tag) || ELEMENTS.has(tag) || /^fe[A-Z]|Gradient$|^(?:clipPath|foreignObject|textPath|mpath|animate\w+|set|metadata|hatch\w*)$/.test(tag)) return;
    let scope = src.getScope(node);
    while (scope && !scope.set.get(tag)?.defs.length) scope = scope.upper;
    const def = scope?.set.get(tag).defs[0];
    const isPart = def && (def.type === 'ImportBinding' || def.type === 'ClassName' || def.type === 'FunctionName' || (def.type === 'Variable' && isFunction(unwrap(def.node.init))));
    if (!isPart || /@react-three\/fiber|react-konva|@react-pdf/.test(text)) return;
    hit('broken-logic', node, 'confirmed', `<${tag}> begins with a small letter, so React takes it for an element of HTML`, undefined, { severity: 'high', title: 'React does not show one of your components', why: 'React only takes a name for a component when it begins with a capital letter. With a small one, it writes an unknown element into the page, and people see nothing.', fix: 'Give the component a name with a capital letter, where it is written and where it is used.', example: 'function Card() { … }\n\n<Card />' });
  }

  return {
    'CallExpression'(node) {
      const name = calleeName(node) ?? '';
      if (EFFECT.test(name)) return void checkEffect(node);
      const state = setterOf(node.callee);
      if (!state) return;
      checkChange(node, state);
      checkOld(node, state);
      checkTimer(node, state);
      checkDrawing(node, state);
      checkFields(node, state);
    },
    'ExpressionStatement': checkRequest,
    'JSXOpeningElement'(node) {
      const tag = node.name.type === 'JSXIdentifier' ? node.name.name : '';
      checkField(node, tag);
      checkForm(node, tag);
      checkNames(node, tag);
      checkTag(node, tag);
    },
    'JSXAttribute'(node) {
      if (node.name.name !== 'key') return;
      const v = valueOf(node);
      // item.id || Math.random() is only for items that have no id.
      if (v && RANDOM.test(src.getText(v)) && !/(?:\|\||\?\?)[^|?]*$/.test(src.getText(v).split(RANDOM)[0])) hit('random-key', node, 'confirmed', shorten(src.getText(v), 50));
    },
    // {items.length && <List />}
    'JSXExpressionContainer'(node) {
      const e = unwrap(node.expression);
      if (!/^JSX(?:Element|Fragment)$/.test(node.parent.type) || e?.type !== 'LogicalExpression' || e.operator !== '&&' || !/^JSX(?:Element|Fragment)$/.test(unwrap(e.right).type)) return;
      let asked = unwrap(e.left);
      while (asked.type === 'LogicalExpression' && asked.operator === '&&') asked = unwrap(asked.right);
      const state = asked.type === 'Identifier' ? stateOf(asked) : null;
      const isCount = (asked.type === 'MemberExpression' && /^(?:length|size)$/.test(propName(asked) ?? '')) || (state?.first?.type === 'Literal' && typeof state.first.value === 'number');
      if (!isCount) return;
      const isPhone = /['"]react-native['"]/.test(text);
      hit('shows-zero', asked, 'confirmed', isPhone ? `${shorten(src.getText(asked), 40)} can be 0. In React Native, a bare 0 stops the app` : `${shorten(src.getText(asked), 40)} can be 0`, undefined, isPhone ? { severity: 'high' } : undefined);
    },
    'Program:exit'() {
      for (const [name, { node, count, isEvent }] of told) {
        const right = isEvent ? `on${{ dblclick: 'DoubleClick', keyup: 'KeyUp', keydown: 'KeyDown', keypress: 'KeyPress', mouseover: 'MouseOver', mouseout: 'MouseOut', mouseenter: 'MouseEnter', mouseleave: 'MouseLeave' }[name.slice(2)] ?? `${name[2].toUpperCase()}${name.slice(3)}`}` : FROM_HTML[name];
        hit('wrong-attribute', node, 'confirmed', `"${name}"${count > 1 ? `, ${count} times in this file` : ''}. In React it is "${right}"`, undefined, isEvent ? { severity: 'medium', title: 'React never runs a handler, because its name is written in small letters' } : undefined);
      }
    },
  };
}
