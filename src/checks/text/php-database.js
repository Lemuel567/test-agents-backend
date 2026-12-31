// PHP code that talks to its database in a way that cannot work: PDO and MySQLi mixed up, too few values, one row read like a list.
import { isOpenSearch, SMALL_LIST } from '../names.js';
import { closest } from './python-lookups.js';
import { isVariable, lineOf } from './php-tree.js';
import { createTypes, lastSet, valueOf } from './php-values.js';
import { marks, queryOf, textAt } from './php-queries.js';
import { amount, tooFew } from './php-names.js';
import { fills, phpClass, phpFunction } from './php-world.js';

const NAMES = { mysqli: 'a MySQLi connection', mysqli_stmt: 'a prepared query of MySQLi', mysqli_result: 'an answer of MySQLi', PDO: 'a PDO connection', PDOStatement: 'a query or an answer of PDO' };
const FAMILY = { mysqli: 'MySQLi', mysqli_stmt: 'MySQLi', mysqli_result: 'MySQLi', PDO: 'PDO', PDOStatement: 'PDO' };

// What the other family calls the same thing
const INSTEAD = {
  PDO: {
    bind_param: 'bindValue(), or hand the values to execute([…])', bind_result: 'fetch()', get_result: 'fetch() or fetchAll() on the same variable', fetch_assoc: 'fetch(PDO::FETCH_ASSOC)', fetch_array: 'fetch()', fetch_row: 'fetch(PDO::FETCH_NUM)', fetch_object: 'fetchObject()', fetch_all: 'fetchAll()',
    num_rows: 'rowCount()', affected_rows: 'rowCount()', insert_id: 'lastInsertId()', real_escape_string: 'prepare() with ? in the query', escape_string: 'prepare() with ? in the query', begin_transaction: 'beginTransaction()', rollback: 'rollBack()', close: '$variable = null', error: 'errorInfo()', connect_error: 'try { … } catch (PDOException $e)',
    set_charset: 'charset=utf8mb4 in the address of the database', store_result: 'fetchAll()', free_result: 'closeCursor()', free: 'closeCursor()', data_seek: 'fetchAll()', multi_query: 'exec()', autocommit: 'beginTransaction()', error_list: 'errorInfo()', errno: 'errorCode()',
  },
  MySQLi: {
    bindparam: 'bind_param()', bindvalue: 'bind_param()', fetch: 'fetch_assoc()', fetchall: 'fetch_all(MYSQLI_ASSOC)', fetchcolumn: 'fetch_column()', fetchobject: 'fetch_object()', rowcount: 'num_rows after SELECT, affected_rows after INSERT, UPDATE and DELETE', lastinsertid: 'insert_id', begintransaction: 'begin_transaction()',
    quote: 'prepare() with ? in the query', exec: 'query()', errorinfo: 'error', errorcode: 'errno', setattribute: 'mysqli_report() or options()', intransaction: 'begin_transaction()', closecursor: 'free()', setfetchmode: 'fetch_assoc()',
  },
};
// A step that is missing in between: $stmt->fetch_assoc() needs $stmt->get_result() first.
const STEP = {
  mysqli: { fetch_assoc: 'query() first and take the row from its answer', fetch_all: 'query() first and take the rows from its answer', fetch_array: 'query() first and take the row from its answer', fetch_row: 'query() first and take the row from its answer', bind_param: 'prepare() first', execute: 'prepare() first', get_result: 'prepare() and execute() first', num_rows: 'query() first. Its answer has num_rows' },
  mysqli_stmt: { fetch_assoc: 'get_result()->fetch_assoc()', fetch_all: 'get_result()->fetch_all(MYSQLI_ASSOC)', fetch_array: 'get_result()->fetch_array()', fetch_row: 'get_result()->fetch_row()', fetch_object: 'get_result()->fetch_object()' },
  mysqli_result: { insert_id: 'insert_id of the connection', affected_rows: 'affected_rows of the connection', error: 'error of the connection', execute: 'prepare() instead of query()', bind_param: 'prepare() instead of query()', close: 'free()' },
  PDO: { fetch: 'query() first and take the row from its answer', fetchall: 'query() first and take the rows from its answer', execute: 'prepare() first', rowcount: 'query() or prepare() first. Its answer has rowCount()', bindparam: 'prepare() first', bindvalue: 'prepare() first' },
  PDOStatement: { lastinsertid: 'lastInsertId() of the connection', query: 'execute()', prepare: 'prepare() of the connection' },
};

const MIXED = {
  title: 'A database call that does not exist here', why: 'PHP can talk to MySQL in two ways, PDO and MySQLi. Their functions have different names, and a variable of one does not know the functions of the other. The page stops with "Call to undefined method".', fix: 'Use the function that the note names, or stay with one of the two in the whole app.',
  example: "$stmt = $pdo->prepare('SELECT id, name FROM users WHERE email = ?');\n$stmt->execute([$email]);\n$user = $stmt->fetch(PDO::FETCH_ASSOC);",
};
const EMPTY = { title: 'A value is asked that is not there', why: 'PHP shows a warning and carries on with an empty value. Whatever depends on it goes wrong, for example a question that is never true.', fix: 'Use the name from the note.', example: '$result = $conn->query($sql);\nif ($result->num_rows > 0) { /* … */ }' };
const COUNTS = { title: 'The number of values does not fit the query', why: 'Each gap in the query needs exactly one value. If there are too many or too few, the page stops with an error.', fix: 'Count the gaps and the values, and make them equal.', example: "$stmt = $conn->prepare('INSERT INTO users (name, email) VALUES (?, ?)');\n$stmt->bind_param('ss', $name, $email);" };
const NO_VARIABLE = { title: 'A variable is needed here', why: 'This function fills or keeps the variable that it gets. A fixed value or a calculation has no place for that, so the page stops with an error.', fix: 'Put the value into a variable first, and hand that over.', example: "$status = 'open';\n$stmt->bind_param('s', $status);" };
const ONE_ROW = { title: 'One row is read like a list of rows', why: 'fetch() gives a single row. A loop over it runs through its columns, so the code asks a plain text for a column. The page stops with an error.', fix: 'Take all rows if you want a list, or read the row without a loop.', example: '$users = $stmt->fetchAll();\nforeach ($users as $user) {\n    echo htmlspecialchars($user[\'name\']);\n}' };
const LIST = { title: 'A list of rows is read like a single row', why: 'The variable holds all rows, one below the other. It has no column with this name, so the value is always empty.', fix: 'Take one row, or go through the list with a loop.', example: '$user = $stmt->fetch();\necho htmlspecialchars($user[\'name\']);' };
const ANSWER = { title: 'The answer of the database is used without taking a row from it', why: 'A query gives an object that hands out rows one after the other. It is neither a row nor a list itself, so the page stops with an error.', fix: 'Take a row, or all rows, from the answer first.', example: '$result = $conn->query($sql);\n$user = $result->fetch_assoc();\necho htmlspecialchars($user[\'name\']);' };
const SWAPPED = { title: 'Two values stand in the wrong order', why: 'Each value goes to the place where the function expects the other one, so the call cannot work.', fix: 'Swap them.', example: '$result = mysqli_query($conn, $sql);' };

// mysqli_query($conn, …): what the first value has to be
const FIRST = [
  [/^mysqli_(?:query|prepare|real_escape_string|escape_string|error|errno|insert_id|affected_rows|close|begin_transaction|commit|rollback|autocommit|set_charset|select_db|multi_query|real_query|store_result|error_list|execute_query|ping|character_set_name)$/, 'mysqli'],
  [/^mysqli_(?:fetch_\w+|num_rows|num_fields|free_result|data_seek)$/, 'mysqli_result'],
  [/^mysqli_(?:stmt_\w+|execute)$/, 'mysqli_stmt'],
];
const FIXED = /^(?:string|number|boolean|nullkeyword|array|encapsed|nowdoc|bin|retif|cast|unary|match)$/;

/** facts: what readScopes() gave for this file. world: createPhpWorld() */
// Runs by hand, or gives out everything on purpose: setup.php, export.php
const MEANS_ALL = /(^|\/)(?:database|migrations?|console|commands?|cron|bin|scripts?|jobs)\/|(?:install|setup|seed|export|backup|report|print|csv|excel|pdf|sync|import|test)\w*\.php$/i;
const GIVES_FILE = /\bfputcsv\b|text\/csv|Content-Disposition|\bFPDF\b|Dompdf|PhpSpreadsheet/i;

export function checkPhpDatabase({ info, facts, world }, hit) {
  const typeOf = world.typeOf ??= createTypes(world);
  const placeOf = (x) => ({ info, scope: x.scope, cls: x.cls, at: x });
  const typeAt = (node, x) => typeOf(valueOf(node), placeOf(x));
  const nameOf = (node) => (isVariable(node) ? `$${node.name}` : node?.kind === 'propertylookup' && isVariable(node.what, 'this') ? `$this->${node.offset?.name}` : null);
  // Whoever asks this first knows that both can happen: if ($conn instanceof PDO), method_exists($stmt, 'fetch')
  const isAsked = (name) => world.asksFor.has(name.toLowerCase()) || facts.classUses.some((u) => u.how === 'instanceof' && FAMILY[phpClass(u.name)?.name]);

  // $db->prepare(…) on an own class that hands every unknown call on
  const kindOf = (type) => {
    if (!type) return null;
    const cls = world.classNamed(type);
    if (cls && !world.isWhole(cls) && !world.builtInOf(type)) return null;
    return world.builtInOf(type);
  };

  // $conn->query("SELECT * FROM students"), and a loop that shows all of them
  if (!MEANS_ALL.test(info.file.path) && !GIVES_FILE.test(info.file.text) && /\b(?:while|foreach)\s*\(|fetch_?all\b/i.test(info.file.text)) {
    for (const c of facts.calls) {
      const m = /^\s*select\b([^]+?)\bfrom\s+[`"[]?(\w+)([^]*)$/i.exec(textAt(c)?.text ?? '');
      if (!m || SMALL_LIST.test(m[2]) || /\b(?:count|sum|max|min|avg)\s*\(|\bdistinct\b|\btop\b/i.test(m[1]) || /\b(?:limit|group\s+by|having|fetch\s+(?:first|next)|union)\b/i.test(m[3])) continue;
      const searches = /\bwhere\b|\u0000/i.test(m[3]);
      if (searches && !isOpenSearch(m[3], info.file.text)) continue;
      hit('load-everything', c.line, 'likely', `${searches ? 'As long as nobody searches, this' : 'This'} query reads the whole table "${m[2]}"`);
      break;
    }
  }

  for (const c of facts.calls) {
    if (!c.isMethod || c.node.what.kind === 'staticlookup') continue;
    const on = c.node.what.what;
    const type = isVariable(on, 'this') ? c.scope.cls?.full : typeAt(on, c);
    if (!type) continue;
    const own = world.classNamed(type);
    const method = c.name.toLowerCase();
    if (own) {
      const fn = world.methodOf(own, method);
      if (fn) {
        if (!c.isLoose) tooFew(fn, c, `${fn.name}()`, hit);
        noVariable(c, fn.params, `${fn.name}()`);
        continue;
      }
    }
    const kind = kindOf(type);
    const known = phpClass(kind);
    if (!known) {
      if (own && world.isWhole(own) && !own.interfaces.length && own.kind === 'class' && !isAsked(c.name)) unknownMethod(own, c);
      continue;
    }
    const is = known.methods.get(method);
    if (!is) {
      if (!isAsked(c.name)) noMethod(c, on, kind, method, known);
      continue;
    }
    if (c.isLoose) continue;
    if (c.count < is.least || c.count > is.most) hit('will-crash', c.line, 'confirmed', `${is.name}() ${amount(is.least, is.most)}, but gets ${c.count || 'none'}`);
    else {
      gaps(c, on, kind, method);
      c.node.arguments.forEach((arg, i) => {
        if (fills(is, i) && FIXED.test(arg.kind)) hit('will-crash', lineOf(arg) || c.line, 'confirmed', `Value ${i + 1} of ${is.name}() has to be a variable`, NO_VARIABLE);
      });
    }
  }

  function noVariable(c, params, name) {
    if (!c.isLoose) c.node.arguments.forEach((arg, i) => {
      const p = params[i] ?? (params.at(-1)?.isRest ? params.at(-1) : null);
      if (p?.isRef && FIXED.test(arg.kind)) hit('will-crash', lineOf(arg) || c.line, 'confirmed', `Value ${i + 1} of ${name} has to be a variable`, NO_VARIABLE);
    });
  }

  function unknownMethod(cls, c) {
    const names = world.chain(cls).flatMap((x) => [...x.methods.values()].map((m) => m.name));
    const near = closest(c.name, names);
    if (!names.length || world.isBelow(cls, c.name.toLowerCase())) return;
    hit('undefined-name', c.line, near ? 'confirmed' : 'likely', `The class ${cls.name} has no ${c.name}()${near ? `. There is ${near}()` : ''}`, { title: 'The code calls a function that does not exist', why: 'The page stops with "Call to undefined method" when it gets here.', fix: 'Correct the spelling, or add the function to the class.', example: 'class Cart {\n    public function total(): float { /* … */ }\n}\n$cart->total();' });
  }

  function noMethod(c, on, kind, method, known) {
    const other = FAMILY[kind] === 'PDO' ? INSTEAD.PDO : INSTEAD.MySQLi;
    const what = nameOf(on) ? `"${nameOf(on)}" is ${NAMES[kind]}` : `This is ${NAMES[kind]}`;
    const step = STEP[kind]?.[method];
    const near = step || other[method] ? null : closest(c.name, [...known.methods.values()].map((m) => m.name));
    const isField = known.fields.has(method) || known.fields.has(c.name);
    const advice = isField ? `Leave out the brackets: ${c.name} is a value` : step ? `Use ${step}` : other[method] ? `Use ${other[method]}` : near ? `It is called ${near}()` : null;
    hit('will-crash', c.line, 'confirmed', `${what} and has no ${c.name}()${advice ? `. ${advice}` : ''}`, MIXED);
  }

  // $conn->conect_error, $stmt->num_rows with PDO
  for (const f of facts.fields) {
    if (isVariable(f.on, 'this')) continue;
    const type = typeAt(f.on, f);
    const kind = type && kindOf(type);
    const known = phpClass(kind);
    if (!known || known.fields.has(f.name) || (world.classNamed(type) && hasField(world.classNamed(type), f.name)) || isAsked(f.name)) continue;
    const other = FAMILY[kind] === 'PDO' ? INSTEAD.PDO : INSTEAD.MySQLi;
    const method = f.name.toLowerCase();
    const step = STEP[kind]?.[method];
    const near = closest(f.name, [...known.fields]);
    const advice = known.methods.has(method) ? `Write the brackets: ${f.name}()` : step ? `Use ${step}` : other[method] ? `Use ${other[method]}` : near ? `It is called ${near}` : null;
    hit('undefined-name', f.line, 'confirmed', `${nameOf(f.on) ? `"${nameOf(f.on)}" is ${NAMES[kind]}` : `This is ${NAMES[kind]}`} and has no ${f.name}${advice ? `. ${advice}` : ''}`, EMPTY);
  }
  function hasField(cls, name) {
    return world.chain(cls).some((x) => x.props.has(name) || x.methods.has('__get'));
  }

  // mysqli_query($sql, $conn)
  for (const c of facts.calls) {
    if (c.isMethod || c.isNew || c.isLoose || !c.name) continue;
    const own = world.functionsNamed(c.name);
    if (own.length === 1) noVariable(c, own[0].params, `${own[0].name}()`);
    if (own.length) continue;
    const is = phpFunction(c.name);
    if (!is || c.count < is.least || c.count > is.most) continue;
    const args = c.node.arguments;
    args.forEach((arg, i) => {
      if (fills(is, i) && FIXED.test(arg.kind) && !(arg.kind === 'nullkeyword' && i > 0)) hit('will-crash', lineOf(arg) || c.line, 'confirmed', `Value ${i + 1} of ${c.name}() has to be a variable`, NO_VARIABLE);
    });
    if (/^(?:count|sizeof)$/.test(c.name) && args.length) {
      const kind = kindOf(typeAt(args[0], c) ?? '');
      if (kind === 'mysqli_result' || kind === 'PDOStatement') hit('will-crash', c.line, 'confirmed', `count() cannot count the answer of a query. Use ${kind === 'PDOStatement' ? 'rowCount(), or count(…->fetchAll())' : 'num_rows'}`, ANSWER);
      continue;
    }
    const wanted = FIRST.find(([names]) => names.test(c.name))?.[1];
    if (!wanted || !args.length) continue;
    const type = typeAt(args[0], c);
    const kind = kindOf(type ?? '') ?? (/^(?:text|row|rows|cell|input|list|number|yes or no|hash)$/.test(type ?? '') ? type : null);
    if (!kind || kind === wanted) {
      if (c.name === 'mysqli_stmt_bind_param' && kind === wanted) bound(c, args[0], args.slice(1));
      continue;
    }
    if (args[1] && kindOf(typeAt(args[1], c) ?? '') === wanted) hit('will-crash', c.line, 'confirmed', `In ${c.name}(), the ${wanted === 'mysqli' ? 'connection' : wanted === 'mysqli_stmt' ? 'prepared query' : 'answer'} comes first`, SWAPPED);
    else hit('will-crash', c.line, 'confirmed', `${c.name}() needs ${NAMES[wanted]}, but gets ${NAMES[kind] ?? { text: 'a text', row: 'a row', rows: 'a list of rows', cell: 'a single value', input: 'a value from the visitor', list: 'a list', number: 'a number', hash: 'a text', 'yes or no': 'true or false' }[kind]}`, { title: 'A database function gets the wrong thing', why: 'The page stops with an error, because the function cannot do anything with what it gets.', fix: 'Hand over what the note names.', example: '$result = mysqli_query($conn, $sql);\n$user = mysqli_fetch_assoc($result);' });
  }

  // --- Gaps in a query and the values for them
  function gaps(c, on, kind, method) {
    const args = c.node.arguments;
    if (kind === 'mysqli_stmt' && method === 'bind_param') bound(c, on, args);
    if ((kind === 'PDOStatement' && method === 'execute') || (kind === 'mysqli_stmt' && method === 'execute')) handed(c, on, args[0], kind);
  }

  function bound(c, on, args) {
    const letters = args[0]?.kind === 'string' ? args[0].value : null;
    const values = args.length - 1;
    if (letters !== null && /^[idsb]*$/.test(letters) && letters.length !== values) {
      hit('will-crash', c.line, 'confirmed', `"${letters}" stands for ${letters.length} value${letters.length === 1 ? '' : 's'}, but ${values || 'none'} follow${values === 1 ? 's' : ''}`, COUNTS);
      return;
    }
    if (letters !== null && !/^[idsb]*$/.test(letters)) {
      hit('will-crash', c.line, 'confirmed', `"${letters}" can only have the letters i, d, s and b`, { ...COUNTS, title: 'bind_param() gets letters that it does not know', why: 'One letter stands for the type of each value: i for whole numbers, d for decimal numbers, s for text and b for files.', fix: 'Write one of these letters for each value, and nothing else.' });
      return;
    }
    const wanted = marks(queryOf(on, c));
    if (wanted && wanted.names.length === 0 && wanted.count !== values) hit('will-crash', c.line, 'confirmed', `The query has ${wanted.count || 'no'} gap${wanted.count === 1 ? '' : 's'} (?), but gets ${values} value${values === 1 ? '' : 's'}`, COUNTS);
  }

  function handed(c, on, given, kind) {
    const wanted = marks(queryOf(on, c));
    if (!wanted) return;
    const total = wanted.count || wanted.names.length;
    if (!given) {
      if (!total) return;
      const name = isVariable(on) ? on.name : null;
      const last = name && lastSet(c.scope, name, c);
      const binds = facts.calls.some((x) => x.scope === c.scope && /^(?:bind_?param|bind_?value)$/i.test(x.name ?? '') && (x.isMethod ? isVariable(x.node.what.what, name) : true) && x.order > last.order) || facts.calls.some((x) => x.scope === c.scope && x.name === 'mysqli_stmt_bind_param');
      const isShared = c.scope.handed.some((h) => h.name === name);
      if (name && !binds && !isShared) hit('will-crash', c.line, 'confirmed', `The query has ${total} gap${total === 1 ? '' : 's'}, but gets no values`, COUNTS);
      return;
    }
    if (given.kind !== 'array' || given.items.some((i) => !i || i.unpack || i.kind === 'variadic' || i.value?.kind === 'variadic')) return;
    const keys = given.items.map((i) => (i.key?.kind === 'string' ? i.key.value.replace(/^:/, '') : null));
    if (kind === 'PDOStatement' && facts.calls.some((x) => x.scope === c.scope && /^bind(?:param|value)$/i.test(x.name ?? ''))) return;
    if (wanted.count && keys.every((k) => k === null) && given.items.length !== wanted.count) hit('will-crash', c.line, 'confirmed', `The query has ${wanted.count} gap${wanted.count === 1 ? '' : 's'} (?), but gets ${given.items.length || 'no'} value${given.items.length === 1 ? '' : 's'}`, COUNTS);
    else if (wanted.names.length && !given.items.some((i) => i.key && i.key.kind !== 'string')) {
      const missing = wanted.names.filter((n) => !keys.includes(n));
      const extra = keys.filter((k) => k !== null && !wanted.names.includes(k));
      if (missing.length && extra.length) hit('will-crash', c.line, 'confirmed', `The query asks for :${missing[0]}, but gets :${extra[0]}`, { ...COUNTS, title: 'The names of the values do not fit the query', fix: 'Write the same names in both places.', example: "$stmt = $pdo->prepare('SELECT id FROM users WHERE email = :email');\n$stmt->execute(['email' => $email]);" });
      else if (missing.length) hit('will-crash', c.line, 'confirmed', `The query asks for :${missing[0]}, but gets no value for it`, COUNTS);
      else if (extra.length) hit('will-crash', c.line, 'confirmed', `:${extra[0]} gets a value, but the query does not ask for it`, COUNTS);
    }
  }

  // --- What comes back from the database
  const told = new Set();
  for (const e of facts.entries) {
    const { node } = e;
    const type = typeAt(node.what, e);
    if (!type) continue;
    const key = node.offset?.kind === 'string' ? node.offset.value : null;
    const name = nameOf(node.what);
    const once = `${e.scope.line}:${name ?? e.line}`;
    if (told.has(once)) continue;
    const kind = kindOf(type);
    if (kind === 'mysqli_result' || kind === 'PDOStatement') {
      told.add(once);
      hit('will-crash', e.line, 'confirmed', `${name ? `"${name}" is` : 'This is'} the answer of a query, not a row. Use ${kind === 'PDOStatement' ? 'fetch()' : 'fetch_assoc()'} first`, ANSWER);
    } else if (type === 'cell' && key !== null && !/^\d+$/.test(key)) {
      // A column can hold JSON, but that is unpacked first.
      const from = roundOf(node.what, e);
      if (!from) continue;
      told.add(once);
      hit('will-crash', e.line, 'confirmed', `${from} is a single row, so "${name}" is one of its values and has no "${key}"`, ONE_ROW);
    } else if (type === 'rows' && key !== null && !/^\d+$/.test(key)) {
      told.add(once);
      hit('undefined-name', e.line, 'confirmed', `${name ? `"${name}"` : 'This'} is a list of rows and has no "${key}"`, LIST);
    }
  }
  // The row that a loop goes through: foreach ($user as $row)
  function roundOf(node, e) {
    if (!isVariable(node)) return null;
    const set = lastSet(e.scope, node.name, e);
    if (set?.how !== 'round' || !set.value?.oneOf) return null;
    return typeOf(set.value.oneOf, { info, scope: e.scope, cls: e.cls, at: set }) === 'row' ? (set.value.oneOf.var ? `"$${set.value.oneOf.var}"` : 'This') : null;
  }
}
