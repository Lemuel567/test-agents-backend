// Habits that make a JavaScript server mix up its visitors, run out of connections, or break when a record does not exist.
import { PERSON_NAME } from '../names.js';
import { calleeName, codeOf, enclosingFunction, isFunction, pathOf, receiverOf, unwrap } from './ast.js';

const LOOKS_UP = /^(findOne|findById|findByPk|findUnique|findFirst|findOneBy|findOneAndUpdate|findByIdAndUpdate|findByIdAndDelete|findOneAndDelete|findOneAndRemove|findByIdAndRemove)$/;
const PASSES_ON = /^(populate|select|lean|exec|sort|session|cache|collation|maxTimeMS|comment)$/;
const OWN_RECORD = /\b(?:req|request|ctx|c)\.(?:user|auth|session|account|state|currentUser)\b|\b(?:decoded|payload|session|currentUser|token|claims)\??\.|\b(?:userId|user_id|uid)\b/; // Someone who is logged in exists.
const CHECKS = /^(assert\w*|ok|invariant|expect|check\w*|ensure\w*|must\w*|Boolean|isEmpty|isNil|isNull|notFound\w*|throwIf\w*)$/i;

export function habitRules({ src, taint, hit }) {
  const { findVariable } = taint;
  const textOf = (node) => codeOf(src, node);

  // The function that answers one visitor, or listens to one of them.
  function visitorOf(node) {
    for (let fn = enclosingFunction(node); fn; fn = enclosingFunction(fn)) if (fn.params.some((p) => p.type === 'Identifier' && /^_?(req|request|ctx|socket|ws)$/.test(p.name))) return fn;
    return null;
  }

  // --- One variable for everybody ---
  function checkShared(node) {
    const { left, right } = node;
    const value = unwrap(right);
    if (node.operator !== '=' || value.type === 'Literal' || value.name === 'undefined' || (value.type === 'ObjectExpression' && !value.properties.length) || (value.type === 'ArrayExpression' && !value.elements.length)) return;
    let name = null;
    if (left.type === 'Identifier') {
      const def = findVariable(left)?.defs[0];
      if (def?.type === 'Variable' && def.parent?.parent?.type === 'Program') name = left.name;
    } else if (left.type === 'MemberExpression') {
      const path = pathOf(left) ?? [];
      if (/^(global|globalThis)\.\w+$|^(req\.|request\.)?app\.locals\.\w+$/.test(path.join('.'))) name = path.at(-1);
    }
    if (!name || !PERSON_NAME.test(name) || !visitorOf(node)) return;
    // The app may keep its own key for another service this way.
    if (/token|session/i.test(name) && !/\b(req|request|ctx|user|body|jwt|sign)\b/.test(textOf(right))) return;
    hit('shared-between-visitors', node, 'likely', `"${textOf(left)}" is the same for everybody`);
  }

  // --- Records that may not be there ---
  function lookupIn(node) {
    let call = unwrap(node);
    if (call?.type !== 'AwaitExpression') return null;
    call = unwrap(call.argument);
    for (let i = 0; call?.type === 'CallExpression' && PASSES_ON.test(calleeName(call) ?? '') && i < 6; i++) call = unwrap(receiverOf(call));
    if (call?.type !== 'CallExpression' || !LOOKS_UP.test(calleeName(call) ?? '')) return null;
    const args = call.arguments.map((a) => textOf(a)).join(', ');
    return !visitorOf(node) || OWN_RECORD.test(args) || /upsert\s*:\s*true|_id\s*:\s*\w+\._id\b/.test(args) || /^\w+\._?id$/.test(args) ? null : call;
  }

  function checkFound(node) {
    const lookup = lookupIn(node.init);
    if (!lookup) return;
    const what = `${pathOf(lookup.callee)?.slice(-2).join('.') ?? calleeName(lookup)}()`;
    if (node.id.type === 'ObjectPattern') return hit('missing-record', node, 'likely', `${what} may find nothing, and then this line fails`);
    if (node.id.type !== 'Identifier') return;
    const variable = src.getDeclaredVariables(node)[0];
    const uses = (variable?.references ?? []).filter((r) => r.isRead()).map((r) => r.identifier).sort((a, b) => a.range[0] - b.range[0]);
    const first = uses[0];
    const p = first?.parent;
    const fails = (p?.type === 'MemberExpression' && p.object === first && !p.optional && !isTested(p)) || (p?.type === 'VariableDeclarator' && p.init === first && p.id.type === 'ObjectPattern');
    if (fails) hit('missing-record', p, 'likely', `${what} may find nothing, and "${first.name}" is used without a check`);
  }
  // expect(user.id), assert(user.id)
  const isTested = (node) => node.parent?.type === 'CallExpression' && node.parent.arguments.includes(node) && CHECKS.test(calleeName(node.parent) ?? '');

  // --- Connections that are never given back ---
  function checkGivenBack(node) {
    const call = unwrap(unwrap(node.init)?.argument ?? null);
    if (unwrap(node.init)?.type !== 'AwaitExpression' || call?.type !== 'CallExpression' || node.id.type !== 'Identifier') return;
    const on = textOf(receiverOf(call));
    if (!/^(connect|getConnection|acquire)$/.test(calleeName(call) ?? '') || !/pool|^db$|database|\bpg\b|mysql/i.test(on) || /mongoose|MongoClient|redis|amqp/i.test(on)) return;
    const fn = enclosingFunction(node);
    if (!fn) return;
    const { name } = node.id;
    const text = textOf(fn);
    const back = text.match(new RegExp(`\\b${name}\\??\\.(?:release|end|destroy|close)\\b|\\brelease\\w*\\(\\s*${name}\\b`, 'g')) ?? [];
    if (!back.length) {
      if (new RegExp(`\\breturn\\s+(?:\\{[^}]*\\b)?${name}\\b(?!\\.)|=\\s*${name}\\s*;`).test(text)) return;
      hit('left-open', node, 'likely', `"${name}" is never given back to the pool`);
    } else if (back.length === 1 && !/\bfinally\b/.test(text)) hit('left-open', node, 'potential', `"${name}" is not given back when something goes wrong. Move release() into "finally"`);
  }

  return {
    'AssignmentExpression'(node) { checkShared(node); },
    'VariableDeclarator'(node) {
      if (!node.init) return;
      checkFound(node);
      checkGivenBack(node);
    },
    'MemberExpression'(node) { // (await User.findById(id)).name
      if (node.optional || unwrap(node.object)?.type !== 'AwaitExpression') return;
      const lookup = lookupIn(node.object);
      if (lookup && !isFunction(node.parent)) hit('missing-record', node, 'likely', `${pathOf(lookup.callee)?.slice(-2).join('.') ?? calleeName(lookup)}() may find nothing, and then this line fails`);
    },
  };
}
