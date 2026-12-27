// mysqli_real_escape_string() only helps between quotes. In "WHERE id = $id" there are none.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CODE_CHECKS } from '../src/checks/index.js';
import { runChecks } from '../src/engine/scan.js';
import { makeProject } from './helpers.js';
import { line } from './pairs.js';

const php = (...rows) => line('<?php', ...rows);

async function found(files) {
  const project = makeProject(files, { pkg: null });
  const { hits, notes } = await runChecks(CODE_CHECKS, project, { project, online: false });
  assert.deepEqual(notes.filter((n) => /stopped|could not be read/.test(n.text ?? n)), []);
  return hits.filter((h) => h.rule === 'sql-injection' && h.certainty !== 'potential');
}
const flawed = (name, code, more = {}) => test(`reported: ${name}`, async () => {
  const hits = await found({ 'page.php': code, ...more });
  assert.equal(hits.length > 0, true, 'nothing was found');
  assert.match(hits[0].note, /quotes/);
});
const fine = (name, code, more = {}) => test(`fine: ${name}`, async () => assert.deepEqual(await found({ 'page.php': code, ...more }), []));

const ESCAPED = "$id = mysqli_real_escape_string($db, $_GET['id']);";
const CLEAN = ['function clean($text) {', '    global $db;', '    return mysqli_real_escape_string($db, trim($text));', '}'];

// ---------- Escaped, but nothing stands around it ----------

flawed('a variable inside the text', php(ESCAPED, 'mysqli_query($db, "SELECT * FROM posts WHERE id = $id");'));
flawed('a variable with brackets', php(ESCAPED, 'mysqli_query($db, "SELECT * FROM posts WHERE id = {$id} LIMIT 1");'));
flawed('a variable behind the text', php(ESCAPED, '$sql = "SELECT * FROM posts WHERE id = " . $id;', 'mysqli_query($db, $sql);'));
flawed('the call stands behind the text', php('mysqli_query($db, "DELETE FROM posts WHERE id = " . mysqli_real_escape_string($db, $_GET[\'id\']));'));
flawed('a method', php("$id = $db->real_escape_string($_GET['id']);", '$db->query("SELECT * FROM posts WHERE id = $id");'));
flawed('addslashes', php("$id = addslashes($_POST['id']);", '$db->query("UPDATE posts SET title = \'\' WHERE id = " . $id);'));
flawed('with trim and htmlspecialchars around it', php("$id = htmlspecialchars(trim(mysqli_real_escape_string($db, $_GET['id'])));", 'mysqli_query($db, "SELECT * FROM posts WHERE id = $id");'));
flawed('the order of a list', php("$sort = mysqli_real_escape_string($db, $_GET['sort']);", 'mysqli_query($db, "SELECT * FROM posts ORDER BY $sort");'));
flawed('one value between quotes and one without', php(ESCAPED, "$name = mysqli_real_escape_string($db, $_GET['name']);", 'mysqli_query($db, "SELECT * FROM posts WHERE name = \'$name\' AND id = $id");'));
flawed('one step before', php("$raw = $_GET['id'];", '$safe = mysqli_real_escape_string($db, $raw);', '$id = $safe;', 'mysqli_query($db, "SELECT * FROM posts WHERE id = $id");'));
flawed('a function of the app escapes it', php(...CLEAN, "$id = clean($_GET['id']);", 'mysqli_query($db, "SELECT * FROM posts WHERE id = $id");'));
flawed('a function of the app escapes it, right in the query', php(...CLEAN, "mysqli_query($db, 'SELECT * FROM posts WHERE id = ' . clean($_GET['id']));"));
flawed('a function of the app gets it', php('function show($id) {', '    global $db;', '    return mysqli_query($db, "SELECT * FROM posts WHERE id = $id");', '}', "show(mysqli_real_escape_string($db, $_GET['id']));"));
flawed('in the way of old programs', php('$id = ((isset($GLOBALS["db"]) && is_object($GLOBALS["db"])) ? mysqli_real_escape_string($GLOBALS["db"], $_POST[\'id\']) : "");', 'mysqli_query($GLOBALS["db"], "SELECT * FROM posts WHERE id = $id;");'));

test('reported: what is not escaped at all is named as before', async () => {
  const [hit] = await found({ 'page.php': php("$id = $_GET['id'];", 'mysqli_query($db, "SELECT * FROM posts WHERE id = $id");') });
  assert.doesNotMatch(hit.note, /quotes/);
});
test('reported: one of two ways leaves out the escaping', async () => {
  const hits = await found({ 'page.php': php("$q = $_GET['q'];", 'if ($isNew) $q = mysqli_real_escape_string($db, $q);', 'mysqli_query($db, "SELECT * FROM posts WHERE name = \'$q\'");') });
  assert.equal(hits.length, 1);
  assert.doesNotMatch(hits[0].note, /quotes/);
});

// ---------- Quotes stand around it, or none are needed ----------

fine('between quotes', php(ESCAPED, 'mysqli_query($db, "SELECT * FROM posts WHERE id = \'$id\'");'));
fine('between quotes, with brackets', php(ESCAPED, 'mysqli_query($db, "SELECT * FROM posts WHERE id = \'{$id}\' LIMIT 1");'));
fine('between quotes, in several texts', php(ESCAPED, 'mysqli_query($db, "SELECT * FROM posts WHERE id = \'" . $id . "\' LIMIT 1");'));
fine('between quotes, the call itself', php('mysqli_query($db, "SELECT * FROM posts WHERE name = \'" . mysqli_real_escape_string($db, $_GET[\'name\']) . "\'");'));
fine('between double quotes', php(ESCAPED, 'mysqli_query($db, "SELECT * FROM posts WHERE id = \\"$id\\"");'));
fine('a part of a word', php("$q = mysqli_real_escape_string($db, $_GET['q']);", 'mysqli_query($db, "SELECT * FROM posts WHERE name LIKE \'%$q%\'");'));
fine('sprintf puts it between quotes', php('mysqli_query($db, sprintf("SELECT * FROM posts WHERE name = \'%s\'", mysqli_real_escape_string($db, $_GET[\'name\'])));'));
fine('a list with quotes between its parts', php("$all = [mysqli_real_escape_string($db, $_POST['a']), mysqli_real_escape_string($db, $_POST['b'])];", 'mysqli_query($db, "INSERT INTO posts (a, b) VALUES (\'" . implode("\',\'", $all) . "\')");'));
fine('a condition that was put together before', php('$where = "name = \'" . mysqli_real_escape_string($db, $_GET[\'name\']) . "\'";', 'mysqli_query($db, "SELECT * FROM posts WHERE $where");'));
fine('it is made a number', php(ESCAPED, 'mysqli_query($db, "SELECT * FROM posts WHERE id = " . (int) $id);'));
fine('only numbers get this far', php(ESCAPED, 'if (!ctype_digit($id)) exit;', 'mysqli_query($db, "SELECT * FROM posts WHERE id = $id");'));
fine('a function that puts the quotes there itself', php('mysqli_query($db, "SELECT * FROM posts WHERE name = " . $pdo->quote($_GET[\'name\']));'));
fine('CodeIgniter puts the quotes there itself', php('$this->db->query("SELECT * FROM posts WHERE name = " . $this->db->escape($_GET[\'name\']));'));
fine('a function of the app puts the quotes there', php('function quoted($text) {', '    global $db;', '    return "\'" . mysqli_real_escape_string($db, $text) . "\'";', '}', 'mysqli_query($db, "SELECT * FROM posts WHERE name = " . quoted($_GET[\'name\']));'));
fine('a function of the app escapes it, and it stands between quotes', php(...CLEAN, "$name = clean($_GET['name']);", 'mysqli_query($db, "SELECT * FROM posts WHERE name = \'$name\'");'));
