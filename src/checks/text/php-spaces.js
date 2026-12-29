// Gives every class in a PHP file its full name, so that two classes called Event are not mixed up:
// after "use Symfony\Contracts\EventDispatcher\Event;", Event means that one.
import { lineOf, walkPhp } from './php-tree.js';

const NOT_A_CLASS = /^(?:self|static|parent|array|callable|iterable|object|mixed|void|never|null|bool|boolean|int|integer|float|double|string|false|true|resource|numeric)$/i;

/**
 * Writes the full names into the tree. "written" keeps what stands in the file.
 * → every place that uses a class: [{ name, written, line, space, isOpen: found neither in "use" nor with a backslash, how: 'new', 'static', 'catch', 'instanceof', 'extends', 'trait' or 'type' }]
 */
export function giveFullNames(tree) {
  const uses = [];
  const parts = tree.children.filter((c) => c.kind === 'namespace');
  if (!parts.length) nameAll(tree, '', uses);
  for (const part of parts) nameAll(part, part.name?.name ?? part.name ?? '', uses);
  return uses;
}

function nameAll(top, space, uses) {
  const imports = new Map();
  for (const c of top.children ?? []) if (c.kind === 'usegroup' && c.type !== 'function' && c.type !== 'const') {
    for (const u of c.items) {
      if (u.type) continue;
      const full = `${c.name ? `${c.name}\\` : ''}${u.name}`.replace(/^\\/, '');
      imports.set((u.alias?.name ?? full.split('\\').at(-1)).toLowerCase(), full);
    }
  }
  const under = (name) => (space ? `${space}\\${name}` : name);

  function give(node, how) {
    if (!node) return;
    if (Array.isArray(node)) return node.forEach((n) => give(n, how));
    if (node.types) return node.types.forEach((n) => give(n, how));
    if (node.kind !== 'name' || node.written !== undefined || typeof node.name !== 'string') return;
    node.written = node.name;
    if (NOT_A_CLASS.test(node.name)) return;
    let isOpen = false;
    if (node.name.startsWith('\\')) node.name = node.name.slice(1);
    else if (node.resolution === 'rn') node.name = under(node.name);
    else {
      const [first, ...rest] = node.name.split('\\');
      const known = imports.get(first.toLowerCase());
      node.name = known ? [known, ...rest].join('\\') : under(node.name);
      isOpen = !known;
    }
    uses.push({ name: node.name, written: node.written, line: lineOf(node), space, isOpen, how });
  }

  walkPhp(top, (node) => {
    switch (node.kind) {
      case 'new': give(node.what, 'new'); break;
      case 'staticlookup': give(node.what, node.offset?.name === 'class' ? 'name' : 'static'); break;
      case 'catch': give(node.what, 'catch'); break;
      case 'bin': if (node.type === 'instanceof') give(node.right, 'instanceof'); break;
      case 'class': case 'interface': case 'trait': case 'enum': {
        const name = node.name?.name ?? node.name;
        if (typeof name === 'string') node.full = under(name);
        give(node.extends, 'extends');
        give(node.implements, 'extends');
        break;
      }
      case 'traituse': give(node.traits, 'trait'); break;
      case 'parameter': case 'property': case 'method': case 'function': case 'closure': case 'arrowfunc': give(node.type, 'type'); break;
    }
  });
}

/** The full name of a class in a type, or null for texts, numbers and lists */
export const classIn = (type) => (type?.kind === 'name' && !NOT_A_CLASS.test(type.name) ? type.name : null);
