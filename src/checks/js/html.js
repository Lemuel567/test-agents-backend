// What a page that is put together in code holds: the values that can change, and whether its writer cleaned some of them.
import { answersIn } from './answers.js';
import { calleeName, isFunction, pathOf, propName, receiverOf, unwrap } from './ast.js';
import { TYPED } from '../typed-by-people.js';

const TAG = /<[a-z!/][^<]*/i;
const DEEPEST = 12;
const MOST_VALUES = 40;
// config.title, strings.name: texts of the app itself
const OWN_TEXT = /^(?:config\w*|settings|options|opts|props|constants?|strings|messages|labels|texts|i18n|locales?|lang|translations?|t|pkg|packageJson|package|manifest|theme|styles?|env|process|meta|site|app|module|window|document|navigator|location|res|response|req|request|err|error|e|ex)$/i;
const LOADS = /^(?:find\w*|query\w*|select\w*|get\w*|all|each|load\w*|fetch\w*|list\w*|rows|exec\w*|toArray|then|aggregate|scan|read\w*|run|execute|one|many|any|first)$/i;
const TEXT_WORK = /^(?:trim\w*|toString|to(?:Locale)?(?:Lower|Upper)Case|slice|substr(?:ing)?|replace(?:All)?|normalize|concat|padEnd|padStart)$/; // user.bio.replace(…) is still what someone typed
const GOES_THROUGH = /^(?:map|forEach|filter|flatMap|reduce|sort|slice|reverse|concat|find|at|pop|shift|values|entries|parse)$/;

export function createHtml(taint) {
  const { taintOf, isFixed, isCleaner, isClean, pieces, findVariable, importOf, putInto, ownFunction } = taint;

  const handedTo = new WeakMap(); // For a value inside a function: what the call hands over

  // { changing: [node], isAware, isHtml }. isAware: something in this text is cleaned, so its writer thought about it.
  function valuesIn(value) {
    const out = { changing: [], isAware: false, isHtml: false };
    const seen = new Set();
    // before: the text in front of the value. given: what a call hands over, for the parameters of a function.
    const collect = (v, depth = 0, before = '', given = null) => {
      const n = unwrap(v);
      if (!n || depth > DEEPEST || out.changing.length >= MOST_VALUES) return;
      const next = (x, text = before, g = given) => collect(x, depth + 1, text, g);
      if (n.type === 'ConditionalExpression') return void [n.consequent, n.alternate].forEach((x) => next(x));
      if (n.type === 'LogicalExpression') return void (n.operator === '&&' ? [n.right] : [n.left, n.right]).forEach((x) => next(x));
      const call = n.type === 'CallExpression' ? n : null;
      const name = calleeName(call);
      if (name === 'join') {
        const list = unwrap(receiverOf(call));
        const variable = list?.type === 'Identifier' ? findVariable(list) : null;
        const added = variable?.defs[0]?.type === 'Variable' ? variable.references.flatMap((r) => putInto(r.identifier)) : [];
        const first = variable?.defs[0]?.node.init?.type === 'ArrayExpression' && added.length ? [] : list?.type === 'ArrayExpression' ? list.elements : [list];
        return void [...added, ...first].forEach((x) => next(x, ''));
      }
      if (name === 'map') {
        const work = unwrap(call.arguments[0]);
        const fn = isFunction(work) ? work : work && ownFunction(work); // names.map(row)
        if (!fn || seen.has(fn)) return;
        seen.add(fn);
        const [first] = taint.parametersOf(fn);
        return void answersIn(fn).forEach((x) => next(x, '', fn === work || !first ? given : new Map([[first, receiverOf(call)]])));
      }
      if (n.type === 'TemplateLiteral' || (n.type === 'BinaryExpression' && n.operator === '+')) {
        let text = before;
        for (const p of pieces(n)) {
          if (p.text && TAG.test(p.text)) out.isHtml = true;
          if (p.node) next(p.node, text);
          text += p.text ?? 'x';
        }
        return;
      }
      if (n.type === 'Literal' && TAG.test(String(n.value))) out.isHtml = true;
      const fixed = isFixed(n);
      if (fixed ? isCleaner(n) : isClean(n, 'page', before)) out.isAware = true;
      else if (!fixed && !follow(n, next, given)) {
        out.changing.push(n);
        if (given) handedTo.set(n, given);
      }
    };

    // A name stands for what was put into it, and a call for what its function gives back.
    const follow = (n, next, given) => {
      const variable = n.type === 'Identifier' ? findVariable(n) : null;
      if (variable && given?.has(variable)) {
        next(given.get(variable), undefined, null);
        return true;
      }
      const values = variable ? writtenTo(variable) : [];
      const fn = n.type === 'CallExpression' ? ownFunction(n.callee) : null;
      const answers = fn ? answersIn(fn) : [];
      const what = variable ?? fn;
      // layout(title, `<ul>${items}</ul>`) from another file: what it is handed ends up in the page, when some of it is HTML already.
      if (n.type === 'CallExpression' && !answers.length && isPlainCall(n) && n.arguments.some(isMarkup)) {
        for (const a of n.arguments) next(a, '');
        return true;
      }
      if (!values.length && !answers.length) return false;
      if (seen.has(what)) return true;
      seen.add(what);
      const handed = fn ? new Map(taint.parametersOf(fn).map((p, i) => [p, n.arguments[i]]).filter(([p, a]) => p && a)) : given;
      for (const x of values.length ? values : answers) next(x, undefined, handed);
      return true;
    };
    collect(value);
    return out;
  }

  // layout(…), views.layout(…), this.layout(…). Not text.replace(…).
  const isPlainCall = (call) => call.callee.type === 'Identifier' || receiverOf(call)?.type === 'ThisExpression' || Boolean(importOf(call.callee));

  const isMarkup = (node) => {
    const n = unwrap(node);
    const v = n.type === 'Identifier' ? findVariable(n) : null;
    return (v ? writtenTo(v) : [n]).some((x) => pieces(x).some((p) => p.text && TAG.test(p.text)));
  };

  // let html = '<ul>'; html += …
  function writtenTo(v) {
    if (v.defs.length !== 1 || v.defs[0].type !== 'Variable' || v.defs[0].node.id.type !== 'Identifier') return [];
    const values = v.references.filter((r) => r.isWrite() && r.writeExpr).map((r) => r.writeExpr);
    return values.some((x) => /^(?:TemplateLiteral|BinaryExpression|CallExpression|ConditionalExpression|LogicalExpression)$/.test(unwrap(x).type)) ? values.slice(0, 30) : [];
  }

  // comment.text, or the name in "const { name } = await findUser(id)": something that people type. Not config.title.
  function isTyped(n) {
    if (n.type === 'CallExpression') return TEXT_WORK.test(calleeName(n) ?? '') && Boolean(receiverOf(n)) && isTyped(unwrap(receiverOf(n)));
    if (n.type === 'MemberExpression') return !n.computed && TYPED.test(propName(n) ?? '') && !OWN_TEXT.test(pathOf(n)?.at(-2) ?? '') && !OWN_TEXT.test(pathOf(n)?.[0] ?? '');
    const def = n.type === 'Identifier' ? findVariable(n)?.defs[0] : null;
    return def?.type === 'Variable' && def.node.id.type === 'ObjectPattern' && TYPED.test(n.name) && /^(?:Await|Call|Member)Expression$|^Identifier$/.test(unwrap(def.node.init)?.type ?? '') && !OWN_TEXT.test(pathOf(unwrap(def.node.init))?.at(-1) ?? '');
  }

  // Whether a value comes out of a database or another store, where somebody else may have put it.
  function isStored(node, given = handedTo.get(node), depth = 0) {
    const n = unwrap(node);
    if (!n || depth > 6) return false;
    if (n.type === 'AwaitExpression') return !/^(?:import|render\w*|readFile\w*)$/i.test(calleeName(unwrap(n.argument)) ?? '');
    if (n.type === 'MemberExpression') return isStored(n.object, given, depth + 1);
    if (n.type === 'CallExpression') {
      const name = calleeName(n) ?? '';
      const on = receiverOf(n);
      return (GOES_THROUGH.test(name) || TEXT_WORK.test(name)) && on ? isStored(on, given, depth + 1) || LOADS.test(name) : LOADS.test(name) && Boolean(on);
    }
    if (n.type !== 'Identifier') return false;
    const v = findVariable(n);
    if (given?.has(v)) return isStored(given.get(v), null, depth + 1);
    const def = v?.defs[0];
    if (def?.type === 'Variable') {
      const loop = def.node.parent.parent;
      if (/^For(?:Of|In)Statement$/.test(loop?.type) && loop.left === def.node.parent) return isStored(loop.right, given, depth + 1);
      // A list of the whole server, which a visitor's text was put into
      if (/^(?:global|module)$/.test(v.scope.type) && v.references.some((r) => putInto(r.identifier).some((x) => taintOf(x)))) return true;
      return isStored(def.node.init, given, depth + 1);
    }
    // rows.map((row) => …), db.query(sql, (err, rows) => …)
    const by = def?.type === 'Parameter' && def.node.parent?.type === 'CallExpression' ? def.node.parent : null;
    return Boolean(by) && by.arguments.includes(def.node) && isStored(by, given, depth + 1);
  }

  return { valuesIn, isTyped, isStored };
}
