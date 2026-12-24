// Plain PHP: every file is a page with its own address, so each one has to ask for the login itself.
import assert from 'node:assert/strict';
import test from 'node:test';
import { CODE_CHECKS } from '../src/checks/index.js';
import { runChecks } from '../src/engine/scan.js';
import { makeProject } from './helpers.js';

const START = "session_start();\nrequire 'db.php';\n";
const DELETE = "$id = $_POST['id'];\nmysqli_query($con, \"DELETE FROM orders WHERE id = '$id'\");\n";
const SHOP = {
  'db.php': "<?php\n$con = mysqli_connect(getenv('DB_HOST'), getenv('DB_USER'), getenv('DB_PASS'), 'shop');\n",
  'login.php': "<?php\nsession_start();\nrequire 'db.php';\n$q = $con->prepare('SELECT id, password_hash FROM users WHERE email = ?');\n$q->bind_param('s', $_POST['email']);\n$q->execute();\n$row = $q->get_result()->fetch_assoc();\nif ($row && password_verify($_POST['password'], $row['password_hash'])) {\n  session_regenerate_id(true);\n  $_SESSION['user_id'] = $row['id'];\n  $con->query('UPDATE users SET last_login = NOW()');\n  header('Location: index.php');\n  exit;\n}\necho 'Wrong name or password';\n",
  'register.php': "<?php\nrequire 'db.php';\n$hash = password_hash($_POST['password'], PASSWORD_DEFAULT);\n$q = $con->prepare('INSERT INTO users (email, password_hash) VALUES (?, ?)');\n$q->bind_param('ss', $_POST['email'], $hash);\n$q->execute();\n",
  'index.php': "<?php\nsession_start();\n?>\n<h1>Shop</h1>\n",
};

async function look(files) {
  const project = makeProject({ ...SHOP, ...files }, { pkg: null });
  const { hits } = await runChecks(CODE_CHECKS, project, { project, online: false });
  return { project, hits };
}

const page = (code) => `<?php\n${START}${code}`;
const loginHits = (hits) => hits.filter((h) => h.rule === 'no-login-check').map((h) => `${h.certainty} ${h.file}:${h.line}`);

async function open(files, expected = 'likely') {
  const { hits } = await look(files);
  const found = loginHits(hits);
  assert.ok(found.length, 'the open page was missed');
  assert.ok(found.every((f) => f.startsWith(expected)), found.join(', '));
  return found;
}

async function closed(files) {
  const { hits } = await look(files);
  assert.deepEqual(loginHits(hits), []);
}

test('a page that deletes without asking for a login is found, at the line that deletes', async () => {
  assert.deepEqual(await open({ 'delete.php': page(DELETE) }), ['likely delete.php:5']);
});

// Each way to ask for a login: the page is closed. Without the part that stops, it is open.
const WAYS = {
  'an early exit': ["if (!isset($_SESSION['user_id'])) {\n  header('Location: login.php');\n  exit;\n}\n", "if (!isset($_SESSION['user_id'])) {\n  $guest = 'yes';\n}\n"],
  'an early exit in one line': ["if (empty($_SESSION['user_id'])) die('Log in first');\n", "if (empty($_SESSION['user_id'])) $name = 'guest';\n"],
  'exit after "or"': ["isset($_SESSION['user_id']) or die('Log in first');\n", "isset($_SESSION['user_id']) or print('Hello guest');\n"],
  'a value compared with nothing': ["if ($_SESSION['user_id'] == '') { header('Location: login.php'); exit; }\n", "if ($_SESSION['user_id'] == '') { echo 'Hello guest'; }\n"],
  'a value of the wrong length': ["if (strlen($_SESSION['user_id']) == 0) { header('Location: login.php'); exit; }\n", "if (strlen($_SESSION['user_id']) > 0) { header('X-User: yes'); }\n"],
  'a variable': ["$user = $_SESSION['user_id'] ?? null;\nif (!$user) {\n  http_response_code(401);\n  exit;\n}\n", "$user = $_SESSION['user_id'] ?? null;\nif ($user) {\n  echo 'Welcome back';\n}\n"],
  'a question kept in a variable': ["$loggedIn = isset($_SESSION['user_id']);\nif ($loggedIn === false) exit('no');\n", "$loggedIn = isset($_SESSION['user_id']);\n"],
  'two questions': ["if (!isset($_SESSION['user_id']) || $_SESSION['blocked'] == 1) { header('Location: login.php'); exit; }\n", "if (!isset($_SESSION['user_id']) && $_GET['preview'] == 1) { header('Location: login.php'); exit; }\n"],
  'if: … endif;': ["if (!isset($_SESSION['user_id'])):\n  header('Location: login.php');\n  exit;\nendif;\n", "if (!isset($_SESSION['user_id'])):\n  echo 'Hello';\nendif;\n"],
};
for (const [name, [good, bad]] of Object.entries(WAYS)) {
  test(`a login check with ${name}`, async () => {
    await closed({ 'delete.php': page(good + DELETE) });
    await open({ 'delete.php': page(bad + DELETE) });
  });
}

test('only the part for people with a login may change something', async () => {
  await closed({ 'delete.php': page(`if (isset($_SESSION['user_id'])) {\n${DELETE}} else {\n  echo 'Log in first';\n}\n`) });
  await closed({ 'delete.php': page(`if (!isset($_SESSION['user_id'])) {\n  echo 'Log in first';\n} else {\n${DELETE}}\n`) });
  await closed({ 'delete.php': page(`if (isset($_SESSION['user_id'])):\n${DELETE}else:\n  echo 'Log in first';\nendif;\n`) });
  await open({ 'delete.php': page(`if (isset($_SESSION['user_id'])) {\n  echo 'Welcome back';\n} else {\n  echo 'Hello';\n}\n${DELETE}`) });
  await open({ 'delete.php': page(`if (!isset($_SESSION['user_id'])) {\n${DELETE}} else {\n  echo 'Welcome back';\n}\n`) });
});

test('a flag that only people with a login get counts as a login check', async () => {
  await closed({ 'delete.php': page(`$ok = false;\nif (isset($_SESSION['user_id'])) {\n  $ok = true;\n}\nif ($ok) {\n${DELETE}}\n`) });
  await open({ 'delete.php': page(`$ok = false;\nif (isset($_POST['id'])) {\n  $ok = true;\n}\nif (isset($_SESSION['user_id'])) {\n  $ok = true;\n}\nif ($ok) {\n${DELETE}}\n`) });
});

test('a check in an included file counts, and so does one in a function', async () => {
  const check = "<?php\nif (!isset($_SESSION['user_id'])) {\n  header('Location: login.php');\n  exit;\n}\n";
  await closed({ 'includes/auth.php': check, 'delete.php': page(`include 'includes/auth.php';\n${DELETE}`) });
  await open({ 'includes/auth.php': check, 'delete.php': page(`${DELETE}include 'includes/auth.php';\n`) }); // Too late
  const functions = "<?php\nfunction needs_person() {\n  if (isset($_SESSION['user_id'])) {\n    return true;\n  } else {\n    header('Location: login.php');\n    exit();\n  }\n}\nfunction only_guests() {\n  if (!isset($_SESSION['user_id'])) {\n    return true;\n  } else {\n    header('Location: index.php');\n    exit();\n  }\n}\nfunction has_person() {\n  return isset($_SESSION['user_id']);\n}\n";
  const with_ = (code) => ({ 'includes/functions.php': functions, 'delete.php': page(`require_once 'includes/functions.php';\n${code}`) });
  await closed(with_(`needs_person();\n${DELETE}`));
  await open(with_(`only_guests();\n${DELETE}`));
  await closed(with_(`if (!has_person()) exit;\n${DELETE}`));
  await open(with_(`if (has_person()) echo 'Welcome back';\n${DELETE}`));
});

test('a check in a class counts', async () => {
  const cls = "<?php\nclass Auth {\n  public function requireLogin() {\n    if (empty($_SESSION['user_id'])) {\n      header('Location: login.php');\n      exit;\n    }\n  }\n  public function name() {\n    return $_SESSION['user_id'] ?? 'guest';\n  }\n}\n";
  await closed({ 'classes/Auth.php': cls, 'delete.php': page(`require 'classes/Auth.php';\n$auth = new Auth();\n$auth->requireLogin();\n${DELETE}`) });
  await open({ 'classes/Auth.php': cls, 'delete.php': page(`require 'classes/Auth.php';\n$auth = new Auth();\n$auth->name();\n${DELETE}`) });
});

test('things that a session holds for everybody are no login', async () => {
  for (const key of ['csrf_token', 'cart', 'flash_message', 'lang', 'login_error']) await open({ 'delete.php': page(`if (!isset($_SESSION['${key}'])) {\n  header('Location: index.php');\n  exit;\n}\n${DELETE}`) });
  await open({ 'delete.php': page(`if ($_POST['csrf_token'] !== $_SESSION['csrf_token']) {\n  die('Try again');\n}\n${DELETE}`) });
  await closed({ 'cron.php': page(`if ($_GET['key'] !== getenv('CRON_KEY')) {\n  die('no');\n}\n${DELETE.replace('$_POST', '$_GET')}`) });
});

test('a token in the headers counts as a login', async () => {
  const api = (stop) => `<?php\nrequire 'db.php';\n$headers = getallheaders();\n$token = str_replace('Bearer ', '', $headers['Authorization'] ?? '');\n$user = find_person($con, $token);\nif (!$user) {\n  http_response_code(401);\n  echo json_encode(['error' => 'Log in first']);\n  ${stop}\n}\n$data = json_decode(file_get_contents('php://input'), true);\n$q = $con->prepare('DELETE FROM orders WHERE id = ?');\n$q->execute([$data['id']]);\n`;
  await closed({ 'api/delete.php': api('exit;') });
  const jwt = (inCatch) => `<?php\nrequire 'db.php';\ntry {\n  $person = JWT::decode($_SERVER['HTTP_AUTHORIZATION'], new Key(getenv('JWT_SECRET'), 'HS256'));\n} catch (Exception $e) {\n  ${inCatch}\n}\n$con->query('DELETE FROM orders WHERE id = ' . (int) $_POST['id']);\n`;
  await closed({ 'api/delete.php': jwt("http_response_code(401);\n  exit;") });
  await open({ 'api/delete.php': jwt("error_log($e->getMessage());") });
});

test('pages that everybody may use are left alone', async () => {
  await closed({}); // Logging in and signing up change things too.
  await closed({ 'contact.php': page("mysqli_query($con, \"INSERT INTO contact_messages (name, message) VALUES ('$name', '$message')\");\n$name = $_POST['name'];\n") });
  await closed({ 'new-password.php': page("$q = $con->prepare('UPDATE users SET password_hash = ? WHERE reset_token = ?');\n$q->execute([password_hash($_POST['password'], PASSWORD_DEFAULT), $_POST['token']]);\n") });
  await closed({ 'product.php': page("$id = (int) $_GET['id'];\n$con->query(\"UPDATE products SET views = views + 1 WHERE id = $id\");\n") });
  await open({ 'price.php': page("$id = (int) $_POST['id'];\n$con->query(\"UPDATE products SET price = 1 WHERE id = $id\");\n") });
  // A new record that may be meant for everybody has to be looked at by a person.
  await open({ 'book.php': page("mysqli_query($con, \"INSERT INTO bookings (name) VALUES ('{$_POST['name']}')\");\n") }, 'potential');
  await open({ 'add.php': page("mysqli_query($con, \"INSERT INTO products (name) VALUES ('{$_POST['name']}')\");\n") });
});

test('a change of the own records does nothing without a login', async () => {
  await closed({ 'leave.php': page("$con->query(\"DELETE FROM orders WHERE id = \" . (int) $_POST['id'] . \" AND user_id = \" . (int) $_SESSION['user_id']);\n") });
  await closed({ 'leave.php': page("$q = $con->prepare('DELETE FROM orders WHERE id = ? AND user_id = ?');\n$q->execute([$_POST['id'], $_SESSION['user_id']]);\n") });
  await open({ 'leave.php': page("$q = $con->prepare('DELETE FROM orders WHERE id = ?');\n$q->execute([$_POST['id']]);\n") });
});

test('parts, libraries, scripts and closed folders are no pages', async () => {
  const bare = page(DELETE);
  await closed({ 'includes/remove.php': bare }); // Nothing opens it.
  await open({ 'includes/remove.php': bare, 'list.php': '<form action="includes/remove.php" method="post"></form>' });
  await closed({ 'clean.php': `<?php\nif (php_sapi_name() !== 'cli') exit;\nrequire 'db.php';\n${DELETE}` });
  await closed({ 'admin/.htaccess': 'AuthType Basic\nAuthName "Staff"\nAuthUserFile /etc/apache2/.htpasswd\nRequire valid-user\n', 'admin/delete.php': bare });
  await closed({ 'jobs/.htaccess': 'Require all denied\n', 'jobs/delete.php': bare });
  await open({ 'admin/.htaccess': 'Options -Indexes\n<Files "config.php">\nRequire all denied\n</Files>\n', 'admin/delete.php': bare });
  await closed({ 'composer.json': '{"require":{"symfony/framework-bundle":"^7.0"}}', 'delete.php': bare });
  await closed({ 'wp-config.php': '<?php\n', 'delete.php': bare });
  await open({ 'theme/style.css': '/*\nTheme Name: Copied\n*/', 'delete.php': bare });
});

test('admin pages need more than a login when visitors can make accounts', async () => {
  const check = (key) => `if (!isset($_SESSION['${key}'])) { header('Location: ../login.php'); exit; }\n`;
  const rules = async (files) => (await look(files)).hits.filter((h) => /role-check|owner-check/.test(h.rule)).map((h) => h.rule);
  const admin = (key, more = '') => ({ 'admin/users.php': `<?php\nsession_start();\nrequire '../db.php';\n${check(key)}${more}$all = $con->query('SELECT name, email FROM users');\n` });
  assert.deepEqual(await rules(admin('user_id')), ['admin-no-role-check']);
  assert.deepEqual(await rules(admin('admin_id')), []);
  assert.deepEqual(await rules(admin('user_id', "if ($_SESSION['role'] !== 'admin') exit;\n")), []);
  assert.deepEqual(await rules({ ...admin('user_id'), 'register.php': '<?php\n' }), []); // Only staff has a login.
});

test('a record of somebody else can be opened when nobody checks whose it is', async () => {
  const CHECK = "if (!isset($_SESSION['user_id'])) { header('Location: login.php'); exit; }\n";
  const owner = async (code) => (await look({ 'order.php': page(CHECK + code) })).hits.filter((h) => h.rule === 'no-owner-check').map((h) => h.certainty);
  assert.deepEqual(await owner("$id = (int) $_GET['id'];\n$row = $con->query(\"SELECT * FROM orders WHERE id = $id\")->fetch_assoc();\necho json_encode($row);\n"), ['potential']);
  assert.deepEqual(await owner(DELETE), ['likely']);
  assert.deepEqual(await owner("$id = (int) $_GET['id'];\n$row = $con->query(\"SELECT * FROM orders WHERE id = $id AND user_id = \" . (int) $_SESSION['user_id'])->fetch_assoc();\necho json_encode($row);\n"), []);
  assert.deepEqual(await owner("$id = (int) $_GET['id'];\n$row = $con->query(\"SELECT * FROM orders WHERE id = $id\")->fetch_assoc();\nif ($row['user_id'] != $_SESSION['user_id']) die('no');\necho json_encode($row);\n"), []);
});

test('pages are on the map of addresses, seen from the public folder', async () => {
  const moved = Object.fromEntries(Object.entries({ ...SHOP, 'delete.php': page(DELETE) }).map(([k, v]) => [`public/${k}`, v]));
  const project = makeProject({ ...moved, 'jobs/clean.php': page(DELETE) }, { pkg: null });
  const { hits } = await runChecks(CODE_CHECKS, project, { project, online: false });
  assert.deepEqual(loginHits(hits), ['likely public/delete.php:5']);
  assert.deepEqual(project.endpoints.map((e) => `${e.method} ${e.path} ${e.login}`), ['POST /delete.php no', 'GET /index.php no', 'POST /login.php public', 'POST /register.php public']);
});

test('a page loaded by a changing name is not judged by itself', async () => {
  const app = (index) => ({ 'index.php': index, 'pages/delete.php': `<?php\n${DELETE}`, 'menu.php': '<a href="pages/delete.php">Delete</a>' });
  await closed(app("<?php\nsession_start();\nrequire 'db.php';\nif (!isset($_SESSION['user_id'])) exit;\n$page = basename($_GET['page']);\ninclude \"pages/$page.php\";\n"));
});
