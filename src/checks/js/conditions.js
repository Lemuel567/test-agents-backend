// Conditions that are always true, and lists that get shorter while a loop goes through them.
import { decidesNothing } from '../text/always.js';
import { plain } from '../text/python-code.js';
import { calleeName, isFunction, propName, receiverOf, shorten, unwrap, walk } from './ast.js';

const NOT_ASKED = {
  why: 'Without the brackets, the code does not call the function. It only asks whether the function exists, and that is always "yes".',
  fix: 'Write the brackets behind the name.', example: 'if (isAdmin(user)) showSettings()',
};
const EVERYBODY = {
  title: 'Everybody counts as logged in', severity: 'critical',
  why: 'Without the brackets, the code does not ask whether somebody is logged in. It only asks whether the function exists, and that is always "yes". So the pages behind it are open to everybody.',
  fix: 'Write the brackets behind the name.', example: 'if (req.isAuthenticated()) return next()\nres.redirect(\'/login\')',
};

export function conditionRules({ src, taint, hit, project, file }) {
  const { findVariable, importOf } = taint;
  const told = new Set();

  function check(test, isValue) {
    const n = unwrap(test);
    if (!n || told.has(n)) return;
    told.add(n);
    if (n.type === 'LogicalExpression') {
      const wrong = decidesNothing(src.getText(n), isValue);
      if (wrong && !wrong.never) return void hit('always-true', n, 'confirmed', wrong.note);
    }
    if (!isValue) for (const q of questions(n)) checkUncalled(q);
  }
  // !(a && b) || c → a, b, c
  function* questions(node) {
    const n = unwrap(node);
    if (n?.type === 'LogicalExpression' && n.operator !== '??') {
      yield* questions(n.left);
      yield* questions(n.right);
    } else if (n?.type === 'UnaryExpression' && n.operator === '!') yield* questions(n.argument);
    else if (n) yield n;
  }

  // if (isAdmin) with  function isAdmin() { … }
  function checkUncalled(n) {
    if (n.type === 'MemberExpression' && propName(n) === 'isAuthenticated' && /^(?:req|request|ctx)$/.test(src.getText(n.object)) && project.ask('uses passport', (code) => /\bpassport\b/.test(code))) {
      return void hit('always-true', n, 'confirmed', `${src.getText(n)} is a function, and nothing calls it`, undefined, EVERYBODY);
    }
    if (n.type !== 'Identifier') return;
    const variable = findVariable(n);
    const [d] = variable?.defs ?? [];
    if (!d || variable.defs.length !== 1 || variable.references.some((r) => r.isWrite() && !r.init)) return;
    const isHere = d.type === 'FunctionName' || (d.type === 'Variable' && d.node.id.type === 'Identifier' && d.parent.kind === 'const' && isFunction(unwrap(d.node.init)));
    const isThere = !isHere && d.type === 'ImportBinding' && isFunctionIn(importOf(n));
    // Older browsers may not know it: if (structuredClone) …
    if (isHere || isThere) hit('always-true', n, 'confirmed', `${n.name} is a function, and nothing calls it`, undefined, NOT_ASKED);
  }
  function isFunctionIn(from) {
    const there = from?.name && from.name !== '*' ? project.resolveImport(file.path, from.module) : null;
    if (!there) return false;
    const n = plain(from.name);
    return new RegExp(`^export[ \\t]+(?:async[ \\t]+)?function[ \\t]*\\*?[ \\t]*${n}\\b|^export[ \\t]+const[ \\t]+${n}[ \\t]*=[ \\t]*(?:async[ \\t]*)?(?:function\\b|\\([^()]*\\)[ \\t]*=>|\\w+[ \\t]*=>)`, 'm').test(there.text);
  }

  // ---- items.forEach((item, i) => { if (!item) items.splice(i, 1) })
  // Takes something out of `list` in this part of the code, and goes on with the loop: the call, or null.
  function takesOut(body, list, isLoop) {
    let found = null;
    walk(body, (n) => {
      if (found || (isFunction(n) && n !== body)) return false;
      if (n.type !== 'CallExpression' || !/^(?:splice|shift)$/.test(calleeName(n) ?? '') || src.getText(receiverOf(n) ?? n) !== list) return true;
      if (calleeName(n) === 'splice' && (n.arguments.length > 2 || /^0$/.test(src.getText(n.arguments[1] ?? n)))) return true; // It puts something in.
      if (!isLoop || !stops(n, body)) found = n;
      return true;
    });
    return found;
  }
  // items.splice(i, 1); break;   items.splice(i, 1); i--;   return items.splice(i, 1);
  function stops(call, body) {
    for (let n = call; n && n !== body.parent; n = n.parent) {
      if (/^(?:ReturnStatement|ThrowStatement)$/.test(n.type)) return true;
      const list = n.parent?.type === 'BlockStatement' ? n.parent.body : n.parent?.type === 'SwitchCase' ? n.parent.consequent : null;
      const later = list?.slice(list.indexOf(n) + 1) ?? [];
      if (later.some((s) => /^(?:BreakStatement|ReturnStatement|ThrowStatement)$/.test(s.type)) && n.type !== 'IfStatement') return true;
      if (n === body) return false;
    }
    return false;
  }
  const isPlain = (node) => /^[\w$.]+$/.test(src.getText(node)) ? src.getText(node) : null;
  // With  item.id === id  only one entry fits, and nobody notices the one that is left out.
  const findsOne = (call, body) => {
    for (let n = call.parent; n && n !== body.parent; n = n.parent) if (n.type === 'IfStatement' && /={2,3}/.test(src.getText(n.test)) && !/[<>]|!=/.test(src.getText(n.test))) return true;
    return false;
  };
  const tell = (call, list, body) => { if (call && !findsOne(call, body)) hit('list-changed-in-loop', call, 'likely', `After this, "${shorten(list, 30)}" is shorter than the loop thinks, and the next entry is left out`, undefined, SHORTER); };

  const conditional = (node) => check(node.test, false);
  return {
    IfStatement: conditional, ConditionalExpression: conditional, WhileStatement: conditional, DoWhileStatement: conditional,
    ReturnStatement(node) { if (node.argument) check(node.argument, true); },
    ArrowFunctionExpression(node) { if (node.body.type === 'LogicalExpression') check(node.body, true); },
    CallExpression(node) {
      if (calleeName(node) !== 'forEach' || !isFunction(unwrap(node.arguments[0]))) return;
      const list = isPlain(receiverOf(node) ?? node);
      const { body } = unwrap(node.arguments[0]);
      if (list) tell(takesOut(body, list, false), list, body);
    },
    ForOfStatement(node) {
      const list = isPlain(node.right);
      if (list) tell(takesOut(node.body, list, true), list, node.body);
    },
    ForStatement(node) {
      const m = /^([\w$]+)\s*<\s*([\w$.]+)\.length$/.exec(src.getText(node.test ?? node));
      if (!m || !new RegExp(`^(?:${plain(m[1])}\\+\\+|\\+\\+${plain(m[1])}|${plain(m[1])}\\s*\\+=\\s*1)$`).test(src.getText(node.update ?? node))) return;
      if (new RegExp(`(?<![\\w$.])(?:${plain(m[1])}\\s*(?:--|[-+*]?=(?!=))|--\\s*${plain(m[1])}(?![\\w$]))`).test(src.getText(node.body))) return;
      tell(takesOut(node.body, m[2], true), m[2], node.body);
    },
  };
}
const SHORTER = {
  why: 'When an entry is taken out, all later ones move up by one place. The loop goes on to the next place, so it jumps over the entry that has just moved there.',
  fix: 'Make a new list with filter(), or go through the list from the end.', example: 'const kept = items.filter((item) => item.name)\n\nfor (let i = items.length - 1; i >= 0; i--) {\n  if (!items[i].name) items.splice(i, 1)\n}',
};
