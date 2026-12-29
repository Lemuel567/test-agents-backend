// The SQL queries in PHP code: their text, and the values that go into them.
import { isVariable, textIn } from './php-tree.js';
import { lastSet, valueOf } from './php-values.js';

export const RUNS = /^(?:query|exec|execute_query|real_query|mysqli_query|mysqli_real_query|mysqli_execute_query)$/i; // They get the text and run it at once.
export const PREPARES = /^(?:prepare|mysqli_prepare)$/i;
export const EXECUTES = /^(?:execute|mysqli_stmt_execute|mysqli_execute)$/i;

/** The text of the query that a prepared statement stands for, when nothing else can stand in the variable */
export const queryOf = (node, at) => prepared(valueOf(node), at.scope, at, 0);

function prepared(value, scope, at, depth) {
  if (!value || depth > 4) return null;
  if (value.var) {
    const last = lastSet(scope, value.var, at);
    return last?.value ? prepared(last.value, scope, last, depth + 1) : null;
  }
  return PREPARES.test(value.method ?? value.fn ?? '') ? textOf(value.args?.[value.fn ? 1 : 0], scope, at, depth + 1) : null;
}

/** The text that a value surely has. Parts that are only known later are the sign \u0000. */
export function textOf(value, scope, at, depth = 0) {
  if (!value || depth > 6) return null;
  if (value.var) {
    const sets = scope.sets.get(value.var) ?? [];
    const last = lastSet(scope, value.var, at);
    if (!last?.value || sets.some((s) => s.how === 'change')) return null; // $sql .= ' AND …'
    return textOf(last.value, scope, last, depth + 1);
  }
  return typeof value.text === 'string' ? value.text : null;
}

/** The query that a call hands to the database at once or prepares: { text, node }, or null for other calls */
export function textAt(c) {
  if (!c.name || !(RUNS.test(c.name) || PREPARES.test(c.name))) return null;
  const node = c.node.arguments?.[c.isMethod ? 0 : 1];
  return node ? { text: textOf(valueOf(node), c.scope, c), node: sourceOf(node, c) } : null;
}

/** The expression behind a variable: "SELECT …$name…" for $sql */
export function sourceOf(node, at, depth = 0) {
  if (!isVariable(node) || depth > 4) return node;
  const last = lastSet(at.scope, node.name, at);
  return last?.node && last.how === 'set' ? sourceOf(last.node, { ...last, scope: at.scope }, depth + 1) : node;
}

/** "SELECT … WHERE name = '$name'" in pieces: [{ text } or { node }] */
export function piecesOf(node) {
  if (node?.kind === 'encapsed') return node.value.flatMap((p) => (p.expression?.kind === 'string' ? [{ text: p.expression.value }] : [{ node: p.expression }]));
  if (node?.kind === 'bin' && node.type === '.') return [...piecesOf(node.left), ...piecesOf(node.right)];
  const text = textIn(node);
  return text === null ? [{ node }] : [{ text }];
}

/** What the gaps of a prepared query get. c: the call that prepares it. → Map(0, 1, … or name → { node, at }), or null when that is not clear */
export function valuesFor(c, facts) {
  const name = nameFor(c, facts);
  if (!name) return null;
  const out = new Map();
  const isOwn = (node) => isVariable(node, name);
  for (const x of facts.calls) {
    if (x.scope !== c.scope || x.order < c.order || x.isLoose || !x.name) continue;
    const method = x.name.toLowerCase();
    const on = x.isMethod ? x.node.what.what : x.node.arguments?.[0];
    const args = x.isMethod ? x.node.arguments : x.node.arguments?.slice(1);
    // $db->prepare(…)->execute([…])
    if (!isOwn(on) && !(x.isMethod && on === c.node)) continue;
    if (method === 'prepare' && x !== c) break;
    if (/^(?:bind_param|mysqli_stmt_bind_param)$/.test(method)) args.slice(1).forEach((node, i) => out.set(i, { node, at: x }));
    else if (/^bind(?:value|param)$/.test(method) && args.length > 1) {
      const key = args[0].kind === 'number' ? Number(args[0].value) - 1 : args[0].kind === 'string' ? args[0].value.replace(/^:/, '') : null;
      if (key !== null) out.set(key, { node: args[1], at: x });
    } else if (EXECUTES.test(method) && args[0]?.kind === 'array') args[0].items.forEach((i, k) => { if (i?.value) out.set(i.key?.kind === 'string' ? i.key.value.replace(/^:/, '') : k, { node: i.value, at: x }); });
  }
  return out;
}

// $q in $q = $db->prepare(…)
function nameFor(c, facts) {
  for (const [name, sets] of c.scope.sets) if (sets.some((s) => s.node && within(s.node, c.node))) return name;
  return facts.calls.some((x) => x.isMethod && x.node.what.what === c.node) ? '' : null;
}
const within = (node, call) => node === call || (node?.kind === 'silent' && within(node.expr, call)) || (node?.kind === 'assign' && within(node.right, call)) || (node?.kind === 'bin' && within(node.left, call));

/** The gaps of a query: { count: how many ?, names: ['email' for :email] }; null when parts of the query are only known later. */
export function marks(sql) {
  if (typeof sql !== 'string') return null;
  const bare = sql.replace(/'(?:[^'\\]|\\.|'')*'|"(?:[^"\\]|\\.)*"/g, "''").replace(/--[^\n]*|\/\*[^]*?\*\//g, ' ');
  if (bare.includes('\u0000')) return null;
  return { count: (bare.match(/\?/g) ?? []).length, names: [...new Set([...bare.matchAll(/(?<![:\w]):([a-z_]\w*)/gi)].map((m) => m[1]))] };
}
