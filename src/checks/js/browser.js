// Flaws in code that runs in the visitor's browser.
import { HARMLESS_NAME } from '../secret-shapes.js';
import { calleeName, getProp, isFunction, keyName, pathOf, propName, receiverOf, shorten, staticString, unwrap } from './ast.js';

const LOGIN_NAME = /token|jwt|auth|session|access|refresh/i;
const PASSWORD_NAME = /passw|\bpwd\b/i;
const PRIVATE_SETTING = /(SECRET|PRIVATE|PASSWORD|PASSWD|SERVICE_ROLE|ADMIN_KEY|DATABASE_URL|DB_URL|MONGO|OPENAI|ANTHROPIC|GEMINI|GROQ|SENDGRID|TWILIO_AUTH|AWS_ACCESS)/;
const PUBLIC_PREFIX = /^(VITE_|REACT_APP_|NEXT_PUBLIC_|EXPO_PUBLIC_|VUE_APP_|NUXT_PUBLIC_|PUBLIC_|GATSBY_)/;

const DATABASE = /^(mysql2?(\/promise)?|pg|mongoose|mongodb|sequelize|knex|sqlite3|better-sqlite3|typeorm|@prisma\/client|mssql|oracledb|cassandra-driver)$/;

export function browserRules({ src, taint, hit, side, file, text, project }) {
  const { taintOf, isFixed, isCleaner, isChecked, isClean, pieces, findVariable, importOf, putInto } = taint;

  // Text that ends up as HTML: a visitor's value is worst, any other changing value still needs a look.
  function checkHtml(value, node, where) {
    const changing = [];
    let isAware = false; // Something in this text is cleaned, so its writer thought about it.
    const collect = (v, depth = 0, before = '') => {
      const n = unwrap(v);
      if (!n || depth > 6) return;
      if (n.type === 'ConditionalExpression') {
        collect(n.consequent, depth + 1, before);
        collect(n.alternate, depth + 1, before);
        return;
      }
      if (n.type === 'LogicalExpression') {
        if (n.operator !== '&&') collect(n.left, depth + 1, before);
        collect(n.right, depth + 1, before);
        return;
      }
      const call = n.type === 'CallExpression' ? n : null;
      const name = calleeName(call);
      if (name === 'join') {
        const list = unwrap(receiverOf(call));
        const variable = list?.type === 'Identifier' ? findVariable(list) : null;
        const added = variable?.defs[0]?.node.init?.type === 'ArrayExpression' ? variable.references.flatMap((r) => putInto(r.identifier)) : [];
        if (!added.length) return void collect(list, depth + 1);
        for (const piece of added) collect(piece, depth + 1);
        return;
      }
      if (name === 'map') {
        const fn = unwrap(call.arguments[0]);
        if (!isFunction(fn)) return;
        if (fn.body.type !== 'BlockStatement') collect(fn.body, depth + 1);
        else for (const s of fn.body.body) if (s.type === 'ReturnStatement' && s.argument) collect(s.argument, depth + 1);
        return;
      }
      if (n.type === 'TemplateLiteral' || (n.type === 'BinaryExpression' && n.operator === '+')) {
        let text = before;
        for (const p of pieces(n)) {
          if (p.node) collect(p.node, depth + 1, text);
          text += p.text ?? 'x';
        }
        return;
      }
      if (isFixed(n) ? isCleaner(n) : isClean(n, 'page', before)) isAware = true;
      else if (!isFixed(n)) changing.push(n);
    };
    collect(value);
    if (!changing.length) return;
    const bad = changing.find((c) => taintOf(c) && !isChecked(c));
    if (bad) hit('xss-from-input', node, 'likely', `${taintOf(bad).from} is put into ${where}`);
    else hit('html-from-variable', node, isAware ? 'potential' : 'likely', `${shorten(src.getText(changing[0]), 40)} is put into ${where}${isAware ? ', next to values that are cleaned' : ''}`);
  }

  // AsyncStorage is the storage of React Native: a file on the phone.
  function checkStorage(name, node, isPhone, isPassword = PASSWORD_NAME.test(name)) {
    const note = isPhone ? `Saved as "${name}". AsyncStorage is an ordinary file. Use expo-secure-store or react-native-keychain` : `Saved as "${name}"`;
    if (isPassword) hit(isPhone ? 'phone-password-stored' : 'password-in-browser-storage', node, 'confirmed', note);
    else if (LOGIN_NAME.test(name) && !/csrf|xsrf|author/i.test(name)) hit(isPhone ? 'phone-token-stored' : 'token-in-browser-storage', node, 'confirmed', note);
  }

  const isStorage = (node) => /^(localStorage|sessionStorage|AsyncStorage)$/.test(pathOf(node)?.at(-1) ?? '');

  // Asks the words of the program itself. An example of a page that only stands in quotes says nothing about this file.
  const isPage = () => side === 'browser' || src.ast.tokens.some(({ value }, i, all) => /^['"]react-dom\/client['"]$/.test(value) || (/^(?:useState|useEffect|createRoot)$/.test(value) && /^[(<]$/.test(all[i + 1]?.value)));

  function checkImport(module, node) {
    if (DATABASE.test(module) && isPage()) hit('database-in-browser-code', node, 'likely', `Uses ${module}`);
    if (module === 'moment') hit('whole-library', node, 'likely', 'moment is large and no longer developed. Day.js and date-fns are smaller');
  }

  return {
    'ImportDeclaration'(node) {
      const module = node.source.value;
      const names = src.getDeclaredVariables(node);
      if (node.importKind === 'type' || (names.length && names.every((v) => v.references.length && v.references.every((r) => r.isValueReference === false)))) return; // Types are gone before the code runs.
      checkImport(module, node);
      if (module === 'lodash' || module === 'underscore') hit('whole-library', node, 'confirmed', `All of ${module} is loaded`);
      if (/^(@mui\/icons-material|react-icons|@ant-design\/icons|lucide-react|date-fns|three)$/.test(module) && node.specifiers.some((s) => s.type === 'ImportNamespaceSpecifier') && module !== 'three') hit('whole-library', node, 'likely', `Everything in ${module} is loaded`);
    },
    'AssignmentExpression'(node) {
      const left = unwrap(node.left);
      if (left.type !== 'MemberExpression') return;
      const name = propName(left);
      const path = pathOf(left) ?? [];
      if (/^(innerHTML|outerHTML|srcdoc)$/.test(name ?? '')) checkHtml(node.right, node, name);
      if (side !== 'server' && (name === 'href' ? path.at(-2) === 'location' : name === 'location' && /^(window|document|self|top)$/.test(path[0]))) checkMove(node.right, node);
      if (isStorage(left.object) && name) checkStorage(name, node);
      if (path.join('.') === 'document.cookie') {
        const cookie = /^\s*([\w.-]+)=/.exec(pieces(node.right)[0]?.text ?? '')?.[1];
        if (cookie && LOGIN_NAME.test(cookie) && !/csrf|xsrf/i.test(cookie)) hit('weak-login-cookie', node, 'confirmed', `"${cookie}" is set by a script, so scripts can read it`);
      }
    },
    'CallExpression'(node) {
      const name = calleeName(node);
      const on = receiverOf(node);
      const path = pathOf(node.callee) ?? [];
      if (path.join('.') === 'document.write' || path.join('.') === 'document.writeln') checkHtml(node.arguments[0], node, 'the page');
      if (name === 'insertAdjacentHTML') checkHtml(node.arguments[1], node, 'the page');
      if (name === 'execCommand' && /^insertHTML$/i.test(staticString(node.arguments[0]) ?? '') && node.arguments[2]) checkHtml(node.arguments[2], node, 'the page');
      if (/^(html|append|prepend|after|before)$/.test(name ?? '') && node.arguments.length === 1 && on && isJquery(on)) {
        const arg = unwrap(node.arguments[0]);
        const isMarkup = name === 'html' || pieces(arg).some((p) => /<[a-z]/i.test(p.text ?? ''));
        if (isMarkup && !isFunction(arg)) checkHtml(arg, node, 'the page');
      }
      if (name === 'bypassSecurityTrustHtml') checkHtml(node.arguments[0], node, 'the page without Angular cleaning it');
      if (/^(assign|replace|open)$/.test(name ?? '') && /^(location|window)$/.test(path.at(-2) ?? '') && !(name === 'open' && path.at(-2) === 'location')) checkMove(node.arguments[0], node);
      if (/^(setItem|setItemAsync)$/.test(name ?? '') && on && isStorage(on)) {
        const key = pieces(node.arguments[0]).map((p) => p.text ?? '').join('') || (pathOf(node.arguments[0])?.at(-1) ?? '');
        const value = node.arguments[1] ? src.getText(node.arguments[1]) : '';
        const isPassword = PASSWORD_NAME.test(key) || (/\bpassword\b/i.test(value) && !/password[A-Z_]*(reset|changed|visible)/i.test(value));
        checkStorage(isPassword ? shorten(key, 30) : key, node, pathOf(on)?.at(-1) === 'AsyncStorage', isPassword);
      }
      if (name === 'set' && importOf(on ?? node.callee)?.module === 'js-cookie') {
        const key = staticString(node.arguments[0]) ?? '';
        if (LOGIN_NAME.test(key) && !/csrf|xsrf/i.test(key)) hit('weak-login-cookie', node, 'confirmed', `"${key}" is set by a script, so scripts can read it`);
      }
      if (name === 'addEventListener' && staticString(node.arguments[0]) === 'message' && (!on || /^(window|self|globalThis)$/.test(path[0])) && !isWorker()) checkMessages(node.arguments[1], node);
      if (/^(fetch|get|post|put|patch|delete|request)$/.test(name ?? '') && (name === 'fetch' || path[0] === 'axios' || importOf(node.callee)?.module === 'axios')) {
        const address = pieces(node.arguments[0]).map((p) => p.text ?? '').join('');
        if (/[?&](password|passwd|pwd|pass)=/i.test(address)) hit('password-in-address', node, 'confirmed');
        if (!project.hasPackage('react-native') && /^http:\/\/(?!localhost|127\.|0\.0\.0\.0|10\.|192\.168\.)[\w.-]+\.\w+/.test(address)) hit('site-mixed-content', node, 'likely', `${/^http:\/\/[^/]+/.exec(address)[0]} is not encrypted`);
      }
    },
    // React.createElement('p', { dangerouslySetInnerHTML: { __html: text } })
    'Property'(node) {
      if (keyName(node) !== 'dangerouslySetInnerHTML' || node.parent.type !== 'ObjectExpression') return;
      const html = getProp(node.value, '__html');
      if (html) checkHtml(html.value, node, 'the page');
    },
    'JSXAttribute'(node) {
      if (node.name.name !== 'dangerouslySetInnerHTML') return;
      const html = getProp(node.value?.expression, '__html');
      if (html) checkHtml(html.value, node, 'the page');
      else if (node.value?.expression && !isFixed(node.value.expression)) hit('html-from-variable', node, 'potential', `${shorten(src.getText(node.value.expression), 40)} is put into the page`);
    },
    'MemberExpression'(node) {
      const path = pathOf(node);
      const name = path?.join('.').startsWith('import.meta.env.') || path?.join('.').startsWith('process.env.') ? path.at(-1) : null;
      if (name && PUBLIC_PREFIX.test(name) && PRIVATE_SETTING.test(name) && !HARMLESS_NAME.test(name)) hit('secret-in-public-setting', node, 'confirmed', `${name} ends up in the page`);
    },
    'MetaProperty'(node) {
      // import.meta.env.X: pathOf() stops at import.meta, so read the names from here.
      const env = node.parent;
      const setting = env?.parent;
      if (env?.type !== 'MemberExpression' || propName(env) !== 'env' || setting?.type !== 'MemberExpression') return;
      const name = propName(setting);
      if (name && PUBLIC_PREFIX.test(name) && PRIVATE_SETTING.test(name) && !HARMLESS_NAME.test(name)) hit('secret-in-public-setting', setting, 'confirmed', `${name} ends up in the page`);
    },
  };

  // A worker only gets messages from the page that started it.
  function isWorker() {
    return /WorkerGlobalScope|importScripts|self\.registration|skipWaiting/.test(text) || (/worker/i.test(file.path) && !/\b(?:window|document)\./.test(text));
  }

  function isJquery(node) {
    let n = unwrap(node);
    while (n?.type === 'CallExpression' && n.callee.type === 'MemberExpression') n = unwrap(n.callee.object);
    if (n?.type === 'CallExpression') return /^(\$|jQuery)$/.test(n.callee.name ?? '');
    return n?.type === 'Identifier' && n.name.startsWith('$');
  }

  function checkMove(value, node) {
    if (!value) return;
    const parts = pieces(value);
    const at = parts.findIndex((p) => p.node && taintOf(p.node));
    if (at < 0) return;
    const before = parts.slice(0, at);
    if (before.some((p) => p.node) || /^https?:\/\/[^/]+\/|^[/?#.]|^mailto:|^tel:/.test(before.map((p) => p.text).join(''))) return;
    const t = taintOf(parts[at].node);
    if (/location\.(?:pathname|href)(?:\.(?:href|pathname|origin))?$/.test(t.from) || isChecked(parts[at].node, 'redirect')) return;
    hit('open-redirect', node, 'likely', `${t.from} decides where visitors are sent`);
  }

  function checkMessages(listener, node) {
    let fn = unwrap(listener);
    if (fn?.type === 'Identifier') {
      const def = findVariable(fn)?.defs[0];
      fn = def?.type === 'FunctionName' ? def.node : unwrap(def?.node?.init);
    }
    if (!isFunction(fn)) return;
    const code = src.getText(fn);
    if (/\.origin\b|\.source\b|\borigin\b/.test(code) || keyName(fn.params[0]) === 'origin') return;
    if (/\.data\b|\{\s*data/.test(code)) hit('message-any-origin', node, 'likely');
  }
}
