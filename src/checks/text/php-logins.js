// PHP logins that let everybody in, and logins that refuse the right password.
import { entryOf, functionName, isVariable, lineOf, methodName, walkPhp } from './php-tree.js';
import { EXECUTES, piecesOf, PREPARES, RUNS, textAt, textOf, valuesFor } from './php-queries.js';
import { createTypes, lastSet, valueOf } from './php-values.js';
import { NO_PERSON, PERSON } from './php-exits.js';
import { createEnds, hasShortGuard, isAround } from './php-paths.js';

const VISITOR = /^_(?:POST|GET|REQUEST|SERVER|COOKIE|FILES)$/;
const PASSWORD_COLUMN = /\b\w*(?:pass|pwd)\w*[`"]?\s*=\s*$/i;

const OPEN = 'Whoever does this can use every account, also the one of the owner.';
const NOT_ASKED = {
  title: 'The login lets everybody in',
  why: `The question behind "if" only says whether the database understood the query. That is also true when it finds nobody, so any name and any password work. ${OPEN}`,
  fix: 'Take the row from the answer, and compare the password with the stored hash.',
  example: "$user = $stmt->get_result()->fetch_assoc();\nif ($user && password_verify($_POST['password'], $user['password'])) {\n    session_regenerate_id(true);\n    $_SESSION['user_id'] = $user['id'];\n}",
};
const ONE_SIGN = {
  title: 'The login lets everybody in',
  why: `A single = puts a value into the variable, it compares nothing. The answer is always yes, so any password works. ${OPEN}`,
  fix: 'Compare with ===. For passwords, use password_verify().', example: "if (password_verify($_POST['password'], $user['password'])) { /* … */ }",
};
const SEMICOLON = {
  title: 'The login lets everybody in',
  why: `The semicolon behind the brackets ends the "if". What stands below belongs to nothing and always runs, so any password works. ${OPEN}`,
  fix: 'Take out the semicolon.', example: "if (password_verify($_POST['password'], $user['password'])) {\n    $_SESSION['user_id'] = $user['id'];\n}",
};
const NEW_HASH = {
  title: 'The login refuses the right password',
  why: 'password_hash() gives a different result each time, on purpose. A new hash is never the same as the stored one, so nobody can log in.',
  fix: 'Look for the account by its email address, and let password_verify() compare.',
  example: "$stmt = $conn->prepare('SELECT id, password FROM users WHERE email = ?');\n$stmt->bind_param('s', $_POST['email']);\n$stmt->execute();\n$user = $stmt->get_result()->fetch_assoc();\nif ($user && password_verify($_POST['password'], $user['password'])) { /* … */ }",
};

/** facts: what readScopes() gave for this file. world: createPhpWorld() */
export function checkPhpLogins({ info, facts, world }, hit) {
  const typeOf = world.typeOf ??= createTypes(world);
  const typeAt = (node, x) => typeOf(valueOf(node), { info, scope: x.scope, cls: x.cls, at: x });
  const ends = createEnds(world);
  const open = new Set();

  // --- Who gets in: $_SESSION['user_id'] = … and the questions around it
  const letsIn = (key) => key !== null && PERSON.test(key) && !NO_PERSON.test(key);
  for (const keep of facts.keeps) {
    if (!letsIn(keep.key) || keep.isMaybe || /^(?:nullkeyword|boolean)$/.test(keep.value?.kind) && !keep.value.value) continue;
    const around = keep.path.map((p) => ({ ...p, asked: p.node.kind === 'if' ? facts.tests.find((t) => t.node === p.node) : null }));
    if (around.some((p) => !p.asked)) continue; // A loop over the rows, switch, try
    const answers = around.map((p) => ({ ...p, says: p.part === 'else' ? no(ask(p.asked.test, p.asked)) : ask(p.asked.test, p.asked) }));
    if (answers.some((a) => a.says.is === 'real')) continue;
    // if (!$row) { die('Wrong password'); } in front of it
    const isGuarded = facts.tests.some((t) => t.scope === keep.scope && t.order < keep.order && isAround(t.path, keep.path) && !around.some((p) => p.node === t.node) && (ends(t.node.body) || ends(t.node.alternate)) && ask(t.test, t).is !== 'input') || hasShortGuard(keep.scope, keep.line);
    if (isGuarded) continue;
    const found = answers.findLast((a) => a.says.is === 'yes');
    if (found && !open.has(found.node)) {
      open.add(found.node);
      const { how, name } = found.says;
      hit('login-without-password', found.asked.line, 'confirmed', how === 'set' ? `${name} = … puts a value into ${name}, so everybody gets in` : `${name ?? 'This'} only says that the query worked, not that somebody was found`, how === 'set' ? ONE_SIGN : NOT_ASKED);
    }
  }

  /**
   * What a question decides: { is: 'yes' } always yes, 'no' always no, 'input' only whether something was sent, 'real' anything else.
   * how: 'set' for $a = $b, 'query' for an answer of the database that was not looked into
   */
  function ask(node, at) {
    switch (node?.kind) {
      case 'silent': return ask(node.expr, at);
      case 'unary': return node.type === '!' ? no(ask(node.what, at)) : { is: 'real' };
      case 'isset': return { is: (node.variables ?? []).every(isSent) ? 'input' : 'real' };
      case 'empty': return { is: isSent(node.expression) ? 'input' : 'real' };
      case 'boolean': return { is: node.value ? 'yes' : 'no' };
      case 'assign': {
        if (node.operator !== '=') return { is: 'real' };
        // if ($user = $_POST['user'] && $pass = $_POST['pass'])
        if (node.right.kind === 'bin' && /^(?:&&|\|\||and|or)$/i.test(node.right.type)) return set(ask(node.right, at), node);
        if (/^(?:call|new|match|closure)$/.test(node.right.kind)) return ask(node.right, at);
        if (isSent(node.right)) return { is: 'input' };
        if (/^(?:string|number|boolean|nullkeyword)$/.test(node.right.kind) && !Number(node.right.value === '' ? 0 : node.right.kind === 'string' ? 1 : node.right.value ?? 0)) return { is: 'no' };
        return { is: 'yes', how: 'set', name: nameOf(node.left) };
      }
      case 'bin': {
        const type = node.type.toLowerCase();
        if (type === '&&' || type === 'and') {
          const both = [ask(node.left, at), ask(node.right, at)];
          return both.find((x) => x.is === 'real') ?? both.find((x) => x.is === 'no') ?? both.find((x) => x.is === 'yes') ?? both[0];
        }
        if (type === '||' || type === 'or') {
          const both = [ask(node.left, at), ask(node.right, at)];
          return both.find((x) => x.is === 'yes') ?? both.find((x) => x.is === 'real') ?? both[0];
        }
        if (!/^[!=]==?$|^[<>]=?$/.test(type)) return { is: 'real' };
        // $_SERVER['REQUEST_METHOD'] == 'POST', $_POST['name'] != '', count($_POST) > 0
        const [left, right] = [node.left, node.right];
        const isPlain = (n) => (n.kind === 'string' && (n.value === '' || /^(?:POST|GET)$/i.test(n.value))) || /^(?:number|nullkeyword|boolean)$/.test(n.kind);
        if ((isSent(left) && isPlain(right)) || (isSent(right) && isPlain(left))) return { is: 'input' };
        // $result !== false, $stmt->execute() === true
        const fixed = [left, right].find((n) => n.kind === 'boolean');
        if (!fixed) return { is: 'real' };
        const other = ask(fixed === left ? right : left, at);
        return (type[0] === '=') === fixed.value ? other : no(other);
      }
      case 'call': return isQuery(valueOf(node), at) ? { is: 'yes', how: 'query', name: shortCall(node) } : isSent(node) ? { is: 'input' } : { is: 'real' };
      case 'variable': {
        if (VISITOR.test(node.name)) return { is: 'input' };
        const last = lastSet(at.scope, node.name, at);
        if (!last || last.how !== 'set') return { is: 'real' };
        if (last.value && isQuery(last.value, { ...last, scope: at.scope, cls: at.cls })) return { is: 'yes', how: 'query', name: `$${node.name}` };
        return { is: last.node && isSent(last.node) ? 'input' : 'real' };
      }
      case 'offsetlookup': return { is: isSent(node) ? 'input' : 'real' };
      default: return { is: 'real' };
    }
  }

  // Whether a value is the answer to "find me this account", without a look at what was found
  function isQuery(value, at, depth = 0) {
    if (!value || depth > 3) return false;
    const name = value.method ?? value.fn ?? '';
    const finds = (text) => typeof text === 'string' && /^\s*select\b/i.test(text) && /\bwhere\b/i.test(text);
    if (RUNS.test(name) && !/^exec$/i.test(name)) return finds(textOf(value.args?.[value.fn ? 1 : 0], at.scope, at));
    if (PREPARES.test(name)) return finds(textOf(value.args?.[value.fn ? 1 : 0], at.scope, at));
    if ((EXECUTES.test(name) || /^get_result$/i.test(name)) && value.on?.var) return finds(textOfPrepared(value.on, at));
    return false;
  }
  function textOfPrepared(on, at) {
    const last = lastSet(at.scope, on.var, at);
    const own = last?.value;
    return own && PREPARES.test(own.method ?? own.fn ?? '') ? textOf(own.args?.[own.fn ? 1 : 0], at.scope, last) : null;
  }

  // --- if (password_verify(…)); { … }
  walkPhp(facts.page.node, (n) => {
    if (!Array.isArray(n.children)) return true;
    n.children.forEach((s, i) => {
      if (!/^(?:if|foreach|for|while)$/.test(s.kind) || s.body || s.alternate) return;
      const next = n.children[i + 1];
      const isLoose = next?.kind === 'block';
      if (s.kind === 'if' && next && setsPerson(next) && !/^(?:if|return)$/.test(next.kind)) hit('login-without-password', lineOf(s), 'confirmed', 'The semicolon behind the brackets ends the "if", so everybody gets in', SEMICOLON);
      else if (/^(?:if|foreach)$/.test(s.kind) || isLoose) hit('broken-logic', lineOf(s), 'confirmed', `The semicolon behind the brackets ends the "${s.kind}"${isLoose ? '. The code in { } below always runs, and only once' : ', so it does nothing'}`, {
        title: 'A semicolon ends the question before its answer', why: 'With a semicolon behind the brackets, nothing belongs to the "if" or the loop any more. What stands below runs in any case.', fix: 'Take out the semicolon.', example: "if (empty($_SESSION['id'])) {\n    header('Location: login.php');\n    exit;\n}",
      });
    });
    return true;
  });
  function setsPerson(node) {
    let is = false;
    walkPhp(node, (n) => {
      if (n.kind === 'assign' && n.left?.kind === 'offsetlookup' && isVariable(n.left.what, '_SESSION') && letsIn(entryOf(n.left))) is = true;
      return !is;
    });
    return is;
  }

  // --- A new hash is never the same as the stored one
  for (const x of facts.compares) {
    const { left, right } = x.node;
    if ([left, right].some((n) => /^(?:boolean|nullkeyword|number)$/.test(n.kind) || (n.kind === 'string' && n.value === ''))) continue;
    if (isNewHash(left, x) || isNewHash(right, x)) hit('login-never-works', x.line, 'confirmed', 'A new hash from password_hash() is compared with another one. They are never the same', NEW_HASH);
  }
  for (const c of facts.calls) {
    const args = c.node.arguments ?? [];
    if (/^(?:hash_equals|strcmp|strcasecmp|password_verify)$/.test(c.name ?? '') && !c.isMethod && args.length === 2) {
      if (c.name !== 'password_verify') {
        if (args.some((a) => isNewHash(a, c))) hit('login-never-works', c.line, 'confirmed', 'A new hash from password_hash() is compared with another one. They are never the same', NEW_HASH);
        continue;
      }
      const isSaved = (t) => t === 'cell' || t === 'hash';
      const [a, b] = args.map((n) => typeAt(n, c));
      if ((isSaved(a) && !isSaved(b)) || (b === 'input' && a !== 'input')) hit('login-never-works', c.line, 'confirmed', 'In password_verify(), the typed password comes first and the saved one second', SWAPPED);
      else if (isNewHash(args[0], c)) hit('login-never-works', c.line, 'confirmed', 'password_verify() needs the password as it was typed, not its hash', { ...SWAPPED, why: 'password_verify() hashes the typed password itself. When it gets a hash, the answer is always no, so nobody can log in.' });
      continue;
    }
    const query = textAt(c);
    if (!query) continue;
    // "… WHERE email = '$email' AND password = '$hash'"
    const pieces = piecesOf(query.node);
    const isSearch = (before) => /^\s*(?:select|delete)\b[^]*\bwhere\b/i.test(before);
    let before = '';
    let isTold = false;
    for (const p of pieces) {
      if (p.text !== undefined) before += p.text;
      else {
        if (isSearch(before) && PASSWORD_COLUMN.test(before.replace(/['"]$/, '')) && isNewHash(p.node, c)) isTold = true;
        before += '\u0000';
      }
    }
    // "… WHERE email = ? AND password = ?"
    if (!isTold && PREPARES.test(c.name) && isSearch(before) && /\bpassword_hash\b/i.test(info.file.text)) {
      const values = valuesFor(c, facts);
      let n = 0;
      for (const m of before.matchAll(/'(?:[^'\\]|\\.)*'|\?|(?<![:\w]):([a-z_]\w*)/gi)) {
        if (m[0][0] === "'") continue;
        const value = values?.get(m[1] ?? n);
        if (m[0] === '?') n++;
        if (value && isSearch(before.slice(0, m.index)) && PASSWORD_COLUMN.test(before.slice(0, m.index)) && isNewHash(value.node, { ...value.at, scope: c.scope, cls: c.cls })) isTold = true;
      }
    }
    if (isTold) hit('login-never-works', c.line, 'confirmed', 'The query looks for a new hash from password_hash(). It is never the same as the stored one', NEW_HASH);
  }
  function isNewHash(node, at, depth = 0) {
    if (node?.kind === 'call') return functionName(node) === 'password_hash';
    if (!isVariable(node) || depth > 3) return false;
    const last = lastSet(at.scope, node.name, at);
    return Boolean(last?.node) && last.how === 'set' && isNewHash(last.node, { ...last, scope: at.scope }, depth + 1);
  }
}

const SWAPPED = {
  title: 'The login refuses the right password', why: 'password_verify() needs the typed password first and the saved one second. The other way round, it always says no, so nobody can log in.', fix: 'Swap them.',
  example: "if (password_verify($_POST['password'], $user['password'])) { /* … */ }",
};

const no = (x) => ({ ...x, is: { yes: 'no', no: 'yes' }[x.is] ?? x.is });
const set = (x, node) => (x.is === 'yes' || x.is === 'input' ? { is: 'yes', how: 'set', name: nameOf(node.left) } : x);
const nameOf = (node) => (isVariable(node) ? `$${node.name}` : node?.kind === 'offsetlookup' && isVariable(node.what) ? `$${node.what.name}['${entryOf(node) ?? '…'}']` : 'the variable');
const shortCall = (node) => `${functionName(node) ?? methodName(node)}()`;

// $_POST['name'], trim($_POST['name']), $_SERVER['REQUEST_METHOD']: only something from the visitor
function isSent(node) {
  if (!node) return false;
  if (node.kind === 'variable') return VISITOR.test(node.name);
  if (node.kind === 'offsetlookup') return isSent(node.what);
  if (node.kind === 'silent') return isSent(node.expr);
  if (node.kind === 'bin' && node.type === '??') return isSent(node.left);
  if (node.kind === 'call') return /^(?:trim|strlen|mb_strlen|count|sizeof|strtolower|strtoupper|htmlspecialchars|stripslashes|strip_tags|filter_input|filter_var|mysqli_real_escape_string|real_escape_string|intval)$/.test(functionName(node) ?? methodName(node) ?? '') && (functionName(node) === 'filter_input' || (node.arguments ?? []).some(isSent));
  return false;
}
