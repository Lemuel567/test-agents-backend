// Tokens, passwords and login codes that come from Math.random(), also when the number goes through other variables, functions and files first.
import { answersIn } from './answers.js';
import { calleeName, enclosingFunction, functionName, isFunction, keyName, pathOf, propName, staticString, unwrap } from './ast.js';
import { createCallFinder } from './calls.js';
import { isCodeName, makesCode } from '../code-names.js';

const MAY_MAKE = /\bMath\s*\.\s*random\b|\b_\.(?:random|sample|sampleSize|shuffle)\b|\blodash\b|nanoid\/non-secure/;
const CONVERTS = /^(?:floor|round|ceil|trunc|abs|min|max|pow|parseInt|parseFloat|Number|String|BigInt|btoa|atob|escape|encodeURIComponent|fromCharCode|fromCodePoint|from|of|apply|stringify|times|fill|\w*(?:hash|md5|sha\d*|hex|base64|encode)\w*)$/i;
const KEEPS = /^(?:toString|toFixed|toUpperCase|toLowerCase|toLocaleString|slice|substr|substring|split|join|reverse|trim|repeat|digest|flat|valueOf|normalize|pop|shift|values|filter)$/;
const MIXES = /^(?:map|flatMap|concat|charAt|charCodeAt|at|padStart|padEnd|update|fill|replace|replaceAll|sort|reduce)$/; // What is in the brackets matters as well.
const SETS = /^(?:cookie|setCookie|setHeader|header|setItem|set|append)$/; // res.cookie('session_id', value)
const HAS_SAFE = /\bgetRandomValues\b|\brandomUUID\b|\brandomBytes\b|\brandomInt\b/;
const SAFE_PART = /\bgetRandomValues\b|\brandomUUID\b|\brandomBytes\b|\brandomInt\b|uuid|\bnanoid\(|createHmac|secret|private/i; // What makes the rest of a code hard to guess
const FOR_SHOW = /fake|mock|dummy|sample|demo|example|seed/i;
const DEEPEST = 14;

export function randomRules({ src, taint, hit, file, project, facts, text }) {
  const { findVariable, importOf, namesOf, putInto } = taint;
  const mayMake = MAY_MAKE.test(text);
  const wanted = []; // Values with a telling name: [name, value, node]
  const functions = [];
  const answers = new Map(); // Function → where the random value that it gives back comes from
  let finder = null;

  const look = (name, value, node) => {
    if (value && !(value.type === 'Literal') && !isFunction(value) && isCodeName(name)) wanted.push([name, value, node]);
  };
  const keep = (fn) => {
    functions.push(fn);
    const name = functionName(fn);
    if (makesCode(name)) wanted.push([name, fn, fn]);
  };

  // Where a value gets its random part: { node } in this file, { module, name } in another file, or null.
  function sourceOf(value, seen = new Set(), depth = 0) {
    const n = unwrap(value);
    if (!n || depth > DEEPEST || seen.has(n)) return null;
    seen.add(n);
    const next = (x) => sourceOf(x?.type === 'SpreadElement' ? x.argument : x, seen, depth + 1);
    const first = (list) => {
      let other = null;
      for (const x of list) {
        const found = next(x);
        if (found?.node) return found;
        other ??= found;
      }
      return other;
    };
    switch (n.type) {
      case 'Identifier': return first(writtenTo(n));
      case 'CallExpression': return fromCall(n, next, first);
      case 'AwaitExpression': return next(n.argument);
      case 'BinaryExpression': return /^(?:[-+*/%|&^]|\*\*|<<|>>>?)$/.test(n.operator) && !(n.operator === '+' && SAFE_PART.test(src.getText(n))) ? first([n.left, n.right]) : null;
      case 'UnaryExpression': return /^[-+~]$/.test(n.operator) ? next(n.argument) : null;
      case 'LogicalExpression': return first([n.left, n.right]);
      case 'ConditionalExpression': return first([n.consequent, n.alternate]);
      case 'TemplateLiteral': return n.expressions.some((x) => SAFE_PART.test(src.getText(x))) ? null : first(n.expressions);
      case 'AssignmentExpression': return next(n.right);
      case 'ArrayExpression': return first(n.elements.filter(Boolean));
      case 'MemberExpression': return n.computed ? (isListOfCodes(n.object) ? null : first([n.property, n.object])) : null;
      case 'ArrowFunctionExpression':
      case 'FunctionExpression':
      case 'FunctionDeclaration': return answerOf(n, seen, depth);
      default: return null;
    }
  }

  // tokens[Math.floor(Math.random() * tokens.length)] takes one that is there already.
  const isListOfCodes = (object) => /(?:tokens|keys|passwords|codes|secrets|otps|pins|accounts|users)$/i.test(pathOf(object)?.at(-1) ?? '');

  // Everything that a variable of this file is given: let text = …; text += …; signs.push(…)
  function writtenTo(id) {
    const v = findVariable(id);
    if (!v || v.defs[0]?.type !== 'Variable') return [];
    return v.references.slice(0, 60).flatMap((r) => (r.isWrite() ? (r.writeExpr && isWhole(r) ? [r.writeExpr] : []) : putInto(r.identifier)));
  }
  // const { token } = answer and for (const c of text) do not give the variable the whole value.
  const isWhole = (r) => !/^(?:Property|ArrayPattern|RestElement)$/.test(r.identifier.parent.type) && !/^For(?:Of|In)Statement$/.test(r.identifier.parent.parent?.parent?.type);

  function fromCall(n, next, first) {
    const name = calleeName(n);
    const callee = unwrap(n.callee);
    const on = callee.type === 'MemberExpression' ? unwrap(callee.object) : null;
    if (name === 'random' && on?.name === 'Math') return { node: n, what: 'Math.random()' };
    if (on && /^(?:random|sample|sampleSize|shuffle)$/.test(name) && (on.name === '_' || importOf(on)?.module?.startsWith('lodash'))) return { node: n, what: `${name}() of lodash` };
    const from = importOf(callee);
    if (from?.module === 'nanoid/non-secure') return { node: n, what: 'the quick version of nanoid' };
    finder ??= createCallFinder({ taint, file, project });
    const own = finder.ownFunction(callee);
    if (own && !callee.computed) return next(own);
    const target = finder.targetOf(callee);
    if (target?.module && finder.isInApp(target.module)) return { module: target.module, name: target.name };
    if (name === 'toString' && /^(?:16|36)$/.test(n.arguments[0]?.raw ?? '') && isTime(on)) return { node: n, what: 'the time' };
    if (on && KEEPS.test(name)) return next(on);
    if (on && MIXES.test(name)) return first([on, ...n.arguments]);
    if (CONVERTS.test(name ?? '')) return first([...n.arguments, ...(on ? [on] : [])]);
    return null;
  }

  // Date.now(), new Date().getTime(), +new Date()
  const isTime = (n) => /^\(?(?:Date\.now\(\)|\+?new Date\(\)(?:\.(?:getTime|valueOf)\(\))?)\)?$/.test(src.getText(n));

  function answerOf(fn, seen, depth) {
    if (answers.has(fn)) return answers.get(fn);
    answers.set(fn, null); // Also stops functions that call themselves.
    let found = null;
    for (const value of answersIn(fn)) {
      const source = sourceOf(value, seen, depth + 1);
      if (!found?.node) found = source ?? found;
    }
    answers.set(fn, found);
    return found;
  }

  function tell(name, value, node) {
    const source = sourceOf(value);
    if (!source) return;
    const isMaker = isFunction(value);
    if (source.module) {
      facts.codesFrom.push({ ...source, as: name, isMaker, line: node.loc.start.line });
      return;
    }
    // Some "nonces" only have to be different each time. A plain number, for example, makes a page draw itself again.
    const isNonce = /nonce/i.test(name) && !/token|secret|password|key/i.test(name);
    if (isNonce && unwrap(value) === source.node) return;
    const around = enclosingFunction(source.node);
    for (let fn = isMaker ? value : enclosingFunction(node); fn; fn = enclosingFunction(fn)) if (FOR_SHOW.test(functionName(fn) ?? '')) return; // createFakeUsers()
    const isHere = isMaker ? within(source.node, value) : around === enclosingFunction(node);
    const spot = isHere && !isMaker ? node : source.node;
    const isSpare = HAS_SAFE.test(src.getText(around ?? node).slice(0, 4000));
    const isUnsure = isSpare || (isNonce && !/Content-Security-Policy|script-src|openid|id_token|oauth/i.test(text));
    const who = isMaker ? `What ${name}() gives` : `"${name}"${isHere ? '' : ` in line ${node.loc.start.line}`}`;
    report({ who, spot, source, certainty: isUnsure ? 'potential' : 'likely', extra: isSpare ? ', when the safe way is missing' : '' });
  }
  const within = (inner, outer) => inner.range[0] >= outer.range[0] && inner.range[1] <= outer.range[1];

  // One finding for each code, also when it is put together from several random numbers.
  const told = new Set();
  function report({ who, spot, source, certainty, extra }) {
    const around = enclosingFunction(source.node);
    const keys = [`${around?.range[0] ?? ''} ${who.replace(/ in line \d+/, '')}`, source.node, spot.loc.start.line];
    if (keys.some((k) => told.has(k))) return;
    keys.forEach((k) => told.add(k));
    hit('predictable-token', spot, certainty, `${who} comes from ${source.what}${extra}`);
  }

  return {
    'VariableDeclarator'(node) {
      if (node.id.type === 'Identifier') look(node.id.name, node.init, node);
    },
    'AssignmentExpression'(node) {
      const left = unwrap(node.left);
      look(left.type === 'MemberExpression' ? propName(left) : left.name, node.right, node);
    },
    'Property'(node) {
      if (node.parent.type === 'ObjectExpression') look(keyName(node), node.value, node);
    },
    'PropertyDefinition'(node) {
      look(keyName(node), node.value, node);
    },
    'CallExpression'(node) {
      const name = node.arguments.length ? calleeName(node) : null;
      if (!name) return;
      if (node.arguments.length > 1 && SETS.test(name)) look(staticString(node.arguments[0]), node.arguments[1], node);
      else if (/^set[A-Z_]/.test(name)) look(name.replace(/^set_?/, ''), node.arguments[0], node);
    },
    'FunctionDeclaration': keep,
    'FunctionExpression': keep,
    'ArrowFunctionExpression': keep,
    'Program:exit'() {
      for (const [name, value, node] of wanted) tell(name, value, node);
      if (!mayMake || !/\bexports?\b/.test(text)) return;
      for (const fn of functions) {
        const names = namesOf(fn);
        const source = names.length && !names.some(makesCode) ? sourceOf(fn) : null;
        if (source?.node) for (const name of names) facts.randoms[name] = { line: source.node.loc.start.line, what: source.what, isTold: told.has(source.node) };
      }
    },
  };
}

// The code is made in one file and used in another.
export function tellAcrossFiles(facts, locate, report) {
  const told = new Set();
  for (const [path, { codesFrom }] of facts) for (const { module, name, as, isMaker, line } of codesFrom) {
    const to = locate(path, module, name);
    const random = to && facts.get(to.path)?.randoms[to.name];
    const key = random && `${to.path}:${random.line}`;
    if (!random || random.isTold || told.has(key)) continue;
    told.add(key);
    report({ rule: 'predictable-token', file: to.path, line: random.line, certainty: 'likely', note: `${isMaker ? `What ${as}() gives` : `"${as}"`} in ${path}, line ${line} comes from this ${random.what}` });
  }
}
