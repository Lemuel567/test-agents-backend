// Flaws that matter wherever the code runs: secrets, logins written into code, fixed addresses.
import { ancestor, calleeName, isFunction, keyName, pathOf, propName, receiverOf, shorten, staticString, unwrap } from './ast.js';
import { KEY_PATTERNS } from '../../engine/mask.js';
import { COLUMN_NAME, isDefaultSecret, isSearchPattern, looksLikeSecret, SECRET_FIELD } from '../secret-shapes.js';
import { slowPart } from '../slow-pattern.js';

const PASSWORD = /^(user_?|new_?|plain_?|raw_?|stored_?|saved_?|entered_?|input_?|admin_?)?(password|passwd|pwd|pass)$/i;
const USER_FIELD = /^(user_?name|user|email|login|admin|role)$/i;

// Settings of build tools, and scripts that only run on the computers of the developers
const TOOLS = /(^|\/)(vite|webpack|rollup|jest|vitest|cypress|playwright|babel|eslint|next|nuxt|tailwind|postcss|craco|gulpfile|gruntfile|setupProxy|knexfile|drizzle)[\w.-]*\.\w+$|\.config\.\w+$|(^|\/)environment\.(?:dev|development|local|e2e|test)\.ts$|(^|\/)(scripts?|seeds?|seeders?|migrations?|dev)\//i;
export const isTool = (path) => TOOLS.test(path);
// Angular puts environment.prod.ts in the place of environment.ts when it builds the real app.
// The settings of the tools that run the tests
const FOR_TESTS = /(?:^|\/)(?:(?:vitest|jest|playwright|cypress|karma|wdio|nightwatch)[\w.-]*\.(?:config|conf|setup|workspace)|(?:jest|vitest|tests?)[-_.]?(?:setup|env)|setup-?(?:tests?|jest|vitest))\.[cm]?[jt]sx?$/i;
const hasOtherSettings = (file, project) => /(^|\/)environment\.ts$/.test(file.path) && ['prod', 'production'].some((name) => project.paths.has(file.path.replace(/\.ts$/, `.${name}.ts`)));

export function commonRules({ src, taint, hit, side, file, text, project }) {
  const { importOf, findVariable, isFixed, taintOf, named } = taint;
  const last = (node) => pathOf(node)?.at(-1) ?? '';
  // password.value, document.getElementById('password').value and $('#password').val(): the name of the field
  function fieldOf(node) {
    const n = unwrap(node);
    const on = unwrap(n.type === 'CallExpression' ? receiverOf(n) : n.object);
    if (on?.type === 'Identifier') return on.name.replace(/(?:_?(?:input|field|box|el|element))$/i, '');
    const name = on?.type === 'CallExpression' ? staticString(on.arguments[0]) ?? '' : propName(on) ?? '';
    return /type\s*=\s*["']?password/i.test(name) ? 'password' : name.replace(/^.*[#.\s]/, '').replace(/-/g, '_').replace(/_?(?:input|field|box)$/i, '');
  }
  const isDevFile = isTool(file.path) || hasOtherSettings(file, project);
  const isForTests = FOR_TESTS.test(file.path);

  // The keys of known services are looked for in all files. That check also knows which of them may be public, such as the one of Firebase.
  const isKnownKey = (value) => KEY_PATTERNS.some(({ re }) => new RegExp(re.source, re.flags.replace('g', '')).test(value));

  // Such as { secret: 'the key, password or code that opens the door, kept away from everyone else' }
  const isExplanation = (value) => /,\s/.test(value) && value.trim().split(/\s+/).length > 9;

  function reportSecret(name, value, node) {
    if (isKnownKey(value) || isForTests || isExplanation(value)) return;
    // A signing key is unsafe in code even when it reads like a placeholder, because it is the one in use.
    const signing = /^(jwt|cookie|session|token|auth|app|access|refresh)?_?(token)?_?secret(_?key)?$/i.test(name) && value.length > 2 && !/^[A-Z][A-Z0-9_]+$|^\$|\{\{/.test(value) && !COLUMN_NAME.test(value) && value !== name && !isSearchPattern(value) && !file.isExample;
    if (!signing && (!SECRET_FIELD.test(name) || !looksLikeSecret(value, name))) return;
    hit('hardcoded-secret', node, 'likely', `The value of "${name}" is written out`, [value]);
  }

  // Whether text is only a fallback for a setting, or something shown to people.
  function isFallback(node) {
    let child = node;
    for (let n = node.parent; n && !isFunction(n) && !/Statement$/.test(n.type); child = n, n = n.parent) {
      if (n.type === 'LogicalExpression' && n.right === child) return true;
      if (n.type === 'ConditionalExpression' && n.test !== child) return true;
      if (n.type === 'AssignmentPattern' && n.right === child) return true;
      if (n.type === 'BinaryExpression' && /^[!=]=/.test(n.operator)) return true;
      if (n.type === 'CallExpression' && n.callee !== child) {
        const name = calleeName(n);
        if (/^(log|info|warn|error|debug|includes|startsWith|indexOf|test|match|print|getenv|env|default)$/.test(name ?? '')) return true;
      }
    }
    const statement = ancestor(node, (n) => n.type === 'IfStatement');
    return Boolean(statement && /NODE_ENV|DEV|localhost|hostname|development/i.test(src.getText(statement.test)));
  }

  function checkLocalhost(value, node) {
    const m = /^(https?|wss?|mongodb|postgres(?:ql)?|mysql|redis|amqp):\/\/(?:[^@/\s]*@)?(localhost|127\.0\.0\.1)(:\d+)?/i.exec(value);
    if (!m || file.isTest || file.isExample || isDevFile || isFallback(node)) return;
    if (/address\(\)\.port/.test(src.getText(node))) return; // A helper that this program starts for itself.
    if (node.parent.type === 'NewExpression' && node.parent.callee.name === 'URL' && node.parent.arguments[1] === node) return; // Only helps to take another address apart.
    const property = node.parent.type === 'Property' ? keyName(node.parent) : node.parent.type === 'ArrayExpression' ? keyName(node.parent.parent) : null;
    if (/origin/i.test(property ?? '')) {
      if (node.parent.type === 'ArrayExpression' && node.parent.elements.length > 1) return;
      hit('hardcoded-localhost', node, 'likely', `Only ${m[0]} may connect`);
      return;
    }
    const isWeb = /^(http|ws)/i.test(m[1]);
    if (isWeb && side === 'server' && !/fetch|axios|baseURL|url/i.test(src.getText(node.parent).slice(0, 80))) return;
    hit('hardcoded-localhost', node, isWeb ? 'confirmed' : 'likely', isWeb ? `Uses ${m[0]}` : 'The database address points to your own computer');
  }

  return {
    'Literal'(node) {
      if (node.regex) checkPattern(node.regex.pattern, node.regex.flags, node);
      if (typeof node.value === 'string' && node.value.length > 12 && node.value.length < 300) checkLocalhost(node.value, node);
    },
    'TemplateLiteral'(node) {
      const start = node.quasis[0].value.cooked ?? '';
      if (start.length > 12) checkLocalhost(start, node);
    },
    'VariableDeclarator'(node) {
      const name = node.id.type === 'Identifier' ? node.id.name : null;
      if (!name || !node.init) return;
      const value = staticString(node.init);
      if (value !== null) reportSecret(name, value, node);
    },
    'AssignmentExpression'(node) {
      const name = last(node.left);
      const value = staticString(node.right);
      if (value !== null) reportSecret(name, value, node);
    },
    'Property'(node) {
      const name = keyName(node);
      if (!name || node.parent.type !== 'ObjectExpression') return;
      const value = staticString(node.value);
      if (value !== null) {
        const call = node.parent.parent?.type === 'CallExpression' ? node.parent.parent : null;
        const isSession = name === 'secret' && call && /session/i.test(calleeName(call) ?? '');
        if (isSession && value) hit('hardcoded-secret', node, 'confirmed', 'The key that protects sessions is written out', [value]);
        // The search box of a documentation site sends this key along, so it is made to be public: algolia: { appId, apiKey, indexName }
        else if (name !== 'apiKey' || !['appId', 'indexName'].every((n) => node.parent.properties.some((p) => p.type === 'Property' && keyName(p) === n))) reportSecret(name, value, node);
      }
    },
    'PropertyDefinition'(node) {
      const value = staticString(node.value);
      if (value !== null && keyName(node)) reportSecret(keyName(node), value, node);
    },
    'LogicalExpression'(node) {
      if (node.operator === '&&') return;
      const setting = pathOf(node.left);
      const value = staticString(node.right);
      if (setting?.[0] !== 'process' || setting[1] !== 'env' || !value || value.length < 3) return;
      if (isDefaultSecret(setting.at(-1), value) && !/^(?:\d+[smhd]?|true|false)$/.test(value)) hit('default-secret', node, 'confirmed', `Used when ${setting.at(-1)} is missing`, [value]);
    },
    'BinaryExpression'(node) {
      if (!/^[!=]==?$/.test(node.operator)) return;
      const names = [node.left, node.right].map((n) => (/^val(?:ue)?$/.test(last(n) || (unwrap(n).type === 'CallExpression' ? calleeName(unwrap(n)) ?? '' : propName(unwrap(n)) ?? '')) ? fieldOf(n) : last(n)));
      const texts = [staticString(node.left), staticString(node.right)];
      const at = names.findIndex((n) => PASSWORD.test(n));
      if (at < 0) return;
      const other = texts[1 - at];
      if (other !== null) {
        if (other.length < 3 || /^(text|password|hidden|visible|confirm|required|undefined|string|object)$/i.test(other)) return;
        const test = ancestor(node, (n) => /^(IfStatement|ConditionalExpression|ReturnStatement|VariableDeclarator)$/.test(n.type), isFunction);
        const withUser = test && USER_FIELD.test((src.getText(test).match(/\b(user_?name|user|email|login|admin)\b/i) ?? [''])[0]);
        hit('hardcoded-login', node, side === 'browser' || withUser ? 'confirmed' : 'likely', side === 'browser' ? 'Every visitor can read this in the browser' : undefined, [other]);
        return;
      }
      if (!names.every((n) => PASSWORD.test(n))) return;
      const [left, right] = [unwrap(node.left), unwrap(node.right)];
      if (!isStoredPassword(left) && !isStoredPassword(right)) return;
      if ([left, right].some(wasHashed)) return;
      hit('plain-text-password', node, 'likely', `${shorten(src.getText(node), 60)}`);
    },
    'CallExpression'(node) {
      const name = calleeName(node);
      const from = importOf(node.callee);
      if (from?.module === 'jsonwebtoken' && /^(sign|verify)$/.test(name)) {
        const written = staticString(node.arguments[1]) ? node.arguments[1] : constantOf(node.arguments[1]);
        if (written) hit('hardcoded-secret', written, 'confirmed', 'The key that protects logins is written out', [staticString(written)]);
      } else if (name === 'cookieParser' && staticString(node.arguments[0])) hit('hardcoded-secret', node, 'confirmed', 'The key that protects cookies is written out', [staticString(node.arguments[0])]);
      if (/^(eval|Function)$/.test(name ?? '') && !receiverOf(node)) checkEval(node, node.arguments.at(-1));
      if (/^(setTimeout|setInterval)$/.test(name ?? '') && !receiverOf(node) && /^(TemplateLiteral|BinaryExpression)$/.test(unwrap(node.arguments[0])?.type)) checkEval(node, node.arguments[0]);
    },
    'NewExpression'(node) {
      if (node.callee.name === 'Function') checkEval(node, node.arguments.at(-1));
      if (node.callee.name === 'RegExp' && staticString(node.arguments[0]) !== null) checkPattern(staticString(node.arguments[0]), staticString(node.arguments[1]) ?? '', node);
    },
  };

  function checkPattern(pattern, flags, node) {
    const slow = slowPart(pattern, flags);
    if (slow) hit('slow-pattern', node, side === 'browser' ? 'potential' : 'likely', `The slow part is ${shorten(slow, 60)}${side === 'browser' ? '. In a browser only the page of that visitor freezes' : ''}`);
  }

  // The text that a name is given, as it is written: "abc" for KEY in const KEY = "abc"
  function constantOf(node) {
    const n = unwrap(node);
    if (n?.type !== 'Identifier') return null;
    const def = findVariable(n)?.defs[0];
    return def?.type === 'Variable' && def.node.id.type === 'Identifier' && staticString(def.node.init) ? def.node.init : null;
  }

  function checkEval(node, code) {
    if (!code || staticString(code) !== null) return;
    const t = taintOf(code);
    if (t) hit(t.by ? 'ai-can-run-code' : 'code-from-input', node, 'likely', `${named(t)} is run as code`);
    else if (!isFixed(code)) hit('code-from-text', node, 'likely', `${shorten(src.getText(code), 40)} is run as code`);
  }

  function isStoredPassword(node) {
    if (node?.type !== 'MemberExpression') return false;
    const root = pathOf(node) ?? [];
    return !/^(req|request|form\w*|values|data|body|input\w*|state|props|errors|this|e|event|formik)$/i.test(root[0]) && propName(node) !== null;
  }

  function wasHashed(node) {
    if (node?.type !== 'Identifier') return false;
    const v = findVariable(node);
    return Boolean(v?.references.some((r) => r.isWrite() && r.writeExpr && /hash|md5|sha\d|digest|crypt|argon/i.test(src.getText(r.writeExpr))));
  }
}
