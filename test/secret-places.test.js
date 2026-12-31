// Passwords and keys in code, also where no name says so. None of them may stand in a report or be sent to an AI model.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { maskFor } from '../src/engine/mask.js';
import { clean } from '../src/ai/clean.js';

const W = 'hunting4trees';
const HIDDEN = {
  php: [
    `$db = new mysqli('localhost', 'root', '${W}', 'shop');`, `$con = mysqli_connect("localhost", "app", "${W}", "shop");`, `$pdo = new PDO('mysql:host=localhost;dbname=shop', 'app', '${W}');`,
    `define('DB_PASS', '${W}');`, `$config['db_password'] = '${W}';`, `return ['mail' => ['username' => 'x', 'password' => '${W}']];`, `$pass = "${W}"; $conn = new mysqli($host, $user, $pass);`,
    `class Database { private $pass = "${W}"; const PASSWD = '${W}'; }`, `if ($_POST['user'] == 'admin' && $_POST['pw'] == '${W}') { $_SESSION['admin'] = true; }`, `$dbpass = getenv('DBPASS') ?: '${W}';`,
    `$ok = password_verify('${W}', $hash);`, `$users = ['admin' => '${W}', 'ama' => 'x'];`,
  ],
  javascript: [
    `mysql.createConnection({ host: 'db', user: 'app', password: '${W}' });`, `mongoose.connect('mongodb+srv://boss:${W}@cluster0.example.mongodb.net/shop');`, `new Sequelize('shop', 'app', '${W}', { dialect: 'mysql' });`,
    `if (req.body.pin === '${W}') res.json({ ok: true });`, `auth: { user: 'x@example.com', pass: '${W}' }`, `app.use(session({ secret: '${W} is my long secret', resave: false }));`, `const users = [{ name: 'ama', pw: '${W}' }];`,
    `const hash = bcrypt.hashSync('${W}', 10);`, `const PASSCODE = '${W}'; const adminPass = '${W}';`, `const token = jwt.sign({ id }, '${W}', { expiresIn: '1h' });`, `if (u === 'admin' && p === '${W}') open();`,
    `save({ token: TOKEN, "password": "${W}" });`, `config.set("mail", "password", "${W}");`, `const row = ["ama", "password", "${W}", "student"];`, `if (safeEqual(password, "${W}")) open();`,
    `const LOGINS = { "admin": "${W}", "guest1": "${W}" };`, `await signInWithEmailAndPassword(auth, 'x@example.com', '${W}');`, `fetch('/api?user=app&password=${W}')`, `app.use(cookieParser('${W}'));`, `const db = connect(process.env.DB_PASS || "${W}");`,
  ],
  python: [
    `conn = psycopg2.connect("dbname=shop user=app password=${W} host=db")`, `app.config["SECRET_KEY"] = "${W}-secret-key"`, `URI = 'mysql+pymysql://app:${W}@localhost/shop'`, `server.login("shop@example.com", "${W}")`,
    `User.objects.create_superuser('admin', 'admin@example.com', '${W}')`, `User(username="admin", password=generate_password_hash("${W}"))`, `db = pymysql.connect("localhost", "app", "${W}", "shop")`, `key = os.getenv("DB_PASS", "${W}")`,
    `self.assertNotEqual(ama.password, '${W}')`,
  ],
  java: [`DriverManager.getConnection("jdbc:mysql://localhost/shop", "app", "${W}");`, `static final String DB_PASSWORD = "${W}"; String pwd = "${W}";`, `new SecretKeySpec("${W}".getBytes(), "AES");`, `auth.withUser("ama").password("{noop}${W}")`],
  csharp: [`string s = "Server=.;Database=shop;User Id=sa;Password=${W};";`, `string s = "Data Source=db;Initial Catalog=shop;uid=sa;pwd=${W}";`, `await users.CreateAsync(user, "${W}");`, `var key = new SymmetricSecurityKey(Encoding.UTF8.GetBytes("${W}"));`],
  go: [`db, _ := sql.Open("mysql", "app:${W}@tcp(127.0.0.1:3306)/shop")`, `signed, _ := token.SignedString([]byte("${W}"))`],
  sql: [`CREATE USER 'app'@'%' IDENTIFIED BY '${W}';`, `CREATE ROLE app LOGIN PASSWORD '${W}';`],
  html: [`<input type="password" value="${W}">`, `<input value="${W}" name="p" type="password">`, `<script>const adminPassword = "${W}";</script>`],
  xml: [`<password>${W}</password>`, `<property name="hibernate.connection.password">${W}</property>`, `<add connectionString="Server=.;User Id=sa;Password=${W}" />`],
  yaml: [`password: ${W}`, `password:\n  ${W}\nport: 80`, `secret: |\n    ${W}`, `      - MYSQL_PASSWORD=${W}`, `  PGPASSWORD: ${W}`],
  shell: [`mysqldump -u root -p${W} shop > backup.sql`, `sshpass -p '${W}' ssh app@db`, `curl -u app:${W} https://example.com/`, `PGPASSWORD=${W} psql shop`],
  docs: [
    `Login: admin / ${W}`, `The admin password is ${W}.`, `**Password:** \`${W}\``, `- Teacher: teacher@example.com / ${W}`, `| Role | Email | Password |\n|---|---|---|\n| Admin | admin@example.com | ${W} |\n| Guest | guest@example.com | ${W} |`,
    `## Demo accounts\n\nadmin@example.com ${W}`, `| Teacher | teacher@example.com | ${W} |`,
  ],
};

for (const [lang, lines] of Object.entries(HIDDEN)) {
  test(`${lang}: the value is hidden wherever people write a password`, () => {
    for (const line of lines) assert.ok(!maskFor(lang)(line).includes(W), `still readable: ${maskFor(lang)(line)}`);
  });
}

test('a plain word is hidden too, where it is a password', () => {
  for (const line of [`if (strcmp($password, "student") === 0) open();`, `config.set("mail", "password", "sunshine");`, `const row = ["ama", "password", "sunshine", "x"];`, `const isIt = password === "student";`, `save({ secret: SECRET, "password": "phone" });`]) {
    assert.match(maskFor('javascript')(line), /•••• \(hidden\)/, line);
  }
});

test('names beside a password stay readable, so that an AI model does not take them for a mistake', () => {
  const same = (lang, line) => assert.equal(maskFor(lang)(line), line);
  for (const line of [
    `headers: { "X-CSRFToken": window.CSRF_TOKEN,\n "X-Requested-With": "fetch" }`, `const messages = { "auth/wrong-password": "Wrong email or password",\n "auth/user-not-found": "Wrong email or password" };`,
    `const fields = ["name", "email", "password", "confirm"];`, `<input type={isHidden ? "password" : "text"} autoComplete={isNew ? "new-password" : "current-password"} />`, `const KEYS = ["user", "accessToken", "refreshToken"];`,
    'db.query("INSERT INTO users (`name`, `email`, `password`, `profilePic`) VALUES (?, ?, ?, ?)", row);', `insertUser(email, password, "student");`,
  ]) same('javascript', line);
  same('python', `fields = ['username', 'email', 'password1', 'password2']`);
  same('php', '$insert = "INSERT INTO `users`(`name`, `email`, `password`, `c_password`, `photo`) VALUES (?, ?, ?, ?, ?)";');
  same('json', `{ "dependencies": { "jsonwebtoken": "^9.0.2", "js-tokens": "latest" } }`);
  same('env', 'API_KEY=\nMAIL_FROM_ADDRESS=shop@example.com\nMYSQL_PASSWORD=\nMYSQL_DATABASE=shop');
});

test('what is not a secret stays readable', () => {
  const same = (lang, line) => assert.equal(maskFor(lang)(line), line);
  for (const line of [
    `if (role !== "admin" && role !== "teacher") return;`, `const next = u.role === 'admin' ? 'student' : 'admin';`, `const start = { admin: '/admin/start', "teacher": "/teacher/start", 'student': 'Student' };`,
    "const look = isPassed ? 'status-pass' : 'status-fail';", `const colours = { pass: 'green', fail: 'red' };`, `const password = req.body.password;`, 'const url = `/reset?password=${password}`;', `db.query("UPDATE users SET password = ? WHERE id = ?", [hash, id]);`,
    `<input type="password" placeholder="Your password" autocomplete="new-password">`, `setError("Enter your password");`, `const [password, setPassword] = useState("");`, `bypass = "nothing"`, `const LED_PIN = 13;`, `login(email, password);`,
    `const hash = await bcrypt.hash(password, 10);`, `jwt.verify(token, process.env.JWT_SECRET);`, `mysqli_connect($host, $user, $pass, $name);`,
  ]) same('javascript', line);
  for (const line of [`'password' => 'required|min:8|confirmed',`, `protected $casts = ['password' => 'hashed'];`, `$password = $_POST["password"];`, `md5($_POST["password"])`, `{{ Form::password("password") }}`]) same('php', line);
  for (const line of [`app.config["SECRET_KEY"] = os.environ["SECRET_KEY"]`, `password = input()`, `cursor.execute("SELECT * FROM users WHERE password=%s", (word,))`, `db.execute("SELECT 1 FROM users WHERE password=:password")`]) same('python', line);
  for (const line of [
    'Passwords are hashed with bcrypt.', 'The password must have at least 8 characters.', '- **One vote per user:** nobody votes twice.', 'Forgot your password? Reset it with a 6-digit code.', '| Student | takes an exam |', 'Log in with OAuth2 or SHA256.',
    'No default administrator password is published.', '[![Demo](https://img.example.com/badge/Live%20Demo-Render-46E3B7?style=flat)](#4-demo-account-step-1)',
  ]) same('docs', line);
});

test('long files take no time', () => {
  const many = (text, times) => text.repeat(times);
  const cleaned = (lang, text) => clean({ lang, text, isCode: true });
  const started = Date.now();
  for (const [lang, text] of [
    ['javascript', many('password', 40_000)], ['javascript', many('pass = "', 40_000)], ['javascript', many('connect("a","b",', 20_000)], ['javascript', many('(', 200_000)], ['javascript', many("'admin':", 40_000)], ['javascript', many('password= ', 40_000)],
    ['html', many('<input ', 40_000)], ['html', many('<password ', 40_000)], ['shell', many('mysql -u ', 40_000)], ['docs', many('password: ', 40_000)], ['docs', many('admin / ', 40_000)], ['docs', `password ${many('a1', 100_000)}`], ['docs', many('| password ', 40_000)],
    ['sql', many('identified with a ', 20_000)], ['javascript', many('== "admin" && ', 20_000)], ['html', `${many('=', 100_000)}x`], ['html', `${many(' ', 200_000)}x`], ['javascript', many('a.', 150_000)], ['javascript', many('eyJ-', 60_000)],
    ['env', many('password', 40_000)], ['env', many('key.', 80_000)], ['yaml', `- ${many('token', 60_000)}`], ['sql', `INSERT INTO a VALUES ${many("('b', ", 40_000)}`], ['sql', many("'", 200_001)], ['html', many(' class="', 40_000)], ['javascript', many(' className={`', 30_000)],
    ['javascript', many('"', 200_001)], ['javascript', many('user@', 60_000)], ['javascript', many('+233 24 ', 40_000)], ['javascript', many('data:a;base64,', 20_000)], ['docs', many('a@b ', 60_000)],
  ]) {
    const from = Date.now();
    maskFor(lang)(text);
    cleaned(lang, text);
    cleaned(lang, text.replaceAll(' ', '\n'));
    assert.ok(Date.now() - from < 2500, `${lang} ${text.slice(0, 20)}… takes ${Date.now() - from} ms`);
  }
  assert.ok(Date.now() - started < 15_000);
});
