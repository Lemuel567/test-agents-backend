// Functions that copy or set properties under any name. "__proto__" is such a name as well, and it leads to what all objects share.
import { calleeName, codeOf, functionName, isFunction, pathOf, staticString, unwrap, walk } from './ast.js';
import { createCallFinder } from './calls.js';
import { createOrigins } from './origins.js';

// How well a piece of code keeps the dangerous names out
const NONE = 0;
const HALF = 1;
const FULL = 2;
const strengthOf = (code) => (/['"`]constructor['"`]|['"`]prototype['"`]|Object\.create\(\s*null\s*\)|new Map\(/.test(code) ? FULL : /__proto__/.test(code) ? HALF : NONE);
const LOOKS_AT_NAME = /safe|valid|proto|pollut|forbid|block|den(?:y|ied)|(?<!h)allow|danger|reserved|illegal|exclude|ignore|skip/i;
const MERGES = /merge|extend|assign|mixin|defaults|deep|combine/i;
const CLONES = /^(?:deep_?)?(?:clone|copy|equals?|freeze|get)(?:_?deep)?$/i;
const LONGEST = 15_000;

export function copyRules({ src, taint, hit, side, file, project }) {
  const { findVariable, taintOf, named } = taint;
  const { originsOf, valuesOf } = createOrigins(findVariable);
  const writes = [];
  let finder = null;
  const textOf = (n) => src.getText(n).replace(/\s+/g, '');

  // One finding for each function, at the line that says the most.
  function checkFunction(fn, list) {
    const code = codeOf(src, fn);
    if (code.length > LONGEST || strengthOf(code) === FULL) return;
    const { calls } = partsOf(fn);
    const found = [];
    for (const node of list) {
      const left = unwrap(node.left);
      const key = unwrap(left.property);
      if (isNumber(key) || isEmpty(node.right, left) || staysInPlace(left, node.right, fn)) continue;
      const from = originsOf(key);
      const input = from.map((id) => taintOf(id)).find(Boolean) ?? null;
      if (!from.length || (side === 'browser' && !input)) continue;
      const deeper = goesDeeper(left, fn, calls);
      if (!deeper && !(isWalk(left) && originsOf(node.right).length)) continue;
      const guard = Math.max(strengthOf(code), guardedBefore(fn, key), ...calls.map((call) => guardOf(call, left.object, key)));
      if (guard === FULL || (guard === HALF && !goesThroughFunctions(code, calls, deeper))) continue;
      found.push({ node, input, guard, isBest: Boolean(deeper) && node.right.range[0] <= deeper.range[0] && node.right.range[1] >= deeper.range[1] });
    }
    const best = found.find((f) => f.isBest) ?? found[0];
    if (!best || (!best.input && isTool())) return;
    const name = functionName(fn);
    const who = name ? `${name}()` : 'This function';
    if (best.guard === HALF) hit('prototype-pollution', best.node, 'potential', `${who} only leaves out "__proto__", but "constructor" leads there as well`);
    else if (best.input) hit('prototype-pollution', best.node, 'likely', `${named(best.input)} decides which property is changed, also one called "__proto__"`);
    else hit('prototype-pollution', best.node, 'potential', `${who} also changes a property called "__proto__"`);
  }

  // node[key] = rebuild(node[key], change): what was there is changed and put back. Nothing comes from another object.
  function staysInPlace(left, right, fn) {
    const call = unwrap(right);
    if (call?.type !== 'CallExpression' || !call.arguments.length) return false;
    const isSame = (n) => textOf(n) === textOf(left) || (n.type === 'Identifier' && Boolean(findVariable(n)?.defs[0]?.node?.init) && textOf(findVariable(n).defs[0].node.init) === textOf(left));
    return call.arguments.some(isSame) && call.arguments.every((a, i) => isSame(a) || a.type === 'Literal' || (a.type === 'Identifier' && fn.params[i]?.name === a.name));
  }

  // "constructor" only leads further when functions are treated like other objects.
  function goesThroughFunctions(code, calls, deeper) {
    const isType = /typeof[^=!]{1,40}[=!]==?\s*['"]function['"]/;
    if (isType.test(code) || calls.some((call) => isType.test(codeOf(src, ownFunction(call.callee))))) return true;
    return !deeper && !/typeof|isObject|isPlain/i.test(code);
  }

  const ownFunction = (callee) => (finder ??= createCallFinder({ taint, file, project })).ownFunction(callee);

  // The function itself, and not a small one inside it: Object.keys(source).forEach((key) => …)
  function functionAround(node) {
    let found = null;
    for (let n = node.parent; n; n = n.parent) {
      if (!isFunction(n)) continue;
      found = n;
      if (n.parent.type !== 'CallExpression' || n.parent.callee === n) break;
    }
    return found;
  }

  // A script that reads and writes files of the app when a developer starts it: nothing uses its functions.
  const isTool = () => side !== 'browser' && !/\bmodule\.exports\b|\bexports\.\w|^[ \t]*export\b|\.listen\(/m.test(file.text) && /\bfs(?:\.promises)?\.|['"](?:node:)?fs(?:\/promises)?['"]|process\.argv/.test(file.text);

  const parts = new Map();
  function partsOf(fn) {
    if (!parts.has(fn)) {
      const calls = [];
      const writes = [];
      walk(fn, (n) => {
        if (n.type === 'CallExpression') calls.push(n);
        if (n.type === 'AssignmentExpression') writes.push(n);
        return true;
      });
      parts.set(fn, { calls, writes });
    }
    return parts.get(fn);
  }

  // list[i], where i counts
  function isNumber(node) {
    const n = unwrap(node);
    if (n.type === 'Literal') return typeof n.value === 'number';
    if (n.type === 'UpdateExpression') return true;
    if (n.type === 'BinaryExpression') return n.operator !== '+' || isNumber(n.left) || isNumber(n.right);
    if (n.type === 'MemberExpression') return pathOf(n)?.at(-1) === 'length';
    if (n.type !== 'Identifier') return false;
    const v = findVariable(n);
    return /Index$|^i(?:dx|ndex)$/.test(n.name) || v?.defs[0]?.name.typeAnnotation?.typeAnnotation?.type === 'TSNumberKeyword' || (v?.references ?? []).some((r) => r.identifier.parent.type === 'UpdateExpression' || (r.isWrite() && typeof unwrap(r.writeExpr)?.value === 'number'));
  }

  // Whether an expression can be target[key] itself, also through a variable: before, target[key] || {}, isPlain(before) ? before : {}
  function holds(value, isIt, depth = 0) {
    const n = unwrap(value);
    if (!n || depth > 6) return false;
    if (isIt(n)) return true;
    const next = (x) => holds(x, isIt, depth + 1);
    if (n.type === 'LogicalExpression') return next(n.left) || next(n.right);
    if (n.type === 'ConditionalExpression') return next(n.consequent) || next(n.alternate);
    if (n.type === 'AssignmentExpression') return next(n.left) || next(n.right);
    if (n.type === 'Identifier') {
      const v = findVariable(n);
      return v?.defs[0]?.type === 'Variable' && valuesOf(v).some(next);
    }
    // keys.reduce((all, key) => all[key], object)
    if (n.type === 'CallExpression' && calleeName(n) === 'reduce' && isFunction(unwrap(n.arguments[0]))) {
      const step = unwrap(n.arguments[0]);
      const back = step.body.type === 'BlockStatement' ? unwrap(step.body.body.at(-1)?.argument) : step.body;
      const all = step.params[0]?.name;
      return Boolean(all) && holds(back, (x) => x.type === 'MemberExpression' && x.computed && unwrap(x.object).name === all && !isNumber(x.property), depth + 1);
    }
    return false;
  }

  // The call that goes on with target[key]: merge(target[key], source[key]), set(object[first], rest, value)
  function goesDeeper(left, fn, calls) {
    const text = textOf(left);
    const isIt = (n) => n.type === 'MemberExpression' && n.computed && textOf(n) === text;
    const own = functionName(fn);
    return calls.find((call) => {
      const name = calleeName(call);
      if (/^[A-Z](?!bject\.)\w*\./.test(textOf(call.callee))) return false; // Delta.merge(before, after) makes a new one.
      if (!name || call.arguments.length < 2 || (name !== own && (!MERGES.test(name) || CLONES.test(name)))) return false;
      const helper = name === own ? null : ownFunction(call.callee);
      return call.arguments.some((a, i) => holds(a, isIt) && !(helper && onlyReads(helper, i)));
    }) ?? null;
  }

  // A function of this file that changes nothing in what it is given, and hands it on to nobody
  function onlyReads(helper, index) {
    const name = helper.params[index]?.name;
    if (!name) return false;
    const isGiven = (n) => {
      let x = unwrap(n);
      while (x?.type === 'MemberExpression') x = unwrap(x.object);
      return x?.name === name;
    };
    const { calls, writes } = partsOf(helper);
    return !writes.some((w) => isGiven(w.left)) && !calls.some((c) => c.arguments.some((a) => unwrap(a).name === name));
  }

  // while (…) object = object[keys.shift()]
  function isWalk(left) {
    const target = unwrap(left.object);
    const v = target.type === 'Identifier' ? findVariable(target) : null;
    if (!v) return holds(target, () => false);
    const isStep = (n) => n.type === 'MemberExpression' && n.computed && unwrap(n.object).name === target.name && !isNumber(n.property);
    return v.references.some((r) => r.isWrite() && !r.init && r.writeExpr && holds(r.writeExpr, isStep)) || valuesOf(v).some((x) => holds(x, () => false));
  }

  // target[key] = {} only makes room for the next step.
  function isEmpty(value, left) {
    const n = unwrap(value);
    if (/^(?:ObjectExpression|ArrayExpression)$/.test(n.type)) return !(n.properties ?? n.elements).length;
    if (n.type === 'ConditionalExpression') return isEmpty(n.consequent, left) && isEmpty(n.alternate, left);
    if (n.type === 'LogicalExpression') return isEmpty(n.left, left) && isEmpty(n.right, left);
    return n.type === 'MemberExpression' && textOf(n) === textOf(left);
  }

  // A small helper gets the name from a function that has looked at it: if (isSafeKey(key)) mixin(target, source[key], key)
  function guardedBefore(fn, key) {
    const at = key.type === 'Identifier' ? fn.params.findIndex((p) => p.name === key.name) : -1;
    const holder = fn.type === 'FunctionDeclaration' ? fn : fn.parent.type === 'VariableDeclarator' ? fn.parent : null;
    if (at < 0 || !holder) return NONE;
    const own = src.getDeclaredVariables(holder)[0];
    const uses = (own?.references ?? []).map((r) => r.identifier.parent).filter((n) => n.type === 'CallExpression' && n.callee.name === own.name && n.arguments[at]);
    return uses.length ? Math.min(...uses.map((call) => {
      const around = functionAround(call);
      return around ? Math.max(strengthOf(codeOf(src, around)), ...partsOf(around).calls.map((c) => (c === call ? NONE : guardOf(c, null, unwrap(call.arguments[at]))))) : NONE;
    })) : NONE;
  }

  // isSafeKey(key), keys.filter(isSafeKey), forbidden.includes(key), Object.hasOwn(target, key)
  function guardOf(call, target, key) {
    const callee = textOf(call.callee).replace(/\bprototype\./g, '');
    const args = call.arguments.map(unwrap);
    const isSame = (n) => n && textOf(n) === textOf(key);
    if (/hasOwn/i.test(callee)) return target && args.some(isSame) && (args.some((a) => textOf(a) === textOf(target)) || callee.startsWith(`${textOf(target)}.`)) ? FULL : NONE;
    // What a function of this file does is known. For others, the name has to say it.
    const byFunction = (n, name) => {
      const own = ownFunction(n);
      const strength = own ? strengthOf(codeOf(src, own)) : NONE;
      return strength || (LOOKS_AT_NAME.test(name) && (!own || /\.(?:includes|has|test)\(|\bin\b/.test(codeOf(src, own))) ? FULL : NONE);
    };
    const isList = /\.(?:filter|some|every|find)$/.test(callee);
    const given = isList ? args.filter((a) => a.type === 'Identifier').map((a) => byFunction(a, a.name)) : [];
    const names = new Set(originsOf(key).map((id) => id.name));
    const isAbout = args.some((a) => isSame(a) || (a.type === 'Identifier' && names.has(a.name)));
    return Math.max(NONE, ...given, isAbout ? byFunction(call.callee, callee) : NONE);
  }

  return {
    'AssignmentExpression'(node) {
      const left = unwrap(node.left);
      if (left.type === 'MemberExpression' && left.computed && /^(?:=|\?\?=|\|\|=)$/.test(node.operator) && staticString(left.property) === null && left.property.type !== 'Literal') writes.push(node);
    },
    'Program:exit'() {
      for (const [fn, list] of Map.groupBy(writes, functionAround)) if (fn) checkFunction(fn, list);
    },
  };
}
