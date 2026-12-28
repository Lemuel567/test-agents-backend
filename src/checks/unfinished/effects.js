// What happens when somebody clicks or sends a form: whether the code does anything, keeps what people typed, or only says that it did.
import { calleeName, isFunction, keyName, pathOf, propName, receiverOf, staticString, unwrap } from '../js/ast.js';
import { saysDone, saysLater, shortened } from './words.js';

// These only look at something.
export const LOOKS = new Set(`preventDefault stopPropagation stopImmediatePropagation persist querySelector querySelectorAll getElementById getElementsByClassName getElementsByTagName getElementsByName
  closest matches contains getAttribute hasAttribute getBoundingClientRect getComputedStyle checkValidity reportValidity setCustomValidity trim trimStart trimEnd toLowerCase toUpperCase toString toFixed test exec match matchAll includes
  indexOf lastIndexOf startsWith endsWith split join slice substring substr replace replaceAll padStart padEnd charAt charCodeAt concat flat at keys entries values from fromEntries stringify parse
  now getTime getFullYear getMonth getDate getHours getMinutes getSeconds toISOString toLocaleString toLocaleDateString toLocaleTimeString toDateString floor round ceil random abs max min pow sqrt
  Number String Boolean parseInt parseFloat isNaN isFinite isInteger isArray hasOwnProperty hasOwn confirm prompt getItem serialize serializeArray`.split(/\s+/));
export const LIST = /^(?:map|filter|find|findIndex|findLast|some|every|reduce|forEach|flatMap|sort|each)$/;
export const TIMER = /^(?:setTimeout|setInterval|requestAnimationFrame|requestIdleCallback|queueMicrotask|then|catch|finally|startTransition|flushSync)$/;
export const MESSAGE = /^(?:toast\w*|notify|swal|sweetAlert|snackbar|enqueueSnackbar|show(?:Toast|Message|Alert|Notification|Snackbar)|addToast|openSnackbar|displayMessage)$/i;
export const MESSAGES = /^(?:toast|toastr|message|notification|notifications|swal|sweetalert2?|snackbar|izitoast|notyf|alertify|bootbox|messageApi)$/i;
export const CHANGES_PAGE = /^(?:add|remove|toggle|replace|setAttribute|removeAttribute|toggleAttribute|append|appendChild|prepend|after|before|insertBefore|insertAdjacentHTML|insertAdjacentElement|insertAdjacentText|removeChild|replaceChildren|replaceWith|cloneNode|createElement|show|hide|fadeIn|fadeOut|fadeToggle|slideUp|slideDown|slideToggle|toggleClass|addClass|removeClass|html|text|val|css|attr|prop|animate|empty|setProperty|showModal|close|scrollTo|scrollBy|scroll|scrollIntoView|play|pause|focus|blur|select|reset)$/;
export const MOVES = /^(?:navigate|push|replace|assign|reload|open|back|forward|go|print|redirect|visit)$/;
export const MOVER = /^(?:navigate|navigation|router|history|location|window|document|route)$/i;
const TELLS_STATE = /err|valid|load|status|step|page|tab|open|show|visib|active|index|touched|dirty|focus|hover|submitting|sending|sent|submitted|success|done|message|alert|modal|popup|menu|disabled/i;
const WORDS_OF_SUCCESS = /sent|submitted|success|done|thank|complete|subscribed|booked|ordered|registered/i;
export const ONLY_ASKS = /^(?:validate|is|has|format|parse|compute|calc|calculate)(?:[A-Z_]\w*)?$/;

const nothing = () => ({ does: false, keeps: false, shows: false, clears: false, moves: null, logs: false, waits: false, says: [], sets: [] });

// find(identifier) → the variable, or null. src: only needed for the notes that programmers leave.
// outside(name) → what a function of another script does, or null. Pages use it for onclick="buy()".
export function createEffects({ find, src = null, outside = null }) {
  const definition = (id) => find(id)?.defs?.[0] ?? null;

  // The function behind a name: function buy() {}, const buy = () => {}, const buy = useCallback(() => {}, [])
  function functionBehind(node, depth = 0) {
    const n = unwrap(node);
    if (isFunction(n)) return n;
    if (depth > 4 || !n) return null;
    if (n.type === 'Identifier') {
      const def = definition(n);
      if (def?.type === 'FunctionName') return isFunction(def.node) ? def.node : null;
      return def?.type === 'Variable' && def.node.init && def.node.id.type === 'Identifier' ? functionBehind(def.node.init, depth + 1) : null;
    }
    if (n.type === 'CallExpression') {
      const name = calleeName(n);
      if (/^(?:useCallback|useMemoizedFn|useEvent|debounce|throttle|memo)$/.test(name ?? '')) return functionBehind(n.arguments[0], depth + 1);
      if (name === 'bind') return functionBehind(receiverOf(n), depth + 1);
      return null;
    }
    if (n.type === 'MemberExpression' && unwrap(n.object)?.type === 'ThisExpression') {
      let c = n;
      while (c && c.type !== 'ClassBody') c = c.parent;
      const member = c?.body.find((m) => keyName(m) === propName(n));
      return isFunction(member?.value) ? member.value : null;
    }
    return null;
  }

  // Whether a value is the same for everybody: 'Sent!', true, !isOpen, { name: '' }
  function isConstant(node, depth = 0) {
    const n = unwrap(node);
    if (!n || depth > 5) return !n;
    if (n.type === 'Literal') return true;
    if (n.type === 'TemplateLiteral') return n.expressions.every((e) => isConstant(e, depth + 1));
    if (n.type === 'UnaryExpression') return n.operator === '!' || isConstant(n.argument, depth + 1);
    if (n.type === 'ArrayExpression') return n.elements.every((e) => isConstant(e, depth + 1));
    if (n.type === 'ObjectExpression') return n.properties.every((p) => p.type === 'Property' && isConstant(p.value, depth + 1));
    if (n.type === 'BinaryExpression') return isConstant(n.left, depth + 1) && isConstant(n.right, depth + 1);
    if (n.type === 'ConditionalExpression') return isConstant(n.consequent, depth + 1) && isConstant(n.alternate, depth + 1);
    if (n.type === 'ArrowFunctionExpression' && n.body.type !== 'BlockStatement') return isConstant(n.body, depth + 1); // setOpen((open) => !open)
    if (n.type === 'Identifier') {
      if (n.name === 'undefined') return true;
      const def = definition(n);
      return def?.type === 'Variable' && def.parent?.kind === 'const' && def.node.id.type === 'Identifier' && Boolean(def.node.init) && isConstant(def.node.init, depth + 1);
    }
    return false;
  }

  // The words in a message: alert('Thank you, ' + name) → 'Thank you, '
  function wordsIn(node, depth = 0) {
    const n = unwrap(node);
    if (!n || depth > 4) return '';
    const text = staticString(n);
    if (text !== null) return text.replace(/<[^>]*>/g, ' ');
    if (n.type === 'TemplateLiteral') return n.quasis.map((q) => q.value.cooked ?? '').join(' … ').replace(/<[^>]*>/g, ' ');
    if (n.type === 'BinaryExpression') return `${wordsIn(n.left, depth + 1)} ${wordsIn(n.right, depth + 1)}`;
    if (n.type === 'ObjectExpression') return n.properties.map((p) => (p.type === 'Property' ? wordsIn(p.value, depth + 1) : '')).join(' ');
    if (n.type === 'ConditionalExpression') return `${wordsIn(n.consequent, depth + 1)} ${wordsIn(n.alternate, depth + 1)}`;
    if (n.type === 'Identifier') {
      const init = definition(n)?.type === 'Variable' ? definition(n).node.init : null;
      return init ? wordsIn(init, depth + 1) : '';
    }
    if (n.type === 'JSXElement' || n.type === 'JSXFragment') return n.children.map((c) => (c.type === 'JSXText' ? c.value : wordsIn(c.expression ?? c, depth + 1))).join(' ');
    return '';
  }

  // const [sent, setSent] = useState(false)
  function stateSetBy(id) {
    if (id?.type !== 'Identifier') return null;
    const def = definition(id);
    const pattern = def?.type === 'Variable' && def.node.id.type === 'ArrayPattern' ? def.node.id : null;
    const init = unwrap(def?.node?.init);
    if (!pattern || init?.type !== 'CallExpression' || !/^(?:useState|useLocalStorage|useSessionStorage|usePersistedState|createSignal|useSignal|atom|useAtom|useRecoilState)$/.test(calleeName(init) ?? '')) return null;
    if (pattern.elements[1]?.name !== id.name) return null;
    return { name: pattern.elements[0]?.name ?? id.name, isKept: !/^(?:useState|createSignal|useSignal)$/.test(calleeName(init)) };
  }

  const isInside = (variable, fn) => {
    let node = variable?.defs?.[0]?.name;
    while (node && node !== fn) node = node.parent;
    return Boolean(node);
  };

  function read(node, out, top, seen, depth) {
    const stack = [node];
    while (stack.length) {
      const n = stack.pop();
      if (!n || typeof n.type !== 'string') continue;
      if (isFunction(n)) continue; // It only counts where it is called.
      if (n.type === 'CallExpression') call(n, out, top, seen, depth);
      else if (n.type === 'NewExpression') {
        const name = calleeName(n) ?? '';
        if (name === 'Promise') run(n.arguments[0], out, top, seen, depth);
        else if (!/^(?:FormData|Date|Error|TypeError|URLSearchParams|URL|Map|Set|Array|Object|RegExp|Event|CustomEvent|Intl\w*|NumberFormat|DateTimeFormat|AbortController)$/.test(name)) Object.assign(out, { does: true, keeps: true });
      } else if (n.type === 'AssignmentExpression') assign(n, out, top);
      else if (n.type === 'UpdateExpression') {
        const target = unwrap(n.argument);
        if (target.type !== 'Identifier' || !isInside(find(target), top)) out.does = true;
      } else if (n.type === 'TaggedTemplateExpression' || (n.type === 'UnaryExpression' && n.operator === 'delete')) out.does = true;
      else if (n.type === 'ThrowStatement') out.says.push(wordsIn(unwrap(n.argument)?.arguments?.[0]));
      for (const key of Object.keys(n)) {
        if (/^(?:parent|loc|range|tokens|comments|typeAnnotation|typeArguments|typeParameters)$/.test(key)) continue;
        const value = n[key];
        if (Array.isArray(value)) for (let i = value.length - 1; i >= 0; i--) stack.push(value[i]);
        else if (value && typeof value.type === 'string') stack.push(value);
      }
    }
  }

  // Reads the function that a value stands for. Without one, anything can happen.
  function run(value, out, top, seen, depth) {
    const fn = functionBehind(value);
    if (!fn) {
      const n = unwrap(value);
      if (n && !isConstant(n) && !isResolver(n)) Object.assign(out, { does: true, keeps: true });
      return;
    }
    if (seen.has(fn) || depth > 6) return;
    seen.add(fn);
    read(fn.body, out, top, seen, depth + 1);
  }

  // new Promise((resolve) => setTimeout(resolve, 1000)) only waits.
  const isResolver = (n) => {
    if (n.type !== 'Identifier') return false;
    const def = definition(n);
    const fn = def?.type === 'Parameter' ? def.node : null;
    return fn?.parent?.type === 'NewExpression' && calleeName(fn.parent) === 'Promise';
  };

  // form.reset(), event.target.reset(), $('form')[0].reset(), and what the form packages of React have for it
  function isClearing(node, callee, name, on, path) {
    if (/^(?:resetForm|resetFields)$/.test(name)) return true;
    if (name !== 'reset') return false;
    if (callee.type === 'Identifier') return /^use\w*Form$/.test(calleeName(unwrap(definition(callee)?.node?.init)) ?? '');
    const from = unwrap(on?.type === 'MemberExpression' && on.computed ? on.object : on);
    return from?.type === 'ThisExpression' || /form|^(?:e|ev|evt|event|target|currentTarget)$/i.test(path.at(-2) ?? '')
      || (from?.type === 'CallExpression' && /^(?:getElementById|querySelector|\$|jQuery)$/.test(calleeName(from) ?? '')) || (from?.type === 'MemberExpression' && propName(from) === 'forms');
  }

  function call(node, out, top, seen, depth) {
    const callee = unwrap(node.callee);
    const name = calleeName(node) ?? '';
    const path = pathOf(callee) ?? [];
    const on = receiverOf(node);
    const functions = node.arguments.filter((a) => functionBehind(a));
    const runAll = () => functions.forEach((f) => run(f, out, top, seen, depth));
    if (path[0] === 'console') {
      out.logs = true;
      return;
    }
    if (isFunction(callee)) return void run(callee, out, top, seen, depth);
    // const { confirm } = Modal: this one belongs to the app or a package, and not to the browser.
    if (callee.type === 'Identifier' && definition(callee) && (LOOKS.has(name) || ONLY_ASKS.test(name) || /^(?:alert|print|open)$/.test(name)) && !functionBehind(callee)) {
      if (definition(callee).type !== 'ImportBinding' || !ONLY_ASKS.test(name)) Object.assign(out, { does: true, keeps: true });
      runAll();
      return;
    }
    if (name === 'alert' && path.length <= 2) return void out.says.push(wordsIn(node.arguments[0]));
    if (MESSAGE.test(name) || MESSAGES.test(path[0] ?? '')) return void out.says.push(node.arguments.map((a) => wordsIn(a)).join(' '));
    if (TIMER.test(name)) {
      if (/^set/.test(name)) out.waits = true;
      for (const a of node.arguments) if (functionBehind(a) || (unwrap(a)?.type === 'Identifier' && !isConstant(a))) run(a, out, top, seen, depth);
      return;
    }
    if (isClearing(node, callee, name, on, path)) return void (out.clears = true);
    if (LIST.test(name) && on) return void runAll();
    if (name === 'get' && /form|data|params|map/i.test(path.at(-2) ?? '')) return;
    if (LOOKS.has(name) && !(name === 'replace' && MOVER.test(path.at(-2) ?? ''))) return;
    if (name === 'setState' && on?.type === 'ThisExpression') {
      const given = node.arguments[0];
      if (isConstant(given)) out.shows = true;
      else Object.assign(out, { does: true, keeps: true });
      for (const p of unwrap(given)?.properties ?? []) if (p.type === 'Property') out.sets.push({ name: keyName(p) ?? '', value: staticValue(p.value) });
      return;
    }
    const state = stateSetBy(callee);
    if (state) {
      const isSame = node.arguments.every((a) => isConstant(a));
      out.sets.push({ name: state.name, value: staticValue(node.arguments[0]) });
      out.shows = true;
      if (!isSame && !TELLS_STATE.test(state.name)) Object.assign(out, { does: true, keeps: true });
      const said = wordsIn(node.arguments[0]);
      if (/\s/.test(said.trim())) out.says.push(said);
      return;
    }
    if (/^(?:setItem)$/.test(name) && /Storage$/.test(path.at(-2) ?? '')) {
      out.shows = true;
      if (!isConstant(node.arguments[1])) Object.assign(out, { does: true, keeps: true });
      return;
    }
    if ((MOVES.test(name) && (on ? MOVER.test(path.at(-2) ?? '') : /^(?:navigate|redirect|visit|open|print)$/.test(name))) || (callee.type === 'Identifier' && /^(?:useNavigate|useRouter)$/.test(calleeName(unwrap(definition(callee)?.node?.init)) ?? ''))) {
      out.moves = staticString(node.arguments[0]) ?? '';
      if (!node.arguments.every((a) => isConstant(a))) out.keeps = true;
      return;
    }
    if (CHANGES_PAGE.test(name) && on && !/^(?:axios|api|http|client|db|cart|store|service)$/i.test(path[0] ?? '')) {
      out.shows = true;
      if (!node.arguments.every((a) => isConstant(a) || functionBehind(a))) Object.assign(out, { does: true, keeps: true });
      if (/^(?:html|text|append|prepend|insertAdjacentHTML|insertAdjacentText|after|before)$/.test(name)) out.says.push(node.arguments.map((a) => wordsIn(a)).join(' '));
      runAll();
      return;
    }
    if (functionBehind(callee)) {
      run(callee, out, top, seen, depth);
      runAll();
      return;
    }
    const other = outside && callee.type === 'Identifier' ? outside(name) : null;
    if (other) {
      for (const key of ['does', 'keeps', 'shows', 'clears', 'logs', 'waits']) out[key] ||= other[key];
      out.moves ??= other.moves;
      out.says.push(...other.says);
      out.sets.push(...other.sets);
      out.note ??= other.note;
      out.letsIn ??= other.letsIn;
      return;
    }
    if (ONLY_ASKS.test(name) && !on) return;
    if (name === 'preventDefault') return;
    Object.assign(out, { does: true, keeps: true }); // Another part of the app, or a package. It may do anything.
    runAll();
  }

  const staticValue = (node) => {
    const n = unwrap(node);
    return n?.type === 'Literal' ? n.value : undefined;
  };

  function assign(node, out, top) {
    const left = unwrap(node.left);
    const isSame = node.operator === '=' && isConstant(node.right);
    if (left.type === 'Identifier') {
      if (/^(?:location)$/.test(left.name)) out.moves = staticString(node.right) ?? '';
      else if (!isInside(find(left), top)) Object.assign(out, { does: true, keeps: out.keeps || !isSame });
      return;
    }
    if (left.type !== 'MemberExpression') return;
    const name = propName(left) ?? '';
    const path = pathOf(left) ?? [];
    if (name === 'location' || path.at(-2) === 'location') {
      out.moves = staticString(node.right) ?? '';
      if (!isSame) out.keeps = true;
    } else if (/^(?:textContent|innerText|innerHTML|outerHTML|nodeValue)$/.test(name)) {
      out.shows = true;
      out.says.push(wordsIn(node.right));
      if (!isSame) Object.assign(out, { does: true, keeps: true });
    } else if (name === 'value') {
      if (!isSame) Object.assign(out, { does: true, keeps: true });
    } else if (/^on[a-z]+$/.test(name)) out.does = true;
    else {
      out.shows = true;
      if (!isSame && path.at(-2) !== 'style') Object.assign(out, { does: true, keeps: true });
    }
  }

  // What a handler does. handler: a function, its name, or what stands in onClick={…}.
  function effectsOf(handler) {
    const out = nothing();
    const values = [];
    const collect = (node, depth = 0) => {
      const n = unwrap(node);
      if (!n || depth > 4) return;
      if (n.type === 'ConditionalExpression') [n.consequent, n.alternate].forEach((x) => collect(x, depth + 1));
      else if (n.type === 'LogicalExpression') [n.left, n.right].forEach((x) => collect(x, depth + 1));
      else if (n.type === 'Literal' || (n.type === 'Identifier' && n.name === 'undefined')) return;
      else values.push(n);
    };
    collect(handler);
    for (const value of values) {
      const fn = functionBehind(value);
      if (fn) {
        run(value, out, fn, new Set(), 0);
        out.note ??= noteIn(fn);
      } else if (value.type === 'CallExpression' && value.arguments.some((a) => functionBehind(a))) {
        for (const a of value.arguments) if (functionBehind(a)) run(a, out, functionBehind(a), new Set(), 0); // handleSubmit(send)
      } else Object.assign(out, { does: true, keeps: true });
    }
    out.says = out.says.map((s) => s.replace(/\s+/g, ' ').trim()).filter(Boolean);
    return out;
  }

  // "// TODO: open the payment page" inside the function
  function noteIn(fn) {
    if (!src?.getCommentsInside) return undefined;
    const note = src.getCommentsInside(fn).map((c) => c.value.replace(/\s*\n\s*\*?\s*/g, ' ').trim()).find((c) => /\b(?:todo|fixme|implement|later|simulat\w+|your (?:logic|code)|handle .{0,40} here|add .{0,40} here|goes here|api call|backend|placeholder)\b/i.test(c));
    return note ? shortened(note, 60) : undefined;
  }

  return { effectsOf, functionBehind, isConstant, wordsIn, stateSetBy };
}

const quote = (text) => `"${shortened(text)}"`;

// Why a click leads to nothing, or null when it does something. A button may empty the fields, but a form that is sent has to do more.
export function whyNothing(e, { isForm = false } = {}) {
  if (e.does || e.keeps || e.shows || e.moves !== null || (e.clears && !isForm)) return null;
  const later = saysLater(e.says);
  if (later) return `It only says ${quote(later)}`;
  if (saysDone(e.says)) return null; // That is worse: see claimsSuccess.
  if (e.says.length) return /\b(?:click\w*|test|hello|hi|works?|working|button|pressed|here)\b/i.test(e.says[0]) && !/\bplease\b/i.test(e.says[0]) ? `It only shows ${quote(e.says[0])}` : null;
  if (e.note) return `Its code only holds the note ${quote(e.note)}`;
  return e.logs ? "It only writes to the browser's console, which visitors never see" : e.clears ? 'It only empties the fields' : 'Its code is empty';
}

// "Thank you, we got your message", although nothing was sent or kept. Returns what it says, or null.
export function claimsSuccess(e, { isForm = false } = {}) {
  if (e.does || e.keeps) return null;
  const said = saysDone(e.says);
  if (said) return `It says ${quote(said)}`;
  if (!isForm) return null;
  const state = e.sets.find((s) => s.value === true && WORDS_OF_SUCCESS.test(s.name));
  if (state) return `It only sets "${state.name}"`;
  return e.moves && /thank|success|confirm|complete|dashboard|home|welcome/i.test(e.moves) ? `It only opens ${quote(e.moves)}` : null;
}
