// Bugs that people often write in their first scripts for web pages. What needs a look at the page itself is kept as facts,
// and compared with the pages that load the script in checks/web/page-scripts.js.
import { ancestor, calleeName, enclosingFunction, isFunction, pathOf, propName, receiverOf, shorten, staticString, unwrap, walk } from './ast.js';
import { createStates } from './states.js';

const HAS_PAGE = /\b(?:document|window|location|localStorage|sessionStorage|jQuery|setInterval|onload)\b|\$\(|\brequire\(|\bprocess\.env\b|^[ \t]*import\b/m;
const FINDS_ONE = { getElementById: 'id', querySelector: 'css' };
const FINDS_LIST = /^(?:getElementsByClassName|getElementsByTagName|getElementsByName|querySelectorAll)$/;
const OF_LIST = /^(?:length|item|namedItem|forEach|entries|keys|values|constructor|toString|\d+)$/;
const EACH = /^(?:forEach|map|filter|some|every|each|find|reduce|flatMap)$/;
const READY = /^(?:DOMContentLoaded|load|readystatechange|pageshow)$/;
// Names that well-known libraries add to a page: [name, how their address looks]
export const LIBRARIES = [
  [/^(?:\$|jQuery)$/, /jquery(?!-ui|\.validate|\.easing|-migrate)|zepto|cash(?:-dom)?(?:\.min)?\.js|umbrella/i, 'jQuery'], [/^Chart$/, /chart(?:\.umd|\.bundle)?(?:\.min)?\.js|chart\.js|chartjs/i, 'Chart.js'],
  [/^axios$/, /axios/i, 'axios'], [/^(?:Swal|swal)$/, /sweetalert/i, 'SweetAlert'], [/^moment$/, /moment/i, 'Moment.js'], [/^Swiper$/, /swiper/i, 'Swiper'], [/^AOS$/, /\baos\b/i, 'AOS'],
  [/^(?:gsap|TweenMax|ScrollTrigger)$/, /gsap|tweenmax|scrolltrigger|greensock/i, 'GSAP'], [/^THREE$/, /three/i, 'three.js'], [/^Typed$/, /typed/i, 'Typed.js'], [/^emailjs$/, /emailjs|email\.min\.js/i, 'EmailJS'],
  [/^firebase$/, /firebase/i, 'Firebase'], [/^(?:ReactDOM|React)$/, /react/i, 'React'], [/^Vue$/, /vue/i, 'Vue'], [/^d3$/, /\bd3\b/i, 'D3'], [/^bootstrap$/, /bootstrap/i, 'Bootstrap'], [/^ScrollReveal$/, /scrollreveal/i, 'ScrollReveal'],
];

export function pageSlipRules({ src, taint, hit, facts, project, file }) {
  const known = { asks: [], touches: [], names: [], needs: [], replaces: [], moves: [], onlyNode: [], isEs: null };
  facts.page = known;
  const { text } = src;
  const times = new Map(); // When each function runs
  if (!HAS_PAGE.test(text)) return { 'Program:exit': collectNames };
  const { definition, functionOf } = createStates({ src, taint });

  // ---- When a piece of code runs: 'now' while the page is still loading, 'ready' when it is there, 'later' after a click or an answer
  function whenOf(node, depth = 0) {
    for (let fn = ancestor(node, isFunction); ; fn = ancestor(fn, isFunction)) {
      if (!fn) return 'now';
      const p = fn.parent;
      if (p.type === 'CallExpression' && unwrap(p.callee) === fn) continue; // (() => { … })()
      const how = timeOf(fn, depth);
      if (how !== 'around') return how;
    }
  }
  // 'around': it runs together with the code around it.
  function timeOf(fn, depth) {
    if (times.has(fn)) return times.get(fn);
    times.set(fn, 'later'); // Stops functions that call each other.
    const p = fn.parent;
    let when = 'later';
    if (p.type === 'CallExpression' && p.arguments.includes(fn)) {
      const name = calleeName(p) ?? '';
      if (EACH.test(name) && receiverOf(p)) when = 'around';
      else if (isReady(p, fn)) when = 'ready';
    } else if (isOnLoad(p)) when = 'ready';
    else if (!fn.async && !fn.generator && depth < 4) {
      const id = fn.type === 'FunctionDeclaration' ? fn.id : p.type === 'VariableDeclarator' ? p.id : null;
      const calls = id?.type === 'Identifier' ? (taint.findVariable(id)?.references ?? []).map((r) => r.identifier) : [];
      for (const c of calls) {
        const at = c.parent;
        let found = null;
        if (at.type === 'CallExpression' && at.callee === c && !ancestor(c, (n) => n === fn)) found = whenOf(at, depth + 1);
        else if (at.type === 'CallExpression' && isReady(at, c)) found = 'ready';
        else if (isOnLoad(at) && at.right === c) found = 'ready';
        if (found === 'now' || (found === 'ready' && when !== 'now')) when = found;
      }
    }
    times.set(fn, when);
    return when;
  }
  // document.addEventListener('DOMContentLoaded', fn), $(document).ready(fn), $(fn)
  function isReady(call, fn) {
    const name = calleeName(call) ?? '';
    const on = receiverOf(call);
    if (/^(?:addEventListener|on|once)$/.test(name) && READY.test(staticString(call.arguments[0]) ?? '')) return !on || /^(?:document|window|\$\((?:document|window)\)|jQuery\((?:document|window)\))$/.test(src.getText(on));
    if (name === 'ready' && on) return true;
    return /^(?:\$|jQuery)$/.test(name) && !on && call.arguments[0] === fn;
  }
  function isOnLoad(n) { // window.onload = fn
    return n.type === 'AssignmentExpression' && /^(?:(?:window|document|document\.body|self)\.)?onload$/.test(src.getText(n.left));
  }

  // ---- Elements that the script looks for
  function lookup(node) {
    const n = unwrap(node);
    if (n?.type !== 'CallExpression' || !receiverOf(n)) return null;
    const name = calleeName(n) ?? '';
    const by = Object.hasOwn(FINDS_ONE, name) ? FINDS_ONE[name] : null;
    const value = by ? staticString(n.arguments[0]) : null;
    return by && value && src.getText(receiverOf(n)) === 'document' ? { by, value: value.trim(), call: n } : null;
  }
  const isList = (node) => {
    const n = unwrap(node);
    return n?.type === 'CallExpression' && FINDS_LIST.test(calleeName(n) ?? '') && Boolean(receiverOf(n)) && !/^\$|jQuery/.test(src.getText(receiverOf(n)));
  };
  // if (button), button && …, !button, a ? b : c around or before the use
  function isAsked(id, use) {
    const { name } = id;
    if (ancestor(use, (n) => /^(?:IfStatement|ConditionalExpression|LogicalExpression|TryStatement)$/.test(n.type), (n) => isFunction(n) && whenOf(n.body.body?.[0] ?? n.body) === 'later')) {
      for (let n = use; n; n = n.parent) {
        const test = n.type === 'TryStatement' ? 'try' : /^(?:IfStatement|ConditionalExpression)$/.test(n.type) ? src.getText(n.test) : n.type === 'LogicalExpression' ? src.getText(n.left) : null;
        if (test === 'try' || (test && (new RegExp(`(?<![\\w$.])${name.replace(/\$/g, '\\$')}(?![\\w$])`).test(test) || /getElementById|querySelector|location\.pathname|body\b/.test(test)))) return true;
      }
    }
    const before = text.slice(0, use.range[0]);
    return new RegExp(`\\bif\\s*\\(\\s*!\\s*${name.replace(/\$/g, '\\$')}(?![\\w$])[^{};]*\\)\\s*\\{?\\s*(?:return|throw)`).test(before);
  }
  function touch(found, use, id) {
    if (use.optional || isAsked(id ?? { name: '\u0000' }, use)) return;
    const whenFound = whenOf(found.call);
    const used = whenOf(use);
    known.touches.push({ by: found.by, value: found.value, line: use.loc.start.line, foundLine: found.call.loc.start.line, at: found.call.range[0], when: whenFound === 'later' || used === 'later' ? 'later' : used === 'ready' || whenFound === 'ready' ? 'ready' : 'now', isFoundNow: whenFound === 'now', isUsedNow: used === 'now', name: propName(use) ?? '' });
  }

  function checkMember(node) {
    const on = unwrap(node.object);
    if (node.object.type === 'ChainExpression' || node.optional) return;
    const direct = lookup(on);
    if (direct) return touch(direct, node);
    const list = isList(on) ? on : listBehind(on);
    if (list) return checkList(node, list, on);
    if (on.type !== 'Identifier') return;
    const def = definition(on);
    if (def?.type !== 'Variable' || def.node.id.type !== 'Identifier') return;
    const found = lookup(def.node.init);
    if (found && taint.findVariable(on).references.filter((r) => r.isWrite()).length === 1) touch(found, node, on);
  }
  function listBehind(node) {
    if (node.type !== 'Identifier') return null;
    const def = definition(node);
    return def?.type === 'Variable' && def.node.id.type === 'Identifier' && isList(def.node.init) && taint.findVariable(node).references.filter((r) => r.isWrite()).length === 1 ? unwrap(def.node.init) : null;
  }
  // buttons.addEventListener(…), notes.style.display = 'none'
  const ONE_ONLY = /^(?:addEventListener|removeEventListener|style|classList|className|innerHTML|innerText|textContent|value|checked|disabled|hidden|dataset|append|appendChild|prepend|remove|setAttribute|getAttribute|removeAttribute|toggleAttribute|focus|click|submit|reset|insertAdjacentHTML|querySelector|querySelectorAll|parentElement|onclick|onchange|oninput|onsubmit|src|href|scrollIntoView|animate|closest)$/;
  const toldLists = new Set();
  function checkList(node, list, on) {
    const name = propName(node) ?? '';
    if (node.computed || OF_LIST.test(name) || !ONE_ONLY.test(name) || toldLists.has(list) || (on.type === 'Identifier' && taint.findVariable(on).references.some((r) => new RegExp(`^${name}$`).test(propName(r.identifier.parent) ?? '') && r.identifier.parent.type === 'AssignmentExpression'))) return;
    toldLists.add(list);
    const crashes = /^(?:style|classList|dataset)$/.test(name) || (node.parent.type === 'CallExpression' && node.parent.callee === node);
    hit('will-crash', node, 'confirmed', `${calleeName(list)}() gives a list, and a list has no "${name}"${crashes ? '. The script stops here' : ', so nothing changes'}`, undefined, {
      title: 'A list of elements is used like a single one',
      why: 'The search finds all elements that fit and hands back a list, also when there is only one. A list has no click, no style and no text.',
      fix: 'Go through the list, or search for one element with querySelector().',
      example: "document.querySelectorAll('.add').forEach((button) => {\n  button.addEventListener('click', add)\n})",
    });
  }

  // getElementById('#add') never finds anything.
  function checkSearch(node) {
    const name = calleeName(node) ?? '';
    if (!/^getElement(?:ById|sByClassName|sByName)$/.test(name) || !receiverOf(node)) return;
    const value = staticString(node.arguments[0]);
    if (!value || !/^[#.]/.test(value.trim())) return;
    hit('will-crash', node, 'confirmed', `${name}() takes the name without the "${value.trim()[0]}", so it never finds "${shorten(value, 40)}"`, undefined, {
      title: 'The script looks for an element in the wrong way', why: 'The search finds nothing, and as soon as the script uses the result, it stops with an error.',
      fix: 'Leave out the sign, or use querySelector(), which needs it.', example: "document.getElementById('add')\ndocument.querySelector('#add')",
    });
  }

  // ---- localStorage.setItem('cart', cart), where cart is a list
  function kindOf(node, depth = 0) {
    const n = unwrap(node);
    if (n?.type === 'ArrayExpression') return 'a list';
    if (n?.type === 'ObjectExpression') return 'an object';
    if (n?.type === 'NewExpression') return /^(?:Map|Set|Array|Object)$/.test(n.callee.name ?? '') ? 'an object' : null;
    if (n?.type === 'CallExpression') return /^(?:filter|map|concat|slice|splice|sort)$/.test(calleeName(n) ?? '') && kindOf(receiverOf(n), depth + 1) === 'a list' ? 'a list' : null;
    if (n?.type !== 'Identifier' || depth > 3) return null;
    const def = definition(n);
    if (def?.type !== 'Variable' || def.node.id.type !== 'Identifier') return null;
    const kinds = taint.findVariable(n).references.filter((r) => r.isWrite()).map((r) => (r.writeExpr ? kindOf(r.writeExpr, depth + 1) : null));
    return kinds.length && kinds.every(Boolean) ? kinds[0] : null;
  }
  function checkStoring(value, node) {
    const kind = kindOf(value);
    if (kind) hit('stored-as-text', node, 'confirmed', `${shorten(src.getText(value), 40)} is ${kind}`);
  }

  // ---- const name = field.value outside of the function that uses it
  function checkEarlyValue(d) {
    const init = unwrap(d.init);
    if (d.id.type !== 'Identifier' || init?.type !== 'MemberExpression' || propName(init) !== 'value' || enclosingFunction(d) || /^(?:initial|first|default|start|original|old|saved|before|previous|prev)/i.test(d.id.name)) return;
    const on = unwrap(init.object);
    const found = lookup(on) ?? (on.type === 'Identifier' && definition(on)?.type === 'Variable' ? lookup(definition(on).node.init) : null);
    if (!found) return;
    const v = taint.findVariable(d.id);
    if (v.references.filter((r) => r.isWrite()).length > 1) return;
    const use = v.references.find((r) => !r.isWrite() && enclosingFunction(r.identifier) && whenOf(r.identifier) === 'later' && !(r.identifier.parent.type === 'AssignmentExpression' && r.identifier.parent.right === r.identifier && propName(r.identifier.parent.left) === 'value'));
    if (use) hit('old-value-used', d, 'confirmed', `"${shorten(d.id.name, 30)}" is read once, when the page opens. Line ${use.identifier.loc.start.line} still gets that first text, whatever people type`, undefined, {
      title: 'A field is read before anybody has typed something', severity: 'high', why: 'The script reads the field only once, while the page opens. Later it uses this first text, which is mostly empty, and not what people have typed.',
      fix: 'Read the field inside the function that runs on the click.', example: "button.addEventListener('click', () => {\n  const name = field.value\n})",
    });
  }

  // ---- setInterval() on a click, without a look at the timer that already runs
  function checkTimer(node) {
    if (calleeName(node) !== 'setInterval') return;
    const fn = enclosingFunction(node);
    if (!fn || !startsOnClick(fn)) return;
    const code = src.getText(fn);
    const own = code.replace(src.getText(node), ' ');
    if (/\bclearInterval\b|\.disabled\s*=|\bsetAttribute\(\s*['"]disabled|\bonce\s*:|removeEventListener|\.hidden\s*=|\.style\.(?:display|visibility)\s*=|classList\.(?:add|toggle|replace)\(|\.remove\(\)|\breturn\b/.test(own)) return;
    if (ancestor(node, (n) => /^(?:IfStatement|ConditionalExpression|LogicalExpression)$/.test(n.type), (n) => n === fn)) return;
    // A helper that stops the old timer first: reset(); timer = setInterval(…)
    let isStopped = false;
    walk(fn.body, (n) => {
      const other = n.type === 'CallExpression' && n !== node ? functionOf(n.callee) : null;
      if (other && other !== fn && /\bclearInterval\b/.test(src.getText(other))) isStopped = true;
      return true;
    });
    if (isStopped) return;
    if (/\bset[A-Z]\w*\(\s*(?:true|false|['"])/.test(own)) return; // React: a state that takes the button away
    hit('timer-twice', node, 'likely', 'Each click starts one more timer');
  }
  function startsOnClick(fn) {
    const isClick = (n, value) => {
      const p = n.parent;
      if (p?.type === 'CallExpression' && p.arguments.includes(n)) return (/^(?:addEventListener|on)$/.test(calleeName(p) ?? '') && /^(?:click|mousedown|pointerdown|touchstart|keydown|keyup|keypress)$/.test(staticString(p.arguments[0]) ?? '')) || (calleeName(p) === 'click' && Boolean(receiverOf(p)));
      if (p?.type === 'AssignmentExpression' && p.right === n) return propName(p.left) === 'onclick';
      return p?.type === 'JSXExpressionContainer' && p.parent.type === 'JSXAttribute' && /^on(?:Click|MouseDown|PointerDown|KeyDown)$/.test(p.parent.name.name) && value;
    };
    if (isClick(fn, true)) return true;
    const id = fn.type === 'FunctionDeclaration' ? fn.id : fn.parent?.type === 'VariableDeclarator' ? fn.parent.id : null;
    if (id?.type !== 'Identifier') return false;
    const uses = (taint.findVariable(id)?.references ?? []).filter((r) => !r.isWrite()).map((r) => r.identifier);
    if (uses.some((u) => u.parent.type === 'CallExpression' && u.parent.callee === u && whenOf(u) !== 'later')) return false;
    if (uses.some((u) => isClick(u, true))) return true;
    return project.ask(`onclick ${id.name}`, () => project.files.some((f) => /^(?:html|php|template)$/.test(f.lang) && new RegExp(`\\bonclick\\s*=\\s*["'][^"'<>]*\\b${id.name}\\s*\\(`).test(f.text)));
  }

  // ---- window.onload = …, button.onclick = …: the second one takes the place of the first.
  const set = new Map();
  function checkReplaced(node) {
    const left = unwrap(node.left);
    if (left.type !== 'MemberExpression' || node.operator !== '=' || !/^on[a-z]+$/.test(propName(left) ?? '') || !functionOf(node.right)) return;
    if (node.parent.type !== 'ExpressionStatement' || whenOf(node) !== 'now' || ancestor(node, (n) => /^(?:IfStatement|SwitchStatement|ForStatement|ForOfStatement|ForInStatement|WhileStatement|TryStatement)$/.test(n.type) || isFunction(n))) return;
    const target = src.getText(left).replace(/\s+/g, '');
    const what = target.replace(/^(?:self|globalThis)\./, 'window.');
    const first = set.get(what);
    set.set(what, node);
    if (first) return void hit('handler-replaced', first, 'confirmed', `Line ${node.loc.start.line} sets ${shorten(what, 40)} again`);
    if (/^window\./.test(what)) known.replaces.push({ what, line: node.loc.start.line });
  }

  // ---- What only pages know
  function collectNames(program) {
    for (const s of program.body) {
      if (s.type === 'VariableDeclaration') for (const d of s.declarations) walk(d.id, (n) => { if (n.type === 'Identifier' && !(n.parent.type === 'Property' && n.parent.key === n && n.parent.value !== n) && !(n.parent.type === 'AssignmentPattern' && n.parent.right === n)) known.names.push({ name: n.name, kind: s.kind, line: n.loc.start.line }); return true; });
      else if (/^(?:Function|Class)Declaration$/.test(s.type) && s.id) known.names.push({ name: s.id.name, kind: s.type === 'ClassDeclaration' ? 'class' : 'function', line: s.loc.start.line });
      else if (/^(?:Import|Export(?:Named|Default|All))Declaration$/.test(s.type)) {
        known.isEs ??= { line: s.loc.start.line, word: s.type.startsWith('Import') ? 'import' : 'export' };
        const module = s.type === 'ImportDeclaration' ? s.source.value : null;
        if (module && /^(?:@[\w-]+\/)?[a-z][\w.-]*(?:\/[\w./-]*)?$/i.test(module) && s.importKind !== 'type') known.onlyNode.push({ kind: 'package', name: module, line: s.loc.start.line });
      }
    }
    // Names that nobody in this file has made. In a file for Node, require() counts as known.
    const { through, set: globals } = src.scopeManager.globalScope;
    const given = globals.get('require');
    for (const ref of [...through, ...(given && !given.defs.length ? given.references : [])]) {
      const id = ref.identifier;
      const library = LIBRARIES.find(([name]) => name.test(id.name));
      if (library && whenOf(id) === 'now' && !ancestor(id, (n) => (n.type === 'UnaryExpression' && n.operator === 'typeof') || n.type === 'TryStatement') && !(id.parent.type === 'MemberExpression' && id.parent.property === id) && !new RegExp(`typeof\\s+${id.name.replace(/\$/g, '\\$')}|window\\.${id.name.replace(/\$/g, '\\$')}\\b`).test(text) && !known.needs.some((x) => x.name === id.name)) known.needs.push({ name: id.name, library: library[2], line: id.loc.start.line });
      const isGuarded = ancestor(id, (n) => n.type === 'TryStatement') || new RegExp(`typeof\\s+(?:${id.name}|module|window)\\b`).test(text);
      if (isGuarded || known.onlyNode.length > 8) continue;
      if (id.name === 'require' && id.parent.type === 'CallExpression' && id.parent.callee === id && staticString(id.parent.arguments[0])) known.onlyNode.push({ kind: 'require', name: staticString(id.parent.arguments[0]), line: id.loc.start.line, isLater: whenOf(id) === 'later' });
      if (id.name === 'process' && /^process\.env\b/.test(pathOf(id.parent)?.join('.') ?? src.getText(id.parent))) known.onlyNode.push({ kind: 'process', name: shorten(src.getText(id.parent.parent.type === 'MemberExpression' ? id.parent.parent : id.parent), 40), line: id.loc.start.line, isLater: whenOf(id) === 'later' });
    }
  }
  const GOES = /^(?:(?:window|document|self|top|parent)\.)?location(?:\.href)?$/;
  function goTo(node, value) {
    const to = staticString(value);
    if (to && /^(?!\w+:|\/\/|#)[^{}<>\s]+\.(?:html?|php)(?:[?#].*)?$/i.test(to)) known.moves.push({ to, line: node.loc.start.line });
  }

  // document.getElementById('p').value === 'some word': the page says whether that is a field for a password.
  function checkAsking(node) {
    if (!/^[!=]==?$/.test(node.operator)) return;
    const [a, b] = [unwrap(node.left), unwrap(node.right)];
    const [field, word] = a.type === 'Literal' ? [b, a] : [a, b];
    const value = staticString(word);
    if (value === null || value.length < 3) return;
    let n = field;
    if (n.type === 'Identifier' && definition(n)?.type === 'Variable') n = unwrap(definition(n).node.init);
    if (n?.type !== 'MemberExpression' || propName(n) !== 'value') return;
    const on = unwrap(n.object);
    const found = lookup(on) ?? (on.type === 'Identifier' && definition(on)?.type === 'Variable' ? lookup(definition(on).node.init) : null);
    if (found) known.asks.push({ by: found.by, value: found.value, word: value, line: node.loc.start.line });
  }

  return {
    'MemberExpression': checkMember,
    'BinaryExpression': checkAsking,
    'VariableDeclarator': checkEarlyValue,
    'CallExpression'(node) {
      checkSearch(node);
      checkTimer(node);
      const name = calleeName(node) ?? '';
      const event = name === 'addEventListener' ? /^on(click|submit|change|input|load|key(?:down|up|press)|mouse\w+|scroll|focus|blur)$/i.exec(staticString(node.arguments[0]) ?? '')?.[1] : null;
      if (event) hit('dead-button', node, 'confirmed', `It waits for "${staticString(node.arguments[0])}", but the event is called "${event.toLowerCase()}", so this never runs`);
      const on = receiverOf(node);
      if (name === 'setItem' && on && /(?:local|session)Storage$/.test(src.getText(on)) && node.arguments[1]) checkStoring(node.arguments[1], node);
      if ((/^(?:assign|replace)$/.test(name) && on && GOES.test(src.getText(on))) || (name === 'open' && (!on || src.getText(on) === 'window'))) goTo(node, node.arguments[0]);
    },
    'AssignmentExpression'(node) {
      checkReplaced(node);
      const left = unwrap(node.left);
      if (left.type === 'MemberExpression' && /^on(?:Click|Submit|Change|Input|Load|KeyUp|KeyDown)$/.test(propName(left) ?? '') && functionOf(node.right) && (lookup(left.object) || (unwrap(left.object).type === 'Identifier' && definition(unwrap(left.object))?.type === 'Variable' && lookup(definition(unwrap(left.object)).node.init)))) hit('dead-button', node, 'confirmed', `The browser only knows "${propName(left).toLowerCase()}" in small letters, so this never runs`);
      const to = src.getText(node.left);
      if (GOES.test(to)) goTo(node, node.right);
      if (/^(?:window\.)?(?:local|session)Storage(?:\.\w+|\[[^\]]+\])$/.test(to)) checkStoring(node.right, node);
    },
    'Program:exit': collectNames,
  };
}
