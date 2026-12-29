// Sign-ins that nobody checks: whoever types any password gets in.
import { calleeName, functionName, isFunction, keyName, pathOf, propName, receiverOf, staticString, unwrap, walk } from '../js/ast.js';
import { CHANGES_PAGE, createEffects, LIST, LOOKS, MESSAGE, MESSAGES, MOVER, MOVES, ONLY_ASKS, TIMER } from './effects.js';
import { shortened } from './words.js';

const NAME = /^(?:(?:handle|on|do|submit|try|user|custom|perform|fake|mock)_?)?(?:log_?in|sign_?in)(?:_?(?:user|submit|handler|click|form|action))?$|^authenticate(?:User)?$/i;
const PASSWORD = /password|passwd|passcode|passphrase|pwd|senha|contrasen|motdepasse|kennwort/i;
const SHORT_PASSWORD = /(?:^|_)pass(?:$|_|[A-Z])|[a-z]Pass(?:$|[A-Z])|(?:^|[_.])pin$/;
const NO_CHECK = /show|visib|hide|hidden|toggle|type|confirm|repeat|again|retype|strength|error|length|valid|touched|required/i;
const PERSON = /user|e?mail|login|account|\bname/i;
// Where an app keeps who is signed in: user, currentUser, isLoggedIn, isAuthenticated, authToken
const WHO = /^(?:is_?)?(?:current_?|active_?|logged_?(?:in_?)?|auth(?:enticated|orized)?_?|signed_?(?:in_?)?|access_?|my_?)?(?:user|auth|session|account|token|profile|login|logged|logged_?in|signed_?in|authenticated|authorized|admin|customer|member)(?:_?(?:data|info|state|token|session|object|details))?$/i;
const WHO_KEY = /user|auth|token|logged|session|log_?in|account|member|role|profile/i;
const FINE_NEW = /^(?:FormData|Date|Error|TypeError|URLSearchParams|URL|Map|Set|Array|Object|RegExp|Promise|Event|CustomEvent|AbortController)$/;
const HARMLESS = /^(?:preventDefault|reset|focus|blur|select|scrollTo|scrollIntoView|btoa|encodeURIComponent|randomUUID|uuid|uuidv4|nanoid|clearTimeout|clearInterval|vibrate|play|resetForm|clearErrors|removeItem|setSubmitting|setErrors|setError|setFieldError|setStatus)$/;
const WHOLE_FORM = /^(?:e|ev|evt|event|form\w*|data|values?|fields?|inputs?|credentials?|state|payload|body|user\w*|login\w*|details|info|props|args)$/i;

export const isSignInName = (name) => NAME.test(name ?? '') && /^[a-z_]/.test(name);
const namesPassword = (text) => PASSWORD.test(text) || SHORT_PASSWORD.test(text);
const saysPassword = (text) => namesPassword(text) && !NO_CHECK.test(text);

// What the button and the headings say. A form for new accounts is another matter.
export const saysSignIn = (text) => /\b(?:log ?-?in|sign ?-?in|enter|continue|entrar|iniciar sesi[oó]n|acceder|connexion|se connecter|anmelden|einloggen|accedi)\b/i.test(text);
export const saysSignUp = (text) => /\b(?:sign ?-?up|regist\w+|create (?:an? |my |your )?(?:new )?account|join|cadastr\w+|inscri\w+|crear cuenta|criar conta|konto erstellen|reset|change|update|forgot)\b/i.test(text);

// effects: see effects.js. find(identifier) → the variable, or null
export function createJudge({ src, find, effects }) {
  const isOff = (node) => {
    const n = unwrap(node);
    return !n || (n.type === 'Literal' && !n.value) || (n.type === 'Identifier' && n.name === 'undefined');
  };
  const say = (node) => {
    const text = src.getText(node);
    return text.length < 90 ? text : '';
  };
  const mayHoldPassword = (node, depth = 0) => {
    const n = unwrap(node);
    if (!n || n.type === 'Literal') return false;
    if (n.type === 'Identifier' && WHOLE_FORM.test(n.name)) return true;
    const def = n.type === 'Identifier' && depth < 3 ? find(n)?.defs?.[0] : null; // const typed = document.querySelector('#password').value
    if (def?.type === 'Variable' && def.node.id.type === 'Identifier' && mayHoldPassword(def.node.init, depth + 1)) return true;
    return /\.\.\./.test(src.getText(n)) || namesPassword(src.getText(n).slice(0, 400));
  };

  // What a sign-in does without asking anybody whether the password is right: ['opens "/shop"']. Null when it asks somebody, or when that cannot be told.
  function judge(fn) {
    if (!isFunction(fn)) return null;
    const opens = [];
    const seen = new Set();
    let isAsked = false;
    const open = (what) => opens.includes(what) || opens.push(what);
    const page = (node) => {
      const n = unwrap(node);
      const to = staticString(n?.type === 'ArrayExpression' ? n.elements[0] : n); // Angular: navigate(['/shop'])
      return to ? `opens "${shortened(to, 40)}"` : 'opens the next page';
    };

    function compare(n) {
      const sides = [unwrap(n.left), unwrap(n.right)];
      const [a, b] = sides.map((s) => (s.type === 'Literal' ? '' : say(s)));
      if (sides.some(isOff) || (saysPassword(a) && saysPassword(b) && !/\./.test(a + b))) return; // Empty, or typed twice
      // field.value === 'hunting4trees': some word is asked for, whatever the field is called.
      if (sides.some((s, i) => /\.val(?:ue\b|\(\))/.test(src.getText(s)) && (staticString(sides[1 - i]) ?? '').length > 2)) isAsked = true;
      if ([a, b].some((text) => saysPassword(text) || (PERSON.test(text) && !NO_CHECK.test(text) && !/role|\.length/i.test(text)))) isAsked = true;
    }

    function call(n) {
      const callee = unwrap(n.callee);
      const name = calleeName(n) ?? '';
      const path = pathOf(callee) ?? [];
      const on = receiverOf(n);
      const own = effects.functionBehind(callee);
      if (own) return look(own.body);
      if (isFunction(callee) || path[0] === 'console' || HARMLESS.test(name)) return undefined;
      const def = callee.type === 'Identifier' ? find(callee)?.defs?.[0] : null;
      if (/Storage$/.test(path.at(-2) ?? '')) {
        const key = staticString(n.arguments[0]);
        if (name === 'setItem' && (key === null || WHO_KEY.test(key)) && !isOff(n.arguments[1]) && staticString(n.arguments[1]) !== 'false') open(`saves "${shortened(key ?? 'the account', 30)}" in the browser`);
        return undefined;
      }
      const isMover = callee.type === 'Identifier' && /^(?:useNavigate|useRouter)$/.test(calleeName(unwrap(def?.node?.init)) ?? '');
      if (isMover || (MOVES.test(name) && (on ? MOVER.test((path.at(-2) ?? '').replace(/^\$/, '')) : /^(?:navigate|redirect|visit)$/.test(name)))) {
        if (!/^(?:reload|back|go|print)$/.test(name)) open(page(n.arguments[0]));
        return undefined;
      }
      // set({ user }), this.setState({ isLoggedIn: true }), store.$patch({ user }), commit('setUser', user)
      if (/^(?:set|setState|\$patch|patchState|commit)$/.test(name)) {
        const given = unwrap(n.arguments[0]);
        for (const p of given?.type === 'ObjectExpression' ? given.properties : []) if (p.type === 'Property' && WHO.test(keyName(p) ?? '') && !isOff(p.value)) open(`sets "${keyName(p)}"`);
        if (name === 'commit' && WHO_KEY.test(staticString(given) ?? '')) open('sets who is signed in');
        return undefined;
      }
      const state = effects.stateSetBy(callee)?.name ?? /^set([A-Z]\w*)$/.exec(name)?.[1];
      if (state) {
        if (WHO.test(state) && !isOff(n.arguments[0])) open(`sets "${state[0].toLowerCase()}${state.slice(1)}"`);
        return undefined;
      }
      if (name === 'alert' || MESSAGE.test(name) || MESSAGES.test(path[0] ?? '') || LIST.test(name) || LOOKS.has(name) || CHANGES_PAGE.test(name)) return undefined;
      if (TIMER.test(name)) return n.arguments.forEach((a) => effects.functionBehind(a) && look(effects.functionBehind(a).body));
      // isStrong(password) says nothing about whose password it is.
      if (ONLY_ASKS.test(name) && !/user|cred|log_?in|auth|account/i.test(name) && (/valid|strong|empty|mail|format|length/i.test(name) || !n.arguments.some((a) => mayHoldPassword(a)))) return undefined;
      const isGiven = def?.type === 'Parameter';
      if (isGiven && def.node.parent?.type === 'NewExpression') return undefined; // new Promise((resolve) => …)
      // <SignIn onSignIn={…}>: the part around it hears about it, but not which password was typed.
      if ((isGiven || path[0] === 'props' || path.join('.').startsWith('this.props')) && /^on[A-Z]|close|^next/i.test(name) && !n.arguments.some((a) => mayHoldPassword(a))) {
        if (/log|sign|auth|success|enter|submit/i.test(name)) open('lets people in');
        return undefined;
      }
      isAsked = true;
      return undefined;
    }

    function assign(n) {
      const left = unwrap(n.left);
      const path = pathOf(left) ?? [];
      const name = left.type === 'Identifier' ? left.name : propName(left) ?? '';
      if (name === 'location' || path.at(-2) === 'location') return open(page(n.right));
      if (left.type !== 'MemberExpression' || isOff(n.right)) return undefined;
      if (/Storage$/.test(path.at(-2) ?? '')) return WHO_KEY.test(name) && open(`saves "${shortened(name, 30)}" in the browser`);
      const what = name === 'value' ? path.at(-2) ?? '' : name;
      return WHO.test(what) && !/input|field|element/i.test(path.join('.')) && open(`sets "${what}"`);
    }

    function look(root) {
      if (isAsked || seen.has(root) || seen.size > 12) return;
      seen.add(root);
      walk(root, (n) => {
        if (isAsked) return false;
        if (n.type === 'BinaryExpression' && /^[=!]==?$/.test(n.operator)) compare(n);
        else if (n.type === 'CallExpression') call(n);
        else if (n.type === 'AssignmentExpression') assign(n);
        else if (n.type === 'TaggedTemplateExpression' || n.type === 'ImportExpression' || (n.type === 'NewExpression' && !FINE_NEW.test(calleeName(n) ?? ''))) isAsked = true;
        else if (n.type === 'SwitchStatement' && PERSON.test(say(n.discriminant))) isAsked = true;
        return undefined;
      });
    }

    look(fn.body);
    return isAsked || !opens.length ? null : opens.slice(0, 3);
  }

  // onSubmit={send}, onSubmit={(e) => …}, onSubmit={handleSubmit(send)}
  function judgeHandler(value) {
    const n = unwrap(value);
    const fn = effects.functionBehind(n);
    if (fn) return judge(fn);
    const inner = n?.type === 'CallExpression' ? n.arguments.map((a) => effects.functionBehind(a)).filter(Boolean) : [];
    return inner.length === 1 ? judge(inner[0]) : null;
  }

  return { judge, judgeHandler, mayHoldPassword };
}

export const noteOf = (opens) => `Whatever people type as the password, it ${opens.length > 1 ? `${opens.slice(0, -1).join(', ')} and ${opens.at(-1)}` : opens[0]}`;

// login() of a store or of a part around the pages, and who calls it with a password
export function signInRules({ facts, src, taint, side }) {
  if (side === 'server') return {};
  facts.signIns = { made: [], called: [] };
  const { judge } = createJudge({ src, find: taint.findVariable, effects: createEffects({ find: taint.findVariable, src }) });
  const examine = (fn) => {
    const name = functionName(fn);
    if (!isSignInName(name)) return;
    // (state, action) => …: it only keeps what somebody else found out.
    let list = fn.parent;
    while (list && !(list.type === 'Property' && list !== fn.parent) && !isFunction(list)) list = list.parent;
    if (/^state$/.test(fn.params[0]?.name ?? '') || /reducers|mutations/i.test(keyName(list ?? {}) ?? '')) return;
    facts.signIns.made.push({ name, line: fn.loc.start.line, opens: judge(fn), takesInput: fn.params.length > 0 });
  };
  return {
    'FunctionDeclaration': examine,
    'FunctionExpression': examine,
    'ArrowFunctionExpression': examine,
    'CallExpression'(node) {
      const name = calleeName(node);
      if (isSignInName(name) && node.arguments.some((a) => unwrap(a)?.type !== 'Literal' && namesPassword(src.getText(a).slice(0, 400)))) facts.signIns.called.push(name);
    },
  };
}

export function findOpenSignIns(project, report) {
  const made = [];
  const called = new Set();
  for (const file of project.files) {
    const found = project.facts?.get(file.path)?.signIns;
    if (!found || file.isTest || file.isExample) continue;
    made.push(...found.made.map((m) => ({ ...m, file: file.path })));
    found.called.forEach((name) => called.add(name));
  }
  for (const m of made) {
    if (!m.opens || !m.takesInput || !called.has(m.name) || made.some((o) => o.name === m.name && !o.opens)) continue;
    report({ rule: 'open-sign-in', file: m.file, line: m.line, certainty: 'likely', note: noteOf(m.opens) });
  }
}
