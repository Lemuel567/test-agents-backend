// Passwords of accounts that a script brings to every visitor: a button "Try it as admin", or a form that is filled in from the start.
import { accountTold, isPowerful, isTyped, noteOn } from '../first-accounts/on-pages.js';
import { calleeName, enclosingFunction, keyName, staticString, unwrap, walk } from './ast.js';

const PASSWORD = /^(?:(?:user|login|admin|demo|default|test|initial|guest)_?)?(?:password|passwd|pwd|pass)$/i;
const NAME = /^(?:(?:user|login|admin|demo|default|test|guest)_?)?(?:user_?name|e_?mail(?:_?address)?|user|login|identifier|phone\w*|(?:user|student|employee|staff|matric\w*|reg|roll|index)_?(?:id|no|number)|id)$/i;
const SETTER = /^set(?:Login|User|Admin|Demo|Input|Entered|Form)?(?:Password|Passwd|Pwd|Pass)$/;
const NAME_SETTER = /^set(?:Login|User|Admin|Demo|Input|Entered|Form)?(?:User_?[nN]ame|E?[mM]ail|User|Login|Identifier|Phone\w*|(?:User|Student|Staff|Employee)?I[dD])$/;
const FIELD_SETTER = /^(?:setValue|setFieldValue|patchValue|setField|change)$/;
// Scripts that set up a database run there, and no visitor gets them.
const SETS_UP = /\bdb\.(?:createUser|createCollection|getSiblingDB|auth)\s*\(|\bnew\s+Mongo\s*\(/;
const IS_DEMO = /^(?:demo|guest|trial|visitor)(?![a-z])/i; // Everybody is meant to use this one.
const MADE_UP = /mock|fixture|sample|dummy|fake|stor(?:y|ies)|playground|example/i;

export function givenAwayRules({ src, hit, file }) {
  if (SETS_UP.test(src.text)) return {};
  const told = new Set();
  const report = (node, value, name, where) => {
    const line = node.loc.start.line;
    if (told.has(line)) return;
    told.add(line);
    hit('password-on-page', node, isPowerful(name) || !(MADE_UP.test(file.path) || IS_DEMO.test(name)) ? 'likely' : 'potential', noteOn(name, where), [value]);
  };

  // The name that the same function fills in: setEmail('admin@shop.com')
  function nameBeside(node) {
    const fn = enclosingFunction(node);
    let name = '';
    let block = node.parent;
    while (block && block !== fn && block.type !== 'BlockStatement') block = block.parent;
    for (const root of [block, fn?.body]) {
      if (!root || name) continue;
      walk(root, (n) => {
        if (n.type !== 'CallExpression' || name) return !name;
        if (NAME_SETTER.test(calleeName(n) ?? '')) name = staticString(n.arguments[0]) ?? '';
        else if (FIELD_SETTER.test(calleeName(n) ?? '') && NAME.test(staticString(n.arguments[0]) ?? '')) name = staticString(n.arguments[1]) ?? '';
        return !name;
      });
    }
    return name;
  }

  return {
    'CallExpression'(node) {
      const name = calleeName(node) ?? '';
      const isSetter = SETTER.test(name);
      if (!isSetter && !(FIELD_SETTER.test(name) && PASSWORD.test(staticString(node.arguments[0]) ?? ''))) return;
      const value = staticString(node.arguments[isSetter ? 0 : 1]);
      if (!value) return;
      const who = nameBeside(node);
      if (isTyped(value, who)) report(node, value, who, 'A click fills it in');
    },
    // const [password, setPassword] = useState('admin123')
    'VariableDeclarator'(node) {
      const init = unwrap(node.init);
      const name = node.id.type === 'ArrayPattern' ? node.id.elements[0]?.name : node.id.name;
      if (init?.type !== 'CallExpression' || !/^(?:useState|ref|signal|useSignal|createSignal)$/.test(calleeName(init) ?? '') || !PASSWORD.test(name ?? '')) return;
      const value = staticString(init.arguments[0]);
      if (value && isTyped(value)) report(node, value, '', 'The form is already filled in');
    },
    // { email: 'admin@shop.com', password: 'admin123' }
    'ObjectExpression'(node) {
      const own = node.properties.filter((p) => p.type === 'Property');
      const secret = own.find((p) => PASSWORD.test(keyName(p) ?? ''));
      const value = secret && staticString(secret.value);
      if (!value) return;
      const name = own.filter((p) => NAME.test(keyName(p) ?? '')).map((p) => staticString(p.value)).find((v) => v && !/\s/.test(v)) ?? '';
      if (!name || !isTyped(value, name)) return;
      // { email: 'email', password: 'password' } names two fields. The name of an account shows that it is more.
      if (/^passw/i.test(value) && !/\d/.test(value) && !name.includes('@') && !isPowerful(name)) return;
      report(secret, value, name, 'It stands in the script of the page');
    },
    'JSXElement'(node) {
      if (/^JSX/.test(node.parent.type) && node.parent.type !== 'JSXExpressionContainer') return;
      let text = '';
      const pieces = [];
      const add = (piece, at) => {
        pieces.push({ from: text.length, at });
        text += piece;
      };
      const read = (n) => {
        for (const child of n.children ?? []) {
          if (child.type === 'JSXText') add(child.value.replace(/&nbsp;/g, ' '), child);
          else if (child.type === 'JSXExpressionContainer') add(staticString(child.expression) ?? ' {} ', child);
          else if (/^JSX(?:Element|Fragment)$/.test(child.type)) {
            add(/^(?:b|i|em|strong|span|code|a|small|mark|kbd|u)$/.test(child.openingElement?.name.name ?? '') ? '' : ' ', child);
            read(child);
            add(' ', child);
          }
        }
      };
      read(node);
      const found = text.length > 10 && accountTold(text.replace(/\s/g, ' '), { isLogin: /type=["'{]+password/.test(src.getText(node)) || /log_?-?in|sign_?-?in/i.test(file.path) });
      if (!found) return;
      const piece = pieces.findLast((p) => p.from <= found.index);
      report(piece?.at ?? node, found.value, found.name, 'The text of the page tells it');
    },
    'JSXAttribute'(node) {
      if (!/^(?:defaultValue|value)$/.test(node.name.name) || !/type=["'{]+password/.test(src.getText(node.parent))) return;
      const value = staticString(node.value?.type === 'JSXExpressionContainer' ? node.value.expression : node.value);
      if (value && isTyped(value)) report(node, value, '', 'The form is already filled in');
    },
  };
}
