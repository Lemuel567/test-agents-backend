// Warnings that were wrong in apps of students, each next to the flaw that it looked like.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cases, line, look } from './pairs.js';

const upper = (name) => name[0].toUpperCase() + name.slice(1);
const shape = (name, field) => line('<?php', `class ${name} {`, `  private $${field};`, `  public function __construct($${field}) { $this->${field} = $${field}; }`, `  public function get${upper(field)}() { return $this->${field}; }`, '}');
const store = (name, table, field, getter) => line('<?php', `class ${name} {`, '  private $db;', '  public function __construct(PDO $db) { $this->db = $db; }',
  '  public function update($p) {', `    $statement = $this->db->prepare('UPDATE ${table} SET ${field} = :value');`, `    $statement->execute(['value' => $p->${getter}()]);`, '  }', '}');
const planner = (getter) => ({
  'classes/Event.php': shape('Event', 'title'),
  'classes/Place.php': shape('Place', 'address'),
  'classes/EventStore.php': store('EventStore', 'events', 'title', 'getTitle'),
  'classes/PlaceStore.php': store('PlaceStore', 'places', 'address', getter),
  'edit-place.php': line('<?php', "require_once 'classes/Place.php';", "require_once 'classes/PlaceStore.php';", "$db = new PDO('mysql:host=localhost;dbname=plans', getenv('DB_USER'), getenv('DB_PASS'));",
    "$place = new Place($_POST['address']);", '$store = new PlaceStore($db);', '$store->update($place);', "header('Location: places.php');"),
});

const menu = { 'parts/menu.php': line('<nav>', '<form action="login.php" method="post">', '<label>Name <input name="name"></label>', '<label>Password <input type="password" name="password"></label>', '<button>Sign in</button>', '</form>', '</nav>') };
const start = line('<!doctype html>', '<html lang="en"><head><title>Plans</title></head><body>', "<?php require 'parts/menu.php'; ?>", '<h1>Plans</h1>', '</body></html>');

const answer = (...rows) => ({
  'server.js': line("const express = require('express');", "const db = require('./db');", "const { requireLogin } = require('./login');", 'const app = express();', 'app.use(express.json());', "app.post('/skills', requireLogin, function (req, res) {",
    "  db.query('SELECT skills FROM teachers WHERE id = ?', [req.user.id], function (err, rows) {", '    if (err) return res.sendStatus(500);', "    let list = rows[0].skills.split('*');", '    list.push(req.body.skill);', ...rows.map((r) => `    ${r}`), '  });', '});', 'app.listen(3000);'),
});

const quiz = (steps, given) => ({
  'routes/results.js': line("const express = require('express');", "const { saveResult } = require('../controllers/results');", "const { protect } = require('../middleware/auth');", "const { validate } = require('../middleware/validate');", "const { resultSchema } = require('../schemas/result');", "const { slowDown } = require('../middleware/limits');",
    'const router = express.Router();', `const steps = [${steps}];`, `router.post('/', ${given}, saveResult);`, 'module.exports = router;'),
  'controllers/results.js': line("const Question = require('../models/Question');", 'exports.saveResult = async (req, res, next) => {', '  try {', '    const { topic } = req.body;', '    const questions = await Question.find({ topic }).lean();', '    res.json({ total: questions.length });', '  } catch (error) {', '    next(error);', '  }', '};'),
  'middleware/validate.js': line('exports.validate = (schemas) => (req, res, next) => {', '  const found = schemas.body.safeParse(req.body);', "  if (!found.success) return res.status(400).json({ message: 'Please check your answers.' });", '  req.body = found.data;', '  next();', '};'),
  'schemas/result.js': line("const { z } = require('zod');", 'exports.resultSchema = z.object({ topic: z.string().max(50) });'),
  'models/Question.js': line("const mongoose = require('mongoose');", "module.exports = mongoose.model('Question', new mongoose.Schema({ topic: String, text: String }));"),
  'server.js': line("const express = require('express');", 'const app = express();', 'app.use(express.json());', "app.use('/api/results', require('./routes/results'));", 'app.listen(3000);'),
});
const packages = { express: '^4.21.0', mongoose: '^8.9.0', zod: '^3.24.0' };

const posts = (steps, given) => ({
  'server.js': line("const express = require('express');", "const { protect, limit } = require('./middleware');", "const { rename } = require('./posts');", 'const app = express();', 'app.use(express.json());', `const steps = [${steps}];`, `app.put('/api/posts/:id', ${given}, rename);`, 'app.listen(3000);'),
  'middleware.js': line("const jwt = require('jsonwebtoken');", 'exports.protect = (req, res, next) => {', "  const token = req.headers.authorization?.split(' ')[1];", '  try {', '    req.user = jwt.verify(token, process.env.JWT_SECRET);', '    next();', '  } catch {', '    res.sendStatus(401);', '  }', '};',
    'const seen = new Map();', 'exports.limit = (req, res, next) => {', '  seen.set(req.ip, (seen.get(req.ip) ?? 0) + 1);', '  if (seen.get(req.ip) > 100) return res.sendStatus(429);', '  next();', '};'),
  'posts.js': line("const db = require('./db');", 'exports.rename = async (req, res, next) => {', '  try {', "    await db.query('UPDATE posts SET title = ? WHERE id = ?', [String(req.body.title), req.params.id]);", '    res.sendStatus(204);', '  } catch (error) {', '    next(error);', '  }', '};'),
});

cases([
  {
    rule: 'undefined-name', about: 'two classes with a function of the same name',
    fine: planner('getAddress'),
    flawed: planner('getTitle'),
  },
  {
    rule: 'dead-form', about: 'a part of the page in another folder than the page itself',
    fine: { 'index.php': start, 'login.php': line('<?php', "if (isset($_POST['name'], $_POST['password'])) { require 'check-login.php'; }"), ...menu },
    flawed: { 'index.php': start, ...menu },
  },
  {
    rule: 'hardcoded-secret', about: 'the settings of a tool that runs the tests',
    fine: [
      { 'vitest.config.js': line("import { defineConfig } from 'vitest/config';", "export default defineConfig({ test: { env: { JWT_SECRET: 'hunting4trees', NODE_ENV: 'test' } } });") },
      { 'jest.setup.js': "process.env.JWT_SECRET = 'hunting4trees';\n" },
    ],
    flawed: { 'config.js': "module.exports = { JWT_SECRET: 'hunting4trees', port: 3000 };\n" },
  },
  {
    rule: 'xss-from-input', about: 'a list is sent as JSON, a text as a page', pkg: { express: '^4.21.0' },
    fine: [answer('res.send(list);'), answer("list = list.join('*');", "list = list.split('*');", 'res.send(list);')],
    flawed: answer("res.send('<ul><li>' + list.join('</li><li>') + '</li></ul>');"),
  },
  {
    rule: 'nosql-injection', about: 'the check of the input stands in a list of steps', pkg: packages,
    fine: [quiz('protect, slowDown, validate({ body: resultSchema })', '...steps'), quiz('protect, slowDown, validate({ body: resultSchema })', 'steps')],
    flawed: [quiz('protect, slowDown', '...steps'), quiz('protect, slowDown', 'steps')],
  },
  {
    rule: 'no-login-check', about: 'the login check stands in a list of steps', pkg: { express: '^4.21.0', jsonwebtoken: '^9.0.2' },
    fine: [posts('protect, limit', '...steps'), posts('protect, limit', 'steps')],
    flawed: [posts('limit', '...steps'), posts('limit', 'steps')],
  },
]);

const view = (text) => ({ 'src/App.jsx': line('export default function App() {', '  return (', '    <main>', `      ${text}`, '      <button onClick="save()">Save</button>', '    </main>', '  );', '}') });
const found = async (files, pkg) => (await look(files, pkg)).hits.filter((h) => /^(?:syntax-error|stray-sign|will-crash)$/.test(h.rule)).map((h) => `${h.rule} ${h.line} ${h.certainty}`);

test('a bracket too many in the text of a page stops some tools, and others show it to people', async () => {
  const old = { react: '^18.3.0', 'react-scripts': '5.0.1' };
  const vite = { react: '^19.2.0', vite: '^8.0.0' };
  // Create React App: the page works, with a sign on it that does not belong there. The rest of the file is checked as usual.
  assert.deepEqual(await found(view('<p>Hello</p>}'), old), ['stray-sign 4 confirmed', 'will-crash 5 confirmed']);
  assert.deepEqual(await found(view('<p>Hello</p>}'), { react: '^18.3.0', vite: '^6.0.0' }), ['stray-sign 4 confirmed', 'will-crash 5 confirmed']);
  // Newer versions of Vite stop with an error.
  assert.deepEqual(await found(view('<p>Hello</p>}'), vite), ['syntax-error 4 confirmed', 'will-crash 5 confirmed']);
  assert.deepEqual(await found(view('<p>Hello</p>>'), old), ['stray-sign 4 confirmed', 'will-crash 5 confirmed']);
  // An arrow in a text belongs there.
  assert.deepEqual(await found(view('<p>Home > Shop</p>'), old), ['will-crash 5 confirmed']);
  assert.deepEqual(await found(view("<p>Home {'>'} Shop</p>"), vite), ['will-crash 5 confirmed']);
});

// Something else is wrong with this one: a tag that nobody closes.
test('a page that no tool can read stays a mistake of its own', async () => {
  assert.deepEqual(await found(view('<p>Hello</p>}<section>'), { react: '^18.3.0', 'react-scripts': '5.0.1' }), ['syntax-error 4 confirmed']);
});

const items = (...rows) => ({ 'src/List.jsx': line('export default function List({ items }) {', '  return (', '    <ul>', ...rows.map((r) => `      ${r}`), '    </ul>', '  );', '}') });
cases([
  {
    rule: 'stray-sign', about: 'signs and notes between the parts of a page', pkg: { react: '^18.3.0', vite: '^6.0.0' },
    fine: [
      items('{items.map((i) => <li key={i.id}>{i.name}</li>)}'),
      items('{/* The newest one comes first */}', '{items.map((i) => <li key={i.id}>{i.name}</li>)}'),
      items('{items.map((i) => <li key={i.id}>{i.name} (<b>{i.size}</b>)</li>)}', '<li>See <a href="https://example.com/help">https://example.com/help</a></li>'),
      items('<li>{items.length}; <b>new</b></li>', '<li><code>// a note</code></li>'),
      items('<li>', '//cdn.example.com/pictures/', '</li>'),
    ],
    flawed: [
      items('{items.map((i) => <li key={i.id}>{i.name}</li>)};'),
      items('// The newest one comes first', '{items.map((i) => <li key={i.id}>{i.name}</li>)}'),
      items('<li>First</li>)', '<li>Second</li>'),
    ],
  },
]);

// --- Ten more apps of students

const connect = { 'connection.php': line('<?php', "$conn = new mysqli('localhost', getenv('DB_USER'), getenv('DB_PASS'), 'shop');") };
const adminPart = (question) => ({
  'admin/parts/top.php': line('<?php', 'session_start();', "$current_page = basename($_SERVER['PHP_SELF']);", "$open_pages = ['login.php', 'help.php'];", `if (${question}) {`, "  header('Location: login.php');", '  exit();', '}', "require_once '../connection.php';"),
  'admin/books.php': line('<?php', "require_once 'parts/top.php';", "if (isset($_POST['delete'])) {", "  $stmt = $conn->prepare('DELETE FROM books WHERE id = ?');", "  $stmt->bind_param('i', $_POST['id']);", '  $stmt->execute();', '}'),
  ...connect,
});
const upload = (first) => ({
  'parts/field.php': line('<?php', 'function field($title, $name) {', '  echo \'<label>\' . $title . \' <input name="\' . $name . \'"></label>\';', '}'),
  'parts/upload.php': line('<?php', 'function uploadForm() {', ...first, "  field('Title', 'title');", '}'),
  'index.php': line('<?php', "require 'parts/upload.php';", 'uploadForm();'),
});
const shopTables = { 'shop.sql': line('CREATE TABLE books (', '  id INT AUTO_INCREMENT PRIMARY KEY,', '  title VARCHAR(200) NOT NULL,', '  price DECIMAL(8,2) NOT NULL', ') ENGINE=InnoDB;') };
const sale = (...first) => ({ ...shopTables, ...connect, 'sale.php': line('<?php', "require 'connection.php';", ...first, "  $found = $conn->query('SELECT title, price, discount FROM books');", '  while ($book = $found->fetch_assoc()) echo htmlspecialchars($book[\'title\']);', '}') });
const tagged = (...first) => ({ ...shopTables, ...connect, 'tags.php': line('<?php', "require 'connection.php';", ...first, "  $found = $conn->query('SELECT name FROM book_tags');", '  while ($tag = $found->fetch_assoc()) echo htmlspecialchars($tag[\'name\']);', '}') });

const people = (use) => ({
  'routes/users.js': line("const express = require('express');", "const { protect } = require('../protect');", "const { list, remove } = require('../controllers/users');", 'const router = express.Router();', "router.get('/', protect, list);", ...use, 'module.exports = router;'),
  'controllers/users.js': line("const User = require('../models/User');", "exports.list = async (req, res) => res.json(await User.find().select('name'));"),
  'models/User.js': "module.exports = require('mongoose').model('User', new (require('mongoose').Schema)({ name: String }));\n",
  'protect.js': 'exports.protect = (req, res, next) => (req.user ? next() : res.sendStatus(401));\n',
});

const buy = (price, first = []) => ({
  'orders.js': line("const Order = require('./models/Order');", "const Product = require('./models/Product');", 'exports.buy = async (req, res, next) => {', '  try {', "    const product = await Product.findById(String(req.body.product));", '    const qty = parseInt(req.body.quantity, 10);',
    '    if (!product || !qty || qty <= 0) return res.sendStatus(400);', ...first, `    await Order.create({ user: req.user.id, product: product.id, quantity: qty, price: ${price} });`, '    res.sendStatus(201);', '  } catch (err) {', '    next(err);', '  }', '};'),
});

const student = (...rows) => ({
  'app.py': line('from flask import Flask, redirect, request', 'from flask_login import LoginManager, login_required', 'from models import db, Order, Student, User', 'app = Flask(__name__)', 'login = LoginManager(app)', '', '',
    "@app.route('/save/<int:number>', methods=['POST'])", '@login_required', 'def save(number):', ...rows.map((r) => `    ${r}`), '    db.session.commit()', "    return redirect('/')"),
});

cases([
  {
    rule: 'no-login-check', about: 'a part of all admin pages asks which page it is before it asks for the login',
    fine: [
      adminPart("$current_page !== 'login.php' && !isset($_SESSION['admin_logged_in'])"),
      adminPart("$current_page != 'login.php' && (!isset($_SESSION['admin_logged_in']) || $_SESSION['admin_logged_in'] !== true)"),
      adminPart("!isset($_SESSION['admin_logged_in']) && basename($_SERVER['PHP_SELF'], '.php') !== 'login'"),
      adminPart("!in_array($current_page, $open_pages) && !isset($_SESSION['admin_logged_in'])"),
      adminPart("!in_array($current_page, ['login.php', 'help.php']) && !isset($_SESSION['admin_logged_in'])"),
      adminPart("strpos($_SERVER['REQUEST_URI'], 'login') === false && !isset($_SESSION['admin_logged_in'])"),
    ],
    flawed: [
      adminPart("$current_page === 'orders.php' && !isset($_SESSION['admin_logged_in'])"),
      adminPart("!in_array($current_page, ['login.php', 'books.php']) && !isset($_SESSION['admin_logged_in'])"),
      adminPart("strpos($_SERVER['REQUEST_URI'], 'orders') !== false && !isset($_SESSION['admin_logged_in'])"),
    ],
  },
  {
    rule: 'will-crash', about: 'a function loads the file that it needs by itself',
    fine: [upload(["  require_once 'parts/field.php';"]), upload(["  include_once __DIR__ . '/field.php';"])],
    flawed: upload([]),
  },
  {
    rule: 'wrong-table-name', about: 'the page first asks the database whether the column or the table is there',
    fine: [
      sale("$there = $conn->query(\"SHOW COLUMNS FROM books LIKE 'discount'\");", 'if ($there->num_rows > 0) {'),
      sale('$there = $conn->query("SHOW COLUMNS FROM `books` WHERE Field = \'discount\'");', 'if ($there->num_rows > 0) {'),
      tagged("$there = $conn->query(\"SHOW TABLES LIKE 'book_tags'\");", 'if ($there->num_rows > 0) {'),
      // Another name for the same column, for a database that has none of the first name
      { ...shopTables, ...connect, 'names.php': line('<?php', "require 'connection.php';", "$there = $conn->query(\"SHOW COLUMNS FROM books LIKE 'title'\");", "if ($there->num_rows > 0) $conn->query('UPDATE books SET title = UPPER(title)');", "else $conn->query('UPDATE books SET titles = UPPER(titles)');") },
    ],
    flawed: [sale('if ($conn) {'), sale("$there = $conn->query(\"SHOW COLUMNS FROM books LIKE 'title'\");", 'if ($there->num_rows > 0) {'), tagged('if ($conn) {')],
  },
  {
    rule: 'price-from-browser', about: 'the visitor says how many, and the shop says how much', pkg: packages,
    fine: [buy('product.price * qty'), buy('qty * product.price'), buy('total', ['    const total = Math.round(product.price * qty * 100) / 100;'])],
    flawed: [buy('req.body.price * qty'), buy('qty * Number(req.body.price)'), buy('total', ['    const total = Number(req.body.price) * qty;'])],
  },
  {
    rule: 'identity-from-browser', about: 'an address is a field of the record that somebody changes', pkg: null,
    fine: [
      student('student = db.get_or_404(Student, number)', "student.name = request.form.get('name', '')", "student.email = request.form.get('email', '')", "student.phone = request.form.get('phone', '')"),
      student("name = request.form.get('name', '')", "email = request.form.get('email', '')", "phone = request.form.get('phone', '')", 'student = Student.query.get(number)', 'student.name, student.email, student.phone = name, email, phone'),
    ],
    flawed: [
      student("user = User.query.filter_by(email=request.form.get('email')).first()", "user.newsletter = request.form.get('newsletter') == 'yes'"),
      student('order = db.get_or_404(Order, number)', "order.user_id = request.form.get('user_id')", "order.name = request.form.get('name')", "order.phone = request.form.get('phone')"),
    ],
  },
]);

const imports = async (files, pkg) => (await look(files, pkg)).hits.filter((h) => h.rule === 'broken-import').map((h) => `${h.severity ?? 'as usual'} ${h.line}`);
test('a name that is missing in the other file only stops the app when something uses it', async () => {
  assert.deepEqual(await imports(people(["router.delete('/:id', protect, remove);"]), packages), ['as usual 3']);
  assert.deepEqual(await imports(people([]), packages), ['low 3']);
  // The modern way of loading stops right away, used or not.
  const modern = (use) => ({ 'app.js': line("import { list, remove } from './users.js';", 'console.log(list());', ...use), 'users.js': "export const list = () => ['Ama'];\n" });
  assert.deepEqual(await imports(modern([]), { type: 'module' }), ['as usual 1']);
});

const signUp = (rows) => ({
  'users.js': line("const User = require('./models/User');", 'exports.signUp = async (req, res, next) => {', '  try {', '    const { email, password } = req.body;', '    const found = await User.findOne({ email });', ...rows.map((r) => `    ${r}`), '  } catch (err) {', '    next(err);', '  }', '};'),
});
const searches = async (rows) => (await look(signUp(rows), packages)).hits.filter((h) => h.rule === 'nosql-injection').map((h) => `${h.severity ?? 'as usual'} ${h.certainty}`);
test('a search that only answers yes or no is less serious than one whose result is used', async () => {
  const save = ['await User.create({ email: String(email), password: await hash(String(password)) });', 'res.sendStatus(201);'];
  assert.deepEqual(await searches(["if (found) return res.status(400).json({ message: 'This address has an account' });", ...save]), ['medium likely']);
  assert.deepEqual(await searches(['if (!found) return res.sendStatus(400);', 'if (!(await same(password, found.password))) return res.sendStatus(400);', 'res.json({ token: tokenFor(found) });']), ['as usual likely']);
  assert.deepEqual(await searches(['res.json(found);']), ['as usual likely']);
  assert.deepEqual(await searches(['if (found) {', '  await User.updateOne({ _id: found.id }, { seen: true });', '  return res.sendStatus(200);', '}', 'res.sendStatus(404);']), ['as usual likely']);
  assert.deepEqual(await searches(['if (found) {', '  await User.updateMany({}, { seen: true });', '  return res.sendStatus(200);', '}', 'res.sendStatus(404);']), ['as usual likely']);
});

const sure = async (files, rule) => (await look(files, null)).hits.filter((h) => h.rule === rule).map((h) => `${h.certainty} ${h.file}`);
test('a part of a page that no page loads, or that only counts when something is missing, is only a hint', async () => {
  const head = line('<header>', "<?php $count = $conn->query('SELECT COUNT(*) FROM users')->fetch_row(); echo (int) $count[0]; ?>", '</header>');
  assert.deepEqual(await sure({ 'includes/header.php': head, 'index.php': line('<?php', "echo 'Hello';") }, 'undefined-name'), ['potential includes/header.php']);
  assert.deepEqual(await sure({ 'includes/header.php': head, 'index.php': line('<?php', "require 'includes/header.php';") }, 'undefined-name'), ['confirmed includes/header.php']);
  assert.deepEqual(await sure({ 'header.php': line('<?php', 'if (!isset($conn)) {', "  require_once 'connection-old.php';", '}') }, 'broken-import'), ['potential header.php']);
  assert.deepEqual(await sure({ 'header.php': line('<?php', "require_once 'connection-old.php';") }, 'broken-import'), ['likely header.php']);
});

const inJava = (total) => ({
  'src/main/java/shop/OrderController.java': line('package shop;', 'import org.springframework.web.bind.annotation.*;', '@RestController', 'public class OrderController {', '  private final OrderRepository orders;', '  private final ProductRepository products;',
    '  public OrderController(OrderRepository orders, ProductRepository products) { this.orders = orders; this.products = products; }', '  @PostMapping("/orders")', '  public Order buy(@RequestBody OrderRequest request) {', '    Product product = products.findById(request.getProductId()).orElseThrow();',
    '    if (request.getQuantity() < 1) throw new IllegalArgumentException("Too few");', '    Order order = new Order();', `    order.setTotal(${total});`, '    return orders.save(order);', '  }', '}'),
  'src/main/java/shop/OrderRequest.java': line('package shop;', 'public class OrderRequest {', '  private Long productId;', '  private int quantity;', '  private double price;', '  public Long getProductId() { return productId; }', '  public int getQuantity() { return quantity; }', '  public double getPrice() { return price; }', '}'),
});
const inSharp = (total) => ({
  'Controllers/OrdersController.cs': line('using Microsoft.AspNetCore.Mvc;', 'namespace Shop.Controllers;', '[ApiController]', '[Route("orders")]', 'public class OrdersController(ShopContext db) : ControllerBase {', '  [HttpPost]', '  public IActionResult Buy(OrderRequest request) {', '    var product = db.Products.Find(request.ProductId);',
    '    if (product == null || request.Quantity < 1) return BadRequest();', `    db.Orders.Add(new Order { ProductId = product.Id, Total = ${total} });`, '    db.SaveChanges();', '    return Ok();', '  }', '}'),
  'Models/OrderRequest.cs': line('namespace Shop.Models;', 'public class OrderRequest {', '  public int ProductId { get; set; }', '  public int Quantity { get; set; }', '  public decimal Price { get; set; }', '}'),
});
const inGo = (total) => ({
  'main.go': line('package main', 'import (', '  "encoding/json"', '  "net/http"', ')', 'type OrderRequest struct {', '  ProductID int `json:"product_id"`', '  Quantity int `json:"quantity"`', '  Price float64 `json:"price"`', '}', 'func buy(w http.ResponseWriter, r *http.Request) {', '  var req OrderRequest', '  if err := json.NewDecoder(r.Body).Decode(&req); err != nil || req.Quantity < 1 {', '    http.Error(w, "Please check your order", 400)', '    return', '  }',
    '  product := findProduct(req.ProductID)', `  order := Order{ProductID: product.ID, Total: ${total}}`, '  db.Create(&order)', '}', 'func main() {', '  http.HandleFunc("/orders", buy)', '  http.ListenAndServe(":8080", nil)', '}'),
});
cases([
  { rule: 'price-from-browser', about: 'the number comes from the visitor, in Java', pkg: null, fine: [inJava('product.getPrice() * request.getQuantity()'), inJava('request.getQuantity() * product.getPrice()')], flawed: [inJava('request.getPrice() * request.getQuantity()'), inJava('request.getQuantity() * request.getPrice()')] },
  { rule: 'price-from-browser', about: 'the number comes from the visitor, in C#', pkg: null, fine: inSharp('product.Price * request.Quantity'), flawed: inSharp('request.Price * request.Quantity') },
  { rule: 'price-from-browser', about: 'the number comes from the visitor, in Go', pkg: null, fine: inGo('product.Price * float64(req.Quantity)'), flawed: inGo('req.Price * float64(req.Quantity)') },
]);

// The price is right, but the number of pieces is below zero: then the balance grows.
const spend = (...first) => ({
  'wallets.js': line("const Item = require('./models/Item');", "const Wallet = require('./models/Wallet');", 'exports.buy = async (req, res, next) => {', '  try {', '    const { quantity } = req.body;', "    const item = await Item.findById(String(req.body.item));",
    '    if (!item) return res.sendStatus(400);', ...first, '    const change = -(item.price * quantity);', '    await Wallet.findOneAndUpdate({ user: req.user.id }, { $inc: { balance: change } });', '    res.sendStatus(201);', '  } catch (err) {', '    next(err);', '  }', '};'),
});
// "Is there enough money?" and "not more than 1000" say nothing about amounts below zero.
const pay = (...first) => ({
  'src/main/java/bank/TransferController.java': line('package bank;', 'import org.springframework.web.bind.annotation.*;', 'import java.math.BigDecimal;', '@RestController', 'public class TransferController {', '  private final AccountRepository accounts;', '  public TransferController(AccountRepository accounts) { this.accounts = accounts; }',
    '  @PostMapping("/transfers")', '  public void pay(@RequestBody TransferRequest request, Principal principal) {', '    Account from = accounts.findByOwner(principal.getName());', '    Account to = accounts.findByNumber(request.getTo());', ...first,
    '    from.setBalance(from.getBalance() - request.getAmount());', '    to.setBalance(to.getBalance() + request.getAmount());', '    accounts.save(from);', '    accounts.save(to);', '  }', '}'),
  'src/main/java/bank/TransferRequest.java': line('package bank;', 'public class TransferRequest {', '  private String to;', '  private double amount;', '  public String getTo() { return to; }', '  public double getAmount() { return amount; }', '}'),
});
const payGo = (...first) => ({
  'main.go': line('package main', 'import (', '  "encoding/json"', '  "net/http"', ')', 'type Transfer struct {', '  To string `json:"to"`', '  Amount float64 `json:"amount"`', '}', 'func pay(w http.ResponseWriter, r *http.Request) {', '  var req Transfer', '  json.NewDecoder(r.Body).Decode(&req)', '  account := findAccount(r)', ...first,
    '  account.Balance -= req.Amount', '  db.Save(&account)', '}', 'func main() {', '  http.HandleFunc("/transfers", pay)', '  http.ListenAndServe(":8080", nil)', '}'),
});
const no = '    if (request.getAmount() > from.getBalance()) throw new IllegalStateException("Not enough money");';
cases([
  { rule: 'negative-amount', about: 'fewer than no pieces', pkg: { express: '^4.21.0', mongoose: '^8.9.0' },
    fine: [spend('    if (!(quantity > 0)) return res.sendStatus(400);'), spend('    if (quantity < 1 || quantity > 1000) return res.sendStatus(400);'), spend('    if (quantity <= 0.0) return res.sendStatus(400);'), { ...spend(), 'rules.js': "module.exports = { quantity: { type: 'integer', minimum: 1 } };\n" }],
    flawed: [spend(), spend('    if (quantity > 1000) return res.sendStatus(400);'), spend('    if (quantity < -1000 || quantity > 1000) return res.sendStatus(400);'), { ...spend(), 'docs.js': "module.exports = { quantity: { type: 'integer', minimum: -1000 } };\n" }] },
  { rule: 'negative-amount', about: 'only whether there is enough money, in Java', pkg: null,
    fine: [pay('    if (request.getAmount() <= 0) throw new IllegalArgumentException("Too little");', no), pay('    if (0 >= request.getAmount()) throw new IllegalArgumentException("Too little");'), pay('    if (request.getAmount() < MIN_AMOUNT) throw new IllegalArgumentException("Too little");')],
    flawed: [pay(no), pay()] },
  { rule: 'negative-amount', about: 'only whether there is enough money, in Go', pkg: null,
    fine: payGo('  if req.Amount <= 0 || req.Amount > account.Balance {', '    http.Error(w, "Please check the amount", 400)', '    return', '  }'),
    flawed: payGo('  if req.Amount > account.Balance {', '    http.Error(w, "Not enough money", 400)', '    return', '  }') },
]);
