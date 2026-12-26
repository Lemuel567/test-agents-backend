// Follows a value back to what a function was given: path in const last = path.split('.').pop(), source in for (const key in source)
import { calleeName, isFunction, walk } from './ast.js';

const LISTS = /^(?:forEach|map|reduce|reduceRight|each|forIn|forOwn|some|every|filter|find|times)$|each|keys/i;

export function createOrigins(findVariable) {
  // Everything that a variable is given in this file
  const valuesOf = (v) => (v?.references ?? []).slice(0, 40).flatMap((r) => (r.isWrite() && r.writeExpr ? [r.writeExpr] : []));

  // The parameters that an expression is made from
  function originsOf(node, depth = 0, seen = new Set()) {
    if (!node || depth > 8) return [];
    const found = [];
    walk(node, (n) => {
      if (isFunction(n)) return false;
      if (n.type === 'MemberExpression' && !n.computed) {
        found.push(...originsOf(n.object, depth, seen));
        return false;
      }
      if (n.type === 'Property' && !n.computed) {
        found.push(...originsOf(n.value, depth, seen));
        return false;
      }
      if (n.type === 'Identifier' && !seen.has(n.name)) {
        seen.add(n.name);
        found.push(...originsOfName(n, depth, seen));
      }
      return true;
    });
    return found;
  }

  function originsOfName(id, depth, seen) {
    if (id.name === 'arguments') return [id];
    const v = findVariable(id);
    const def = v?.defs[0];
    if (def?.type === 'Parameter') {
      const fn = def.node;
      const call = fn.parent?.type === 'CallExpression' && fn.parent.arguments.includes(fn) && LISTS.test(calleeName(fn.parent) ?? '') ? fn.parent : null;
      if (!call) return [id];
      return [call.callee, ...call.arguments.filter((a) => a !== fn)].flatMap((a) => originsOf(a, depth + 1, seen));
    }
    if (def?.type !== 'Variable') return [];
    const loops = [def.node, ...v.references.filter((r) => r.isWrite()).map((r) => r.identifier)].flatMap((n) => {
      const loop = n.parent?.type === 'VariableDeclaration' ? n.parent.parent : n.parent;
      return /^For(?:In|Of)Statement$/.test(loop?.type ?? '') && loop.left !== undefined && loop.right ? [loop.right] : [];
    });
    return [...new Set([...loops, ...valuesOf(v)])].flatMap((x) => originsOf(x, depth + 1, seen));
  }

  return { originsOf, valuesOf };
}
