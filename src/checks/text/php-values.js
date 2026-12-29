// What a value in PHP is, as far as the code shows it: $conn is a MySQLi connection, $q a question to a PDO database, $row one entry of its answer.
import { entryOf, functionName, innerOf, methodName, textIn } from './php-tree.js';

const INPUT = /^_(?:GET|POST|REQUEST|COOKIE)$/;
const ASKS = /^(?:query|prepare|mysqli_query|mysqli_prepare|mysqli_real_query|exec|execute_query)$/i;

/**
 * { type: 'PDO' } for new PDO(…) and PDO $db · { fn: 'mysqli_query', args } · { on: value, method: 'fetch', args } · { from: 'DB', method } for DB::connect()
 * { var: 'conn' } · { prop: 'conn' } for $this->conn · { entry: value, key } for $row['name'] · { text } · { list: how many, keys } · { is: 'input' | 'nothing' | 'number' | 'yes or no', key }
 * { either: [value, value] } · null when the code does not show it
 */
export function valueOf(node) {
  const n = innerOf(node);
  switch (n?.kind) {
    case 'new': return n.what?.kind === 'name' ? { type: n.what.name } : null;
    case 'call': return ofCall(n);
    case 'variable': return typeof n.name !== 'string' ? null : INPUT.test(n.name) ? { is: 'input', key: null } : n.name === '_SESSION' ? { is: 'session' } : { var: n.name };
    case 'offsetlookup': {
      const whole = valueOf(n.what);
      if (whole?.is === 'input' && whole.key === null) return { is: 'input', key: entryOf(n) };
      if (whole?.is === 'session') return null;
      return whole && { entry: whole, key: entryOf(n), isNumber: n.offset?.kind === 'number' };
    }
    case 'propertylookup': case 'nullsafepropertylookup':
      if (n.offset?.kind !== 'identifier') return null;
      return n.what?.kind === 'variable' && n.what.name === 'this' ? { prop: n.offset.name } : { field: n.offset.name, on: valueOf(n.what) };
    case 'staticlookup': return n.offset?.kind === 'variable' && n.what?.kind === 'name' ? { shared: n.offset.name, of: n.what.name } : null;
    case 'string': case 'encapsed': case 'nowdoc': return { text: textIn(n) };
    case 'bin': {
      if (n.type === '??') return { either: [valueOf(n.left), valueOf(n.right)] };
      const text = n.type === '.' ? textIn(n) : null;
      return text === null ? (/^(?:[-+*/%]|\*\*)$/.test(n.type) ? { is: 'number' } : n.type === '.' ? { text: '\u0000' } : /^(?:or|and|xor)$/i.test(n.type) ? null : { is: 'yes or no' }) : { text };
    }
    case 'array': return { list: n.items.length, keys: n.items.map((i) => (i?.key?.kind === 'string' ? i.key.value : null)), isOpen: n.items.some((i) => i?.unpack || i?.value?.kind === 'variadic' || i?.kind === 'variadic') };
    case 'nullkeyword': return { is: 'nothing' };
    case 'number': return { is: 'number' };
    case 'boolean': return n.value ? { is: 'yes or no' } : { is: 'nothing' };
    case 'cast': return /^string$/i.test(n.type) ? { text: '\u0000' } : /^(?:int|float)/i.test(n.type) ? { is: 'number' } : null;
    case 'retif': return { either: [valueOf(n.trueExpr ?? n.test), valueOf(n.falseExpr)] };
    default: return null;
  }
}

function ofCall(n) {
  const args = n.arguments ?? [];
  const fn = functionName(n);
  const method = fn ? null : methodName(n);
  const name = fn ?? method;
  if (!name) return null;
  const extra = ASKS.test(name) ? { args: args.slice(0, 2).map(valueOf) } : /^fetch|^mysqli_fetch|^setfetchmode$/i.test(name) ? { mode: modeOf(args) } : {};
  if (fn) return { fn, ...extra };
  if (n.what.kind === 'staticlookup') return n.what.what?.kind === 'name' ? { from: n.what.what.name, method, ...extra } : null;
  const inner = n.what.what;
  return { on: inner?.kind === 'variable' && inner.name === 'this' ? { self: true } : valueOf(inner), method, ...extra };
}

// PDO::FETCH_OBJ, MYSQLI_ASSOC: the name behind FETCH_, or '' when nothing is said.
function modeOf(args) {
  for (const a of args) {
    if (a.kind === 'staticlookup' && a.offset?.kind === 'identifier') return a.offset.name.replace(/^FETCH_/, '');
    if (a.kind === 'name' && /^MYSQLI_/.test(a.name)) return a.name.slice(7);
  }
  return args.length ? 'OTHER' : '';
}

/**
 * What a name surely was set to last, before something else runs: the entry of scope.sets, or null when it can be one of several.
 * at: { order, path } of the place that uses it
 */
export function lastSet(scope, name, at) {
  const sets = scope?.sets.get(name);
  if (!sets || !at) return null;
  const isAround = (path, inner) => path.length <= inner.length && path.every((p, i) => p.node === inner[i].node && p.part === inner[i].part);
  const last = sets.findLast((s) => s.order < at.order && isAround(s.path, at.path));
  if (!last) return null;
  // Set in another branch of the same question, which does not run together with this one
  const isElsewhere = (path) => { const i = path.findIndex((p, k) => p.node !== at.path[k]?.node || p.part !== at.path[k]?.part); return i >= 0 && at.path[i]?.node === path[i].node && path[i].part !== 'loop'; };
  const loops = at.path.filter((p) => p.part === 'loop' && !last.path.some((q) => q.node === p.node)).map((p) => p.node);
  const isUnclear = sets.some((s) => s !== last && ((s.order > last.order && s.order < at.order && !isElsewhere(s.path)) || (s.order > at.order && s.path.some((p) => loops.includes(p.node)))));
  return isUnclear ? null : last;
}

const BUILT_IN = { mysqli_connect: 'mysqli', mysqli_init: 'mysqli', mysqli_query: 'mysqli_result', mysqli_store_result: 'mysqli_result', mysqli_use_result: 'mysqli_result', mysqli_prepare: 'mysqli_stmt', mysqli_stmt_init: 'mysqli_stmt', mysqli_stmt_get_result: 'mysqli_result', mysqli_execute_query: 'mysqli_result', mysqli_fetch_all: 'rows', mysqli_fetch_assoc: 'row', mysqli_fetch_array: 'row', mysqli_fetch_row: 'row', password_hash: 'hash' };
const ANSWERS = {
  mysqli: { query: 'mysqli_result', prepare: 'mysqli_stmt', store_result: 'mysqli_result', use_result: 'mysqli_result', stmt_init: 'mysqli_stmt', execute_query: 'mysqli_result' },
  mysqli_stmt: { get_result: 'mysqli_result' },
  mysqli_result: { fetch_assoc: 'row', fetch_array: 'row', fetch_row: 'row', fetch_all: 'rows' },
  PDO: { query: 'PDOStatement', prepare: 'PDOStatement' },
  PDOStatement: { fetch: 'row', fetchall: 'rows', fetchcolumn: 'cell' },
};
const PLAIN_ROW = /^(?:|ASSOC|BOTH|NUM|NAMED)$/;

/** Follows values through variables, functions, classes and files. world: createPhpWorld() */
export function createTypes(world) {
  // Every question that goes through other files is answered once. One that leads back to itself has no answer.
  const known = new Map();
  function once(owner, key, find) {
    if (!known.has(owner)) known.set(owner, new Map());
    const own = known.get(owner);
    if (own.has(key)) return own.get(key);
    own.set(key, null);
    const answer = find();
    own.set(key, answer);
    return answer;
  }

  /** 'PDO', 'mysqli_result', 'row', 'rows', 'cell', 'hash', 'input', 'text', … or the name of an own class; null when that is not clear. place: { info, scope, cls, at: { order, path } } */
  function typeOf(value, place, depth = 0) {
    if (!value || depth > 12) return null;
    const next = (v, where = place) => typeOf(v, where, depth + 1);
    if (value.type) return value.type;
    if (value.is) return value.is;
    if ('text' in value) return 'text';
    if ('list' in value) return 'list';
    if (value.either) return same(value.either.map((v) => next(v)));
    if (value.fn) {
      const own = world.functionNamed(value.fn);
      if (own) return ofReturns(own, depth);
      return BUILT_IN[value.fn] && !(value.fn === 'mysqli_fetch_all' && value.mode === 'OTHER') ? BUILT_IN[value.fn] : null;
    }
    if (value.var) {
      const scope = scopeWith(place.scope, value.var);
      const sure = place.at && scope === place.scope ? lastSet(scope, value.var, place.at) : null;
      if (sure && sure.how !== 'entry' && sure.how !== 'change') return sure.value ? next(sure.value, { ...place, at: sure }) : null;
      const sets = scope?.sets.get(value.var);
      if (!sets) return scope || place.scope?.kind !== 'page' ? null : ofPage(value.var, place.info, depth);
      return same(sets.map((s) => (s.how === 'entry' || s.how === 'change' ? undefined : s.value ? next(s.value, { ...place, scope, at: s }) : 'unknown')));
    }
    if (value.page) return ofPage(value.page, place.info, depth);
    if (value.outside) return next({ var: value.name }, { ...place, scope: value.outside });
    if (value.given) return ofGiven(value, place, depth);
    if (value.prop) return ofProp(value.prop, value.of ? world.classNamed(value.of) : place.cls ?? place.scope?.cls, place, depth);
    if (value.shared) return ofProp(value.shared, /^(?:self|static)$/i.test(value.of) ? place.cls ?? place.scope?.cls : world.classNamed(value.of), place, depth);
    if (value.oneOf) return { rows: 'row', row: 'cell', mysqli_result: 'row', PDOStatement: 'row' }[next(value.oneOf)] ?? null;
    if (value.entry) {
      const whole = next(value.entry);
      if (whole === 'rows') return value.key === null ? 'row' : null;
      return whole === 'row' ? 'cell' : whole === 'input' ? 'input' : null;
    }
    if (value.method) {
      const type = ownerOf(value, place, depth);
      return type ? ofMethod(type, value, depth) : null;
    }
    return null;
  }

  // The class that a method is called on: $store->update(…), $this->update(…), Store::update(…)
  function ownerOf(value, place, depth) {
    if (value.on?.self || /^(?:self|static|parent)$/i.test(value.from ?? '')) return (place.cls ?? place.scope?.cls)?.full;
    return value.from ?? typeOf(value.on, place, depth + 1);
  }

  // Two classes can have a method of the same name. 'yes': the call means this one, 'no': another one, null: that is not clear.
  function means(call, fn, place, depth) {
    if (!call.on || world.methodsNamed(fn.name).length < 2) return 'yes';
    const cls = world.classNamed(ownerOf(call.on, place, depth) ?? '');
    const own = cls && world.methodOf(cls, fn.name.toLowerCase());
    if (!own || own.isAbstract) return null;
    return own === fn ? 'yes' : world.chain(fn.cls ?? cls).includes(cls) ? null : 'no';
  }

  // An arrow function sees the names around it.
  function scopeWith(scope, name) {
    let s = scope;
    while (s && !s.sets.has(name) && s.kind === 'arrow') s = s.parent;
    return s?.sets.has(name) ? s : null;
  }

  // All of them say the same, apart from null and false, which only mean that nothing was found.
  function same(types) {
    const real = types.filter((t) => t !== undefined && t !== 'nothing');
    return real.length && real.every((t) => t === real[0]) && real[0] !== 'unknown' ? real[0] : null;
  }

  function ofReturns(fn, depth) {
    if (!fn.returns?.length) return null;
    return once(fn, 'returns', () => same(fn.returns.map((v) => (v ? typeOf(v, { info: fn.info, scope: null, cls: fn.cls }, depth + 1) ?? 'unknown' : 'nothing'))));
  }

  function ofMethod(type, value, depth) {
    const cls = world.classNamed(type);
    const method = value.method.toLowerCase();
    if (cls) {
      const own = world.methodOf(cls, method);
      if (own) return ofReturns(own, depth);
    }
    const kind = world.builtInOf(type);
    const answer = ANSWERS[kind]?.[method];
    if (!answer) return null;
    // fetch(PDO::FETCH_OBJ) gives an object, fetchAll(PDO::FETCH_COLUMN) a plain list.
    if (kind === 'PDOStatement' && /^fetch(?:all)?$/.test(method)) return PLAIN_ROW.test(value.mode ?? '') && !(value.mode === '' && world.hasOtherMode) ? answer : null;
    return answer;
  }

  // A variable of the page: this file sets it, one that it loads, or one that loads it.
  function ofPage(name, info, depth) {
    return once(info, `page:${name}`, () => {
      const found = world.pageValues(name, info);
      return found ? same(found.map((x) => (x.value ? typeOf(x.value, { info: x.info, scope: null, cls: null }, depth + 1) ?? 'unknown' : 'unknown'))) : null;
    });
  }

  // What the callers hand over: new Product($db)
  function ofGiven(value, place, depth) {
    const fn = value.to ?? world.factOf(place.scope);
    const index = fn?.params.findIndex((p) => p.name === value.given) ?? -1;
    if (index < 0) return null;
    return once(fn, index, () => {
      const calls = world.callsTo(fn);
      return calls?.length ? same(calls.map((c) => {
        const from = { info: c.info, scope: null, cls: c.cls };
        const answer = means(c, fn, from, depth + 1);
        if (answer === 'no') return undefined;
        return (answer && c.values[index] ? typeOf(c.values[index], from, depth + 1) : null) ?? 'unknown';
      })) : null;
    });
  }

  function ofProp(name, cls, place, depth) {
    if (!cls) return null;
    return once(cls, name, () => {
      const values = world.propValues(cls, name);
      return values ? same(values.map((v) => (v ? typeOf(v.value, { info: v.info, scope: null, cls: v.cls }, depth + 1) ?? 'unknown' : undefined))) : null;
    });
  }

  return typeOf;
}
