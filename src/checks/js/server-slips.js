// Bugs that people often write in their first servers: passwords that are always right, lists that are never "nothing", changes that nobody saves, and addresses in the wrong order.
import { ancestor, calleeName, enclosingFunction, getProp, isFunction, keyName, pathOf, propName, receiverOf, shorten, staticString, unwrap, walk } from './ast.js';
import { createRouters, METHODS } from './routers.js';
import { createStates } from './states.js';

const HASHERS = /^(?:bcrypt|bcryptjs|bcrypt-ts|bcrypt-nodejs|argon2|@node-rs\/(?:bcrypt|argon2)|scrypt-kdf|@phc\/\w+)$/;
const OWN_CHECK = /^_?(?:compare|match|check|verify|validate|is_?(?:valid|correct|right|match(?:ing)?))_?(?:hash(?:ed)?_?)?(?:pass(?:word|wd|code)?|pwd)$|^(?:pass(?:word)?|pwd)_?(?:matches|match|compare|is_?(?:valid|correct))$/i;
export const GIVES_LOGIN = /\bjwt\.sign\(|\bsign(?:Async|Token|Jwt|JWT)?\(\s*\{|\b(?:create|generate|make|issue|sign|new|build)_?\w{0,12}_?(?:token|jwt|session)\w{0,4}\s*\(|\.session\.\w+\s*=(?!=)|\blogIn\(|\bsetCookie\(|\.cookie\(\s*['"`]\w*(?:token|jwt|session|auth|user)/i;
const PASSWORD = /(?:^|_|[a-z])(?:pass(?:word|wd|code|_?hash)?|pwd|hash(?:ed)?(?:_?pass\w*)?)$/i;
const DATABASE = /(?:^|[._])(?:db|pool|conn(?:ection)?|client|mysql|sql(?:ite)?|database|con|pg|postgres|knex|promise\(\))$/i;
const ASKS = /^(?:query|execute|all)$/;
const LISTS = /^(?:findMany|findAll|toArray|\$queryRaw(?:Unsafe)?)$/;
const ONE = /^(?:findOne|findById|findFirst|findUnique|first|findByPk|exec|lean|orFail|count\w*|exists|distinct|reduce|cursor|explain)$/;
// rows.length, rows.rowCount, if (rows[0]), rows[0] && …, Array.isArray(rows)
function looksAtSize(name) {
  const n = name.replace(/\$/g, '\\$');
  const first = `${n}\\s*(?:\\?\\.)?\\[\\s*0\\s*\\]`;
  return new RegExp(`\\b${n}\\s*\\??\\.\\s*(?:length|rowCount|rows|affectedRows|size|at\\(|insertId|changedRows)\\b|\\bif\\s*\\(\\s*!*\\s*${first}|!\\s*${first}|\\b${first}\\s*(?:&&|\\|\\||\\?[^.]|[!=]==?)|\\b(?:isArray|isEmpty|Object\\.keys)\\(\\s*${n}\\b`);
}

export function serverSlipRules({ src, taint, hit, project, file, side }) {
  const { importOf, findVariable, taintOf } = taint;
  const { definition, functionOf } = createStates({ src, taint });
  const text = src.text;
  const isServer = side !== 'browser';

  // ---- Who stands behind a name
  const isPromise = (node) => {
    let p = node.parent;
    while (p?.type === 'ChainExpression' || p?.type?.startsWith('TS')) p = p.parent;
    return p?.type === 'AwaitExpression' || p?.type === 'YieldExpression' || p?.type === 'ReturnStatement' || p?.type === 'ArrayExpression' || (p?.type === 'ArrowFunctionExpression' && p.body === node) || (p?.type === 'MemberExpression' && /^(?:then|catch|finally)$/.test(propName(p) ?? ''));
  };
  const isOnce = (id) => (findVariable(id)?.references ?? []).filter((r) => r.isWrite()).length === 1;
  // The place where a value decides something: if (x), !x, x && …, x ? a : b. Returns the whole condition, or null.
  function decides(node) {
    let n = node;
    let found = null;
    for (;;) {
      const p = n.parent;
      if (!p) return found;
      if (p.type === 'UnaryExpression' && p.operator === '!') found = p;
      else if (p.type === 'LogicalExpression') { if (p.left === n || found) found = p; }
      else if (/^(?:IfStatement|ConditionalExpression|WhileStatement)$/.test(p.type) && p.test === n) return p.test;
      else if (p.type !== 'ChainExpression') return found;
      n = p;
    }
  }

  // The file that makes a model: import User from './User.js'
  const models = new Map();
  function modelOf(node) {
    const n = unwrap(node);
    if (n?.type !== 'Identifier') return null;
    if (!models.has(n.name)) {
      const from = importOf(n);
      const init = unwrap(definition(n)?.node?.init);
      const there = from ? project.resolveImport(file.path, from.module)?.text ?? '' : init ? src.getText(init).slice(0, 300) : '';
      models.set(n.name, /\bmodels?\s*(?:<[^>\n]*>)?\s*\(\s*['"`]|\bmongoose\.models\b/.test(there) ? 'mongoose' : /\bextends\s+Model\b|\bsequelize\.define\(|\.define\(\s*['"`]/.test(there) ? 'sequelize' : null);
    }
    return models.get(n.name);
  }
  // The calls in User.find().select('name').limit(20): { root, names: ['find', 'select', 'limit'] }
  function chainOf(node) {
    const names = [];
    let n = unwrap(node);
    while (n?.type === 'CallExpression') {
      names.unshift(calleeName(n) ?? '');
      n = unwrap(receiverOf(n));
    }
    return { root: n, names };
  }

  // ---- Passwords
  const ALWAYS = {
    title: 'The login accepts every password',
    why: 'The library compares the passwords in the background. Without "await", the code only gets a promise, and a promise always counts as "yes". Whoever knows somebody\'s email address gets into the account.',
    fix: 'Write await in front of the comparison.',
    example: 'const isRight = await bcrypt.compare(typed, user.password)\nif (!isRight) return res.status(401).json({ message: \'Wrong email or password\' })',
  };
  const isAsyncMethod = (name) => project.ask(`async ${name}`, (code) => new RegExp(`\\b${name}\\b['"\`]?\\s*[=:]\\s*async\\b|\\basync\\s+(?:function\\s+)?${name}\\s*\\(|\\b${name}\\b[^{}\\n]{0,80}\\{\\s*return\\s+\\w*(?:bcrypt\\w*|argon2|hasher)\\.(?:compare|verify)\\(`).test(code));
  function comparesPassword(call) {
    const name = calleeName(call) ?? '';
    if (!name || call.arguments.some((a) => isFunction(unwrap(a)))) return false;
    const on = receiverOf(call);
    if (/^(?:compare|verify)$/.test(name) && HASHERS.test(importOf(on ?? call.callee)?.module ?? '')) return true;
    return OWN_CHECK.test(name) && call.arguments.length > 0 && isAsyncMethod(name);
  }
  function checkComparing(call) {
    if (!comparesPassword(call)) return;
    // compare(stored, typed): the wrong way round
    const [a, b] = call.arguments.map(unwrap);
    if (a && b && calleeName(call) === 'compare' && isStored(a) && isTyped(b)) hit('login-never-works', call, 'confirmed', 'The stored password stands in front. compare() wants what people typed first, and then the stored hash');
    if (isPromise(call)) return;
    const at = decides(call);
    if (at) return void hit('login-without-password', call, 'confirmed', `Nothing waits for ${shorten(src.getText(call), 50)}`, undefined, ALWAYS);
    const d = call.parent.type === 'VariableDeclarator' && call.parent.id.type === 'Identifier' && isOnce(call.parent.id) ? call.parent.id : null;
    for (const r of d ? findVariable(d).references : []) if (!r.isWrite() && !isPromise(r.identifier) && decides(r.identifier)) return void hit('login-without-password', call, 'confirmed', `Nothing waits for the comparison, so "${shorten(d.name, 30)}" is always "yes"`, undefined, ALWAYS);
  }
  const isStored = (n) => n.type === 'MemberExpression' && PASSWORD.test(propName(n) ?? '') && !/\b(?:body|query|params|formData|values|input|data|payload|credentials|dto)\b/i.test(src.getText(n.object));
  const isTyped = (n) => (n.type === 'MemberExpression' && /\bbody\b/.test(src.getText(n.object))) || (n.type === 'Identifier' && /\bbody\b/.test(src.getText(definition(n)?.node?.init ?? n)) && Boolean(definition(n)?.node?.init));

  // A new hash that is compared with the stored one
  function isNewHash(node) {
    const n = unwrap(node);
    if (n?.type === 'AwaitExpression') return isNewHash(n.argument);
    if (n?.type === 'Identifier') { const d = definition(n); return d?.type === 'Variable' && d.node.id.type === 'Identifier' && Boolean(d.node.init) && unwrap(d.node.init).type !== 'Identifier' && isNewHash(d.node.init); }
    return n?.type === 'CallExpression' && /^hash(?:Sync)?$/.test(calleeName(n) ?? '') && HASHERS.test(importOf(receiverOf(n) ?? n.callee)?.module ?? '') && !/^\$2|\.salt\b/.test(src.getText(n.arguments[1] ?? n));
  }
  function checkHash(node) {
    if (!/^[!=]==?$/.test(node.operator)) return;
    const [a, b] = [unwrap(node.left), unwrap(node.right)];
    if ((isNewHash(a) && isStoredHash(b)) || (isNewHash(b) && isStoredHash(a))) hit('login-never-works', node, 'confirmed', 'It compares a new hash with the stored one, and those two are never the same');
  }
  const isStoredHash = (n) => n?.type === 'MemberExpression' && PASSWORD.test(propName(n) ?? '');
  function checkHashInQuery(call) {
    if (!/^(?:findOne|find|findFirst|findUnique|count\w*|exists)$/.test(calleeName(call) ?? '')) return;
    let asked = unwrap(call.arguments[0]);
    asked = unwrap(getProp(asked, 'where')?.value) ?? asked;
    const p = asked?.type === 'ObjectExpression' ? asked.properties.find((x) => x.type === 'Property' && PASSWORD.test(keyName(x) ?? '')) : null;
    if (p && isNewHash(p.value)) hit('login-never-works', p, 'confirmed', 'It looks for an account with a new hash, and no account has that one');
  }

  // ---- Lists that are never "nothing"
  function listFrom(d) {
    if (!d.init) return null;
    const init = unwrap(d.init);
    const isWaited = init.type === 'AwaitExpression';
    const n = isWaited ? unwrap(init.argument) : init;
    if (n?.type !== 'CallExpression') return null;
    const { root, names } = chainOf(n);
    const last = names.at(-1);
    // const [rows] = await db.query(…), const { rows } = await pool.query(…), const result = await pool.query(…)
    if (isWaited && ASKS.test(last) && isDatabase(receiverOf(n))) {
      if (d.id.type === 'ArrayPattern') return last !== 'all' && d.id.elements[0]?.type === 'Identifier' ? { id: d.id.elements[0], asks: n } : null;
      if (d.id.type === 'ObjectPattern') { const rows = d.id.properties.find((p) => p.type === 'Property' && keyName(p) === 'rows')?.value; return rows?.type === 'Identifier' ? { id: rows, asks: n } : null; }
      return d.id.type === 'Identifier' ? { id: d.id, asks: n, isWhole: true } : null;
    }
    if (d.id.type !== 'Identifier') return null;
    if (last === 'all' && names.includes('prepare')) return { id: d.id, asks: n };
    if (!isWaited || names.some((x) => ONE.test(x) && x !== 'lean' && x !== 'exec')) return null;
    if (LISTS.test(last) || (names[0] === 'find' && modelOf(root))) return { id: d.id, asks: n };
    return null;
  }
  const isDatabase = (node) => Boolean(node) && DATABASE.test(src.getText(node).replace(/^(?:this|req|app|ctx)\./, ''));
  function checkList({ id, asks, isWhole }) {
    const v = findVariable(id);
    if (!v || v.references.filter((r) => r.isWrite()).length > 1) return;
    const fn = enclosingFunction(id);
    const code = src.getText(fn ?? src.ast);
    if (looksAtSize(id.name).test(code)) return;
    for (const r of v.references) {
      const at = r.isWrite() ? null : decides(r.identifier);
      if (!at || !isBare(r.identifier)) continue;
      // Rows of a password question decide about a login.
      const isLogin = GIVES_LOGIN.test(code) && /pass|pwd/i.test(src.getText(asks)) && !new RegExp(`\\b${id.name}\\s*\\[\\s*0\\s*\\]\\s*\\.`).test(code.replace(/\?\s*\./g, '?'));
      const note = `"${shorten(id.name, 30)}" is ${isWhole ? 'an object with a list in it' : 'a list'}, also when nothing is found`;
      if (isLogin) hit('login-without-password', at, 'confirmed', `${note}. The code takes that for a right password`, undefined, { title: 'The login accepts every password', why: 'When the password is wrong, the database finds nobody and hands back an empty list. In JavaScript, an empty list counts as "yes", so the code logs people in all the same.', fix: 'Look at the length of the list, or ask for a single account.', example: "if (rows.length === 0) return res.status(401).json({ message: 'Wrong email or password' })" });
      else hit('empty-list-true', at, 'confirmed', note);
      return;
    }
  }
  // x itself, and not x.name
  const isBare = (id) => !(id.parent.type === 'MemberExpression' && id.parent.object === id);
  // db.query(sql, values, (err, rows) => …)
  function checkCallback(call) {
    const name = calleeName(call) ?? '';
    const fn = unwrap(call.arguments.at(-1));
    if (!/^(?:query|execute|all|get|run|each)$/.test(name) || !isFunction(fn) || !isDatabase(receiverOf(call)) || fn.params.length < 2 || fn.params.some((p) => p.type !== 'Identifier')) return;
    const [err, rows] = fn.params;
    if (ASKS.test(name) && !/^\s*[`'"]?\s*(?:insert|update|delete|create|drop|alter)\b/i.test(src.getText(call.arguments[0]).slice(1, 40))) checkList({ id: rows, asks: call });
    // rows.map(…), although an error leaves "rows" empty
    if (!/^(?:_*err(?:or)?\d*|e|_+)$/i.test(err.name) || findVariable(err)?.references.length) return;
    const use = (findVariable(rows)?.references ?? []).find(({ identifier: id }) => id.parent.type === 'MemberExpression' && id.parent.object === id && !id.parent.optional && !ancestor(id, (n) => n.type === 'TryStatement', (n) => n === fn) && !ancestor(id, (n) => /^(?:If|Conditional|Logical)/.test(n.type) && new RegExp(`\\b${rows.name}\\b`).test(src.getText(n.test ?? n.left)) && !(n.test ?? n.left).range.includes(id.range[0]), (n) => n === fn));
    if (use && !ancestor(use.identifier, (n) => /^(?:IfStatement|ConditionalExpression|LogicalExpression)$/.test(n.type) && new RegExp(`(?:^|[!(&|\\s])${rows.name}\\b(?!\\s*[.[])`).test(src.getText(n.test ?? n.left)), (n) => n === fn)) {
      hit('will-crash', use.identifier, 'confirmed', `Nobody looks at "${err.name}". When the database reports an error, "${shorten(rows.name, 30)}" is empty and this line fails`, undefined, { severity: 'medium', title: 'One error of the database stops the whole server', why: 'After an error there are no rows. The next line then fails outside of every safety net, and that ends the server for everybody.', fix: 'Look at the error first, and answer with a short message.', example: "db.query(sql, (error, rows) => {\n  if (error) return res.status(500).json({ message: 'Something went wrong' })\n  res.json(rows)\n})" });
    }
  }

  // ---- Changes
  function checkUpdate(d) {
    const init = unwrap(d.init);
    const call = init?.type === 'AwaitExpression' ? unwrap(init.argument) : null;
    if (d.id.type !== 'Identifier' || call?.type !== 'CallExpression') return;
    const { root, names } = chainOf(call);
    if (names.length && /^findOne(?:And|ById)?|^findBy/.test(names[0]) && modelOf(root) === 'mongoose') {
      if (/^find(?:OneAnd|ById(?:And))(?:Update|Replace)$/.test(names[0])) return checkOldEntry(d, call);
      if (/^(?:findOne|findById)$/.test(names[0]) && !names.includes('lean')) return checkUnsaved(d);
    }
    if (/^(?:findOne|findByPk)$/.test(names[0] ?? '') && modelOf(root) === 'sequelize') checkUnsaved(d);
  }
  const sentIn = (id) => {
    const call = ancestor(id, (n) => n.type === 'CallExpression' && /^(?:json|send|render)$/.test(calleeName(n) ?? ''), isFunction);
    return call && call.arguments.some((a) => a.range[0] <= id.range[0] && a.range[1] >= id.range[1]) ? call : null;
  };
  function checkOldEntry(d, call) {
    const first = call; // The options stand in the call itself: findByIdAndUpdate(id, data, { new: true })
    let update = first;
    while (receiverOf(update)?.type === 'CallExpression') update = unwrap(receiverOf(update));
    const given = update.arguments.map((a) => src.getText(a)).join(' ');
    if (/\bnew\s*:|returnDocument|returnOriginal|rawResult|includeResultMetadata/.test(given) || update.arguments.length > 2 && unwrap(update.arguments[2]).type !== 'ObjectExpression') return;
    if (project.ask('answers with the new entry', (code) => /\bmongoose\.set\(\s*['"`](?:returnDocument|returnOriginal)/.test(code))) return;
    for (const { identifier: id } of findVariable(d.id)?.references ?? []) {
      const sent = sentIn(id);
      const m = id.parent;
      const part = m.type === 'MemberExpression' && m.object === id ? propName(m) : null;
      if (sent && !/^_?id$|^(?:email|createdAt|length)$/.test(part ?? '')) return void hit('old-entry-sent', sent, 'confirmed', `"${shorten(d.id.name, 30)}" is the entry from before the change`);
    }
  }
  function checkUnsaved(d) {
    const fn = enclosingFunction(d);
    if (!fn) return;
    const { name } = d.id;
    const code = src.getText(fn);
    if (new RegExp(`\\b${name}\\s*\\.\\s*(?:save|update\\w*|set|increment|decrement|push|validate|\\$?\\w*[sS]ave\\w*)\\s*\\(|\\bbulk(?:Save|Write)|\\.save\\(|(?:update|replace)(?:One|Many|ById)|AndUpdate|AndReplace`).test(code)) return;
    let changed = null;
    for (const { identifier: id } of findVariable(d.id)?.references ?? []) {
      let m = id.parent;
      if (m.type === 'CallExpression' && m.arguments.includes(id) && !/^(?:json|send|render|log|String|Boolean)$/.test(calleeName(m) ?? '')) return; // Another function may save it.
      if (m.type !== 'MemberExpression' || m.object !== id) continue;
      while (m.parent.type === 'MemberExpression' && m.parent.object === m) m = m.parent;
      const a = m.parent;
      if (a.type !== 'AssignmentExpression' || a.left !== m) continue;
      const v = unwrap(a.right);
      // user.password = undefined only hides it from the answer.
      if ((v.type === 'Literal' && !v.value) || (v.type === 'Identifier' && v.name === 'undefined')) continue;
      if (v.type === 'Literal' || taintOf(v)) changed ??= a;
    }
    if (changed) hit('never-saved', changed, 'confirmed', `Nothing saves "${shorten(src.getText(changed.left), 40)}"`);
  }

  // ---- items.find((i) => i.id === req.params.id), where the ids are numbers
  function isAddressText(node) {
    const n = unwrap(node);
    if (n?.type === 'MemberExpression') {
      const code = src.getText(n);
      if (/\b(?:req|request)\.(?:params|query)\.\w+$|\b(?:req|request)\.(?:params|query)\[/.test(code)) return true;
      return unwrap(n.object).type === 'Identifier' && isParams(definition(unwrap(n.object))?.node);
    }
    const def = n?.type === 'Identifier' ? definition(n) : null;
    if (def?.type !== 'Variable' || !isOnce(n)) return false;
    if (def.node.id.type === 'ObjectPattern') return isParams(def.node) && def.node.id.properties.every((p) => p.type !== 'Property' || p.value.type === 'Identifier');
    return def.node.id.type === 'Identifier' && unwrap(def.node.init)?.type === 'MemberExpression' && isAddressText(def.node.init);
  }
  const isParams = (d) => Boolean(d?.init) && (/^(?:req|request)\.(?:params|query)$/.test(src.getText(d.init)) || calleeName(unwrap(d.init)) === 'useParams');
  const numbered = new Map();
  // Whether the entries of a list have numbers there: const items = [{ id: 1 }], or such a list in another file
  function hasNumbers(list, key) {
    const n = unwrap(list);
    if (n?.type === 'ArrayExpression') {
      const known = n.elements.map((e) => (unwrap(e)?.type === 'ObjectExpression' ? unwrap(getProp(unwrap(e), key)?.value) : null)).filter(Boolean);
      return known.length > 0 && known.every((v) => v.type === 'Literal' && typeof v.value === 'number');
    }
    if (n?.type === 'CallExpression' && /^(?:useState|ref|reactive)$/.test(calleeName(n) ?? '')) return hasNumbers(n.arguments[0], key);
    if (n?.type !== 'Identifier') return false;
    const def = definition(n);
    if (def?.type === 'Variable') {
      const init = unwrap(def.node.init);
      return Boolean(init) && !(init.type === 'Identifier' && init.name === n.name) && (def.node.id.type === 'Identifier' || (def.node.id.type === 'ArrayPattern' && def.node.id.elements[0] === def.name && calleeName(init) === 'useState')) ? (importOf(n) ? inFile(importOf(n), key) : hasNumbers(init, key)) : false;
    }
    return def?.type === 'ImportBinding' ? inFile(importOf(n), key) : false;
  }
  function inFile(from, key) {
    if (!from?.module?.startsWith('.') && !from?.module?.startsWith('@/')) return false;
    const there = project.resolveImport(file.path, from.module);
    if (!there) return false;
    const name = `${there.path} ${from.name} ${key}`;
    if (!numbered.has(name)) {
      const found = [...there.text.matchAll(new RegExp(`[{,]\\s*(["']?)${key}\\1\\s*:\\s*(["'\`]|-?\\d+\\s*[,}\\n])`, 'g'))].slice(0, 200);
      numbered.set(name, found.length > 0 && found.every((m) => !/["'`]/.test(m[2])));
    }
    return numbered.get(name);
  }
  function checkNumber(node) {
    if (!/^[!=]==$/.test(node.operator)) return;
    const [a, b] = [unwrap(node.left), unwrap(node.right)];
    const [own, asked] = isAddressText(b) ? [a, b] : isAddressText(a) ? [b, a] : [];
    if (own?.type !== 'MemberExpression' || unwrap(own.object).type !== 'Identifier' || own.computed) return;
    const fn = ancestor(node, isFunction);
    const call = fn?.parent.type === 'CallExpression' && fn.parent.arguments[0] === fn ? fn.parent : null;
    if (!call || !/^(?:find|findIndex|findLast|filter|some|every)$/.test(calleeName(call) ?? '') || fn.params[0]?.name !== unwrap(own.object).name) return;
    if (hasNumbers(receiverOf(call), propName(own))) hit('number-or-text', node, 'confirmed', `"${propName(own)}" is a number in the list, and ${shorten(src.getText(asked), 40)} is a text`);
  }

  // ---- The order of the addresses
  const routers = createRouters({ src, taint });
  const steps = []; // { node, on, kind, path, fn }
  function remember(node) {
    const name = calleeName(node) ?? '';
    const on = receiverOf(node);
    if (!on || !(METHODS.test(name) || name === 'use') || !routers.isRouter(on) || (name !== 'use' && !routers.isMadeHere(on) && routers.isRequest(node))) return;
    const first = unwrap(node.arguments[0]);
    const path = first ? staticString(first) : null;
    const isAll = first?.type === 'Literal' && first.regex && /^\^?(?:\\\/)?\.\*\$?$/.test(first.regex.pattern);
    if (name !== 'use' && ((path === null && !isAll) || node.arguments.length < 2)) return;
    const isInPlan = node.parent.type === 'ExpressionStatement' && !ancestor(node, (n) => /^(?:IfStatement|ForStatement|ForOfStatement|ForInStatement|WhileStatement|SwitchStatement|ConditionalExpression|LogicalExpression)$/.test(n.type), isFunction);
    steps.push({ node, on: routers.routerName(on), kind: name, path: isAll ? '/*' : path, isInPlan, args: path === null && !isAll ? node.arguments : node.arguments.slice(1), fn: enclosingFunction(node) });
  }
  const paramsOf = (fn) => fn.params.length;
  // Whether a function always answers and never hands the request on
  function keeps(fn) {
    if (!isFunction(fn) || paramsOf(fn) > 3 || paramsOf(fn) < 2) return false;
    const [req, res, next] = fn.params.map((p) => p.name ?? '');
    if (/^err|^e$|error/i.test(req)) return false;
    const code = src.getText(fn);
    if (next && new RegExp(`\\b${next}\\b`).test(code.replace(src.getText(fn.params[2]), ''))) return false;
    if (/\bif\b|\?|&&|\bswitch\b/.test(code.replace(/\?\./g, '.')) && !/404|not[\s_-]?found/i.test(code)) return null; // It may answer only sometimes.
    return new RegExp(`\\b${res}\\s*\\.\\s*(?:status|json|send|render|redirect|end|sendFile)`).test(code);
  }
  const ALL = /^(?:\/?\(?\.?\*\)?|\/\*\w*|\/?\{\*\w+\}|\/?\*\w+|\/:\w+\(\.\*\)|\*)$/;
  const parts = (path) => path.split('/').filter(Boolean);
  const isVariable = (p) => /^:\w+$/.test(p);
  // Whether an earlier address takes everything that a later one is made for
  function takes(early, late) {
    if (ALL.test(early)) return true;
    const [a, b] = [parts(early), parts(late)];
    return a.length === b.length && a.every((x, i) => x.toLowerCase() === b[i].toLowerCase() || (isVariable(x) && !/[*{(?+]/.test(b[i])));
  }
  function checkOrder() {
    if (project.hasPackage('fastify') && !/express/.test(text)) return;
    const planned = steps.filter((s) => s.isInPlan);
    for (const [i, s] of planned.entries()) {
      const later = planned.slice(i + 1).filter((x) => x.on === s.on && x.fn === s.fn);
      const last = unwrap(s.args.at(-1));
      const fn = functionOf(last);
      const at = (x) => `${x.kind === 'use' ? 'app.use' : x.kind.toUpperCase()} ${x.path ?? ''}`.trim();
      if (s.kind === 'use') {
        if (s.path && s.path !== '/' && !ALL.test(s.path)) continue;
        // (err, req, res) without next: Express only takes a function with four values for an error handler.
        const [e, , , n] = fn?.params ?? [];
        if (fn && fn.params.length === 3 && /^err(?:or)?$/i.test(e.name ?? '')) hit('will-crash', s.node, 'confirmed', 'It has three values, so Express takes it for a normal step', undefined, { severity: 'high', title: 'The error handler gets every request', why: 'Express only knows an error handler by its four values. With three, it runs for every normal request, takes the request for an error, and fails.', fix: 'Add the fourth value, also when you do not use it.', example: "app.use((error, req, res, next) => {\n  console.error(error)\n  res.status(500).json({ message: 'Something went wrong' })\n})" });
        const isErrors = fn?.params.length === 4 && /^_*(?:err|error|e)\b/i.test(e.name ?? '') && n;
        const behind = later.filter((x) => x.kind !== 'use' || /rout|api|controller/i.test(src.getText(x.args.at(-1) ?? x.node)));
        if (isErrors && behind.length) hit('route-never-reached', s.node, 'confirmed', `${behind.length === 1 ? 'One address stands' : `${behind.length} addresses stand`} behind it, from line ${behind[0].node.loc.start.line} on`, undefined, { title: 'Errors never reach the function that should handle them', why: 'Express looks for an error handler behind the place where the error happens. This one stands in front of the addresses, so people see the raw error instead of your message.', fix: 'Move it to the very end, behind all addresses.', example: "app.use('/items', items)\napp.use((error, req, res, next) => { … })" });
        // An error handler may stand behind it: errors go there directly.
        const [next] = later.filter((x) => x.kind !== 'use' || ((x.path || /rout|api|controller|static/i.test(src.getText(x.args.at(-1) ?? x.node))) && !/err/i.test(src.getText(x.args.at(-1) ?? x.node).slice(0, 60))));
        if (s.args.length !== 1 || !fn || !keeps(fn) || !next) continue;
        hit('route-never-reached', s.node, 'confirmed', `It answers every request. What stands behind it never runs, such as line ${next.node.loc.start.line}`);
        continue;
      }
      if (s.path === null || !fn || keeps(fn) === false) continue;
      const isCatchAll = ALL.test(s.path);
      if (isCatchAll && keeps(fn) !== true) continue;
      for (const x of later) {
        if (x.kind === 'use' ? !isCatchAll || s.kind !== 'all' : (x.kind !== s.kind && s.kind !== 'all') || x.path === null) continue;
        if (x.kind !== 'use' && !takes(s.path, x.path)) continue;
        hit('route-never-reached', x.node, 'confirmed', s.path === x.path && x.kind === s.kind ? `Line ${s.node.loc.start.line} has the same address and answers first` : `${at(s)} in line ${s.node.loc.start.line} takes this request first`);
        break;
      }
    }
    // express.json() behind the addresses that need it
    const reads = planned.findIndex((s) => s.kind === 'use' && s.args.length === 1 && /^(?:express|bodyParser)\.json\(/.test(src.getText(s.args[0])));
    for (const s of reads < 0 ? [] : planned.slice(0, reads)) {
      if (!/^(?:post|put|patch|all)$/.test(s.kind) || s.on !== planned[reads].on || s.args.length !== 1) continue;
      const fn = functionOf(s.args[0]);
      if (!fn || !/\breq(?:uest)?\.body\b/.test(src.getText(fn))) continue;
      hit('body-not-read', s.node, 'confirmed', `express.json() only comes in line ${planned[reads].node.loc.start.line}, so "req.body" is empty here`);
      break;
    }
  }

  // ---- Names in an address
  function checkParams(node) {
    const name = calleeName(node) ?? '';
    if (!METHODS.test(name) || node.arguments.length < 2 || !routers.isRouter(receiverOf(node))) return;
    const path = staticString(node.arguments[0]);
    if (!path?.includes(':') || /[*(]/.test(path)) return;
    const known = new Set([...path.matchAll(/:(\w+)/g)].map((m) => m[1]));
    for (const a of node.arguments.slice(1)) {
      const fn = functionOf(a);
      const req = fn?.params[0]?.type === 'Identifier' ? fn.params[0].name : null;
      if (!req || /mergeParams/.test(text)) continue;
      // A function that several addresses use may only need the name of one of them.
      if (a.type === 'Identifier' && (findVariable(a)?.references.filter((r) => r.identifier.parent.type === 'CallExpression').length ?? 0) > 1) continue;
      let wrong = null;
      walk(fn.body, (n) => {
        if (n.type === 'MemberExpression' && !n.computed && pathOf(n)?.length === 3 && pathOf(n)[0] === req && pathOf(n)[1] === 'params' && !known.has(propName(n))) wrong ??= { at: n, name: propName(n) };
        if (n.type === 'VariableDeclarator' && n.id.type === 'ObjectPattern' && src.getText(n.init ?? n.id) === `${req}.params`) for (const p of n.id.properties) if (p.type === 'Property' && keyName(p) && !known.has(keyName(p))) wrong ??= { at: p, name: keyName(p) };
        return !wrong;
      });
      if (wrong) hit('wrong-param', wrong.at, 'confirmed', `The address ${shorten(path, 50)} has no "${shorten(wrong.name, 30)}"`);
    }
  }

  return {
    'VariableDeclarator'(node) {
      if (!node.init || !isServer) return;
      const list = listFrom(node);
      if (list) checkList(list);
      checkUpdate(node);
    },
    'BinaryExpression'(node) {
      checkNumber(node);
      if (isServer) checkHash(node);
    },
    'CallExpression'(node) {
      if (!isServer) return;
      checkComparing(node);
      checkHashInQuery(node);
      checkCallback(node);
      checkParams(node);
      remember(node);
    },
    'Program:exit'() {
      if (isServer && steps.length > 1) checkOrder();
    },
  };
}
