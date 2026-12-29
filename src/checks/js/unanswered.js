// Pages that leave people in the dark: saving failed and nobody says so, or "nothing found" while the answer is still on its way.
import { ancestor, calleeName, enclosingFunction, isFunction, pathOf, propName, receiverOf, shorten, unwrap, walk } from './ast.js';

const FIREBASE = /^(?:addDoc|setDoc|updateDoc|deleteDoc|uploadBytes|uploadString|signInWithEmailAndPassword|createUserWithEmailAndPassword|sendPasswordResetEmail|signInWithPopup|updatePassword|updateProfile|runTransaction)$/;
const CLIENT = /^(?:axios|api|http|client|request|instance|\w*(?:Api|API|Axios|Http|Client|Instance)|\$axios|\$http)$/;
const CHANGES = /^(?:post|put|patch|delete|del)$/;
const DO = { addDoc: 'Saving', setDoc: 'Saving', updateDoc: 'Saving', post: 'Sending', put: 'Saving', patch: 'Saving', delete: 'Deleting', del: 'Deleting', deleteDoc: 'Deleting', uploadBytes: 'Uploading', uploadString: 'Uploading' };

export function unansweredRules({ src, hit, project, file, side }) {
  if (side === 'server' || !/<\w|createElement/.test(src.text)) return {};
  const code = project.codeText;
  const isGlobal = project.ask('errors are answered in one place', () => /unhandledrejection/.test(code) || (/\binterceptors\.response\.use\(/.test(code) && /interceptors\.response\.use\([^]{0,2500}?(?:toast|alert|notif|message|snack|setError|dispatch|navigate|location)/i.test(code)));

  // Only the console hears about it: console.log(e), or nothing at all
  function staysQuiet(fn) {
    let isSaid = false;
    walk(fn, (n) => {
      if (n.type === 'ThrowStatement' || (n.type === 'ReturnStatement' && n.argument) || n.type === 'AssignmentExpression') isSaid = true;
      if (n.type === 'CallExpression' && !/^console\b/.test(pathOf(n.callee)?.[0] ?? '') && !/^set\w*(?:Loading|Submitting|Saving|Busy|Pending)$|^(?:stop|end)\w*Loading$/i.test(calleeName(n) ?? '')) isSaid = true;
    });
    return !isSaid;
  }
  // null: answered. Otherwise the reason why nobody hears about it.
  function whyQuiet(node, until) {
    let why = 'nothing catches the error';
    for (let n = node, p = node.parent; p && n !== until; n = p, p = p.parent) {
      if (p.type !== 'TryStatement' || p.block !== n || !p.handler) continue;
      // A quiet step inside another try is there on purpose: what matters is saved already.
      if (!staysQuiet(p.handler.body) || why !== 'nothing catches the error') return null;
      why = 'the error only goes to the console';
    }
    return why;
  }

  // The call that somebody waits for: axios.post(…), addDoc(…), supabase.from(…).insert(…)
  function changeIn(call) {
    const name = calleeName(call);
    if (name === 'catch') return null;
    const on = receiverOf(call);
    if (!on) return FIREBASE.test(name ?? '') ? { name, says: DO[name] ?? 'This' } : null;
    if (CHANGES.test(name ?? '') && CLIENT.test(pathOf(on)?.at(-1) ?? '') && call.arguments.length) return { name, says: DO[name] };
    // Supabase does not stop with an error. It hands it out beside the data.
    let from = call;
    let does = null;
    while (from?.type === 'CallExpression') {
      const n = calleeName(from);
      if (/^(?:insert|update|upsert|delete)$/.test(n ?? '')) does = n;
      if (n === 'throwOnError') return null;
      if (n === 'from' && does && /supabase/i.test(pathOf(receiverOf(from))?.[0] ?? '')) return { name: does, says: does === 'delete' ? 'Deleting' : 'Saving', isSupabase: true };
      from = unwrap(receiverOf(from));
    }
    return null;
  }

  // Functions that a page calls when somebody clicks or sends a form
  function isHandler(fn) {
    if (ancestor(fn, (n) => n.type === 'JSXAttribute' && /^on[A-Z]/.test(n.name.name ?? ''), isFunction)) return true;
    const holder = fn.parent;
    const name = fn.id?.name ?? (holder?.type === 'VariableDeclarator' ? holder.id.name : null) ?? (holder?.type === 'CallExpression' && /useCallback/.test(calleeName(holder) ?? '') && holder.parent.type === 'VariableDeclarator' ? holder.parent.id.name : null);
    if (!name) return false;
    let used = false;
    let isElsewhere = false;
    const component = ancestor(fn, isFunction) ?? src.ast;
    walk(component, (n) => {
      if (n.type !== 'Identifier' || n.name !== name || n === fn.id || n.parent === holder || (n.parent.type === 'MemberExpression' && n.parent.property === n) || n.parent.type === 'VariableDeclarator') return;
      const attribute = ancestor(n, (a) => a.type === 'JSXAttribute');
      if (attribute && /^on[A-Z]/.test(attribute.name.name ?? '') && !ancestor(n, (a) => a.type === 'TryStatement', (a) => a === attribute)) used = true;
      else isElsewhere = true; // Handed to somebody who may answer the error
    });
    return used && !isElsewhere;
  }

  const told = new Set();
  return {
    'AwaitExpression'(node) {
      const call = unwrap(node.argument);
      if (call?.type !== 'CallExpression') return;
      const change = changeIn(call);
      const fn = enclosingFunction(node);
      if (!change || !fn || told.has(fn) || (isGlobal && !change.isSupabase && !FIREBASE.test(change.name)) || !isHandler(fn)) return;
      let why;
      if (change.isSupabase) {
        const p = node.parent;
        const taken = p.type === 'VariableDeclarator' ? p.id : p.type === 'ExpressionStatement' ? null : undefined;
        if (taken === undefined || (taken && (taken.type !== 'ObjectPattern' || taken.properties.some((x) => x.type === 'RestElement' || /^(?:error|status|statusText)$/.test(x.key?.name ?? ''))))) return;
        why = 'Supabase hands out the error beside the data, and nobody looks at it';
      } else why = whyQuiet(node, fn);
      if (!why) return;
      told.add(fn);
      hit('failure-not-shown', node, 'likely', `${change.says} can fail, and ${why}`, undefined, change.isSupabase ? { example: "const { error } = await supabase.from('posts').insert({ title })\nif (error) return setMessage('It could not be saved. Please try again.')" } : undefined);
    },

    // {posts.length === 0 && <p>No posts yet</p>}
    'JSXExpressionContainer'(node) {
      const e = unwrap(node.expression);
      const test = e.type === 'LogicalExpression' && e.operator === '&&' ? e.left : e.type === 'ConditionalExpression' ? e.test : null;
      if (!test) return;
      const found = emptyTest(unwrap(test));
      if (!found) return;
      const shown = e.type === 'LogicalExpression' ? e.right : found.isEmpty ? e.consequent : e.alternate;
      if (!found.isEmpty && e.type === 'LogicalExpression') return;
      const says = wordsIn(shown);
      if (!NOTHING.test(says) || says.length > 160) return;
      const component = ancestor(node, (n) => isFunction(n) && !ancestor(n, isFunction));
      if (!component || !isLoadedLater(found.name, component)) return;
      const about = src.getText(component);
      if (/load|pending|fetching|isReady|\bready\b|status|skeleton|spinner|busy|fetched|Suspense|progress/i.test(about.replace(/\b(?:down|up)load\w*|\bloadLocal\w*/gi, '')) || told.has(`${found.name} empty`)) return;
      told.add(`${found.name} empty`);
      hit('empty-before-loaded', node, 'likely', `"${shorten(says, 50)}" shows until the answer comes, and also when the request fails`);
    },
  };

  // posts.length === 0, !posts.length, posts.length > 0
  function emptyTest(test) {
    const lengthOf = (n) => { const x = unwrap(n); return x?.type === 'MemberExpression' && propName(x) === 'length' && unwrap(x.object).type === 'Identifier' ? unwrap(x.object).name : null; };
    if (test.type === 'UnaryExpression' && test.operator === '!') { const name = lengthOf(test.argument); return name ? { name, isEmpty: true } : null; }
    if (test.type === 'BinaryExpression') {
      const name = lengthOf(test.left);
      const n = unwrap(test.right)?.value;
      if (!name) return null;
      if ((/^={2,3}$/.test(test.operator) && n === 0) || (test.operator === '<' && n === 1) || (test.operator === '<=' && n === 0)) return { name, isEmpty: true };
      return (test.operator === '>' && n === 0) || (/^!={1,2}$/.test(test.operator) && n === 0) ? { name, isEmpty: false } : null;
    }
    const name = lengthOf(test);
    return name ? { name, isEmpty: false } : null;
  }
  function wordsIn(node) {
    let text = '';
    walk(node, (n) => {
      if (n.type === 'JSXText') text += ` ${n.value}`;
      else if (n.type === 'Literal' && typeof n.value === 'string' && n.parent.type === 'JSXExpressionContainer') text += ` ${n.value}`;
    });
    return text.replace(/\s+/g, ' ').trim();
  }
  // const [posts, setPosts] = useState([]), filled by an answer of the server
  function isLoadedLater(name, component) {
    let setter = null;
    walk(component, (n) => {
      if (n.type !== 'VariableDeclarator' || n.id.type !== 'ArrayPattern' || n.id.elements[0]?.name !== name || !/useState$/.test(calleeName(unwrap(n.init)) ?? '')) return;
      const first = unwrap(unwrap(n.init).arguments[0]);
      if (first?.type === 'ArrayExpression' && !first.elements.length) setter = n.id.elements[1]?.name ?? null;
    });
    if (!setter) return false;
    let isLater = false;
    walk(component, (n) => {
      if (n.type === 'Identifier' && n.name === setter && n.parent.type === 'CallExpression' && n.parent.arguments.includes(n) && calleeName(n.parent) === 'then') isLater = true;
      if (n.type !== 'CallExpression' || calleeName(n) !== setter || !n.arguments.length) return;
      const fn = enclosingFunction(n);
      if (!fn || fn === component) return;
      if ((fn.parent.type === 'CallExpression' && calleeName(fn.parent) === 'then') || (fn.async && /\bawait\b/.test(src.getText(fn).slice(0, n.range[0] - fn.range[0])) && /\b(?:fetch|axios|api|get|getDocs?|supabase|request|load)\w*\b/i.test(src.getText(fn))) || (fn.parent.type === 'CallExpression' && /^(?:onSnapshot|onValue)$/.test(calleeName(fn.parent) ?? ''))) isLater = true;
    });
    if (!isLater) return false;
    // Only what loads by itself when the page opens. A search that somebody starts is empty for another reason.
    let isAtStart = false;
    walk(component, (n) => { if (n.type === 'CallExpression' && /^use(?:Layout)?Effect$/.test(calleeName(n) ?? '')) isAtStart = true; });
    return isAtStart;
  }
}
const NOTHING = /\b(?:no|not|nothing|none|empty|zero|yet)\b|n[’']t|\b(?:keine?|nichts|aucun\w*|ningun\w*|sin|nenhum\w*|nessun\w*|belum|tidak|kosong)\b/i;
