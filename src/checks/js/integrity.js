// Data that is trusted without protection: weak encryption, cookies that say who someone is, and copies that change every object.
import { calleeName, codeOf, enclosingFunction, functionName, getProp, isTrue, pathOf, propName, receiverOf, staticString, unwrap, walk } from './ast.js';
import { isWeakCipher, unsignedCookie } from '../secret-shapes.js';

const GUARDED = /__proto__|['"]constructor['"]|['"]prototype['"]|Object\.create\(\s*null\s*\)|new Map\(/;
const LODASH_COPY = /^(merge|mergeWith|defaultsDeep|set|setWith|zipObjectDeep)$/;

export function integrityRules({ src, taint, hit, side, file, project }) {
  const { importOf, taintOf, isChecked, findVariable, named } = taint;

  // The call that a name is given to, or whose function is taken from it: fill(name) and name.fill().
  const callAround = (id) => (id.parent.type === 'MemberExpression' && id.parent.object === id ? id.parent.parent : id.parent);

  // --- Encryption ---
  const isFixedBytes = (node, depth = 0) => {
    const n = unwrap(node);
    if (!n || depth > 3) return false;
    if (staticString(n) !== null) return true;
    if (n.type === 'Identifier') {
      const v = findVariable(n);
      // Buffer.alloc(12) that is filled with random bytes on the next line.
      const isFilled = v?.references.some((r) => /^(randomFill(Sync)?|getRandomValues|fill|copy|write\w*|set)$/.test(calleeName(callAround(r.identifier)) ?? ''));
      return !isFilled && isFixedBytes(v?.defs[0]?.node?.init, depth + 1);
    }
    return n.type === 'CallExpression' && /^Buffer\.(alloc|from)$|\.enc\.\w+\.parse$/.test(src.getText(n.callee)) && (/alloc$/.test(src.getText(n.callee)) || isFixedBytes(n.arguments[0], depth + 1));
  };

  function checkCipher(node, name) {
    const path = pathOf(node.callee) ?? [];
    if (name === 'createCipher' && (importOf(node.callee)?.module === 'crypto' || path[0] === 'crypto')) hit('weak-encryption', node, 'confirmed', 'createCipher() makes the key in a weak way. Newer versions of Node.js no longer have it');
    if (name === 'createCipheriv') {
      const kind = staticString(node.arguments[0]);
      if (kind && isWeakCipher(kind)) hit('weak-encryption', node, 'confirmed', `Uses ${kind}`);
      else if (isFixedBytes(node.arguments[2])) hit('weak-encryption', node, 'likely', 'The starting value (IV) is the same every time');
    }
    if (path.includes('CryptoJS') || /^crypto-?js/i.test(importOf(node.callee)?.module ?? '')) {
      const kind = path.find((p) => /^(DES|TripleDES|RC4|RC4Drop|Rabbit|RabbitLegacy|Blowfish)$/.test(p));
      const mode = node.arguments.map((a) => (unwrap(a)?.type === 'ObjectExpression' ? getProp(unwrap(a), 'mode') : null)).find(Boolean);
      if (name === 'encrypt' && kind) hit('weak-encryption', node, 'confirmed', `Uses ${kind}`);
      else if (name === 'encrypt' && mode && /ECB$/.test(src.getText(mode.value))) hit('weak-encryption', node, 'confirmed', 'Uses ECB mode');
    }
  }

  // --- Cookies that say who someone is ---
  function checkWho(node, name) {
    if (side === 'browser' || !/^(cookie|setCookie|set)$/.test(name) || node.arguments.length < 2) return;
    const on = receiverOf(node);
    if (name === 'set' && !/cookies/.test(src.getText(on ?? node.callee))) return;
    const [cookie, value, settings] = /^(c|ctx)$/.test(node.arguments[0]?.name ?? '') ? node.arguments.slice(1) : node.arguments; // Hono: setCookie(c, 'name', value)
    const cookieName = staticString(cookie);
    const v = unwrap(value);
    if (!cookieName || !v || staticString(v) === '' || isTrue(getProp(unwrap(settings), 'signed')?.value)) return;
    if (/^(user_?)?(password|passwd|pwd)$/i.test(cookieName)) {
      hit('password-in-browser-storage', node, 'confirmed', `The "${cookieName}" cookie holds it`);
      return;
    }
    const known = v.type === 'Identifier' ? findVariable(v)?.defs[0]?.node?.init : null;
    const why = unsignedCookie(cookieName, `${src.getText(v)} ${known ? src.getText(known) : ''}`);
    if (!why) return;
    const isRead = new RegExp(`cookies(?:\\.${cookieName}\\b|\\[['"]${cookieName}['"]\\]|(?:\\(\\))?\\.get\\(['"]${cookieName}['"])|getCookie\\(\\w+,\\s*['"]${cookieName}['"]|\\{[^}]*\\b${cookieName}\\b[^}]*\\}\\s*=\\s*req\\.cookies`).test(project.codeText);
    hit('login-cookie-not-signed', node, isRead ? 'likely' : 'potential', why === 'packed' ? `The "${cookieName}" cookie is only packed as text, not signed` : `The "${cookieName}" cookie can be changed in the browser${isRead ? ', and the server believes it' : ''}`);
  }

  // --- Copies that reach the base of every object ---
  function checkLodash(node, name) {
    if (!LODASH_COPY.test(name)) return;
    const from = importOf(node.callee);
    if (!/^lodash(\.|\/|$)/.test(from?.module ?? '') || !project.isOlder('lodash', '4.17.12', file.path)) return;
    const input = node.arguments.slice(1).map((a) => taintOf(a)).find(Boolean);
    if (input) hit('prototype-pollution', node, 'likely', `${named(input)} goes into ${name}() of an old lodash`);
  }

  // function merge(target, source) { for (const key in source) target[key] = … merge(target[key], source[key]) }
  function checkCopy(fn) {
    const [target, source] = fn.params.map((p) => (p.type === 'AssignmentPattern' ? p.left : p));
    if (target?.type !== 'Identifier' || source?.type !== 'Identifier' || fn.body.type !== 'BlockStatement') return;
    const name = functionName(fn);
    const code = codeOf(src, fn);
    if (!name || GUARDED.test(code) || !new RegExp(`\\b${name.replace(/\$/g, '\\$&')}\\(\\s*${target.name}\\s*\\[`).test(code)) return;
    let isCopied = false;
    walk(fn.body, (n) => {
      if (n.type === 'AssignmentExpression' && n.left.type === 'MemberExpression' && n.left.computed && unwrap(n.left.object).name === target.name && unwrap(n.left.property).type === 'Identifier') isCopied = true;
      return !isCopied;
    });
    if (!isCopied) return;
    const input = taintOf(source);
    hit('prototype-pollution', fn, input ? 'likely' : 'potential', input ? `${named(input)} is copied key by key, also a key called "__proto__"` : `${name}() also copies a key called "__proto__"`);
  }

  return {
    'CallExpression'(node) {
      const name = calleeName(node);
      if (!name) return;
      checkCipher(node, name);
      checkWho(node, name);
      checkLodash(node, name);
    },
    'FunctionDeclaration': checkCopy,
    'FunctionExpression': checkCopy,
    'ArrowFunctionExpression': checkCopy,
    // settings[req.body.group][req.body.key] = value
    'AssignmentExpression'(node) {
      const left = unwrap(node.left);
      const inner = left.type === 'MemberExpression' && left.computed ? unwrap(left.object) : null;
      if (inner?.type !== 'MemberExpression' || !inner.computed || propName(inner)) return;
      const [first, second] = [taintOf(inner.property), taintOf(left.property)];
      if (!first || !second || isChecked(inner.property) || isChecked(left.property) || GUARDED.test(codeOf(src, enclosingFunction(node) ?? src.ast))) return;
      hit('prototype-pollution', node, 'likely', `${named(first)} and ${named(second)} choose what is changed`);
    },
  };
}
