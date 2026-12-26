// Flaws that practice apps have and that were missed at first: tokens nobody checks, logins without a password, logouts that end nothing, and more.
import { cases, line } from './pairs.js';

const POM = '<project><dependencies><dependency><groupId>org.springframework.boot</groupId><artifactId>spring-boot-starter-web</artifactId></dependency></dependencies></project>';
const spring = (name, ...rows) => ({ 'pom.xml': POM, [`src/main/java/shop/${name}.java`]: line('package shop;', '', 'import org.springframework.web.bind.annotation.*;', ...rows) });
const csharp = (name, ...rows) => ({ 'Shop.csproj': '<Project Sdk="Microsoft.NET.Sdk.Web"/>', [`Controllers/${name}Controller.cs`]: line('using Microsoft.AspNetCore.Mvc;', 'namespace Shop;', '[Route("api/[controller]")]', `public class ${name}Controller(ShopContext context) : Controller`, '{', ...rows, '}') });
const go = (...rows) => ({ 'go.mod': 'module shop\n\ngo 1.25\n', 'main.go': line('package main', '', ...rows) });
const flask = (...rows) => ({ 'requirements.txt': 'flask==3.1.0\n', 'app.py': line('import base64, hashlib, json, os, secrets', 'from flask import Flask, jsonify, make_response, redirect, request, session', 'from flask_login import current_user, login_required', 'from shop import db, tokens', '', 'app = Flask(__name__)', '', ...rows) });
const php = (...rows) => ({ 'page.php': line('<?php', ...rows) });
const server = (...rows) => ({ 'server.js': line("import express from 'express';", "import jwt from 'jsonwebtoken';", "import { db } from './db.js';", 'const app = express();', 'app.use(express.json());', ...rows, 'app.listen(3000);'), 'db.js': 'export const db = connect(process.env.DATABASE_URL);\n' });
const pkg = { express: '^5.1.0', jsonwebtoken: '^9.0.0', 'express-session': '^1.18.0', 'express-rate-limit': '^8.0.0', ws: '^8.18.0' };
const LARAVEL_LIST = (check) => ({
  'composer.json': '{"require":{"laravel/framework":"^12.0"}}', artisan: '#!/usr/bin/env php\n',
  'routes/web.php': line('<?php', 'use App\\Http\\Controllers\\EventController;', "Route::middleware('auth')->get('/events', [EventController::class, 'index']);"),
  'app/Http/Controllers/EventController.php': line('<?php', 'namespace App\\Http\\Controllers;', 'class EventController extends Controller {', '    public function index(Request $request) {', `        ${check}`,
    '        $user = $request->input("user_id");', '        return response()->json(Event::query()->where("user_id", $user)->get());', '    }', '}'),
});
const GUARD = ['function asksLogin(req, res, next) {', '  try {', '    req.user = jwt.verify(req.cookies.login, process.env.KEY);', '    next();', '  } catch {', '    res.sendStatus(401);', '  }', '}'];

// ---------- Tokens and cookies that nobody checks ----------

const HAND_JS = (check) => server("app.get('/orders', async (req, res) => {", "  const token = req.headers.authorization.split(' ')[1];", "  const [head, body, sign] = token.split('.');", ...check, "  const person = JSON.parse(Buffer.from(body, 'base64').toString());", '  res.json(await db.orders.find({ owner: person.id }));', '});');
const HAND_GO = (...check) => go('import (', '\t"encoding/base64"', '\t"encoding/json"', '\t"net/http"', '\t"strings"', ')', '', 'func person(r *http.Request) (Claims, error) {', '\tparts := strings.Split(r.Header.Get("Authorization"), ".")', ...check, '\tdata, err := base64.RawURLEncoding.DecodeString(parts[1])', '\tif err != nil {', '\t\treturn Claims{}, err', '\t}', '\tvar claims Claims', '\terr = json.Unmarshal(data, &claims)', '\treturn claims, err', '}');
const HAND_PY = (...check) => flask('def person():', "    token = request.headers['Authorization'].split(' ')[1]", "    head, body, sign = token.split('.')", ...check, "    return json.loads(base64.urlsafe_b64decode(body + '=='))");
const HAND_JAVA = (...check) => spring('Tokens', 'import java.util.Base64;', 'public class Tokens {', '  public Claims person(HttpServletRequest request) throws Exception {', '    String token = request.getHeader("Authorization").substring(7);', '    String[] parts = token.split("\\\\.");', ...check, '    return mapper.readValue(Base64.getUrlDecoder().decode(parts[1]), Claims.class);', '  }', '}');

cases([
  { rule: 'jwt-not-verified', about: 'the token is taken apart by hand', pkg,
    fine: [
      HAND_JS(["  const right = createHmac('sha256', process.env.KEY).update(`${head}.${body}`).digest('base64url');", '  if (right.length !== sign.length || !timingSafeEqual(Buffer.from(right), Buffer.from(sign))) return res.sendStatus(401);']),
      HAND_GO('\tif !hasRightSignature(parts) {', '\t\treturn Claims{}, errDenied', '\t}'), HAND_PY('    right = hmac.new(KEY, f"{head}.{body}".encode(), hashlib.sha256).digest()', '    if not hmac.compare_digest(right, base64.urlsafe_b64decode(sign)):', '        raise Denied()'),
      HAND_JAVA('    verifier.verify(parts);'),
      { 'src/Name.jsx': line("const token = localStorage.getItem('token');", "const person = JSON.parse(atob(token.split('.')[1]));", 'export function Name() {', '  return <p>{person.name}</p>;', '}') },
      // Google's own answer, fetched by the server itself
      server("app.get('/google/done', async (req, res) => {", '  const answer = await fetch(GOOGLE, { method: \'POST\', body: form(req.query.code) }).then((r) => r.json());', "  const person = JSON.parse(Buffer.from(answer.id_token.split('.')[1], 'base64').toString());", '  res.json({ name: person.name });', '});'),
    ],
    flawed: [HAND_JS([]), HAND_GO(), HAND_PY(), HAND_JAVA()] },
  { rule: 'login-cookie-not-signed', about: 'the cookie that comes back is only packed', pkg,
    fine: [
      csharp('Login', '  [HttpGet("again")]', '  public IActionResult Again()', '  {', '    var text = protector.Unprotect(Request.Cookies["login"]);', '    var info = JsonConvert.DeserializeObject<Dictionary<string, string>>(text);', '    return Ok(new { token = tokens.CreateFor(context.Users.First(u => u.Email == info["user"])) });', '  }'),
      csharp('Look', '  [HttpGet]', '  public IActionResult Look()', '  {', '    var look = JsonConvert.DeserializeObject<Look>(Encoding.UTF8.GetString(Convert.FromBase64String(Request.Cookies["look"])));', '    return Ok(look.Color);', '  }'),
    ],
    flawed: [
      csharp('Login', '  [HttpGet("again")]', '  public IActionResult Again()', '  {', '    var text = Encoding.UTF8.GetString(Convert.FromBase64String(HttpContext.Request.Cookies["login"]));', '    var info = JsonConvert.DeserializeObject<Dictionary<string, string>>(text);', '    var user = context.Users.FirstOrDefault(u => u.Email == info["user"]);', '    return Ok(new { token = tokens.CreateFor(user) });', '  }'),
      spring('Again', '@RestController', 'public class Again {', '  @GetMapping("/again")', '  public String again(@CookieValue("person") String person) throws Exception {', '    User user = mapper.readValue(Base64.getDecoder().decode(person), User.class);', '    return tokens.createFor(users.findByName(user.getName()));', '  }', '}'),
      flask("@app.get('/me')", 'def me():', "    person = json.loads(base64.b64decode(request.cookies['person']))", "    return jsonify(db.find_user(person['id']))"),
    ] },
  { rule: 'login-without-password', about: 'the name is enough', pkg,
    fine: [
      server("app.post('/api/login', async (req, res) => {", '  const user = await db.users.findOne({ name: req.body.username });', '  if (!user || !(await bcrypt.compare(req.body.password, user.password))) return res.sendStatus(401);', "  res.json({ token: jwt.sign({ id: user.id }, process.env.KEY, { expiresIn: '1h' }) });", '});'),
      server("app.post('/api/login', async (req, res) => {", '  const user = await checkLogin(req.body);', "  res.json({ token: jwt.sign({ id: user.id }, process.env.KEY, { expiresIn: '1h' }) });", '});'),
      server("app.post('/api/login', async (req, res) => {", '  const person = await google.verifyIdToken({ idToken: req.body.credential });', '  const user = await db.users.findOne({ email: person.email });', "  res.json({ token: jwt.sign({ id: user.id }, process.env.KEY, { expiresIn: '1h' }) });", '});'),
      flask("@app.post('/login')", 'def login():', "    user = db.find_user(request.form['email'])", "    if not user or user.login_code != request.form['code']:", '        return redirect("/login")', "    session['user_id'] = user.id", "    return redirect('/')"),
    ],
    flawed: [
      server("app.post('/api/login', async (req, res) => {", '  const user = await db.users.findOne({ name: req.body.username });', '  if (!user) return res.sendStatus(401);', "  res.json({ token: jwt.sign({ id: user.id }, process.env.KEY, { expiresIn: '1h' }) });", '});'),
      flask("@app.post('/login')", 'def login():', "    user = db.find_user(request.form['email'])", '    if not user:', '        return redirect("/login")', "    session['user_id'] = user.id", "    return redirect('/')"),
      go('import "net/http"', '', 'func main() {', '\thttp.HandleFunc("POST /login", login)', '\thttp.ListenAndServe(":3000", nil)', '}', '', 'func login(w http.ResponseWriter, r *http.Request) {', '\tuser, err := findUser(r.FormValue("email"))', '\tif err != nil {', '\t\thttp.Error(w, "no", http.StatusUnauthorized)', '\t\treturn', '\t}', '\ttoken := createToken(user.ID)', '\thttp.SetCookie(w, &http.Cookie{Name: "login", Value: token, HttpOnly: true, Secure: true})', '}'),
    ] },
  { rule: 'logout-does-nothing', about: 'the login still works afterwards', pkg,
    fine: [
      // The login ends in a function of the app.
      server("import session from 'express-session';", "import { sessions } from './sessions.js';", "app.post('/logout', async (req, res) => {", '  await sessions.end(req, res);', '  res.status(204).end();', '});'),
      server("import session from 'express-session';", "app.use(session({ secret: process.env.KEY, resave: false, saveUninitialized: false }));", "app.post('/logout', (req, res) => req.session.destroy(() => res.redirect('/')));"),
      server("app.post('/login', check, (req, res) => res.cookie('login', tokenFor(req.user), { httpOnly: true, secure: true, sameSite: 'lax' }).end());", "app.post('/logout', (req, res) => {", "  res.clearCookie('login');", "  res.redirect('/');", '});'),
      server("app.get('/me', (req, res) => res.json(jwt.verify(req.headers.authorization, process.env.KEY)));", "app.post('/logout', (req, res) => res.sendStatus(204));"),
      flask("@app.post('/logout')", 'def logout():', '    session.clear()', "    return redirect('/')"),
      { 'routes/web.php': line('<?php', 'use Illuminate\\Support\\Facades\\Route;', "Route::post('/login', [LoginController::class, 'login']);", "Route::post('/logout', [LoginController::class, 'logout']);"), 'app/Http/Controllers/LoginController.php': line('<?php', 'namespace App\\Http\\Controllers;', 'class LoginController extends Controller {', '  public function login(Request $request) {', "    Auth::attempt($request->only('email', 'password'));", '  }', '  public function logout() {', '    return redirect($this->loginService->logout());', '  }', '}'), 'composer.json': '{"require":{"laravel/framework":"^12.0"}}' },
      flask("@app.post('/logout')", 'def logout():', "    answer = make_response(redirect('/'))", "    answer.set_cookie('login', '', max_age=0)", '    return answer'),
    ],
    flawed: [
      server("import session from 'express-session';", "app.use(session({ secret: process.env.KEY, resave: false, saveUninitialized: false }));", "app.post('/logout', (req, res) => {", "  res.redirect('/');", '});'),
      flask("@app.post('/login')", 'def login():', "    session['user_id'] = check(request.form).id", "    return redirect('/')", '', "@app.get('/logout')", 'def logout():', "    return redirect('/login')"),
    ] },
]);

// ---------- Who the browser says you are ----------

cases([
  { rule: 'identity-from-browser', about: 'the name of the person comes from the address or the form', pkg,
    fine: [
      server(...GUARD, "app.post('/setup', async (req, res) => {", "  if (!(await needsSetup())) throw new Error('This was done before');", '  const { username, password } = { username: req.body.username, password: req.body.password };', '  await User.create({ username, password: await hash(password) });', '  res.json({ ok: true });', '});', "app.get('/me', asksLogin, (req, res) => res.json({ name: req.user.name }));"),
      server(...GUARD, "app.get('/statistics', asksLogin, async (req, res) => {", '  res.json(await db.statistics.find({ user: req.user.id }));', '});'),
      server(...GUARD, "app.get('/statistics', asksLogin, async (req, res) => {", '  if (req.query.user !== req.user.name) return res.sendStatus(403);', '  res.json(await db.statistics.find({ user: req.query.user }));', '});'),
      server(...GUARD, "app.get('/people/search', asksLogin, async (req, res) => {", '  res.json(await db.people.find({ name: req.query.user }));', '});'),
      server(...GUARD, "app.put('/settings', asksLogin, async (req, res) => {", '  const { color } = req.body;', '  await db.settings.update({ user: req.user.id }, { color });', '  res.sendStatus(204);', '});'),
      flask("@app.get('/statistics')", '@login_required', 'def statistics():', '    return jsonify(db.statistics_of(current_user.id))'),
    ],
    flawed: [
      server(...GUARD, "app.get('/statistics', asksLogin, async (req, res) => {", '  const rows = await db.statistics.find({ user: req.query.user });', '  res.json(rows);', '});'),
      server(...GUARD, "app.get('/statistics', asksLogin, async (req, res) => {", '  const user = req.query.user;', '  res.json(await getStatisticsOf(user));', '});'),
      server(...GUARD, "app.post('/game', asksLogin, async (req, res) => {", '  const user = req.body.user;', '  const result = req.body.result;', '  await db.updateStatistics(user, result);', '  res.sendStatus(201);', '});'),
      flask("@app.get('/statistics')", '@login_required', 'def statistics():', "    return jsonify(db.statistics_of(request.args['user_id']))"),
    ] },
  { rule: 'identity-from-browser', about: 'Laravel, a list for people with a permission can be narrowed to one person',
    fine: LARAVEL_LIST('$this->checkPermission(Permission::SettingsManage);'),
    flawed: LARAVEL_LIST('') },
  { rule: 'no-login-check', about: 'Go with echo, tickets for everybody',
    fine: go('import "github.com/labstack/echo/v4"', '', 'func main() {', '\te := echo.New()', '\te.POST("/login", login)', '\te.GET("/ticket/:id", ticket, asksLogin)', '\te.GET("/news/:id", ticket)', '\te.Start(":3000")', '}', '', ...TICKET()),
    flawed: go('import "github.com/labstack/echo/v4"', '', 'func main() {', '\te := echo.New()', '\te.POST("/login", login)', '\te.GET("/ticket/:id", ticket)', '\te.Start(":3000")', '}', '', ...TICKET()) },
  { rule: 'visitor-address-from-header', about: 'a limit, or a list of allowed addresses', pkg,
    fine: [
      server("import { rateLimit } from 'express-rate-limit';", "app.set('trust proxy', 1);", "app.use('/login', rateLimit({ windowMs: 60_000, limit: 5, keyGenerator: (req) => req.ip }));"),
      server("app.use((req, res, next) => {", "  console.log(req.headers['x-forwarded-for'], req.url);", '  next();', '});'),
      // The last entry was written by the server in front.
      server("import { rateLimit } from 'express-rate-limit';", "app.use('/login', rateLimit({ windowMs: 60_000, limit: 5, keyGenerator: (req) => req.headers['x-forwarded-for'].split(',').at(-1) }));"),
      spring('Addresses', 'import java.net.InetAddress;', 'public class Addresses {', '  public static String of(HttpServletRequest request) throws Exception {', '    String ip = request.getHeader("X-Forwarded-For");', '    if (ip == null) ip = request.getRemoteAddr();', '    if ("127.0.0.1".equals(ip)) {', '      ip = InetAddress.getLocalHost().getHostAddress();', '    }', '    return ip;', '  }', '}'),
      spring('Visits', '@RestController', 'public class Visits {', '  @PostMapping("/visits")', '  public String visit(HttpServletRequest request) {', '    String ip = request.getHeader("X-Forwarded-For");', '    log.info("visit from {}", ip);', '    if (ip == null) return "unknown";', '    return "ok";', '  }', '}'),
    ],
    flawed: [
      server("import { rateLimit } from 'express-rate-limit';", "app.use('/login', rateLimit({ windowMs: 60_000, limit: 5, keyGenerator: (req) => req.headers['x-forwarded-for'] ?? req.ip }));"),
      server('const tries = new Map();', "app.post('/login', async (req, res) => {", "  const ip = req.headers['x-forwarded-for'] || req.socket.remoteAddress;", '  if ((tries.get(ip) ?? 0) > 5) return res.sendStatus(429);', '  tries.set(ip, (tries.get(ip) ?? 0) + 1);', '  res.json(await check(req.body));', '});'),
      spring('Admin', '@RestController', 'public class Admin {', '  @PostMapping("/admin/clear")', '  public String clear(HttpServletRequest request) {', '    String ip = request.getHeader("X-Forwarded-For");', '    if (!"127.0.0.1".equals(ip)) return "no";', '    orders.deleteAll();', '    return "ok";', '  }', '}'),
      php("$ip = $_SERVER['HTTP_X_FORWARDED_FOR'] ?? $_SERVER['REMOTE_ADDR'];", "if (!in_array($ip, ['10.0.0.5', '10.0.0.6'])) {", "    die('no');", '}', 'show_numbers();'),
      flask("@app.get('/numbers')", 'def numbers():', "    ip = request.headers.get('X-Forwarded-For', request.remote_addr)", '    if ip not in ALLOWED_IPS:', '        return "no", 403', '    return jsonify(db.numbers())'),
    ] },
  { rule: 'socket-any-site', about: 'a socket that trusts the login cookie', pkg,
    fine: [
      SOCKET("  if (req.headers.origin !== 'https://shop.example') return socket.close();", '  const { login } = cookie.parse(req.headers.cookie);'),
      SOCKET("  const login = new URL(req.url, 'http://x').searchParams.get('ticket');"),
    ],
    flawed: SOCKET('  const { login } = cookie.parse(req.headers.cookie);') },
]);

function TICKET() {
  return ['func login(c echo.Context) error {', '\tuser := db.Find(c.FormValue("name"))', '\tif bcrypt.CompareHashAndPassword(user.Hash, []byte(c.FormValue("password"))) != nil {', '\t\treturn c.NoContent(401)', '\t}', '\treturn c.JSON(200, tokenFor(user))', '}', '', 'func ticket(c echo.Context) error {', '\tt, err := db.FindTicket(c.Param("id"))', '\tif err != nil {', '\t\treturn c.NoContent(404)', '\t}', '\treturn c.JSON(200, t)', '}'];
}

function SOCKET(...rows) {
  return server("import { WebSocketServer } from 'ws';", "import cookie from 'cookie';", 'const sockets = new WebSocketServer({ port: 3001 });', "app.post('/login', check, (req, res) => res.cookie('login', tokenFor(req.user), { httpOnly: true, secure: true, sameSite: 'none' }).end());", "sockets.on('connection', (socket, req) => {", ...rows, '  const user = jwt.verify(login, process.env.KEY);', "  socket.on('message', async () => socket.send(JSON.stringify(await db.notes.find({ owner: user.id }))));", '});');
}

// ---------- Secret codes and keys that can be guessed ----------

const RESET_CS = (code) => csharp('Resets', '  [HttpPost]', '  public IActionResult Post([FromBody] ResetRequest request)', '  {', '    var user = context.Users.First(u => u.Email == request.Email);', `    user.ResetKey = ${code};`, '    user.ResetKeyEnds = DateTime.UtcNow.AddHours(1);', '    context.SaveChanges();', '    return Ok();', '  }');
const RESET_JAVA = (code) => spring('Resets', '@RestController', 'public class Resets {', '  @PostMapping("/reset")', '  public String reset(@RequestParam String login) {', '    User user = users.findByLogin(login);', `    String resetToken = ${code};`, '    mail.send(user.getEmail(), resetToken);', '    return "ok";', '  }', '}');
const RESET_PHP = (code) => php("$email = $_POST['email'];", `$reset_token = ${code};`, "$db->prepare('UPDATE users SET reset_token = ? WHERE email = ?')->execute([$reset_token, $email]);", 'send_link($email, $reset_token);');
const RESET_PY = (code) => flask("@app.post('/forgot')", 'def forgot():', "    email = request.form['email']", `    reset_token = ${code}`, '    db.save_token(email, reset_token)', '    send_link(email, reset_token)', "    return redirect('/')");

cases([
  { rule: 'predictable-token', about: 'the secret code is only a hash of something that others know',
    fine: [RESET_CS('Convert.ToHexString(SHA256.HashData(RandomNumberGenerator.GetBytes(32)))'), RESET_JAVA('DigestUtils.sha256Hex(UUID.randomUUID().toString())'), RESET_PHP('hash(\'sha256\', $email . random_bytes(32))'), RESET_PY('secrets.token_urlsafe(32)'), RESET_PY('hashlib.sha256((email + os.environ["RESET_KEY"]).encode()).hexdigest()')],
    flawed: [RESET_CS('Convert.ToHexString(MD5.HashData(Encoding.UTF8.GetBytes(user.Email)))'), RESET_JAVA('DigestUtils.md5Hex(user.getLogin())'), RESET_PHP('md5($email)'), RESET_PHP('sha1($email . time())'), RESET_PY('hashlib.md5(email.encode()).hexdigest()')] },
  { rule: 'easy-secret', about: 'the key that signs the logins is a common word', pkg,
    fine: [
      // The key of a payment service, and the settings of the tests
      { ...spring('Start', 'public class Start {}'), 'src/main/resources/application-prod.yml': 'alipay:\n  appPrivateKey: your appPrivateKey\n' },
      { ...flask("app.config['SECRET_KEY'] = os.environ['SECRET_KEY']"), '.env.travis': 'SECRET_KEY=SomeRandomString\n' },
      // The app does not start with this one.
      { ...flask("KEY = os.environ['SECRET_KEY']", "if KEY == 'change_this_key':", "    raise SystemExit('Set SECRET_KEY first')"), '.env': 'SECRET_KEY=change_this_key\n' },
      { ...flask("app.config['SECRET_KEY'] = os.environ['SECRET_KEY']"), 'pyproject.toml': '[tool.pytest_env]\nSECRET_KEY = "test-secret-key-do-not-use"\n' },
      { ...server("app.post('/login', check, (req, res) => res.json({ token: jwt.sign({ id: req.user.id }, process.env.JWT_SECRET, { expiresIn: '1h' }) }));"), '.env.example': 'JWT_SECRET=secret\n' },
      { ...server("app.post('/login', check, (req, res) => res.json({ token: jwt.sign({ id: req.user.id }, process.env.JWT_SECRET, { expiresIn: '1h' }) }));"), '.env': `JWT_SECRET=${'q7'}Wm4${'zT9pLx2'}Vb8${'nRk5'}Hs3Yd6Fg1\nPORT=3000\nJWT_SECRET_EXPIRES=1h\n` },
    ],
    flawed: [
      { ...server("app.post('/login', check, (req, res) => res.json({ token: jwt.sign({ id: req.user.id }, process.env.JWT_SECRET, { expiresIn: '1h' }) }));"), '.env': 'PORT=3000\nJWT_SECRET=secret\n' },
      { ...flask("app.config['SECRET_KEY'] = os.environ['SECRET_KEY']"), '.env': 'SECRET_KEY="my_secret_key"\n' },
      { ...spring('Start', 'public class Start {}'), 'src/main/resources/application.properties': 'jwt.secret=mySecretKey\n' },
    ] },
]);

// ---------- Input that becomes something else ----------

const XML = (...rows) => spring('Imports', 'import javax.xml.parsers.*;', '@RestController', 'public class Imports {', '  @PostMapping("/closed")', '  public String closed(@RequestBody String text) throws Exception {', '    DocumentBuilderFactory factory = DocumentBuilderFactory.newInstance();', '    factory.setFeature("http://apache.org/xml/features/disallow-doctype-decl", true);', '    return nameIn(factory.newDocumentBuilder().parse(new InputSource(new StringReader(text))));', '  }', ...rows, '}');
const ECHO = (note, type, result) => spring('Echo', 'import org.springframework.stereotype.Controller;', '@Controller', 'public class Echo {', `  ${note}`, '  @ResponseBody', `  public String echo(${type} name) {`, `    return ${result};`, '  }', '}');
const TORNADO = (...rows) => ({ 'requirements.txt': 'tornado==6.4\n', 'app.py': line('import tornado.template', 'import tornado.web', '', "PAGE = open('index.html').read()", '', 'class Main(tornado.web.RequestHandler):', '    def get(self):', "        name = self.get_argument('name', '')", ...rows) });

cases([
  { rule: 'ssrf', about: 'PHP opens an address from a form',
    fine: [php("$text = file_get_contents('https://api.example.com/rates?day=' . urlencode($_GET['day']));"), php("$text = file_get_contents(__DIR__ . '/pages/' . basename($_GET['link']));"), php("$text = file_get_contents($_GET['page']);")],
    flawed: [php("$text = file_get_contents($_POST['url']);", 'echo htmlspecialchars($text);'), php("$link = $_GET['link'];", '$text = file_get_contents($link);', 'echo htmlspecialchars($text);')] },
  { rule: 'template-injection', about: 'PHP, Twig that takes texts as templates',
    fine: [{ ...php("require 'vendor/autoload.php';", '$twig = new Twig_Environment(new Twig_Loader_String());', "echo $twig->render('Hello {{ name }}', ['name' => $_GET['name']]);") }, { ...php("require 'vendor/autoload.php';", "$twig = new Twig_Environment(new Twig_Loader_Filesystem('pages'));", "echo $twig->render('hello.html', ['name' => $_GET['name']]);") }],
    flawed: php("require 'vendor/autoload.php';", '$twig = new Twig_Environment(new Twig_Loader_String());', "echo $twig->render('Hello ' . $_GET['name']);") },
  { rule: 'template-injection', about: 'Python, Tornado',
    fine: TORNADO('        self.write(tornado.template.Template(PAGE).generate(name=name))'),
    flawed: TORNADO("        page = tornado.template.Template(PAGE.replace('NAME', name))", '        self.write(page.generate())') },
  { rule: 'html-from-variable', about: 'PHP, a stored text by its number',
    fine: [php('$result = mysqli_query($db, "SELECT id, text FROM comments");', 'while ($rows = mysqli_fetch_array($result)) {', "  echo '<p>' . htmlspecialchars($rows[1]) . '</p>';", '}'), php('$result = mysqli_query($db, "SELECT count(*) FROM comments");', '$row = mysqli_fetch_row($result);', "echo '<p>' . $row[0] . '</p>';"), php("$parts = explode(' ', 'a b');", "echo '<p>' . $parts[1] . '</p>';")],
    flawed: php('$result = mysqli_query($db, "SELECT id, text FROM comments");', 'while ($rows = mysqli_fetch_array($result)) {', "  echo '<p>' . $rows[1] . '</p>';", '}') },
  { rule: 'xss-from-input', about: 'Java, the answer is what the visitor sent',
    fine: [ECHO('@GetMapping("/echo")', 'String', 'HtmlUtils.htmlEscape(name)'), ECHO('@GetMapping(value = "/echo", produces = "text/plain")', 'String', 'name'), ECHO('@GetMapping("/echo")', 'int', '"" + name'), ECHO('@GetMapping("/echo")', 'String', 'names.find(name)')],
    flawed: [ECHO('@GetMapping("/echo")', 'String', 'name'), ECHO('@RequestMapping("/echo")', 'String', '"Hello " + name')] },
  { rule: 'xxe', about: 'Java, one method is safe and the other one is not',
    fine: XML('  @PostMapping("/other")', '  public String other(@RequestBody String text) throws Exception {', '    DocumentBuilderFactory factory = DocumentBuilderFactory.newInstance();', '    factory.setFeature("http://apache.org/xml/features/disallow-doctype-decl", true);', '    return titleIn(factory.newDocumentBuilder().parse(new InputSource(new StringReader(text))));', '  }'),
    flawed: XML('  @PostMapping("/open")', '  public String open(@RequestBody String text) throws Exception {', '    DocumentBuilderFactory factory = DocumentBuilderFactory.newInstance();', '    return titleIn(factory.newDocumentBuilder().parse(new InputSource(new StringReader(text))));', '  }') },
]);

// ---------- What others get to see ----------

const DART = (...rows) => ({ 'pubspec.yaml': 'name: shop\ndependencies:\n  flutter:\n    sdk: flutter\n', 'lib/login.dart': line("import 'package:flutter/material.dart';", '', 'Future<void> login(String email, String password) async {', ...rows, '}') });
const PEOPLE = (query) => ({ ...server("import { all } from './people.js';", ...GUARD, "app.get('/people', asksLogin, async (req, res) => {", '  res.json(await all());', '});'), 'people.js': line("import { User } from './models.js';", 'export async function all() {', `  return await ${query};`, '}'), 'models.js': line("import mongoose from 'mongoose';", 'const schema = new mongoose.Schema({ name: String, email: { type: String, unique: true }, password: String });', "export const User = mongoose.model('User', schema);") });

cases([
  { rule: 'personal-data-in-logs', about: 'Dart, a password in the log', fine: [DART("  print('The password is too short');"), DART('  if (kDebugMode) {', "    print('login with $password');", '  }'), DART("  print('login done');")], flawed: [DART("  print('login with $email and $password');"), DART("  debugPrint('password: ' + password);")] },
  { rule: 'settings-in-answer', about: 'all settings of the server are sent', pkg, fine: server("app.get('/info', (req, res) => res.json({ version: 1, mode: process.env.NODE_ENV }));"), flawed: [server("app.get('/info', (req, res) => res.json({ version: 1, env: process.env }));"), server("app.get('/info', (req, res) => {", '  res.send(process.env);', '});')] },
  { rule: 'whole-user-sent', about: 'the function that reads them is in another file', pkg: { ...pkg, mongoose: '^9.0.0' }, fine: PEOPLE("User.find().select('name email')"), flawed: PEOPLE('User.find()') },
]);
