import assert from 'node:assert/strict';
import { test } from 'node:test';
import check from '../src/checks/text/php.js';
import { makeProject, rulesOf, runCheck } from './helpers.js';

const CASES = [
  ['sql-injection', 'variable in quotes', "<?php\n$id = $_GET['id'];\n$r = mysqli_query($c, \"SELECT * FROM users WHERE id = '$id'\");", "<?php\n$id = (int) $_GET['id'];\n$r = mysqli_query($c, \"SELECT * FROM users WHERE id = $id\");"],
  ['sql-injection', 'joined', "<?php\n$sql = 'SELECT * FROM users WHERE name = \"' . $_POST['name'] . '\"';\n$c->query($sql);", "<?php\n$q = $c->prepare('SELECT * FROM users WHERE name = ?');\n$q->execute([$_POST['name']]);"],
  ['sql-injection', 'escaped', "<?php\n$n = trim($_POST['n']);\n$c->query(\"INSERT INTO t (n) VALUES ('$n')\");", "<?php\n$n = mysqli_real_escape_string($c, trim($_POST['n']));\n$c->query(\"INSERT INTO t (n) VALUES ('$n')\");"],
  ['xss-from-input', 'echo', "<p><?php echo $_GET['q']; ?></p>", "<p><?php echo htmlspecialchars($_GET['q']); ?></p>"],
  ['xss-from-input', 'short echo', "<p><?= $_GET['q'] ?></p>", "<p><?= htmlspecialchars($_GET['q']) ?></p>"],
  ['html-from-variable', 'stored text', "<?php while ($row = $r->fetch_assoc()) { ?><td><?php echo $row['comment']; ?></td><?php } ?>", "<?php while ($row = $r->fetch_assoc()) { ?><td><?php echo htmlspecialchars($row['comment']); ?></td><?php } ?>"],
  ['file-include-input', 'include', "<?php\ninclude 'pages/' . $_GET['page'] . '.php';", "<?php\n$page = $_GET['page'];\nif (in_array($page, ['home', 'about'], true)) { include \"pages/$page.php\"; }"],
  ['command-injection', 'shell_exec', "<?php\necho shell_exec('ping ' . $_POST['ip']);", "<?php\necho shell_exec('ping ' . escapeshellarg($_POST['ip']));"],
  ['code-from-input', 'eval', "<?php\neval($_REQUEST['code']);", "<?php\nevaluate($x);"],
  ['unsafe-deserialization', 'unserialize', "<?php\n$o = unserialize($_COOKIE['cart']);", "<?php\n$o = json_decode($_COOKIE['cart'], true);"],
  ['path-traversal', 'readfile', "<?php\nreadfile('files/' . $_GET['f']);", "<?php\nreadfile('files/' . basename($_GET['f']));"],
  ['open-redirect', 'header', "<?php\nheader('Location: ' . $_GET['next']);\nexit;", "<?php\nheader('Location: home.php');\nexit;"],
  ['redirect-without-exit', 'login check', "<?php\nif (!isset($_SESSION['user'])) {\n  header('Location: login.php');\n}\necho 'secret';", "<?php\nif (!isset($_SESSION['user'])) {\n  header('Location: login.php');\n  exit;\n}\necho 'secret';"],
  ['removed-function', 'name in a text', "<?php\n$r = mysql_real_escape_string($x);", "<?php\n$help = 'Old apps used mysql_real_escape_string() for this.';"],
  ['xss-from-input', 'only what is inside the HTML counts', "<?php\n$html = \"<p>Hello {$_GET['name']}</p>\";", "<?php\n$user = $_POST['user'];\n$r = mysqli_query($c, 'SELECT 1 FROM t', $user) or die('<pre>' . mysqli_error($c) . '</pre>');"],
  ['removed-function', 'mysql_query', "<?php\n$r = mysql_query('SELECT 1');", "<?php\n$r = mysqli_query($c, 'SELECT 1');"],
  ['db-no-password', 'root', "<?php\n$c = mysqli_connect('localhost', 'root', '', 'shop');", "<?php\n$c = mysqli_connect(getenv('DB_HOST'), getenv('DB_USER'), getenv('DB_PASS'), 'shop');"],
  ['fast-password-hash', 'md5', "<?php\n$p = md5($_POST['password']);", "<?php\n$p = password_hash($_POST['password'], PASSWORD_DEFAULT);"],
  ['plain-text-password', 'comparison', "<?php\nif ($row['password'] == $password) { $_SESSION['ok'] = 1; }", "<?php\nif (password_verify($password, $row['password'])) { $_SESSION['ok'] = 1; }\nif ($password != $confirm) { echo 'No'; }"],
  ['error-details-leak', 'die with details', "<?php\n$r = mysqli_query($c, 'SELECT 1') or die(mysqli_error($c));", "<?php\n$r = mysqli_query($c, 'SELECT 1');\nif (!$r) { error_log(mysqli_error($c)); }"],
  ['upload-unrestricted', 'move_uploaded_file', "<?php\nmove_uploaded_file($_FILES['f']['tmp_name'], 'up/' . $_FILES['f']['name']);", "<?php\n$ext = pathinfo($_FILES['f']['name'], PATHINFO_EXTENSION);\nif (in_array($ext, ['png'])) { move_uploaded_file($_FILES['f']['tmp_name'], 'up/' . bin2hex(random_bytes(8)) . '.png'); }"],
  ['predictable-token', 'rand', "<?php\n$otp = rand(100000, 999999);", "<?php\n$otp = random_int(100000, 999999);"],
  ['sql-injection', 'Laravel, written by hand', "<?php\n$u = User::whereRaw(\"name = '\" . $request->input('name') . \"'\")->get();", "<?php\n$u = User::whereRaw('name = ?', [$request->input('name')])->get();"],
  ['mass-assignment', 'Laravel', "<?php\nUser::create($request->all());", "<?php\nUser::create($request->only('name', 'email'));"],
  ['csrf-off', 'forms', "<?php\nsession_start();\nif ($_SESSION['id']) { $q = $c->prepare('UPDATE users SET bio = ? WHERE id = ?'); $q->execute([$_POST['bio'], $_SESSION['id']]); }", "<?php\nsession_start();\nif ($_SESSION['id'] && hash_equals($_SESSION['csrf'], $_POST['csrf'])) { $q = $c->prepare('UPDATE users SET bio = ? WHERE id = ?'); $q->execute([$_POST['bio'], $_SESSION['id']]); }"],
];

for (const [rule, name, flawed, clean] of CASES) {
  test(`${rule}: ${name}`, async () => {
    const bad = await runCheck(check, makeProject({ 'page.php': flawed }, { pkg: null }));
    assert.ok(rulesOf(bad).includes(rule), `missed in flawed code. Found: ${rulesOf(bad)}`);
    const good = await runCheck(check, makeProject({ 'page.php': clean }, { pkg: null }));
    assert.ok(!rulesOf(good).includes(rule), `false alarm in clean code: ${JSON.stringify(good.filter((h) => h.rule === rule))}`);
  });
}

test('line numbers are right in pages that mix HTML and PHP', async () => {
  const hits = await runCheck(check, makeProject({ 'a.php': '<html>\n<body>\n<?php /* a\nb */ $q = $_GET["q"]; ?>\n<p>\n<?= $q ?>\n</p>' }, { pkg: null }));
  assert.deepEqual(hits.map((h) => [h.rule, h.line]), [['xss-from-input', 6]]);
});

test('programs for the command line may show their errors, pages may not', async () => {
  const rules = async (path, text) => rulesOf(await runCheck(check, makeProject({ [path]: text }, { pkg: null }))).filter((r) => r === 'error-details-leak');
  const FAILS = 'try { run(); } catch (Exception $e) { echo $e->getMessage(); }\n';
  const programs = [
    ['bin/import.php', `<?php\n${FAILS}`], ['import', `#!/usr/bin/env php\n<?php\n${FAILS}`], ['cli_install.php', `<?php\n${FAILS}`],
    ['import.php', `<?php\n$file = $argv[1];\n${FAILS}`], ['import.php', `<?php\nif (PHP_SAPI !== 'cli') exit;\n${FAILS}`], ['import.php', `<?php\nif (php_sapi_name() != "cli") exit;\n${FAILS}`],
    ['app/Console/Commands/Import.php', `<?php\n${FAILS}`],
  ];
  for (const [path, text] of programs) assert.deepEqual(await rules(path, text), [], text);
  for (const path of ['import.php', 'cabin/import.php', 'climate.php']) assert.deepEqual(await rules(path, `<?php\n${FAILS}`), ['error-details-leak'], path);
});

test('a message below a form field is not an error of the database', async () => {
  const rules = async (text) => rulesOf(await runCheck(check, makeProject({ 'form.php': text }, { pkg: null }))).filter((r) => r === 'error-details-leak');
  assert.deepEqual(await rules("<?php\necho $form->error($model, 'name');\n"), []);
  assert.deepEqual(await rules('<?php\nif (!$conn->query($sql)) echo "Error: " . $conn->error;\n'), ['error-details-leak']);
});

test('PHP errors on the page: only while the app is made, or for every visitor', async () => {
  const CI = "<?php\ndefine('ENVIRONMENT', isset($_SERVER['CI_ENV']) ? $_SERVER['CI_ENV'] : 'development');\nswitch (ENVIRONMENT)\n{\n\tcase 'development':\n\t\terror_reporting(-1);\n\t\tini_set('display_errors', 1);\n\tbreak;\n\tcase 'testing':\n\tcase 'production':\n\t\tini_set('display_errors', 0);\n\tbreak;\n}\n";
  const shown = async (files) => (await runCheck(check, makeProject(files, { pkg: null }))).filter((h) => h.rule === 'error-details-leak').map((h) => `${h.line} ${h.note}`);
  const says = 'display_errors shows PHP errors to every visitor';
  const always = [
    ["<?php\nini_set('display_errors', 1);\n", `2 ${says}`],
    ["<?php\nif ($x) {\n  ini_set('display_errors', '1');\n}\n", `3 ${says}`],
    // The mode for making the app is the normal one until somebody changes it.
    [CI, `7 ${says}, because ENVIRONMENT is "development" unless somebody changes it`],
    ["<?php\ndefine('DEBUG', true);\nif (DEBUG) {\n  ini_set('display_errors', '1');\n}\n", `4 ${says}, because DEBUG is switched on unless somebody changes it`],
    ["<?php\ndefine('APP_ENV', 'development');\nif (APP_ENV === 'development') {\n  ini_set('display_errors', '1');\n}\n", `4 ${says}, because APP_ENV is "development" unless somebody changes it`],
  ];
  for (const [text, expected] of always) assert.deepEqual(await shown({ 'index.php': text }), [expected]);
  const right = [
    { 'index.php': "<?php\nini_set('display_errors', 0);\n" },
    { 'index.php': CI.replace(": 'development')", ": 'production')") },
    { 'index.php': CI, '.htaccess': 'SetEnv CI_ENV production\n' },
    { 'index.php': "<?php\ndefine('DEBUG', false);\nif (DEBUG) {\n  ini_set('display_errors', '1');\n}\n" },
    { 'index.php': "<?php\nif (getenv('APP_ENV') === 'development') {\n  ini_set('display_errors', '1');\n}\n" },
    { 'config/config.development.php': "<?php\nini_set('display_errors', '1');\n" },
  ];
  for (const files of right) assert.deepEqual(await shown(files), []);
  // The example is the line to write there.
  const example = async (text) => (await runCheck(check, makeProject({ 'index.php': text }, { pkg: null }))).find((h) => h.rule === 'error-details-leak').example;
  assert.match(await example("<?php\nini_set('display_errors', 1);\n"), /ini_set\('display_errors', '0'\)/);
  assert.match(await example(CI), /define\('ENVIRONMENT', 'production'\)/);
  assert.match(await example("<?php\ndefine('DEBUG', true);\nif (DEBUG) {\n  ini_set('display_errors', '1');\n}\n"), /define\('DEBUG', false\)/);
});
