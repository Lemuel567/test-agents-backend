// Typical bugs of first apps in PHP. Each one has a version that works and one that does not.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cases, line, look } from './pairs.js';

const DB = line('<?php', "session_set_cookie_params(['httponly' => true, 'secure' => true]);", 'session_start();', "$conn = new mysqli('localhost', getenv('DB_USER'), getenv('DB_PASS'), 'shop');");
const SQL = line('CREATE TABLE users (id INT AUTO_INCREMENT PRIMARY KEY, name VARCHAR(100), email VARCHAR(120) UNIQUE, password VARCHAR(255), role VARCHAR(20));', 'CREATE TABLE notes (id INT AUTO_INCREMENT PRIMARY KEY, title VARCHAR(100), user_id INT);');
const page = (...rows) => line('<?php', "require 'db.php';", ...rows);
const html = (body, title = 'Shop') => `<!doctype html>\n<html lang="en"><head><meta charset="utf-8"><title>${title}</title></head><body><h1>${title}</h1>\n${body}\n</body></html>\n`;
const form = (inner, attrs = 'method="post"') => html(`<form ${attrs}>${inner}<button type="submit">Send</button></form>`);
const both = '<label>Email <input name="email" type="email"></label><label>Password <input name="password" type="password"></label>';
const app = (files) => ({ 'db.php': DB, 'database.sql': SQL, ...files });
const findUser = ["$q = $conn->prepare('SELECT * FROM users WHERE email = ?');", "$q->bind_param('s', $_POST['email']);", '$q->execute();', '$row = $q->get_result()->fetch_assoc();'];
const enter = "session_regenerate_id(true); $_SESSION['id'] = $row['id']; header('Location: index.php'); exit;";

cases([
  {
    rule: 'syntax-error', about: 'PHP that cannot start',
    fine: [
      app({ 'a.php': line('<?php', 'enum Size: string { case Small = "s"; }', '$total = match (true) { default => 5, };', '$copy = clone($order);', 'if ($total > 3): ?>', '<p><?= $total ?></p>', '<?php else: echo "Few" ?>', '<?php endif;', '$text = <<<END', '  Total: {$total}', '  END;', 'return [$copy, $text];') }),
      app({ 'a.php': line('<?php foreach ([1, 2] as $n) { ?>', '<li><?php echo $n ?></li>', '<?php } ?>') }),
      app({ 'a.php': '<?php\nfinal class Shop {\n  public function __construct(private readonly array $items = []) {}\n  public function all(): ?array { return $this->items ?: null; }\n}\n// The end' }),
      { 'composer.json': '{"require":{"laravel/framework":"^12.0"}}', artisan: '#!/usr/bin/env php\n', 'resources/views/shop.blade.php': '@if ($big)\n<p>{{ $name }}</p>\n@endif\n<?php if ($x) { ?>\n' },
    ],
    flawed: [
      app({ 'a.php': line('<?php', '$name = "Ama"', '$age = 20;', 'echo $name . $age;') }),
      app({ 'a.php': line('<?php', 'name = "Ama";', 'echo "Hello";') }),
      app({ 'a.php': line('<?php', 'if (isset($_GET["a"])) {', '  echo "Hello";', 'echo "Bye";') }),
      app({ 'a.php': line('<?php', 'echo htmlspecialchars($_GET["a"] ?? "";') }),
      app({ 'a.php': line('<?php', "return ['name' => 'Shop']") }),
      app({ 'a.php': line('<?php', 'echo "Hello;', 'echo "Bye";') }),
    ],
  },
  {
    rule: 'broken-logic', about: 'PHP, a semicolon ends the question before its answer',
    fine: [
      app({ 'a.php': page('while (ob_end_clean());', "if (empty($_SESSION['id'])):", "  header('Location: login.php'); exit;", 'endif;', 'do { $n = random_int(1, 9); } while ($n < 5);', 'for ($i = 0; $i < 5; print $i, $i++);') }),
    ],
    flawed: [
      app({ 'a.php': page("if (empty($_SESSION['id']));", '{', "  header('Location: login.php'); exit;", '}', "echo 'Welcome';") }),
      app({ 'a.php': page('foreach ([1, 2] as $n);', '{', '  echo $n;', '}') }),
    ],
  },
  {
    rule: 'undefined-name', about: 'PHP, a variable that nobody sets',
    fine: [
      app({ 'list.php': page("$result = $conn->query('SELECT id, name FROM users LIMIT 50');", "while ($row = $result->fetch_assoc()) echo htmlspecialchars($row['name']);") }),
      app({ 'a.php': page('function find($conn, array &$found, ...$more) {', '  static $times = 0;', '  global $names;', '  $times++;', '  if (preg_match("/a(b)/", $names, $parts)) $found[] = $parts[1];', '  [$first, "last" => $last] = [$more, "last" => 5];', '  foreach ($more as $i => [$x, $y]) $found[$i] = $x . $y;', '  $all = array_map(fn($n) => $n + $first[0], $found);', '  usort($all, function ($a, $b) use ($last) { return $a <=> $b + $last; });', '  try { return $all; } catch (Exception $e) { return $e->getMessage(); }', '}', 'find($conn, $list);', 'print_r($list);') }),
      app({ 'a.php': page("$q = $conn->prepare('SELECT id, name FROM users WHERE email = ?');", "$q->bind_param('s', $email);", "$email = 'a@example.com';", '$q->execute();', '$q->bind_result($id, $name);', '$q->fetch();', 'echo $id, htmlspecialchars($name);') }),
      app({ 'show.php': line('<?php', 'function show(string $page, array $data) {', '  extract($data);', '  require "pages/$page.php";', '  return $title;', '}'), 'pages/home.php': html('<p><?= htmlspecialchars($title) ?></p>') }),
      app({ 'header.php': html('<p><?= htmlspecialchars($title) ?></p>'), 'index.php': page('$title = "Home";', "include 'header.php';") }),
      app({ 'a.php': line('<?php', 'function show($user) {', '  if (isset($note)) echo $note;', '  echo $label ?? "None";', '  $list[] = $user;', '  $text .= "a";', '  return $list;', '}') }),
      app({ 'a.php': line('<?php', 'echo $argv[1], $argc;', 'class A { private $x = 1; function b() { return $this->x; } }', 'parse_str("a=1", $out);', 'echo $out["a"];') }),
    ],
    flawed: [
      app({ 'list.php': page("$result = $conn->query('SELECT id, name FROM users LIMIT 50');", "while ($row = $results->fetch_assoc()) echo htmlspecialchars($row['name']);") }),
      app({ 'a.php': page('function countUsers() {', "  return $conn->query('SELECT id FROM users LIMIT 9')->num_rows;", '}', 'echo countUsers();') }),
      app({ 'a.php': line('<?php', 'function total(array $prices) {', '  foreach ($prices as $price) $sum = ($sum ?? 0) + $price;', '  return $total;', '}') }),
    ],
  },
  {
    rule: 'undefined-name', about: 'PHP, a function that does not exist',
    fine: [
      app({ 'a.php': line('<?php', 'function show_all() { return strtoupper("a"); }', 'echo show_all(), mb_strlen("ä"), str_contains("ab", "a");', 'if (function_exists("apcu_fetch")) echo apcu_fetch("a");') }),
      app({ 'a.php': line('<?php', "require 'tools.php';", 'echo clean("a");'), 'tools.php': line('<?php', 'function clean($text) { return trim($text); }') }),
      { 'composer.json': '{"require":{"some/helpers":"^1.0"}}', 'a.php': line('<?php', "require 'vendor/autoload.php';", 'echo dump_all("a");') },
      { 'functions.php': line('<?php', '/* Theme Name: Shop */', 'add_action("init", "start");', 'function start() { wp_enqueue_style("shop"); }'), 'style.css': '/*\nTheme Name: Shop\n*/\n' },
    ],
    flawed: [
      app({ 'list.php': page("$result = mysqli_query($conn, 'SELECT id, name FROM users LIMIT 50');", 'while ($row = mysqli_fetch_asoc($result)) echo htmlspecialchars($row["name"]);') }),
      app({ 'a.php': line('<?php', "require 'tools.php';", 'echo cleen("a");'), 'tools.php': line('<?php', 'function clean($text) { return trim($text); }') }),
    ],
  },
  {
    rule: 'value-not-set', about: 'PHP, a value that is only there after the form was sent',
    fine: [
      app({ 'a.php': page('$message = "";', "if (isset($_POST['save'])) {", '  $message = "Saved";', '}', '?>') + html('<p><?= $message ?></p>') }),
      app({ 'a.php': page("if (isset($_POST['save'])) {", '  $message = "Saved";', '} else {', '  $message = "Fill in the form";', '}', '?>') + html('<p><?= $message ?></p>') }),
      app({ 'a.php': page("if (isset($_POST['save'])) {", '  $message = "Saved";', '}', '?>') + html('<?php if (isset($message)): ?><p><?= $message ?></p><?php endif; ?>') }),
      app({ 'a.php': page("if (isset($_POST['save'])) {", '  $message = "Saved";', '}', '?>') + html("<?php if (isset($_POST['save'])) { ?><p><?= $message ?></p><?php } ?>") }),
      app({ 'a.php': page("if (isset($_GET['id'])) {", '  $id = (int) $_GET["id"];', '} else {', "  header('Location: index.php'); exit;", '}', 'echo $id;') }),
      app({ 'a.php': page("if (!isset($_GET['id'])) die('Which one?');", '$id = (int) $_GET["id"];', 'echo $id;') }),
    ],
    flawed: [
      app({ 'a.php': page("if (isset($_POST['save'])) {", '  $message = "Saved";', '}', '?>') + html('<p><?= $message ?></p>') }),
      app({ 'a.php': page("if ($_SERVER['REQUEST_METHOD'] === 'POST') {", '  $error = strlen($_POST["name"] ?? "") < 2 ? "Too short" : "";', '}', '?>') + form('<label>Name <input name="name"></label><p><?php echo $error; ?></p>') }),
    ],
  },
  {
    rule: 'will-crash', about: 'PHP, the number of values does not fit the question',
    fine: [
      app({ 'add.php': page("$q = $conn->prepare('INSERT INTO users (name, email) VALUES (?, ?)');", "$q->bind_param('ss', $_POST['name'], $_POST['email']);", '$q->execute();') }),
      app({ 'add.php': page("$q = $conn->prepare('INSERT INTO users (name, email) VALUES (?, ?)');", "$q->bind_param('ss', ...$values);", '$q->execute();', "$q = $conn->prepare('SELECT id FROM users WHERE email = ? AND name = \"?\"');", '$types = "s"; $q->bind_param($types, $email);') }),
      { 'db.php': line('<?php', "$pdo = new PDO('mysql:host=localhost;dbname=shop', getenv('DB_USER'), getenv('DB_PASS'));"), 'add.php': page("$q = $pdo->prepare('INSERT INTO users (name, email) VALUES (:name, :email)');", "$q->execute(['name' => $_POST['name'], ':email' => $_POST['email']]);", "$pdo->prepare('DELETE FROM users WHERE id = ? AND role <> ?')->execute([$_POST['id'], 'admin']);") },
    ],
    flawed: [
      app({ 'add.php': page("$q = $conn->prepare('INSERT INTO users (name, email) VALUES (?, ?)');", "$q->bind_param('sss', $_POST['name'], $_POST['email']);", '$q->execute();') }),
      app({ 'add.php': page("$q = $conn->prepare('INSERT INTO users (name, email) VALUES (?, ?)');", "$q->bind_param('s', $_POST['name']);", '$q->execute();') }),
      app({ 'add.php': page("$q = mysqli_prepare($conn, 'INSERT INTO users (name, email) VALUES (?, ?)');", "mysqli_stmt_bind_param($q, 'sss', $_POST['name'], $_POST['email'], $_POST['role']);", 'mysqli_stmt_execute($q);') }),
      { 'db.php': line('<?php', "$pdo = new PDO('mysql:host=localhost;dbname=shop', getenv('DB_USER'), getenv('DB_PASS'));"), 'add.php': page("$q = $pdo->prepare('INSERT INTO users (name, email) VALUES (:name, :email)');", "$q->execute(['name' => $_POST['name']]);") },
      { 'db.php': line('<?php', "$pdo = new PDO('mysql:host=localhost;dbname=shop', getenv('DB_USER'), getenv('DB_PASS'));"), 'add.php': page("$q = $pdo->prepare('SELECT id FROM users WHERE email = ? AND role = ?');", "$q->execute([$_POST['email']]);") },
      app({ 'add.php': page("$q = $conn->prepare('SELECT id FROM users WHERE id = ?');", "$q->bind_param('i', 5);", '$q->execute();') }),
    ],
  },
  {
    rule: 'will-crash', about: 'PHP, what the database gives is used in the wrong way',
    fine: [
      app({ 'list.php': page("$result = $conn->query('SELECT id, name FROM users LIMIT 50');", '$rows = $result->fetch_all(MYSQLI_ASSOC);', "foreach ($rows as $user) echo htmlspecialchars($user['name']);") }),
      app({ 'show.php': page("$result = $conn->query('SELECT id, name FROM users LIMIT 1');", '$row = $result->fetch_assoc();', 'foreach ($row as $column => $value) echo $column, htmlspecialchars($value);') }),
      { 'db.php': line('<?php', "$pdo = new PDO('mysql:host=localhost;dbname=shop', getenv('DB_USER'), getenv('DB_PASS'));"), 'list.php': page("$q = $pdo->query('SELECT id, name FROM users LIMIT 9');", "foreach ($q as $user) echo htmlspecialchars($user['name']);", 'echo $q->rowCount();') },
      app({ 'a.php': line('<?php', 'function add($a, $b = 2, ...$more) { return $a + $b; }', 'echo add(1), add(1, 2, 3), add(...[1]);') }),
    ],
    flawed: [
      app({ 'list.php': page("$result = $conn->query('SELECT id, name FROM users LIMIT 50');", '$row = $result->fetch_assoc();', 'foreach ($row as $user) {', "  echo htmlspecialchars($user['name']);", '}') }),
      { 'db.php': line('<?php', "$pdo = new PDO('mysql:host=localhost;dbname=shop', getenv('DB_USER'), getenv('DB_PASS'));"), 'list.php': page("$q = $pdo->prepare('SELECT id, name FROM users WHERE email = ?');", "$q->bind_param('s', $_POST['email']);", '$q->execute();') },
      app({ 'list.php': page("$q = $conn->prepare('SELECT id, name FROM users WHERE email = ?');", "$q->execute([$_POST['email']]);", '$all = $q->fetchAll();', 'echo count($all);') }),
      app({ 'a.php': line('<?php', 'function add($a, $b) { return $a + $b; }', 'echo add(1);') }),
    ],
  },
  {
    rule: 'login-without-password', about: 'PHP, a login that lets everybody in',
    fine: [
      app({ 'login.php': page(...findUser, "if ($row && password_verify($_POST['password'], $row['password'])) {", `  ${enter}`, '}') }),
      app({ 'login.php': page("$email = mysqli_real_escape_string($conn, $_POST['email']);", "$result = mysqli_query($conn, \"SELECT * FROM users WHERE email = '$email'\");", 'if ($result) {', '  $row = mysqli_fetch_assoc($result);', "  if ($row && password_verify($_POST['password'], $row['password'])) {", `    ${enter}`, '  }', '}') }),
      app({ 'login.php': page("$email = mysqli_real_escape_string($conn, $_POST['email']);", "$result = mysqli_query($conn, \"SELECT * FROM users WHERE email = '$email'\");", 'if (mysqli_num_rows($result) !== 1) exit;', '$row = mysqli_fetch_assoc($result);', "if (!password_verify($_POST['password'], $row['password'])) exit;", enter) }),
    ],
    flawed: [
      app({ 'login.php': page("$email = mysqli_real_escape_string($conn, $_POST['email']);", "$password = md5($_POST['password']);", "$sql = \"SELECT * FROM users WHERE email = '$email' AND password = '$password'\";", 'if (mysqli_query($conn, $sql)) {', "  session_regenerate_id(true); $_SESSION['email'] = $email; header('Location: index.php'); exit;", '}') }),
      app({ 'login.php': page("$email = mysqli_real_escape_string($conn, $_POST['email']);", "$password = md5($_POST['password']);", "$result = $conn->query(\"SELECT * FROM users WHERE email = '$email' AND password = '$password'\");", 'if ($result) {', "  session_regenerate_id(true); $_SESSION['email'] = $email; header('Location: index.php'); exit;", '} else {', "  echo 'Wrong password';", '}') }),
      app({ 'login.php': page(...findUser, "$ok = $row && password_verify($_POST['password'], $row['password']);", `if ($ok = true) { ${enter} }`) }),
      app({ 'login.php': page(...findUser, "if (password_verify($_POST['password'], $row['password']));", `{ ${enter} }`) }),
    ],
  },
  {
    rule: 'login-never-works', about: 'PHP, a login that refuses the right password',
    fine: [
      app({ 'login.php': page(...findUser, "$password = $_POST['password'];", "if ($row && password_verify($password, $row['password'])) {", `  ${enter}`, '}') }),
      app({ 'register.php': page("$hash = password_hash($_POST['password'], PASSWORD_DEFAULT);", "$q = $conn->prepare('INSERT INTO users (email, password) VALUES (?, ?)');", "$q->bind_param('ss', $_POST['email'], $hash);", '$q->execute();') }),
    ],
    flawed: [
      app({ 'login.php': page(...findUser, "if ($row && password_verify($row['password'], $_POST['password'])) {", `  ${enter}`, '}') }),
      app({ 'login.php': page("$hash = password_hash($_POST['password'], PASSWORD_DEFAULT);", "$q = $conn->prepare('SELECT id FROM users WHERE email = ? AND password = ?');", "$q->bind_param('ss', $_POST['email'], $hash);", '$q->execute();', '$row = $q->get_result()->fetch_assoc();', `if ($row) { ${enter} }`) }),
      app({ 'login.php': page(...findUser, "if ($row && password_hash($_POST['password'], PASSWORD_DEFAULT) == $row['password']) {", `  ${enter}`, '}') }),
      { ...app({ 'register.php': page("$hash = password_hash($_POST['password'], PASSWORD_DEFAULT);", "$q = $conn->prepare('INSERT INTO users (email, password) VALUES (?, ?)');", "$q->bind_param('ss', $_POST['email'], $hash);", '$q->execute();') }), 'database.sql': 'CREATE TABLE users (id INT AUTO_INCREMENT PRIMARY KEY, email VARCHAR(120) UNIQUE, password VARCHAR(50));\n' },
    ],
  },
  {
    rule: 'redirect-without-exit', about: 'PHP, a page that runs on after it sent people to the login',
    fine: [
      app({ 'home.php': page("if (!isset($_SESSION['id'])) { header('Location: login.php'); exit; }", 'echo "Welcome";') }),
      app({ 'home.php': page("if (!isset($_SESSION['id'])) {", "  header('Location: login.php');", '} else {', '  echo "Welcome";', '}', '?>') + '</body></html>\n' }),
      // Whoever is logged in already does not need the login page.
      app({ 'login.php': page("if (isset($_SESSION['id'])) { header('Location: index.php'); }", '?>') + form(both) }),
      app({ 'pay.php': page("if (empty($_SESSION['cart'])) { header('Location: shop.php'); }", 'echo "Your order";') }),
      app({ 'tools.php': line('<?php', 'function redirect($to) { header("Location: $to"); exit; }'), 'home.php': page("require 'tools.php';", "if (!isset($_SESSION['id'])) redirect('login.php');", 'echo "Welcome";') }),
      app({ 'out.php': page("if (!isset($_SESSION['id'])) { header('Location: login.php'); }", 'session_destroy();', "header('Location: login.php');") }),
      app({ 'home.php': page("if (!isset($_SESSION['id'])) { die('<script>location = \"login.php\"</script>'); }", 'echo "Welcome";') }),
    ],
    flawed: [
      app({ 'home.php': page("if (!isset($_SESSION['user'])) {", "  header('Location: login.php');", '}', "echo 'secret';") }),
      app({ 'home.php': page("if (isset($_SESSION['user_data'])) {", "  $user = $_SESSION['user_data'];", '} else {', "  header('location: ../index.php');", '}', '?>') + '<h1>All students</h1>\n' }),
      app({ 'home.php': page("if (!isset($_SESSION['user'])) {", "  echo \"<script>alert('Please log in'); window.location.href = 'login.php';</script>\";", '}', "$conn->query('DELETE FROM notes WHERE id = 5');") }),
      app({ 'home.php': page("if (strlen($_SESSION['login']) == 0) {", "  header('location:index.php');", '}', '?>') + '<table><tr><td>Orders</td></tr></table>\n' }),
      app({ 'check.php': line('<?php', 'session_start();', "if (!isset($_SESSION['id']) || $_SESSION['role'] !== 'admin') {", "  header('Location: login.php');", '}'), 'home.php': line('<?php', "include 'check.php';", 'echo "Welcome";') }),
      app({ 'tools.php': line('<?php', 'function redirect($to) { header("Location: $to"); }'), 'home.php': page("require 'tools.php';", "if (!isset($_SESSION['id'])) redirect('login.php');", 'echo "Welcome";') }),
      app({ 'home.php': page("$user = $_SESSION['user'] ?? null;", "if (!$user) header('Location: login.php');", 'echo "Welcome";') }),
    ],
  },
  {
    rule: 'session-not-started', about: 'PHP, a page that asks for the login without opening the session',
    fine: [
      app({ 'home.php': page("if (!isset($_SESSION['id'])) { header('Location: login.php'); exit; }", "echo 'Welcome';") }),
      { 'db.php': line('<?php', "$conn = new mysqli('localhost', getenv('DB_USER'), getenv('DB_PASS'), 'shop');"), 'menu.php': line("<?php if (isset($_SESSION['id'])): ?><a href=\"out.php\">Log out</a><?php endif; ?>"), 'home.php': line('<?php', 'session_start();', "include 'menu.php';") },
    ],
    flawed: [
      { 'db.php': line('<?php', "$conn = new mysqli('localhost', getenv('DB_USER'), getenv('DB_PASS'), 'shop');"), 'database.sql': SQL, 'home.php': page("if (!isset($_SESSION['id'])) { header('Location: login.php'); exit; }", "echo 'Welcome';") },
      { 'login.php': line('<?php', 'session_start();', "$_SESSION['id'] = 5;"), 'home.php': line('<?php', "if (!isset($_SESSION['id'])) die('Please log in');", "echo 'Welcome';") },
    ],
  },
  {
    rule: 'form-not-read', about: 'PHP, the page waits for something that its form does not send',
    fine: [
      app({ 'login.php': page("if (isset($_POST['email'], $_POST['password'])) { echo htmlspecialchars($_POST['email']); }", '?>') + form(both) }),
      app({ 'search.php': page("$word = $_GET['word'] ?? '';", '?>') + form('<label>Word <input name="word"></label>', 'method="get"') }),
      app({ 'add.php': page("if (isset($_POST['save'])) { echo htmlspecialchars($_POST['title']); foreach ($_POST['tags'] as $tag) echo htmlspecialchars($tag); }", '?>') + form('<label>Title <input name="title"></label><label><input type="checkbox" name="tags[]" value="a"> A</label><button name="save">Save</button>') }),
      app({ 'save.php': page("echo htmlspecialchars($_POST['title']);"), 'index.php': html('<form id="note"><label>Title <input name="heading"></label><button>Save</button></form><script>note.onsubmit = (e) => { e.preventDefault(); fetch("save.php", { method: "POST", body: new URLSearchParams({ title: note.heading.value }) }) }</script>') }),
      app({ 'save.php': page("echo htmlspecialchars($_POST['title']), htmlspecialchars($_POST['text']);"), 'index.php': form('<label>Title <input name="title"></label><?php foreach (["text"] as $f): ?><input name="<?= $f ?>" aria-label="Text"><?php endforeach; ?>', 'method="post" action="save.php"') }),
    ],
    flawed: [
      app({ 'login.php': page("if (isset($_POST['email'])) { echo htmlspecialchars($_POST['email']); }", '?>') + form(both, 'action="login.php"') }),
      app({ 'login.php': page("if (isset($_POST['username'])) { echo htmlspecialchars($_POST['username']); }", '?>') + form(both) }),
      app({ 'save.php': page("echo htmlspecialchars($_POST['title']);"), 'index.php': form('<label>Title <input name="titel"></label>', 'method="post" action="save.php"') }),
    ],
  },
  {
    rule: 'wrong-table-name', about: 'PHP, a table or a column that the database does not have',
    fine: [
      app({ 'list.php': page("$result = $conn->query('SELECT u.id, u.name AS person, COUNT(*) AS number FROM users u LEFT JOIN notes n ON n.user_id = u.id GROUP BY u.id ORDER BY number DESC LIMIT 50');", 'while ($row = $result->fetch_assoc()) echo htmlspecialchars($row["person"]);') }),
      app({ 'add.php': page("$q = $conn->prepare('INSERT INTO notes (title, user_id) VALUES (?, ?)');", "$q->bind_param('si', $_POST['title'], $_SESSION['id']);", '$q->execute();', "$conn->query('SELECT table_name FROM information_schema.tables LIMIT 9');") }),
      { 'db.php': DB, 'list.php': page("$result = $conn->query('SELECT id, name FROM customers LIMIT 50');", 'while ($row = $result->fetch_assoc()) echo htmlspecialchars($row["name"]);') },
    ],
    flawed: [
      app({ 'list.php': page("$result = $conn->query('SELECT id, name FROM customers LIMIT 50');", 'while ($row = $result->fetch_assoc()) echo htmlspecialchars($row["name"]);') }),
      app({ 'list.php': page("$result = $conn->query('SELECT id, fullname FROM users LIMIT 50');", 'while ($row = $result->fetch_assoc()) echo htmlspecialchars($row["fullname"]);') }),
      app({ 'add.php': page("$q = $conn->prepare('INSERT INTO notes (titel, user_id) VALUES (?, ?)');", "$q->bind_param('si', $_POST['title'], $_SESSION['id']);", '$q->execute();') }),
      app({ 'edit.php': page("$q = $conn->prepare('UPDATE notes SET text = ? WHERE id = ?');", "$q->bind_param('si', $_POST['title'], $_POST['id']);", '$q->execute();') }),
    ],
  },
  {
    rule: 'field-not-sent', about: 'a form that only sends the name of the file',
    fine: [
      app({ 'upload.php': page("if (isset($_FILES['photo'])) { echo 'Thank you'; }", '?>') + form('<label>Photo <input type="file" name="photo"></label>', 'method="post" enctype="multipart/form-data"') }),
      app({ 'upload.php': page("if (isset($_FILES['photo'])) { echo 'Thank you'; }", '?>') + html('<form id="up"><label>Photo <input type="file" name="photo"></label><button>Send</button></form><script>up.onsubmit = (e) => { e.preventDefault(); fetch("upload.php", { method: "POST", body: new FormData(up) }) }</script>') }),
    ],
    flawed: [
      app({ 'upload.php': page("if (isset($_FILES['photo'])) { echo 'Thank you'; }", '?>') + form('<label>Photo <input type="file" name="photo"></label>') }),
    ],
  },
  {
    rule: 'saves-when-opened', about: 'PHP, opening the page already saves an empty entry',
    fine: [
      app({ 'add.php': page("if ($_SERVER['REQUEST_METHOD'] === 'POST') {", "  $q = $conn->prepare('INSERT INTO users (name) VALUES (?)');", "  $q->bind_param('s', $_POST['name']);", '  $q->execute();', '}', '?>') + form('<label>Name <input name="name"></label>') }),
      app({ 'add.php': page("if (empty($_POST['name'])) { header('Location: index.php'); exit; }", "$q = $conn->prepare('INSERT INTO users (name) VALUES (?)');", "$q->bind_param('s', $_POST['name']);", '$q->execute();', '?>') + html('<p>Saved</p>') }),
    ],
    flawed: [
      app({ 'add.php': page("$name = $_POST['name'];", "$q = $conn->prepare('INSERT INTO users (name) VALUES (?)');", "$q->bind_param('s', $name);", '$q->execute();', '?>') + form('<label>Name <input name="name"></label>') }),
    ],
  },
  {
    rule: 'header-too-late', about: 'PHP, a page that sends people on after it has begun to answer',
    fine: [
      app({ 'add.php': page("if (isset($_POST['name'])) { header('Location: index.php'); exit; }", '?>') + form('<label>Name <input name="name"></label>') }),
      app({ 'add.php': `<?php ob_start(); ?>\n${html('<p>Hello</p>')}<?php if (isset($_POST['name'])) { header('Location: index.php'); exit; }\n` }),
    ],
    flawed: [
      app({ 'add.php': `<?php require 'db.php'; ?>\n${form('<label>Name <input name="name"></label>')}<?php if (isset($_POST['name'])) { header('Location: index.php'); exit; }\n` }),
      app({ 'top.php': '<!doctype html>\n<html lang="en"><head><title>Shop</title></head><body><h1>Shop</h1>\n', 'add.php': page("include 'top.php';", "if (isset($_POST['name'])) { header('Location: index.php'); exit; }") }),
    ],
  },
  {
    rule: 'will-crash', about: 'PHP, a class that PHP does not find',
    fine: [
      { 'Models/Database.php': line('<?php', 'namespace App\\Models;', '', 'use PDO;', 'use PDOException;', '', 'class Database {', '    public function open(): PDO {', '        try {', "            return new PDO('mysql:host=localhost;dbname=shop', getenv('DB_USER'), getenv('DB_PASS'));", '        } catch (PDOException $e) {', "            throw new \\RuntimeException('No database');", '        }', '    }', '}') },
      { 'Models/Time.php': line('<?php', 'namespace App\\Models;', '', 'class Time {', '    public function now(): \\DateTimeImmutable { return new \\DateTimeImmutable(); }', '    public function length(string $s): int { return strlen($s); }', '}') },
      // Loaded by the page that includes it, or by a loader
      { 'index.php': line('<?php', "require 'Cart.php';", "require 'list.php';"), 'Cart.php': line('<?php', 'class Cart { public function count(): int { return 0; } }'), 'list.php': line('<?php', '$cart = new Cart();', 'echo $cart->count();') },
      { 'index.php': line('<?php', "spl_autoload_register(fn ($name) => require __DIR__ . \"/classes/$name.php\");", '$cart = new Cart();', 'echo $cart->count();'), 'classes/Cart.php': line('<?php', 'class Cart { public function count(): int { return 0; } }') },
      { 'index.php': line('<?php', "if (!function_exists('greet')) { function greet($n) { return \"Hello $n\"; } }", "echo greet('Ama');") },
    ],
    flawed: [
      { 'Models/Database.php': line('<?php', 'namespace App\\Models;', '', 'class Database {', '    public function open() {', "        return new PDO('mysql:host=localhost;dbname=shop', getenv('DB_USER'), getenv('DB_PASS'));", '    }', '}') },
      { 'index.php': line('<?php', '$cart = new Cart();', 'echo $cart->count();'), 'Cart.php': line('<?php', 'class Cart { public function count(): int { return 0; } }'), 'shop.php': line('<?php', "require 'Cart.php';", 'echo (new Cart())->count();') },
      { 'index.php': line('<?php', 'echo greet("Ama");'), 'tools.php': line('<?php', 'function greet($n) { return "Hello $n"; }'), 'shop.php': line('<?php', "require 'tools.php';", 'echo greet("Kofi");') },
    ],
  },
  {
    rule: 'undefined-name', about: 'PHP, the name of a class is misspelled',
    fine: { 'index.php': line('<?php', 'class Customer { public string $name = "Ama"; }', '$c = new Customer();', 'echo $c->name;') },
    flawed: { 'index.php': line('<?php', 'class Customer { public string $name = "Ama"; }', '$c = new Custmer();', 'echo $c->name;') },
  },
  {
    rule: 'broken-logic', about: 'PHP, catch that does not catch anything',
    fine: [
      { 'Shop.php': line('<?php', 'namespace App;', '', 'use Exception;', '', 'class Shop {', '    public function open() {', '        try { $this->load(); } catch (Exception $e) { error_log($e->getMessage()); }', '    }', "    private function load() { throw new Exception('No'); }", '}') },
      { 'Shop.php': line('<?php', 'class Shop {', '    public function open() {', '        try { $this->load(); } catch (Exception $e) { error_log($e->getMessage()); }', '    }', "    private function load() { throw new Exception('No'); }", '}') },
      // Names of classes that are only known while the app runs
      { 'Tool.php': line('<?php', 'namespace App;', '', 'class Tool {', '    public function __construct(private \\Closure $urisFor) {}', '    public function is($model, $kind): bool { return $model instanceof ($kind->model()); }', '    public function uris($contact) { return ($this->urisFor)($contact); }', '}') },
    ],
    flawed: { 'Shop.php': line('<?php', 'namespace App;', '', 'class Shop {', '    public function open() {', '        try { $this->load(); } catch (Exception $e) { error_log($e->getMessage()); }', '    }', "    private function load() { throw new \\Exception('No'); }", '}') },
  },
]);

test('PHP: the note says what is missing', async () => {
  const noteOf = async (files, rule) => { const h = (await look(files)).hits.find((x) => x.rule === rule); return `${h?.line}: ${h?.note}`; };
  assert.equal(await noteOf(app({ 'a.php': line('<?php', '$name = "Ama"', '$age = 20;') }), 'syntax-error'), '2: The semicolon at the end of the line is missing');
  assert.equal(await noteOf(app({ 'a.php': line('<?php', 'name = "Ama";') }), 'syntax-error'), '2: The $ in front of "name" is missing');
  assert.equal(await noteOf(app({ 'list.php': page("$result = $conn->query('SELECT id FROM users LIMIT 5');", 'print_r($results->fetch_assoc());') }), 'undefined-name'), '4: "$results" never gets a value. There is "$result"');
  assert.equal(await noteOf(app({ 'a.php': page('function all() {', "  return $conn->query('SELECT id FROM users LIMIT 9');", '}', 'all();') }), 'undefined-name'), '4: "$conn" belongs to the page. The function all() does not know it');
});
