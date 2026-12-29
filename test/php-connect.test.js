// How PHP apps sign in to their database, extract($_POST), and what debugging leaves in a page
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cases, look } from './pairs.js';

const php = (...rows) => ['<?php', ...rows, ''].join('\n');
const db = (...rows) => ({ 'db.php': php(...rows) });
const connect = '$conn = new mysqli($host, $user, $pw, "shop");';

cases([
  {
    rule: 'db-no-password', about: 'the user and the password stand in variables',
    flawed: db('$host = "localhost";', '$user = "root";', '$pw = "";', connect),
    fine: db('$host = getenv("DB_HOST");', '$user = getenv("DB_USER");', '$pw = getenv("DB_PASS");', connect),
  },
  {
    rule: 'db-no-password', about: 'constants',
    flawed: db("define('DB_HOST', 'localhost');", "define('DB_USER', 'root');", "define('DB_PASS', '');", "$conn = mysqli_connect(DB_HOST, DB_USER, DB_PASS, 'shop');"),
    fine: db("define('DB_HOST', 'localhost');", "define('DB_USER', 'shop_app');", "define('DB_PASS', getenv('DB_PASS'));", "$conn = mysqli_connect(DB_HOST, DB_USER, DB_PASS, 'shop');"),
  },
  {
    rule: 'db-no-password', about: 'constants of a class',
    flawed: db('class Db {', "  const USER = 'root';", "  const PASS = '';", '  function open() {', "    return new PDO('mysql:host=localhost;dbname=shop', self::USER, self::PASS);", '  }', '}'),
    fine: db('class Db {', "  const USER = 'root';", '  function open() {', "    return new PDO('mysql:host=localhost;dbname=shop', self::USER, getenv('DB_PASS'));", '  }', '}'),
  },
  {
    rule: 'db-no-password', about: 'fields of a class',
    flawed: db('class Db {', "  private $user = 'root';", "  private $pass = '';", '  public function open() {', "    return new mysqli('localhost', $this->user, $this->pass, 'shop');", '  }', '}'),
    fine: db('class Db {', "  private $user = 'root';", "  private $pass = '';", '  public function __construct() {', "    $this->pass = getenv('DB_PASS');", '  }', '  public function open() {', "    return new mysqli('localhost', $this->user, $this->pass, 'shop');", '  }', '}'),
  },
  {
    rule: 'db-no-password', about: 'constants from another file',
    flawed: { 'config.php': php("define('DB_USER', 'root');", "define('DB_PASS', '');"), 'db.php': php("require 'config.php';", "$pdo = new PDO('mysql:host=localhost;dbname=shop', DB_USER, DB_PASS);") },
    fine: { 'config.php': php("define('DB_USER', 'root');", "define('DB_PASS', $_ENV['DB_PASS']);"), 'db.php': php("require 'config.php';", "$pdo = new PDO('mysql:host=localhost;dbname=shop', DB_USER, DB_PASS);") },
  },
  {
    // At home there is no password. The server has its own.
    rule: 'db-no-password', about: 'only at home',
    flawed: db('$user = "root";', '$pw = "";', '$conn = mysqli_connect("localhost", $user, $pw);'),
    fine: db('$user = "root";', '$pw = "";', "if ($_SERVER['HTTP_HOST'] !== 'localhost') {", "  $user = 'shop';", "  $pw = getenv('DB_PASS');", '}', '$conn = mysqli_connect("localhost", $user, $pw);'),
  },
  {
    rule: 'hardcoded-secret', about: 'the password of the database in a variable', sure: 'confirmed',
    flawed: db('$user = "shop";', '$pw = "hunting4trees";', '$conn = new mysqli("localhost", $user, $pw, "shop");'),
    fine: db('$user = "shop";', '$pw = "your_password";', '$conn = new mysqli("localhost", $user, $pw, "shop");'),
  },
  {
    rule: 'error-details-leak', about: 'print_r shows the message of the database',
    flawed: db('try {', "  $conn = new mysqli('localhost', 'shop', getenv('DB'), 'shop');", '} catch (Exception $e) {', '  print_r($e->getMessage());', '  exit;', '}'),
    fine: db('try {', "  $conn = new mysqli('localhost', 'shop', getenv('DB'), 'shop');", '} catch (Exception $e) {', '  error_log($e->getMessage());', "  exit('Please try again later.');", '}'),
  },
  {
    rule: 'sql-injection', about: 'extract($_POST) makes the variables',
    flawed: { 'a.php': php('class Actions {', '  private $conn;', '  public function delete_class() {', '    extract($_POST);', '    return $this->conn->query("DELETE FROM `classes` WHERE `id` = \'{$id}\'");', '  }', '}') },
    fine: { 'a.php': php('class Actions {', '  private $conn;', '  public function delete_class() {', '    extract($_POST);', '    $id = (int) $id;', '    return $this->conn->query("DELETE FROM `classes` WHERE `id` = \'{$id}\'");', '  }', '}') },
  },
  {
    rule: 'sql-injection', about: 'extract($_POST), but the value comes from somewhere else',
    flawed: { 'a.php': php('extract($_POST);', '$conn->query("DELETE FROM classes WHERE id = \'{$id}\'");') },
    fine: { 'a.php': php('extract($_POST);', "$id = 7;", '$conn->query("DELETE FROM classes WHERE id = \'{$id}\'");') },
  },
  {
    rule: 'query-in-loop', about: 'the query stands in a variable',
    flawed: { 'a.php': php('class A {', '  private $conn;', '  public function report(array $rows) {', '    foreach ($rows as $k => $row) {', '      $sql = "SELECT status FROM attendance WHERE student_id = " . (int) $row[\'id\'];', '      $rows[$k][\'all\'] = $this->conn->query($sql);', '    }', '    return $rows;', '  }', '}') },
    fine: { 'a.php': php('class A {', '  private $conn;', '  public function save(array $rows) {', '    foreach ($rows as $k => $row) {', '      $sql = "UPDATE attendance SET status = 1 WHERE student_id = " . (int) $row[\'id\'];', '      $this->conn->query($sql);', '    }', '    return $rows;', '  }', '}') },
  },
  {
    rule: 'debug-leftovers', about: 'a list is shown for debugging',
    flawed: { 'students.php': '<?php $list = load_students(); ?>\n<!-- <?php print_r($list) ?> -->\n<h1>Students</h1>\n' },
    fine: [
      { 'students.php': '<?php $list = load_students(); error_log(print_r($list, true)); ?>\n<h1>Students</h1>\n' },
      { 'dump.php': php('function dump($x) {', '  ob_start();', '  var_dump($x);', '  $text = ob_get_contents();', '  ob_end_clean();', '  return $text;', '}') },
    ],
  },
]);

test('the login to the database is told once, also when the password stands in the call itself', async () => {
  const { hits } = await look(db("$conn = mysqli_connect('localhost', 'root', '', 'shop');"));
  assert.equal(hits.filter((h) => h.rule === 'db-no-password').length, 1);
  const { hits: written } = await look(db('$password = "hunting4trees";', '$conn = mysqli_connect("localhost", "shop", $password, "shop");'));
  assert.deepEqual([...new Set(written.filter((h) => h.rule === 'hardcoded-secret').map((h) => h.line))], [2]);
});

test('extract($_POST) does not touch values that stand in front of it, or in another function', async () => {
  const { hits } = await look({ 'a.php': php('function save($db) {', '  extract($_POST);', '  $name = $db->real_escape_string($name);', '  $db->query("UPDATE people SET name = \'$name\' WHERE id = 1");', '}', 'function all($db, $table) {', '  return $db->query("SELECT id, name FROM $table LIMIT 20");', '}') });
  assert.deepEqual(hits.filter((h) => h.rule === 'sql-injection'), []);
});
