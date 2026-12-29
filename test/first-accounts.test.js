// Accounts that come with the app and have a password that everybody tries first
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { reportFirstAccounts } from '../src/checks/first-accounts/index.js';
import { buildReport } from '../src/engine/report.js';
import { tidy } from '../src/engine/tidy.js';
import { makeProject } from './helpers.js';

function find(files) {
  const project = makeProject(files, { pkg: null });
  const hits = [];
  reportFirstAccounts(project, (h) => hits.push(h));
  return tidy(hits, project);
}
const short = (files) => find(files).map((h) => [h.rule === 'easy-first-account' ? h.certainty : h.rule, h.line, h.note]);
const admin = (line, name = 'admin') => [['likely', line, `The account "${name}"`]];
const same = (line) => [['likely', line, 'An account with a password like its own name']]; // The name would tell the password.
const other = (line, name) => [['potential', line, `The account "${name}"`]];

const insert = (values, columns = '(username, password)') => ({ 'schema.sql': `CREATE TABLE users (\n  id INT PRIMARY KEY,\n  username VARCHAR(50),\n  password VARCHAR(255)\n);\nINSERT INTO users ${columns} VALUES ${values};\n`, 'app.py': 'from passlib.hash import bcrypt\nbcrypt.hash(password)\n' });
// md5('admin123'), sha1('password'), md5('kofi'), sha256('Password1')
const MD5 = '0192023a7bbd73250516f069df18b500';
const SHA1 = '5baa61e4c9b93f3f0682250b6cf8331b7ee68fd8';

const FOUND = [
  ['SQL: the account of the login example', insert("('admin', 'password123')"), admin(6)],
  ['SQL: several rows, one of them an administrator', insert("\n  ('ama', '123456'),\n  ('admin', 'admin')"), [...same(8), ...other(7, 'ama')]],
  ['SQL: without the names of the columns', insert("(1, 'admin', 'admin')", ''), same(6)],
  ['SQL: a quick hash of an easy password', insert(`('admin', '${MD5}')`), admin(6)],
  ['SQL: another quick hash', insert(`('kofi', '${SHA1}')`), other(6, 'kofi')],
  ['SQL: a hash that the database makes', insert("('admin', MD5('admin'))"), same(6)],
  ['SQL: the name of the account as its password', insert("('kofi', 'kofi123')"), other(6, 'kofi')],
  ['SQL: the role says who it is', insert("('kwame', 'welcome1', 'administrator')", '(username, password, role)'), [['likely', 6, 'The account "kwame"']]],
  ['SQL: the form with SET', { 'data.sql': "INSERT INTO admin SET username = 'boss', password = 'secret';\n", 'a.js': "bcrypt.hash(password, 12)\n" }, other(1, 'boss')],
  ['PHP: SQL in the code', { 'setup.php': "<?php\n$db->query(\"INSERT INTO users (username, password) VALUES ('admin', 'admin123')\");\n" }, admin(2)],
  ['PHP: SQL with quotes inside quotes', { 'setup.php': "<?php\n$db->query('INSERT INTO users (username, password) VALUES (\\'admin\\', \\'admin123\\')');\n" }, admin(2)],
  ['PHP: a script that makes the first account', { 'create_admin.php': "<?php\n$username = 'admin';\n$password = password_hash('admin123', PASSWORD_DEFAULT);\n$stmt->execute([$username, $password]);\n" }, admin(3)],
  ['Laravel: a command', { 'app/Console/Kernel.php': "<?php\nUser::create([\n  'name' => 'Admin',\n  'email' => 'admin@example.com',\n  'password' => Hash::make('password'),\n]);\n" }, admin(5)],
  ['Node: values behind the SQL', { 'db.js': "db.run('INSERT INTO users (username, password) VALUES (?, ?)', ['admin', 'admin123']);\n" }, admin(1)],
  ['Node: a prepared statement', { 'db.js': "const add = db.prepare('INSERT INTO users (username, password) VALUES (?, ?)');\nadd.run('admin', 'letmein');\n" }, admin(2)],
  ['Node: a document', { 'server.js': "await User.create({\n  username: 'admin',\n  password: await bcrypt.hash('admin123', 10),\n});\n" }, admin(3)],
  ['Node: a hash of a fixed text', { 'server.js': "const hash = await bcrypt.hash('admin123', 10);\nawait db.save(['admin', hash]);\n" }, [['likely', 1, undefined]]],
  ['Node: only for developers', { 'server.js': "if (process.env.NODE_ENV === 'development') {\n  await User.create({ username: 'admin', password: 'admin123' });\n}\n" }, other(2, 'admin')],
  ['JSON: a list of users', { 'db.json': '{\n  "users": [\n    { "username": "admin", "password": "admin" }\n  ]\n}\n' }, same(3)],
  ['Python: a model', { 'app.py': "admin = User(username='admin', email='a@example.com')\nadmin.set_password('admin')\ndb.session.add(admin)\n" }, same(2)],
  ['Python: a hashed argument', { 'app.py': "db.session.add(User(username='admin', password=generate_password_hash('admin')))\n" }, same(1)],
  ['Python: many rows behind the SQL', { 'app.py': "cur.executemany(\n  'INSERT INTO users (name, password) VALUES (?, ?)',\n  [('admin', 'admin'), ('esi', 'esi1')])\n" }, same(3)],
  ['Python: a list with names and passwords', { 'app.py': 'USERS = {\n    "ama": "k7-Rm-2v",\n    "admin": "admin123",\n}\n' }, admin(3)],
  ['Python: the same with hashes', { 'app.py': 'users = {"admin": generate_password_hash("welcome1")}\n' }, admin(1)],
  ['PHP: a list with names and passwords', { 'index.php': "<?php\n$valid_users = ['admin' => 'admin123'];\n" }, admin(2)],
  ['Ruby: a list with names and passwords', { 'app.rb': "USERS = { 'admin' => 'admin123' }\n" }, admin(1)],
  ['Java: a list with names and passwords', { 'Start.java': 'Map<String, String> users = Map.of("ama", "k7-Rm-2v", "admin", "admin123");\nusers.put("root", "letmein");\n' }, [...admin(1), ...admin(2, 'root')]],
  ['Kotlin: a list with names and passwords', { 'Start.kt': 'val users = mapOf("admin" to "admin123")\n' }, admin(1)],
  ['C#: a list with names and passwords', { 'Start.cs': 'var users = new Dictionary<string, string> { { "admin", "admin123" } };\n' }, admin(1)],
  ['Go: a list with names and passwords', { 'main.go': 'users := map[string]string{"admin": "admin123"}\n' }, admin(1)],
  ['JavaScript: a list with names and passwords', { 'app.js': "const users = { admin: 'admin123' };\n" }, admin(1)],
  ['Django: a superuser', { 'start.py': "User.objects.create_superuser('admin', 'admin@example.com', 'adminpass')\nUser.objects.create_superuser('root', 'root@example.com', 'admin')\n" }, [...admin(1), ...admin(2, 'root')]],
  ['Django: a superuser with named arguments', { 'start.py': "User.objects.create_superuser(username='boss', password='changeme')\n" }, other(1, 'boss')],
  ['Django: in a script', { 'start.sh': "echo \"User.objects.create_superuser('admin', 'a@example.com', 'admin')\" | python manage.py shell\n" }, same(1)],
  ['Spring: accounts in the memory', { 'Security.java': 'auth.inMemoryAuthentication()\n  .withUser("admin").password("{noop}admin").roles("ADMIN");\n' }, same(2)],
  ['Spring: a builder', { 'Security.java': 'User.withUsername("user")\n  .password(passwordEncoder.encode("password")).roles("USER").build();\n' }, other(2, 'user')],
  ['Spring: settings', { 'application.properties': 'spring.security.user.name=boss\nspring.security.user.password=secret\n' }, admin(2, 'boss')],
  ['Spring: settings in YAML', { 'application.yml': 'spring:\n  security:\n    user:\n      name: admin\n      password: admin\n' }, same(5)],
  ['Java: setters', { 'Start.java': 'User user = new User();\nuser.setUsername("admin");\nuser.setPassword(encoder.encode("admin123"));\n' }, admin(3)],
  ['Java: a constructor', { 'Start.java': 'users.save(new User("admin", "admin123", Role.ADMIN));\n' }, admin(1)],
  ['Java: numbered values', { 'Start.java': 'PreparedStatement ps = c.prepareStatement("INSERT INTO users (username, password) VALUES (?, ?)");\nps.setString(1, "admin");\nps.setString(2, "admin");\n' }, same(3)],
  ['C#: Identity', { 'Program.cs': 'var admin = new IdentityUser { UserName = "admin@shop.com" };\nawait userManager.CreateAsync(admin, "Admin123!");\n' }, admin(2)],
  ['Go: a struct', { 'main.go': 'db.Create(&User{Username: "admin", Password: "admin123"})\n' }, admin(1)],
  ['Go: a hash', { 'main.go': 'hash, _ := bcrypt.GenerateFromPassword([]byte("admin123"), 14)\n' }, [['likely', 1, undefined]]],
  ['Ruby: a console script', { 'lib/start.rb': "User.create!(email: 'admin@shop.com', password: 'password', password_confirmation: 'password')\n" }, admin(1)],
  ['YAML: a list of users', { 'data/users.yml': '-\n  email: admin\n  password: "admin123"\n  role: "admin"\n-\n  email: esi\n  password: 8c7Yq0-long\n' }, admin(3)],
  ['Docker: the setting of an administrator', { 'docker-compose.yml': 'services:\n  login:\n    environment:\n      KEYCLOAK_ADMIN_PASSWORD: admin\n' }, [['likely', 4, 'The setting "KEYCLOAK_ADMIN_PASSWORD"']]],
  ['Docker: a value that asks to be changed', { 'compose.yaml': 'services:\n  login:\n    environment:\n      - ADMIN_PASSWORD=${ADMIN_PASSWORD:-!ChangeMe!}\n' }, [['potential', 4, 'The setting "ADMIN_PASSWORD"']]],
  ['Docker: in the image', { Dockerfile: 'FROM python:3.13\nENV DJANGO_SUPERUSER_PASSWORD=admin\n' }, [['likely', 2, 'The setting "DJANGO_SUPERUSER_PASSWORD"']]],
  ['the settings of an app', { '.env': 'FIRST_SUPERUSER_PASSWORD=admin\n' }, [['likely', 1, 'The setting "FIRST_SUPERUSER_PASSWORD"']]],
];

test('accounts with an easy password are found', () => {
  for (const [what, files, expected] of FOUND) assert.deepEqual(short(files), expected, what);
});

const FINE = [
  ['SQL: a hash made for passwords', insert("('admin', '$2y$10$vI8aWBnW3fID.ZQ4/zo1G.q1lRps.9cGLcZEiGDMVr5yUP1KUOYTa')")],
  ['SQL: a hash of a password that nobody guesses', insert("('admin', 'd2e16e6ef52a45b7468f1da56bba1953')")],
  ['SQL: a gap to fill in', insert("('{USER}', '{PASSWORD}')")],
  ['SQL: a comment', { 'schema.sql': "-- INSERT INTO users (username, password) VALUES ('admin', 'admin');\n/* INSERT INTO users (username, password) VALUES ('admin', 'admin'); */\n" }],
  ['SQL: another table', { 'schema.sql': "INSERT INTO settings (name, value) VALUES ('admin', 'password');\nINSERT INTO results (student, pass) VALUES ('Ama', 1);\nINSERT INTO mail (name, smtp_password) VALUES ('mail', 'secret');\n" }],
  ['SQL: values from the app', { 'db.js': "db.run('INSERT INTO users (username, password) VALUES (?, ?)', [req.body.username, hash]);\n" }],
  ['SQL: a question, not an account', { 'db.js': "db.query(\"SELECT * FROM users WHERE username = 'admin' AND password = 'admin'\");\n" }],
  ['a database connection', { 'db.js': "mysql.createConnection({ host: 'localhost', username: 'root', password: 'root', database: 'shop' });\n", 'db.php': '<?php\n$servername = "localhost";\n$username = "root";\n$password = "root";\n$dbname = "shop";\n' }],
  ['a database connection in YAML', { 'application.yml': 'spring:\n  datasource:\n    url: jdbc:mysql://localhost/shop\n    username: root\n    password: root\n' }],
  ['the login of another service', { 'mail.js': "nodemailer.createTransport({ auth: { username: 'admin', password: 'admin' } });\naxios.post('/api/login', { username: 'admin', password: 'admin123' });\n" }],
  ['labels', { 'texts.js': "export const texts = { username: 'Username', email: 'Email', password: 'Password' };\n", 'texts.php': "<?php\nreturn ['username' => 'Benutzername', 'password' => 'Passwort', 'login' => 'Sie sind jetzt angemeldet.'];\n", 'app/Language/de/Login.php': "<?php\nreturn ['username' => 'admin', 'password' => 'Passwort'];\n" }],
  ['a form', { 'form.jsx': "export const fields = [{ name: 'email', type: 'email' }, { name: 'password', type: 'password' }];\nconst [form, setForm] = useState({ email: '', password: '' });\n" }],
  ['rules for a form', { 'rules.php': "<?php\nreturn ['email' => 'required|email', 'password' => 'required|min:8'];\n" }],
  ['a type', { 'user.ts': "export interface User { username: string; password: string }\n" }],
  ['a password from the settings', { 'seed.js': "await User.create({ username: 'admin', password: process.env.FIRST_ADMIN_PASSWORD });\n", 'start.py': "User.objects.create_superuser('admin', 'a@example.com', os.environ['ADMIN_PASSWORD'])\n" }],
  ['a strong password', { 'server.js': `await User.create({ username: 'admin', password: '${['k7', 'Rm', '2v', 'Xq', '9d'].join('')}' });\n` }],
  ['a hash against timing', { 'login.js': "const dummy = await bcrypt.hash('password', 12);\n" }],
  ['a test', { 'test/users.test.js': "await User.create({ username: 'admin', password: 'admin123' });\n" }],
  ['a factory for tests', { 'database/factories/UserFactory.php': "<?php\nreturn ['name' => fake()->name(), 'password' => Hash::make('password')];\n" }],
  ['a description of an API', { 'openapi.json': '{ "example": { "username": "admin", "password": "admin" } }\n', 'server.js': "const doc = { example: { username: 'admin', password: 'admin' } };\n" }],
  ['a sample of the settings', { '.env.example': 'ADMIN_PASSWORD=admin\n' }],
  ['settings without a value', { 'docker-compose.yml': 'services:\n  login:\n    environment:\n      ADMIN_PASSWORD: ${ADMIN_PASSWORD}\n      MYSQL_ROOT_PASSWORD: root\n' }],
  ['a list that says what everybody may do', { 'app.py': 'users = {"ama": "admin", "kofi": "user", "esi": "guest"}\n', 'app.js': "const members = { admin: 'Admin', guest: 'Guest' };\nconst passwords = ['123456', 'password', 'admin'];\n", 'Auth.php': "<?php\n$passwords = ['users' => ['provider' => 'users', 'connection' => 'default', 'expire' => 60]];\n$users = ['admin' => 'default', 'level' => 3];\n" }],
  ['people without a password', { 'Start.java': 'students.add(new Student("Ama", "Test"));\nstudents.add(new Student("Kofi", "20231234", "Ghana"));\n' }],
];

test('what only looks like an account stays out', () => {
  for (const [what, files] of FINE) assert.deepEqual(short(files), [], what);
});

test('sample data is a reason to look, not more', () => {
  const [hit] = find({ 'prisma/seed.ts': "await prisma.user.create({ data: { email: 'admin@shop.com', password: 'admin123' } });\n" });
  assert.deepEqual([hit.certainty, hit.note], ['potential', 'The account "admin". It looks like sample data. Make sure these accounts never exist in the real app']);
});

test('a long list of accounts is counted, and administrators come first', () => {
  const rows = Array.from({ length: 30 }, (_, i) => `  ('guest${i}', '123456')`);
  const hits = find(insert(`\n${[...rows, "  ('admin', 'admin')"].join(',\n')}`));
  assert.equal(hits.length, 5);
  assert.deepEqual([hits[0].line, hits[0].certainty, hits[0].note], [37, 'likely', 'An account with a password like its own name']);
  assert.equal(hits[4].note, 'The account "guest3", and 26 more in this file');
});

test('SQL files also show that nothing protects the passwords', () => {
  const sql = { 'schema.sql': "INSERT INTO users (username, password) VALUES ('ama', 'Volta-River-58');\n" };
  const plain = { ...sql, 'app.py': 'user.password == request.form["password"]\n' };
  assert.deepEqual(short(plain), [['plain-text-password', 1, 'Everybody can read the passwords of the accounts in this file']]);
  assert.deepEqual(short({ ...sql, 'app.py': 'bcrypt.checkpw(password, user.password)\nbcrypt.hashpw(password, bcrypt.gensalt())\n' }), [], 'the app protects them, so this file is an old one');
});

test('the report says what it means and never shows the password', () => {
  const project = makeProject(insert("('admin', 'password123')"), { pkg: null });
  const hits = [];
  reportFirstAccounts(project, (h) => hits.push(h));
  const report = buildReport({ name: 'shop', project, hits: tidy([...hits, { rule: 'login-no-rate-limit', file: 'app.py', line: 1, certainty: 'likely' }], project), runs: [], notes: [], previous: null });
  assert.ok(!JSON.stringify(report).includes('password123'));
  assert.match(JSON.stringify(report), /FIRST_ADMIN_PASSWORD/);
  assert.deepEqual(report.together.map((c) => c.id), ['guessed-passwords']);
});

// What the report shows of the lines around every flaw
function linesOf(files, rule = 'easy-first-account') {
  const project = makeProject(files, { pkg: null });
  const hits = [];
  reportFirstAccounts(project, (h) => hits.push(h));
  // Another flaw in the middle of the accounts shows the same lines.
  if (rule === 'todo') hits.splice(0, hits.length, { rule: 'todo-notes', file: Object.keys(files)[0], line: 3, certainty: 'potential' });
  const [finding] = buildReport({ name: 'shop', project, hits, runs: [], notes: [], previous: null }).findings.filter((f) => rule === 'todo' || f.rule === rule);
  return finding.places.map((p) => p.code.lines.join('\n'));
}

test('no password of any account is shown, whatever the finding is about', () => {
  const rows = "INSERT INTO users (username, password) VALUES\n  ('ama', '123456'),\n  ('kofi', 'Volta-River-58'),\n  ('admin', 'admin');\n";
  for (const rule of ['easy-first-account', 'plain-text-password', 'todo']) {
    for (const lines of linesOf({ 'data.sql': rows }, rule)) {
      assert.ok(!/123456|Volta|River|'admin'/.test(lines), `${rule}: ${lines}`);
      assert.ok(/ama|kofi/.test(lines), 'the rest of the line can still be read');
    }
  }
});

test('only the value is blanked out, not the word itself', () => {
  assert.deepEqual(linesOf({ 'data.sql': "INSERT INTO users (username, password) VALUES ('boss', 'password');\n" }), ["INSERT INTO users (username, password) VALUES ('boss', '•••• (hidden)');\n"]);
  assert.deepEqual(linesOf({ 'users.json': '[{ "username": "root", "password": "password" }]\n' }), ['[{ "username": "root", "password": "•••• (hidden)" }]\n']);
  assert.deepEqual(linesOf({ 'application.yml': "spring:\n  security:\n    user:\n      name: 'admin'\n      password: admin\n" }), ["      name: '•••• (hidden)'\n      password: •••• (hidden)\n"]);
  assert.deepEqual(linesOf({ Dockerfile: 'FROM python:3.13\nENV DJANGO_SUPERUSER_PASSWORD admin\n' }), ['FROM python:3.13\nENV DJANGO_SUPERUSER_PASSWORD •••• (hidden)\n']);
  assert.deepEqual(linesOf({ 'compose.yaml': 'services:\n  login:\n    environment:\n      - ADMIN_PASSWORD=admin\n      - DB_PASSWORD=' + ['Volta', 'River', 58].join('-') + '\n' }), ['    environment:\n      - ADMIN_PASSWORD=•••• (hidden)\n      - DB_PASSWORD=•••• (hidden)']);
});

test('a password at the end of a very long line is not cut in half', () => {
  const [lines] = linesOf({ 'data.sql': `INSERT INTO users (about, username, password) VALUES ('${'a'.repeat(150)}', 'boss', 'password123');\n` });
  assert.ok(!lines.includes('passw' + 'ord1') && !/'pass/.test(lines), lines);
});
