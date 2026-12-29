// Small slips that no tool complains about: the code runs, but a part of the app never works.
import { choiceNote, isListOfLetters } from '../text/choices.js';
import { ancestor, calleeName, enclosingFunction, isFunction, isTrue, keyName, pathOf, propName, receiverOf, shorten, staticString, unwrap, walk } from './ast.js';

const BUSY = /(?:loading|submitting|saving|pending|busy|processing|uploading|sending|updating|deleting|creating|fetching|logging_?in|signing_?(?:in|up)|registering)$/i;
const REQUEST = /\bawait\b|\bfetch\s*\(|\baxios\b|\.then\(/;
const ESCAPE = /[$.*+?^{}()|[\]\\]/g;
const word = (name) => name.replace(ESCAPE, '\\$&');

// Everything that a field of a model can be told
const MODEL_SETTINGS = {
  mongoose: `type required default select validate get set alias immutable transform index unique sparse text lowercase uppercase trim match enum minLength maxLength minlength maxlength
    populate min max expires ref refPath of auto autopopulate timestamps _id excludeIndexes strict strictQuery cast localField foreignField justOne options count description message subtype castNonArrays
    required_error nullable label comment example`.split(/\s+/),
  sequelize: 'type allowNull defaultValue field unique primaryKey autoIncrement autoIncrementIdentity comment references onUpdate onDelete validate values get set'.split(' '),
};
// Known slips, with the right name: also those that are too far away to be found by counting letters.
const KNOWN_SLIPS = { __proto__: null, require: 'required', requires: 'required', defaults: 'default', enums: 'enum', reference: 'ref', references: 'ref', refs: 'ref', selected: 'select', lowercased: 'lowercase', uppercased: 'uppercase', trimmed: 'trim', null: 'allowNull', isRequired: 'required' };
// The answer of fetch() has only these parts.
const FETCH_PARTS = new Set('ok status statusText headers url redirected type body bodyUsed clone json text blob arrayBuffer bytes formData then catch finally error'.split(' '));
const MAKES_NEW = /^(?:Date\.now|uuid|uuidv\d|v\d|nanoid|cuid|createId|ulid|shortid|shortid\.generate|Math\.random|(?:crypto\.)?randomUUID|moment|dayjs|(?:Date|moment|dayjs)\(\)\.\w+|new\s)$/;

// How many letters have to change to make one word from the other, up to 2.
function lettersApart(a, b) {
  if (Math.abs(a.length - b.length) > 2) return 3;
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(next[j - 1] + 1, row[j] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    row = next;
  }
  return row[b.length];
}
function meant(key, kind) {
  const known = MODEL_SETTINGS[kind];
  if (known.includes(key)) return null;
  if (KNOWN_SLIPS[key] && known.includes(KNOWN_SLIPS[key])) return KNOWN_SLIPS[key];
  const low = key.toLowerCase();
  return known.find((k) => k.toLowerCase() === low) ?? (key.length > 4 ? known.find((k) => k.length > 4 && lettersApart(low, k.toLowerCase()) <= (k.length > 6 ? 2 : 1)) : undefined) ?? null;
}

export function slipRules({ src, taint, hit, project, file, text }) {
  const { findVariable, importOf } = taint;
  const definition = (id) => findVariable(id)?.defs?.[0] ?? null;

  // --- "Loading" is switched on, and nothing switches it off when the request fails ---
  // What switches it on: setLoading(true), loading.value = true, this.loading = true, set({ isLoading: true }), button.disabled = true
  function switchedOn(node) {
    if (node.type === 'CallExpression') {
      const name = calleeName(node) ?? '';
      if (/^set[A-Z]/.test(name) && BUSY.test(name) && node.arguments.length === 1 && isTrue(node.arguments[0])) {
        const state = `${name[3].toLowerCase()}${name.slice(4)}`;
        const setter = unwrap(node.callee).type === 'Identifier' ? definition(unwrap(node.callee)) : null;
        const own = setter?.type === 'Variable' && setter.node.id.type === 'ArrayPattern' ? setter.node.id.elements[0]?.name : null;
        return { state: own ?? state, off: String.raw`\b${word(name)}\((?!\s*true\b)` };
      }
      if (/^(?:set|setState|patchState|\$patch)$/.test(name)) {
        const given = unwrap(node.arguments[0]);
        const p = given?.type === 'ObjectExpression' && given.properties.find((x) => x.type === 'Property' && BUSY.test(keyName(x) ?? '') && isTrue(x.value));
        return p ? { state: keyName(p), off: String.raw`\b${word(keyName(p))}\s*:(?!\s*true\b)` } : null;
      }
      return null;
    }
    if (node.operator !== '=' || !isTrue(node.right)) return null;
    const path = pathOf(node.left);
    if (!path || path.length < 2) return null;
    const name = path.at(-1) === 'value' ? path.at(-2) : path.at(-1);
    if (path.at(-1) === 'disabled' && path.length === 2 && /b(?:u?tn?|utton)|submit|send/i.test(path[0])) return { state: path[0], isButton: true, off: String.raw`\b${word(path[0])}\.(?:disabled\s*=(?!\s*true\b)|removeAttribute\(\s*["']disabled)` };
    return BUSY.test(name) ? { state: name, off: String.raw`\b${word(path.slice(-2).join('.'))}\s*=(?!=|\s*true\b)` } : null;
  }

  // Whether a piece of code switches it off, also through a function of this file that it calls.
  function switchesOff(node, off, depth = 0) {
    if (!node) return false;
    if (new RegExp(off).test(src.getText(node))) return true;
    let isOff = false;
    if (depth < 2) walk(node, (n) => {
      if (isOff || n.type !== 'CallExpression' || unwrap(n.callee)?.type !== 'Identifier') return !isOff;
      const def = definition(unwrap(n.callee));
      const fn = def?.type === 'FunctionName' ? def.node : def?.type === 'Variable' ? unwrap(def.node.init) : null;
      const body = isFunction(fn) ? fn : fn?.type === 'CallExpression' && isFunction(fn.arguments[0]) ? fn.arguments[0] : null; // useCallback(() => …)
      if (body && body !== enclosingFunction(n)) isOff = switchesOff(body.body, off, depth + 1);
      return !isOff;
    });
    return isOff;
  }
  // onClose(), navigate('/'): the button goes away with its page.
  const GOES_AWAY = /\b(?:on)?(?:[cC]lose|[dD]ismiss|[hH]ide|[cC]ancel|[fF]inish|[dD]one|[bB]ack)\w*\(|\bnavigate\w*\(|\b(?:router|history|navigation|Router)\.\w+\(|\blocation\b|\breload\(/;
  const leaves = (block) => block.body.some((s) => /^(?:Return|Throw)Statement$/.test(s.type));

  function checkBusy(node) {
    const on = switchedOn(node);
    if (!on) return;
    const fn = enclosingFunction(node);
    if (!fn || fn.body.type !== 'BlockStatement') return;
    // It has to change something that people see.
    if (!on.isButton && !new RegExp(String.raw`(?:disabled|aria-busy|isLoading|loading|spinning|:disabled|v-if|v-show|\*ngIf|\[disabled\])\s*=\s*[{"'][^}"']{0,120}\b${word(on.state)}\b|\b${word(on.state)}(?:\.value|\(\))?\s*(?:\?(?!\.)|&&)|if\s*\(\s*(?:this\.)?${word(on.state)}`).test(text)) return;
    const report = () => hit('stuck-loading', node, 'likely', `"${on.state}" stays on when the request fails`);
    // Up from here: the try around it, or the try that follows it.
    for (let n = node; n && n !== fn; n = n.parent) {
      const list = n.parent?.type === 'BlockStatement' ? n.parent.body : null;
      const tried = n.type === 'TryStatement' ? n : list?.slice(list.indexOf(n) + 1).find((s) => s.type === 'TryStatement' || REQUEST.test(src.getText(s)));
      if (!tried) continue;
      if (tried.type !== 'TryStatement') {
        if (!/\.then\(/.test(src.getText(tried))) continue;
        // axios.get(…).then(…).catch(…)
        const chain = tried.type === 'ExpressionStatement' || tried.type === 'ReturnStatement' ? unwrap(tried.expression ?? tried.argument) : null;
        const links = [];
        for (let c = chain; c?.type === 'CallExpression'; c = unwrap(receiverOf(c))) links.push(c);
        const failed = links.find((c) => calleeName(c) === 'catch');
        if (!failed || !links.some((c) => calleeName(c) === 'then') || links.some((c) => calleeName(c) === 'finally' && switchesOff(c.arguments[0], on.off))) return;
        const after = links.slice(0, links.indexOf(failed)).some((c) => calleeName(c) === 'then' && switchesOff(c.arguments[0], on.off));
        const handler = failed.arguments[0];
        if (!after && isFunction(handler) && !switchesOff(handler.body, on.off) && !GOES_AWAY.test(src.getText(handler.body))) report();
        return;
      }
      if (!tried.handler || !REQUEST.test(src.getText(tried.block)) || (tried === n && node.range[0] > tried.block.range[1])) return;
      if (switchesOff(tried.finalizer, on.off) || switchesOff(tried.handler.body, on.off) || GOES_AWAY.test(src.getText(tried.handler.body)) || (tried.finalizer && GOES_AWAY.test(src.getText(tried.finalizer)))) return;
      const around = tried.parent.type === 'BlockStatement' ? tried.parent.body : [];
      const after = around.slice(around.indexOf(tried) + 1);
      if (!leaves(tried.handler.body) && after.some((s) => switchesOff(s, on.off))) return;
      report();
      return;
    }
  }

  // --- axios and fetch give their answers in different forms ---
  const clientKind = (module) => {
    if (module === 'axios') return 'axios';
    const own = /^[./@~]/.test(module ?? '') ? project.byPath.get(project.resolveImport(file.path, module)?.path)?.text ?? '' : '';
    return /\baxios\.create\(|\bexport\s+default\s+axios\b/.test(own) ? 'axios' : null;
  };
  // api.interceptors.response.use((r) => r.data) changes what everybody gets. (response) => response does not.
  const changesAnswers = project.ask('axios gives something else', (code) => /transformResponse/.test(code)
    || [...code.matchAll(/interceptors\s*\.\s*response\s*\.\s*use\(([^]{0,400})/g)].some((m) => !/^\s*(?:async\s*)?(?:function\s*)?\(?\s*(\w+)\s*(?::[^)=]{0,60})?\)?\s*(?:=>)?\s*(?:\1\b(?!\.)|\{(?:(?!return)[^]){0,300}?return\s+\1\s*[;}\n])/.test(m[1])));
  // The kind of request behind a call: axios.post(…), api.get(…), fetch(…)
  function requestKind(node) {
    const n = unwrap(node?.type === 'AwaitExpression' ? node.argument : node);
    if (n?.type !== 'CallExpression') return null;
    const callee = unwrap(n.callee);
    if (callee.type === 'Identifier' && callee.name === 'fetch') return definition(callee) ? null : 'fetch';
    if (callee.type === 'MemberExpression' && !/^(?:get|post|put|patch|delete|request|head)$/.test(propName(callee) ?? '')) return null;
    const root = callee.type === 'MemberExpression' ? unwrap(callee.object) : callee;
    if (root.type !== 'Identifier') return null;
    const def = definition(root);
    if (!def) return root.name === 'axios' ? 'axios' : null; // Loaded by a <script>
    if (def.type === 'Variable' && /^axios\.create\(/.test(def.node.init ? src.getText(def.node.init) : '')) return 'axios';
    return clientKind(importOf(root)?.module);
  }
  function checkAnswer(id, kind) {
    if (id?.type !== 'Identifier' || !kind || (kind === 'axios' && changesAnswers)) return;
    const v = findVariable(id);
    if (!v || v.references.filter((r) => r.isWrite()).length > 1) return;
    for (const r of v.references) {
      const m = r.identifier.parent;
      if (m.type !== 'MemberExpression' || m.object !== r.identifier) continue;
      const name = propName(m);
      if (kind === 'axios' && name === 'ok') return void hit('answer-read-wrong', m, 'confirmed', 'The answer of axios has no "ok", so this is never true. axios stops with an error by itself when a request fails');
      if (kind === 'axios' && name === 'json' && m.parent.type === 'CallExpression') return void hit('answer-read-wrong', m, 'confirmed', 'axios has already read the answer, so there is no json(). It is in "data"');
      if (kind === 'fetch' && name && !m.computed && !FETCH_PARTS.has(name) && !(m.parent.type === 'AssignmentExpression' && m.parent.left === m)) return void hit('answer-read-wrong', m, 'confirmed', `The answer of fetch has no "${shorten(name, 30)}". Read it first, with await ${id.name}.json()`);
    }
  }

  // --- Fields of a database model ---
  const isSchema = (node) => /^(?:mongoose\.)?Schema$/.test(pathOf(node.callee)?.join('.') ?? '');
  function checkFields(object, kind) {
    for (const p of object?.type === 'ObjectExpression' ? object.properties : []) {
      if (p.type !== 'Property') continue;
      const value = unwrap(p.value);
      for (const v of value?.type === 'ArrayExpression' ? value.elements.map(unwrap) : [value]) {
        if (v?.type !== 'ObjectExpression') continue;
        const own = v.properties.filter((x) => x.type === 'Property');
        const type = own.find((x) => keyName(x) === 'type');
        if (!type || (unwrap(type.value).type === 'ObjectExpression' && kind === 'mongoose' && own.some((x) => unwrap(x.value).type === 'ObjectExpression'))) {
          checkFields(v, kind);
          continue;
        }
        for (const x of own) {
          const name = keyName(x) ?? '';
          const right = meant(name, kind);
          // address: { type: …, require: { type: Boolean } }: a field of its own
          if (right && unwrap(x.value).type !== 'ObjectExpression') hit('setting-misspelled', x, 'confirmed', `"${name}" of the field "${keyName(p)}" does nothing. The right name is "${right}"`);
          else if (/^(?:default|defaultValue)$/.test(name)) checkDefault(x, keyName(p));
        }
      }
    }
  }
  function checkDefault(property, field) {
    const v = unwrap(property.value);
    const isNew = v.type === 'NewExpression' && v.callee.name === 'Date' && !v.arguments.length;
    if (!isNew && !(v.type === 'CallExpression' && !v.arguments.length && MAKES_NEW.test(src.getText(v.callee)))) return;
    const right = isNew || src.getText(v.callee) === 'Date.now' ? 'Date.now, without brackets' : `() => ${src.getText(v)}`;
    hit('value-set-at-start', property, 'confirmed', `"${field}" gets the same value in every entry. Write ${right}`);
  }

  // --- What the login check puts on the request ---
  const login = project.ask('login on the request', (code) => {
    const sets = [...code.matchAll(/\breq(?:uest)?\.(\w+)\s*=(?!=)([^;\n]{1,160})/g)].filter((m) => /decoded|payload|verif|token|\buser\b|\bdata\b|jwt/i.test(m[2]));
    const signed = [...code.matchAll(/\bjwt\.sign\(\s*(\{[^{}]{0,300}\}|[\w.]+)/g)].map((m) => m[1]);
    const isElsewhere = /\bpassport\b|express-jwt|express-session|cookie-session|clerk|auth0|firebase-admin|next-auth|declare\s+(?:global|module)|AuthGuard/.test(code);
    const user = sets.filter((m) => m[1] === 'user').map((m) => m[2].trim());
    return {
      // req.user = decoded, and the login holds { id: … }
      isWhole: user.length > 0 && user.every((v) => /^(?:decoded\w*|payload|verified\w*|jwt\.verify\([^)]*\)(?!\.))(?:\s+as\s+\w+)?$/.test(v)) && signed.length > 0 && signed.every((s) => (s.startsWith('{') ? !/\b_id\b\s*[:,}]/.test(s) : /payload|data$/i.test(s))),
      others: !user.length && !isElsewhere && /jwt\.verify\(/.test(code) ? [...new Set(sets.map((m) => m[1]))].filter((n) => n !== 'user') : [],
    };
  });
  const isLogin = (node) => /^req(?:uest)?\.user$/.test(pathOf(node)?.join('.') ?? '');
  function checkWhole(node) {
    const name = calleeName(node) ?? '';
    if (!login.isWhole || !/^findById/.test(name)) return;
    const given = unwrap(node.arguments[0]);
    const def = given?.type === 'Identifier' ? definition(given) : null;
    const origin = def?.type === 'Variable' && def.node.id.type === 'Identifier' ? unwrap(def.node.init) : given;
    if (origin && isLogin(origin)) hit('login-read-wrong', node, 'likely', `${name}() needs an id, but req.user is the whole login. Use req.user.id`);
  }

  // --- 'ABCD'.includes(req.body.answer) ---
  function checkChoice(node) {
    if (!/^(?:includes|indexOf|search)$/.test(calleeName(node) ?? '') || node.arguments.length !== 1) return;
    const list = staticString(receiverOf(node));
    const asked = unwrap(node.arguments[0]);
    if (list === null || !isListOfLetters(list) || !/^(?:Identifier|MemberExpression)$/.test(asked.type) || !taint.taintOf(asked)) return;
    if (asked.type === 'Identifier' && definition(asked)?.type === 'Parameter') return; // One letter after the other: [...name].filter((c) => 'aeiou'.includes(c))
    const around = src.getText(enclosingFunction(node) ?? node);
    if (new RegExp(`${word(src.getText(asked))}\\??\\.length\\b`).test(around)) return;
    hit('broken-logic', node, 'likely', choiceNote(list, (letters) => `[${letters}]`));
  }

  return {
    'CallExpression'(node) {
      checkBusy(node);
      checkWhole(node);
      checkChoice(node);
      const name = calleeName(node) ?? '';
      if (name === 'then' && isFunction(node.arguments[0])) checkAnswer(node.arguments[0].params[0], requestKind(receiverOf(node)));
      if (isSchema(node)) checkFields(unwrap(node.arguments[0]), 'mongoose'); // Works without "new" too.
      // db.define('User', { … }), User.init({ … }, { sequelize })
      if ((name === 'define' && staticString(node.arguments[0]) !== null) || (name === 'init' && /sequelize/.test(src.getText(node.arguments[1] ?? node)))) checkFields(unwrap(node.arguments[name === 'define' ? 1 : 0]), 'sequelize');
    },
    'NewExpression'(node) {
      if (isSchema(node)) checkFields(unwrap(node.arguments[0]), 'mongoose');
    },
    'AssignmentExpression': checkBusy,
    'VariableDeclarator'(node) {
      if (node.init?.type === 'AwaitExpression') checkAnswer(node.id, requestKind(node.init));
    },
    'MemberExpression'(node) {
      if (!login.others.length || !isLogin(node.object) || !/^(?:_?id|userId|email|role|name|username)$/.test(propName(node) ?? '')) return;
      if (ancestor(node, (n) => n.type === 'IfStatement' && /req\.user\b/.test(src.getText(n.test)), isFunction)) return;
      login.told ??= new Set();
      if (login.told.has(file.path)) return;
      login.told.add(file.path);
      hit('login-read-wrong', node, 'likely', `Nothing puts "user" on the request. The login check fills req.${login.others[0]}`);
    },
  };
}
