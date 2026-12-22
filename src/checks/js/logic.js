// Flaws in the rules of the app itself: who sets the price, what amounts are allowed, and how logging in works.
import { calleeName, codeOf, enclosingFunction, functionName, isFunction, keyName, pathOf, propName, receiverOf, shorten, staticString, unwrap, walk } from './ast.js';

const PAYMENT = /stripe|paymentIntents?|checkout|paystack|razorpay|flutterwave|\bflw\b|paypal|braintree|mollie|xendit|midtrans|hubtel|mpesa/i;
const ORDER = /^(\w*(order|booking|purchase|reservation))s?(Model)?$/i;
const PRICE = /^(total(price|amount|cost)?|grandtotal|subtotal|amount|price|\w+price|unit_?amount|discount\w*|cost)$/i;
const MONEY = /^(balance|\w+_?balance|wallet|credits?|points|coins|funds)$/i;
const STOCK = /^(stock|\w+_?stock|countInStock|inventory|seats\w*|available(Seats|Tickets|Quantity)|tickets(Left|Available|Remaining))$/i;
const FREE_AMOUNT = /donat|top-?up|deposit|\btips?\b|fundrais|contribut/i; // Here people do choose the amount.
const ARITHMETIC = /^(Number|parseInt|parseFloat|round|floor|ceil|toFixed|String|toString|abs|BigInt)$/;
const IN_ONE_STEP = /transaction|startSession|FOR UPDATE|\block\w*\(|\$inc|\.increment\(|\.decrement\(|redlock|mutex/i;
const LOGIN_PART = /log-?in|sign-?in|authenticate|forgot|reset|recover|passport|LocalStrategy|session/i;
const REVEALS = /^\W*(?:(?:no such|unknown|invalid|incorrect|wrong)\s+(?:login\s+)?(?:user(?:\s?name)?|e-?mail(?:\s+address)?|account)\b(?!.*(?:\bor\b|\band\b|\/|password|credential))|(?:user(?:\s?name)?|e-?mail(?:\s+address)?|account)\b[^.]{0,30}?\b(?:not (?:found|registered|exist)|does(?:n.?t| not) exist|is not registered)|no (?:user|account) (?:found|with|exists|registered)|(?:invalid|incorrect|wrong) password\W*$|password (?:is )?(?:incorrect|wrong|invalid)\W*$)/i;
const KNOWN_TO_OTHERS = /^(e?mail|email_?address|user_?name|login|name|phone|(user_?)?id|_id|now|time|date)$/i;
const NAME_PARAM = /\b(e-?mail\w*|user_?name|login|identifier|phone\w*)\b/i;
const NAME_SENT = /\b(?:body|query|params)\.\s*(?:e-?mail\w*|user_?name|user|login|identifier|phone\w*)\b|\{[^{}]*\b(?:e-?mail|user_?name|login|identifier|phone)\b[^{}]*\}\s*=[^;\n]*(?:\bbody\b|\.json\(\)|\bquery\b)/i;
const HASH = /^(md5|sha1|sha256|sha512|MD5|SHA1|SHA256|SHA512)$/;
const CODE_NAME = /token|code\b|_code|Code$|otp|\bkey\b|link|signature/i;

export function logicRules({ src, taint, hit, file, project, text }) {
  const { taintOf, findVariable, importOf, named } = taint;
  const last = (node) => pathOf(node)?.at(-1) ?? '';
  const textOf = (node) => codeOf(src, node);

  // The value a visitor sent, when it reaches `node` through nothing but arithmetic: Math.round(req.body.amount * 100).
  function sentNumber(node, depth = 0) {
    const n = unwrap(node);
    if (!n || depth > 8) return null;
    if (n.type === 'BinaryExpression') return sentNumber(n.left, depth + 1) ?? sentNumber(n.right, depth + 1);
    if (n.type === 'LogicalExpression') return sentNumber(n.left, depth + 1) ?? sentNumber(n.right, depth + 1);
    if (n.type === 'UnaryExpression') return sentNumber(n.argument, depth + 1);
    if (n.type === 'TemplateLiteral') return n.expressions.length === 1 ? sentNumber(n.expressions[0], depth + 1) : null;
    if (n.type === 'CallExpression') {
      const name = calleeName(n) ?? '';
      if (name === 'reduce') return sentPrices(n);
      if (!ARITHMETIC.test(name)) return null;
      return sentNumber(name === 'toFixed' || name === 'toString' ? receiverOf(n) : n.arguments[0], depth + 1);
    }
    if (n.type !== 'Identifier' && n.type !== 'MemberExpression') return null;
    // A total that was worked out from sent products is fine. So look at how it was made first.
    const def = n.type === 'Identifier' ? findVariable(n)?.defs[0] : null;
    if (def?.type === 'Variable' && def.node.id.type === 'Identifier' && def.node.init) {
      const sent = sentNumber(def.node.init, depth + 1);
      return sent && { ...sent, name: n.name };
    }
    const t = taintOf(n);
    return t && /^(body|query|params|message)$/.test(t.kind) ? { from: named(t), name: last(n), isSentOn: Boolean(t.via) } : null;
  }

  // items.reduce((sum, item) => sum + item.price * item.quantity, 0), where the items came with the request.
  function sentPrices(call) {
    const list = taintOf(receiverOf(call));
    const add = unwrap(call.arguments[0]);
    if (!list || !/^(body|message)$/.test(list.kind) || !isFunction(add) || !add.params[1]) return null;
    let found = null;
    walk(add.body, (n) => {
      if (n.type === 'MemberExpression' && /^(price|amount|cost|unitPrice|unit_price)$/i.test(propName(n) ?? '') && textOf(n.object) === add.params[1].name) found = { from: `${list.from}[…].${propName(n)}`, name: propName(n), isSentOn: Boolean(list.via) };
      return !found;
    });
    return found;
  }

  const around = (node) => textOf(enclosingFunction(node)) || text;
  const comparedWithPrice = (node, { name, isSentOn }) => new RegExp(`\\b${name}\\b\\)?\\s*[!=]==?\\s*[\\w.$()]*(price|total|amount|cost)|(price|total|amount|cost)\\w*\\)?\\s*[!=]==?\\s*[\\w.$()]*\\b${name}\\b`, 'i').test(isSentOn ? project.codeText : around(node));

  function findSentPrice(object, depth = 0) {
    const o = unwrap(object);
    if (!o || depth > 5) return null;
    if (o.type === 'ArrayExpression') return o.elements.map((e) => findSentPrice(e, depth + 1)).find(Boolean) ?? null;
    if (o.type !== 'ObjectExpression') return null;
    for (const p of o.properties) {
      if (p.type !== 'Property') continue;
      const key = keyName(p) ?? '';
      if (PRICE.test(key) || key === 'value') {
        const sent = sentNumber(p.value);
        if (sent) return { ...sent, key, node: p };
      }
      const inner = /^(data|price_data|line_items|purchase_units|amount|transaction|purchase|\$set)$/.test(key) ? findSentPrice(p.value, depth + 1) : null;
      if (inner) return inner;
    }
    return null;
  }

  function checkPrice(node, name, args) {
    const callee = src.getText(node.callee);
    const model = node.type === 'NewExpression' ? callee : pathOf(node.callee)?.at(-2) ?? '';
    const isOrder = ORDER.test(model.split('.').at(-1)) && /^(create|insertOne|insert|save|build)$|^[A-Z]/.test(name);
    const isPayment = (PAYMENT.test(callee) && /^(create|initialize\w*|charge|post|request|sale)$/.test(name)) || (/^(post|request|fetch|axios)$/.test(name) && PAYMENT.test(staticString(args[0]) ?? ''));
    if (!isOrder && !isPayment) return;
    for (const arg of args) {
      const found = findSentPrice(arg);
      if (!found || comparedWithPrice(node, found)) continue;
      const isFree = FREE_AMOUNT.test(file.path) || FREE_AMOUNT.test(around(node));
      hit('price-from-browser', found.node, isFree || (isPayment && found.key === 'amount' && !/price/i.test(project.codeText)) ? 'potential' : 'likely', `${found.from} is used as the ${found.key}`);
      return;
    }
  }

  // --- Balances and stock ---
  const hasMinimum = (node, { name, isSentOn }) => {
    const v = `\\b${name}\\b\\)?`;
    const area = isSentOn ? project.codeText : around(node); // The file that sent it may have looked already.
    return new RegExp(`${v}\\s*(<=?|>=?)\\s*(0|1|MIN\\w*|min\\w*)|(0|1)\\s*(<=?|>=?)\\s*\\(?\\w*\\(?${v}`).test(area) || /Math\.abs\(/.test(around(node))
      || new RegExp(`\\b${name}\\b['"]?\\]?[^;\\n]{0,120}(positive|\\bmin\\w*\\s*[(:]|minimum|isInt\\(|gt\\(0)`, 'i').test(project.codeText);
  };

  function checkAmount(node, value) {
    const sent = sentNumber(value);
    if (sent && !hasMinimum(node, sent)) hit('negative-amount', node, 'likely', `Nothing checks that ${sent.from} is above zero`);
  }

  function isLoaded(object) {
    const o = unwrap(object);
    if (o?.type !== 'Identifier') return false;
    const def = findVariable(o)?.defs[0];
    const init = unwrap(def?.node?.init);
    return init?.type === 'AwaitExpression' && /\.(find|get|load|fetch|query|select)\w*\(/.test(textOf(init));
  }

  function checkRace(node, field) {
    const area = around(node);
    if (IN_ONE_STEP.test(area) || !/\.save\(|\.update\w*\(/.test(area)) return;
    hit('race-on-balance', node, 'likely', `${shorten(field, 40)} is read first and saved later`);
  }

  // --- Logging in ---
  // Whether the surrounding code handles a login or a forgotten password.
  function isLogin(node) {
    let fn = enclosingFunction(node);
    for (let i = 0; fn && i < 4; i++, fn = enclosingFunction(fn)) {
      const call = fn.parent?.type === 'CallExpression' ? `${textOf(fn.parent.callee)} ${textOf(fn.parent.arguments[0]).slice(0, 80)}` : '';
      const name = `${functionName(fn) ?? ''} ${call}`;
      if (/regist|sign-?up|create|invite/i.test(functionName(fn) ?? '')) return false;
      if (LOGIN_PART.test(name)) return true;
      if (/compare(Sync)?\(|verifyPassword|checkPassword|matchPassword|comparePassword|isValidPassword|validateLogin|\.password\s*[!=]==?(?!=*\s*[\w.]*(cpass|confirm|repeat|password2|pass2))/i.test(textOf(fn)) && textOf(fn).length < 6000 && !/currentPassword|oldPassword|old_password/i.test(textOf(fn))) return true;
    }
    return false;
  }

  // Whether a visitor can choose the account, and gets to see the text: a function that takes a name and answers, or an error that is thrown.
  function answersForName(node) {
    let isThrown = false;
    for (let n = node.parent; n && !isFunction(n); n = n.parent) isThrown ||= n.type === 'ThrowStatement';
    let takesName = false;
    let answers = isThrown;
    for (let fn = enclosingFunction(node); fn; fn = enclosingFunction(fn)) {
      const params = fn.params.map((p) => textOf(p)).join(', ');
      takesName ||= NAME_PARAM.test(params) || NAME_SENT.test(textOf(fn));
      answers ||= /\b(res|response|reply|ctx|c|done|cb|callback|next)\b/.test(params);
    }
    return takesName && answers;
  }

  function checkMessage(node, value) {
    if (value.length > 120 || !REVEALS.test(value) || file.isTest || !isLogin(node) || !answersForName(node)) return;
    const p = node.parent;
    if (p.type === 'CallExpression' && /^(log|info|warn|error|debug|trace)$/.test(calleeName(p) ?? '') && /console|log/i.test(textOf(receiverOf(p)))) return;
    hit('login-reveals-users', node, 'likely', `One of the answers is "${value.trim()}"`);
  }

  // A new visitor's session number that stays the same after logging in.
  function checkSession(node, path) {
    if (path.length !== 3 || path[1] !== 'session' || !/^(req|request|ctx)$/.test(path[0]) || !/^(user\w*|uid|account\w*|auth\w*|is_?(auth|logged)\w*|logged\w*|login\w*|admin\w*|member\w*|customer\w*)$/i.test(path[2])) return;
    const value = unwrap(node.right);
    if ((value.type === 'Literal' && !value.value) || value.name === 'undefined' || !project.hasPackage('express-session') || !isLogin(node)) return;
    // Up to the function that answers this one request.
    for (let fn = enclosingFunction(node); fn; fn = enclosingFunction(fn)) {
      if (/\.regenerate\(/.test(textOf(fn))) return;
      if (fn.params.some((p) => /^(req|request|ctx)\b/.test(textOf(p)))) break;
    }
    hit('session-not-renewed', node, 'likely', `${path.join('.')} is set without starting a new session`);
  }

  // A code that is only a hash of something others know: token = md5(email).
  function hashOfKnown(node) {
    let n = unwrap(node);
    while (n?.type === 'CallExpression' && /^(digest|toString|slice|substring|substr)$/.test(calleeName(n) ?? '')) n = receiverOf(n);
    if (n?.type !== 'CallExpression') return null;
    const isDirect = HASH.test(calleeName(n) ?? '') && (importOf(n.callee) || pathOf(n.callee)?.[0] === 'CryptoJS');
    if (!isDirect && !(calleeName(n) === 'update' && calleeName(receiverOf(n)) === 'createHash')) return null;
    const area = textOf(n);
    if (/secret|salt|random|uuid|process\.env|nonce/i.test(area)) return null;
    const parts = [];
    walk(n.arguments[0], (x) => {
      if (x.type === 'MemberExpression' || x.type === 'Identifier') {
        parts.push(last(x));
        return false;
      }
      return true;
    });
    return parts.length && parts.every((name) => KNOWN_TO_OTHERS.test(name)) ? textOf(n.arguments[0]) : null;
  }

  function checkCode(node, name, value) {
    if (!CODE_NAME.test(name) || /etag|cache|gravatar|avatar/i.test(name)) return;
    const known = hashOfKnown(value);
    if (known) hit('predictable-token', node, 'likely', `It is only a hash of ${shorten(known, 30)}, so anyone can work it out`);
  }

  return {
    'Literal'(node) {
      if (typeof node.value === 'string') checkMessage(node, node.value);
    },
    'TemplateLiteral'(node) {
      checkMessage(node, node.quasis.map((q) => q.value.cooked ?? '').join('…'));
    },
    'NewExpression'(node) {
      const name = node.callee.name ?? propName(node.callee);
      if (name) checkPrice(node, name, node.arguments);
    },
    'CallExpression'(node) {
      const name = calleeName(node);
      if (!name) return;
      checkPrice(node, name, node.arguments);
      if (/^(hash|hashSync|genSalt|genSaltSync)$/.test(name) && /^bcrypt/.test(importOf(node.callee)?.module ?? '')) {
        const rounds = unwrap(node.arguments[/^genSalt/.test(name) ? 0 : 1]);
        const value = rounds?.type === 'Identifier' ? unwrap(findVariable(rounds)?.defs[0]?.node?.init)?.value : rounds?.value;
        if (typeof value === 'number' && value < 10) hit('low-hash-rounds', node, 'confirmed', `Only ${value} rounds`);
      }
    },
    'AssignmentExpression'(node) {
      const path = pathOf(node.left);
      const name = path?.at(-1) ?? '';
      checkCode(node, name, node.right);
      if (path) checkSession(node, path);
      if (node.left.type !== 'MemberExpression' || !(MONEY.test(name) || STOCK.test(name))) return;
      const right = unwrap(node.right);
      const changes = /^[+-]=$/.test(node.operator) ? node.right
        : node.operator === '=' && right.type === 'BinaryExpression' && /^[+-]$/.test(right.operator) && textOf(right.left).replace(/^Number\(|\)$/g, '') === textOf(node.left) ? right.right : null;
      if (!changes) return;
      if (MONEY.test(name)) checkAmount(node, changes);
      if (isLoaded(node.left.object)) checkRace(node, textOf(node.left));
    },
    'VariableDeclarator'(node) {
      if (node.id.type === 'Identifier' && node.init) checkCode(node, node.id.name, node.init);
    },
    'BinaryExpression'(node) {
      if (!/^[!=]==?$/.test(node.operator)) return;
      checkCode(node, last(node.left), node.right);
      checkCode(node, last(node.right), node.left);
    },
    'Property'(node) {
      const name = keyName(node) ?? '';
      if (node.parent.type !== 'ObjectExpression') return;
      checkCode(node, name, node.value);
      if (MONEY.test(name) && /^(\$inc|\$set)$/.test(keyName(node.parent.parent) ?? '')) checkAmount(node, node.value);
      if (MONEY.test(name) && /^(increment|decrement)$/.test(calleeName(node.parent.parent) ?? '')) checkAmount(node, node.value);
      const value = unwrap(node.value);
      if ((MONEY.test(name) || STOCK.test(name)) && value.type === 'BinaryExpression' && /^[+-]$/.test(value.operator) && last(value.left) === name && isLoaded(unwrap(value.left).object)) {
        if (MONEY.test(name)) checkAmount(node, value.right);
        checkRace(node, textOf(value.left));
      }
    },
  };
}
