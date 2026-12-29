// Lists in a Firebase database that are loaded as a whole, although they grow with every new entry.
import { SMALL_LIST } from '../names.js';
import { calleeName, pathOf, receiverOf, shorten, staticString, unwrap } from './ast.js';

// These ask for a part of the list only.
const PARTS = /^(?:limit|limitToFirst|limitToLast|where|startAt|startAfter|endAt|endBefore|equalTo)$/;

export function wholeListRules({ src, taint, hit, text }) {
  if (!/firebase|firestore/i.test(text)) return {};
  const { importOf, findVariable } = taint;
  const from = (node) => (node.type === 'Identifier' ? importOf(node)?.module ?? '' : '');

  // The value behind a name that is set once: const q = query(…)
  function behind(node, depth = 0) {
    const n = unwrap(node);
    if (n?.type !== 'Identifier' || depth > 3) return n;
    const v = findVariable(n);
    const def = v?.defs.length === 1 ? v.defs[0] : null;
    if (def?.type !== 'Variable' || def.node.id.type !== 'Identifier' || !def.node.init || v.references.some((r) => r.isWrite() && !r.init)) return null;
    return behind(def.node.init, depth + 1);
  }

  // The name of the list when nothing cuts it: collection(db, 'posts'), query(collection(db, 'posts'), orderBy('date')), ref(db, 'posts')
  function wholeList(node) {
    const n = behind(node);
    if (n?.type !== 'CallExpression') return null;
    const name = calleeName(n);
    if (name === 'query') return n.arguments.slice(1).every((a) => { const part = behind(a); return part?.type === 'CallExpression' && !PARTS.test(calleeName(part) ?? ''); }) ? wholeList(n.arguments[0]) : null;
    if (!/^(?:collection|collectionGroup|ref|child)$/.test(name ?? '')) return null;
    const names = n.arguments.slice(1).map(staticString);
    return names.length === 1 && names[0] && /^\/?[\w-]+\/?$/.test(names[0]) ? names[0].replace(/\//g, '') : null;
  }

  // db.collection('posts').orderBy('date').get()
  function chained(node) {
    for (let n = unwrap(node); n?.type === 'CallExpression'; n = unwrap(receiverOf(n))) {
      const name = calleeName(n);
      if (name === 'collection') return receiverOf(n)?.type === 'CallExpression' && calleeName(receiverOf(n)) === 'doc' ? null : staticString(n.arguments[0]);
      if (name !== 'orderBy') return null;
    }
    return null;
  }

  return {
    'CallExpression'(node) {
      const name = calleeName(node);
      const module = from(node.callee);
      let list = null;
      if (/^(?:getDocs|onSnapshot)$/.test(name ?? '') && /firebase\/firestore/.test(module)) list = wholeList(node.arguments[0]);
      else if (/^(?:onValue|get)$/.test(name ?? '') && /firebase\/database/.test(module)) list = wholeList(node.arguments[0]);
      else if (/^(?:get|onSnapshot)$/.test(name ?? '') && node.callee.type === 'MemberExpression' && pathOf(node.callee)?.[0] !== 'axios') list = chained(receiverOf(node));
      if (list && !SMALL_LIST.test(list)) hit('load-everything', node, 'likely', `${shorten(src.getText(node.callee), 40)}() loads all of "${list}"`);
    },
  };
}
