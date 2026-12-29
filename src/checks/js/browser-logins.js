// Accounts that live only in the browser: the login is compared there, and the passwords lie open in its storage.
import { calleeName, isFunction, keyName, pathOf, propName, receiverOf, shorten, staticString, unwrap } from './ast.js';

const PASSWORD = /^(?:(?:user|login|stored|saved|typed|entered|input|my|account|admin|student|member)_?)?(?:password|passwd|passcode|pwd|pass|pin)(?:_?(?:input|value|field))?$/i;
const OTHER_USE = /confirm|repeat|again|retype|verify|new|old|current|error|valid|2/i;
const FROM_LIST = /^(?:find|some|filter|findIndex|findLast|findLastIndex|every|forEach|map|then)$/;
const PASSES = /^(?:filter|map|slice|concat|reverse|sort|flat|json|then|catch|at|pop|shift|toSorted|find|findLast|get)$/;
const STORE = /^(?:localStorage|sessionStorage|AsyncStorage)$/;
const READS_STORE = /\b(?:local|session|Async)Storage\b/;
const ASKS = /\bfetch\(|\baxios\b|\$\.(?:get|ajax|getJSON|post)\(|XMLHttpRequest/;
const NOTE = {
  storage: 'The accounts come from the storage of the browser itself',
  request: 'All accounts are sent to the browser first, with their passwords',
  code: 'The accounts are part of the code that every visitor gets',
};

export function createAccounts({ src, taint, project, file }) {
  const definition = (id) => taint.findVariable(id)?.defs?.[0] ?? null;
  const callsOf = (fn) => {
    const name = fn.id ?? (fn.parent?.type === 'VariableDeclarator' && fn.parent.init === fn ? fn.parent.id : null);
    return name?.type === 'Identifier' ? (taint.findVariable(name)?.references ?? []).map((r) => r.identifier.parent).filter((p) => p.type === 'CallExpression' && unwrap(p.callee)?.type === 'Identifier') : [];
  };

  // What a function in another file gives back: storage, request, or null when that is unclear.
  function sourceOfImport(from) {
    const path = /^[./@~]/.test(from.module) && project.resolveImport(file.path, from.module)?.path;
    const text = (path && project.byPath.get(path)?.text) || '';
    if (/\.json$/.test(path || '')) return /"pass(?:word|wd)?"\s*:/i.test(text) ? 'code' : null;
    const at = from.name === 'default' || from.name === '*' ? -1 : text.search(new RegExp(String.raw`\b(?:function\s+|const\s+|let\s+|var\s+)${from.name.replace(/\W/g, '')}\b`));
    const own = at < 0 ? '' : text.slice(at, at + 700).split(/\nexport\b/)[0];
    if (/^[^\n]*=\s*\[/.test(own) && /\bpass(?:word|wd)?\s*:\s*["'`]/i.test(own)) return 'code';
    for (const part of [own, text]) {
      const [stores, asks] = [READS_STORE.test(part), ASKS.test(part)];
      if (stores !== asks) return stores ? 'storage' : 'request';
    }
    return null;
  }

  // Where the accounts come from that a value was taken out of.
  function sourceOf(node, depth = 0) {
    const n = unwrap(node?.type === 'AwaitExpression' ? node.argument : node);
    if (!n || depth > 9) return null;
    const go = (x) => sourceOf(x, depth + 1);
    if (n.type === 'AwaitExpression' || n.type === 'SpreadElement') return go(n.argument);
    if (n.type === 'LogicalExpression') return go(n.left) ?? go(n.right);
    if (n.type === 'ConditionalExpression') return go(n.consequent) ?? go(n.alternate);
    if (n.type === 'ArrayExpression') return n.elements.some((e) => e?.type === 'ObjectExpression' && e.properties.some((p) => p.type === 'Property' && PASSWORD.test(keyName(p) ?? '') && staticString(p.value))) ? 'code' : n.elements.reduce((found, e) => found ?? (e?.type === 'SpreadElement' ? go(e) : null), null);
    if (n.type === 'MemberExpression') return STORE.test(pathOf(n.object)?.at(-1) ?? '') ? 'storage' : go(n.object);
    if (n.type === 'CallExpression') {
      const name = calleeName(n) ?? '';
      const on = receiverOf(n);
      if (on && STORE.test(pathOf(on)?.at(-1) ?? '')) return 'storage';
      if (name === 'parse' && pathOf(on)?.[0] === 'JSON') return go(n.arguments[0]);
      if (name === 'fetch' || pathOf(n.callee)?.[0] === 'axios' || /^(?:useFetch|useQuery|useSWR|getJSON|ajax)$/.test(name)) return 'request';
      if (/^use(?:Local|Session)\w*Storage\w*$/i.test(name)) return 'storage';
      if (/^(?:useState|ref|useMemo|values|entries|from|all)$/.test(name)) return go(isFunction(n.arguments[0]) ? given(n.arguments[0]) : n.arguments[0]);
      if (on && PASSES.test(name)) return go(on);
      const def = unwrap(n.callee)?.type === 'Identifier' ? definition(unwrap(n.callee)) : null;
      const own = def?.type === 'FunctionName' ? def.node : def?.type === 'Variable' && isFunction(unwrap(def.node.init)) ? unwrap(def.node.init) : null;
      if (own) return returnsOf(own).reduce((found, r) => found ?? go(r), null);
      const from = taint.importOf(n.callee);
      return from ? sourceOfImport(from) : null;
    }
    if (n.type !== 'Identifier') return null;
    const def = definition(n);
    if (!def) return null;
    if (def.type === 'ImportBinding') {
      const from = taint.importOf(n);
      return from ? sourceOfImport(from) : null;
    }
    if (def.type === 'Parameter' && isFunction(def.node)) {
      const call = def.node.parent;
      return call?.type === 'CallExpression' && FROM_LIST.test(calleeName(call) ?? '') && call.arguments[0] === def.node ? go(receiverOf(call)) : null;
    }
    if (def.type !== 'Variable') return null;
    const loop = def.parent?.parent;
    if (/^For(?:Of|In)Statement$/.test(loop?.type ?? '') && loop.left === def.parent) return go(loop.right);
    const init = def.node.init ? go(def.node.init) : null;
    if (init) return init;
    // const [users, setUsers] = useState([]); … setUsers(data)
    const setter = def.node.id.type === 'ArrayPattern' && def.node.id.elements[0]?.name === n.name ? def.node.id.elements[1] : null;
    for (const r of setter?.type === 'Identifier' ? taint.findVariable(setter)?.references ?? [] : []) {
      const call = r.identifier.parent;
      const found = call.type === 'CallExpression' && call.callee === r.identifier ? go(call.arguments[0]) : null;
      if (found) return found;
    }
    for (const r of taint.findVariable(n)?.references ?? []) {
      const found = r.isWrite() && r.writeExpr && r.writeExpr !== def.node.init ? go(r.writeExpr) : null;
      if (found) return found;
    }
    return null;
  }

  const given = (fn) => (fn.body.type === 'BlockStatement' ? returnsOf(fn)[0] ?? null : fn.body);
  function returnsOf(fn) {
    if (fn.body.type !== 'BlockStatement') return [fn.body];
    const out = [];
    const visit = (s) => {
      if (!s || isFunction(s)) return;
      if (s.type === 'ReturnStatement') out.push(s.argument);
      else for (const part of [s.body, s.block, s.handler?.body, s.finalizer, s.consequent, s.alternate].flat()) if (part?.type?.endsWith('Statement')) visit(part);
    };
    fn.body.body.forEach(visit);
    return out.filter(Boolean);
  }

  // JSON.stringify(form), where the form has a field "password"
  function holdsPassword(node, depth = 0) {
    const n = unwrap(node);
    if (!n || depth > 7) return false;
    const go = (x) => holdsPassword(x, depth + 1);
    if (n.type === 'SpreadElement') return go(n.argument);
    if (n.type === 'ArrayExpression') return n.elements.some((e) => e && go(e));
    if (n.type === 'LogicalExpression') return go(n.left) || go(n.right);
    if (n.type === 'ConditionalExpression') return go(n.consequent) || go(n.alternate);
    if (n.type === 'ObjectExpression') return n.properties.some((p) => (p.type === 'SpreadElement' ? go(p) : PASSWORD.test(keyName(p) ?? '') && !isNothing(p.value)));
    if (n.type === 'CallExpression') {
      const name = calleeName(n) ?? '';
      if (name === 'stringify') return go(n.arguments[0]);
      if (name === 'assign') return n.arguments.some(go);
      if (/^(?:concat|filter|slice)$/.test(name)) return go(receiverOf(n)) || (name === 'concat' && n.arguments.some(go));
      return false;
    }
    if (n.type !== 'Identifier') return false;
    const def = definition(n);
    if (!def || new RegExp(String.raw`\bdelete\s+${n.name.replace(/\W/g, '')}\.\w*pass`, 'i').test(src.text)) return false;
    if (def.type === 'Parameter' && isFunction(def.node)) {
      const at = def.node.params.findIndex((p) => p === def.name);
      return at >= 0 && callsOf(def.node).some((c) => go(c.arguments[at]));
    }
    if (def.type !== 'Variable') return false;
    const init = unwrap(def.node.init);
    if (def.node.id.type === 'ArrayPattern') return init?.type === 'CallExpression' && calleeName(init) === 'useState' && isForm(isFunction(init.arguments[0]) ? given(init.arguments[0]) : init.arguments[0]);
    if (def.node.id.type !== 'Identifier') return false;
    if (go(init)) return true;
    return (taint.findVariable(n)?.references ?? []).some((r) => {
      const call = r.identifier.parent?.parent;
      return call?.type === 'CallExpression' && call.callee === r.identifier.parent && /^(?:push|unshift)$/.test(calleeName(call) ?? '') && call.arguments.some(go);
    });
  }
  const isNothing = (value) => /^(?:undefined|null|''|"")$/.test(src.getText(value));
  // useState({ email: '', password: '' }): empty at first, but people type into it.
  const isForm = (node) => unwrap(node)?.type === 'ObjectExpression' && unwrap(node).properties.some((p) => p.type === 'Property' && PASSWORD.test(keyName(p) ?? ''));

  return { sourceOf, holdsPassword };
}

export function browserLoginRules({ src, taint, hit, project, file, side, text }) {
  if (side !== 'browser' && !/\b(?:localStorage|sessionStorage|useState|document\.|window\.)/.test(text)) return {};
  const { sourceOf } = createAccounts({ src, taint, project, file });
  let told = false;

  return {
    'BinaryExpression'(node) {
      if (told || !/^[!=]==?$/.test(node.operator)) return;
      const sides = [unwrap(node.left), unwrap(node.right)];
      const names = sides.map((s) => (s.type === 'MemberExpression' ? (propName(s) === 'value' ? pathOf(s)?.at(-2) : propName(s)) : s.type === 'Identifier' ? s.name : '') ?? '');
      for (const [i, stored] of sides.entries()) {
        const typed = sides[1 - i];
        if (!PASSWORD.test(names[1 - i]) || OTHER_USE.test(names[1 - i]) || typed.type === 'Literal') continue;
        // u.password, users[email].password, users[email], or a value that was read from the storage just before
        const from = stored.type === 'MemberExpression' && (PASSWORD.test(names[i]) || stored.computed) && !OTHER_USE.test(names[i]) ? sourceOf(stored.object) : stored.type === 'Identifier' && sourceOf(stored) === 'storage' ? 'storage' : null;
        if (!from) continue;
        // Where does the other half come from? A saved account that is compared with itself is no login.
        if (typed.type === 'MemberExpression' && sourceOf(typed.object) === from) continue;
        told = true;
        hit('login-in-browser', node, from === 'storage' || side === 'browser' ? 'confirmed' : 'likely', `${NOTE[from]}. ${shorten(src.getText(node), 60)}`);
        return;
      }
    },
  };
}
