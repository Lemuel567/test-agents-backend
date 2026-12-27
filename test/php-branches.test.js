// PHP code that can go several ways: what a variable holds afterwards can come from each of them.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CODE_CHECKS } from '../src/checks/index.js';
import { runChecks } from '../src/engine/scan.js';
import { makeProject } from './helpers.js';

const QUERY = 'mysqli_query($db, "SELECT * FROM items WHERE name = \'$q\'");';
const found = async (code, rule, more = {}) => {
  const project = makeProject({ 'page.php': `<?php\n${code}\n`, ...more }, { pkg: null });
  const { hits } = await runChecks(CODE_CHECKS, project, { project, online: false });
  return hits.filter((h) => h.rule === rule && h.certainty !== 'potential').map((h) => `${h.file}:${h.line}`);
};
const flawed = (name, code, rule = 'sql-injection', more = undefined) => test(`found: ${name}`, async () => assert.ok((await found(code, rule, more)).length, `${rule} was missed in:\n${code}`));
const fine = (name, code, rule = 'sql-injection', more = undefined) => test(`fine: ${name}`, async () => assert.deepEqual(await found(code, rule, more), [], `${rule} was reported in:\n${code}`));

flawed('a normal value in the "else"', "if (isset($_GET['q'])) {\n  $q = $_GET['q'];\n} else {\n  $q = 'all';\n}\n" + QUERY);
flawed('a normal value in the "else", without brackets', "if (isset($_GET['q'])) $q = $_GET['q'];\nelse $q = 'all';\n" + QUERY);
flawed('a normal value when nothing was sent', "$q = $_GET['q'];\nif (empty($q)) {\n  $q = 'all';\n}\n" + QUERY);
flawed('an "if" in one line', "if (isset($_GET['q'])) $q = $_GET['q'];\n" + QUERY);
flawed('one of the cases', "switch ($mode) {\n  case 1:\n    $q = $_GET['q'];\n    break;\n  default:\n    $q = 'all';\n}\n" + QUERY);
flawed('inside a case', "switch ($mode) {\n  case 1: $q = $_GET['q']; " + QUERY + ' break;\n}');
flawed('"if" and "endif"', "if (isset($_GET['q'])):\n  $q = $_GET['q'];\nelse:\n  $q = 'all';\nendif;\n" + QUERY);
flawed('a page of its own when something fails', "try {\n  $q = $_GET['q'];\n} catch (Exception $e) {\n  $q = 'all';\n}\n" + QUERY);
flawed('in a loop', "$q = $_GET['q'];\nforeach ($names as $name) {\n  if ($name === $q) { $q = 'all'; break; }\n}\n" + QUERY);
flawed('one more field in a list', "$d = $_POST;\n$d['at'] = time();\nmysqli_query($db, \"SELECT * FROM items WHERE name = '{$d['name']}'\");");
flawed('given when nothing is there yet', "$q ??= $_GET['q'];\n" + QUERY);
flawed('two values at once', "list($q, $r) = explode(',', $_GET['q']);\n" + QUERY);
flawed('a file after a question', "$p = $_GET['p'];\nif (file_exists(\"$p.php\")) include \"$p.php\";", 'file-include-input');
flawed('handed back after a question', "function wanted() {\n  if (isset($_GET['q'])) return $_GET['q'];\n  return 'all';\n}\n$q = wanted();\n" + QUERY);
flawed('one of two values that a function gets', `function show($a, $b) {\n  if ($a) { $x = $a; } else { $x = $b; }\n  return $x;\n}\n$q = show('', $_GET['q']);\n${QUERY}`);

fine('every way ends with a fixed value', "$q = $_GET['q'];\nif ($q === 'new') {\n  $q = 'created';\n} elseif ($q === 'old') {\n  $q = 'updated';\n} else {\n  $q = 'name';\n}\n" + QUERY);
fine('every way ends with a fixed value, without brackets', "$q = $_GET['q'];\nif ($q === 'new') $q = 'created';\nelse $q = 'name';\n" + QUERY);
fine('every case gives a fixed value', "$q = $_GET['q'];\nswitch ($q) {\n  case 'new': $q = 'created'; break;\n  default: $q = 'name';\n}\n" + QUERY);
fine('the page stops when it is wrong', "$q = $_GET['q'];\nif (!ctype_alnum($q)) {\n  exit;\n}\n" + QUERY);
fine('a wrong value is replaced', "$q = $_GET['q'];\nif (!in_array($q, ['a', 'b'])) {\n  $q = 'a';\n}\n" + QUERY);
fine('everything but two words is replaced', "$q = $_GET['q'];\nif ($q !== 'asc' && $q !== 'desc') {\n  $q = 'asc';\n}\n" + QUERY);
fine('everything but two words is replaced, in one line', "$q = $_GET['q'];\nif ($q != 'asc' && $q != 'desc') $q = 'asc';\n" + QUERY);
fine('only used when it is one of two words', "$q = $_GET['q'];\nif ($q === 'asc' || $q === 'desc') {\n  " + QUERY + '\n}');
fine('only names from a list', "$q = $_GET['q'];\nif (!isset($pages[$q])) {\n  $q = 'home';\n}\n" + QUERY);
fine('the way with the visitor\'s text leaves', "if (isset($_GET['q'])) {\n  $q = $_GET['q'];\n  echo 'no';\n  exit;\n} else {\n  $q = 'all';\n}\n" + QUERY);
fine('made safe on every way', "if (isset($_POST['q'])) {\n  $q = mysqli_real_escape_string($db, $_POST['q']);\n} else {\n  $q = mysqli_real_escape_string($db, $_GET['q']);\n}\n" + QUERY);
fine('checked in the second question', "$q = $_GET['q'];\n$wrong = false;\nif ($q === '') {\n  $wrong = true;\n} elseif (!preg_match('/^[a-z]+$/', $q)) {\n  $wrong = true;\n}\nif (!$wrong) {\n  " + QUERY + '\n}');
fine('checked by a function of the app', `function is_name_ok($name) {\n  return preg_match('/^[a-z]+$/', $name) === 1;\n}\n$q = $_GET['q'];\nif (!is_name_ok($q)) { die('no'); }\n${QUERY}`);
fine('checked by a function in another file', `require 'help.php';\n$q = $_GET['q'];\nif (!goodName($q)) { die('no'); }\n${QUERY}`, 'sql-injection', { 'help.php': "<?php\nfunction goodName($text) {\n  return ctype_alnum($text);\n}\n" });
fine('the question is built first and only asked when the value is fine', "$q = $_GET['q'];\n$sql = \"SELECT * FROM items WHERE id = $q\";\nif (is_numeric($q)) {\n  mysqli_query($db, $sql);\n}");
fine('a copy that was made before the check', "$n = $_GET['q'];\n$q = trim($n);\nif (!ctype_alnum($n)) { exit; }\n" + QUERY);
fine('another field of the same list', "$row = ['q' => 'a'];\n$row['text'] = $_GET['text'];\nmysqli_query($db, \"SELECT * FROM items WHERE name = '{$row['q']}'\");");
fine('a field that was made a number', "$d = $_POST;\n$d['id'] = (int) $d['id'];\nmysqli_query($db, \"SELECT * FROM items WHERE id = {$d['id']}\");");
fine('checked before another file is read', "$q = $_GET['q'];\nif (!ctype_alnum($q)) { exit; }\ninclude 'list.php';", 'sql-injection', { 'list.php': `<?php\n${QUERY}\n` });
fine('values of a function without a name stay inside', "$app->get('/a', function () {\n  $q = $_GET['q'];\n});\n" + QUERY);

const CHECKED = "$q = $_GET['q'];\n  if (!ctype_alnum($q)) { exit; }\n  ";
flawed('a check in another function says nothing about this one', `function first($db) {\n  ${CHECKED}${QUERY}\n}\nfunction second($db) {\n  $q = $_GET['q'];\n  ${QUERY}\n}`);
flawed('a check of what was there before', `${CHECKED}$q = $_GET['name'];\n${QUERY}`);
flawed('a check in another case', "switch ($level) {\n  case 0:\n    $q = $_GET['q'];\n    " + QUERY + "\n    break;\n  case 5:\n    $q = $_GET['q'];\n    if (!ctype_digit($q)) { exit; }\n    " + QUERY + '\n}');
flawed('one case checks, the other does not', "switch ($level) {\n  case 0:\n    $q = $_GET['q'];\n    break;\n  case 5:\n    $q = $_GET['q'];\n    if (!ctype_digit($q)) { $q = '1'; }\n    break;\n}\n" + QUERY);
flawed('only one word is replaced', "$q = $_GET['q'];\nif ($q == 'all') {\n  $q = 'name';\n}\n" + QUERY);

const PRICE = "$parts = explode('|', $_POST['msg']);\n$price = end($parts);\n";
flawed('the value was made of another one, and is wrong in the "else"', `${PRICE}if (is_numeric($price)) {\n  if ($price == 0) {\n    echo 'free';\n  }\n} else {\n  echo 'price ' . $price;\n}`, 'xss-from-input');
flawed('the value was made of another one, and is wrong inside the "if"', `${PRICE}if (!is_numeric($price)) {\n  die('No number: ' . $price);\n}`, 'xss-from-input');
fine('the value was made of another one, and is checked', `${PRICE}if (is_numeric($price)) {\n  echo 'price ' . $price;\n} else {\n  echo 'no number';\n}`, 'xss-from-input');
fine('the value was made of another one, and nothing goes on without the check', `${PRICE}if (!is_numeric($price)) {\n  die('No number');\n}\necho 'price ' . $price . ' of ' . $parts[0] * 1;`, 'xss-from-input');

test('only the function without a check is reported', async () => {
  assert.deepEqual(await found(`function first($db) {\n  ${CHECKED}${QUERY}\n}\nfunction second($db) {\n  $q = $_GET['q'];\n  ${QUERY}\n}`, 'sql-injection'), ['page.php:9']);
});

test('odd code does not stop the reader', async () => {
  for (const code of ['if ($a) { $q = 1;', '} else { $q = $_GET["q"]; }', 'else: $q = 1; endif; endswitch;', 'switch ($a) { case 1: case 2: default: }', 'case 3: $q = $_GET["q"];', 'if (): endif', 'while (true): break; endwhile;', 'if ($a) if ($b) $q = $_GET["q"]; else $q = 2;', 'break; continue; } } }', 'do { $q = $_GET["q"]; } while (!$q);', 'if ($a) { return; } else { exit; } echo $q;']) await found(`${code}\n${QUERY}`, 'sql-injection');
});
