// What visitors send, in the words of the PHP frameworks, and the places where it does harm.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CODE_CHECKS } from '../src/checks/index.js';
import { runChecks } from '../src/engine/scan.js';
import { makeProject } from './helpers.js';

const RULES = /^(?:sql-injection|sql-string-building|xss-from-input|html-from-variable|open-redirect|path-traversal|mass-assignment|csrf-off|ssrf)$/;

async function look(files) {
  const project = makeProject(files, { pkg: null });
  const { hits, notes } = await runChecks(CODE_CHECKS, project, { project, online: false });
  assert.deepEqual(notes.filter((n) => /stopped|could not be read/.test(n.text ?? '')), []);
  return hits.filter((h) => RULES.test(h.rule)).map((h) => ({ rule: h.rule, certainty: h.certainty, line: h.line, note: h.note ?? '' }));
}

const CI3 = (body) => ({ 'application/controllers/Orders.php': `<?php\nclass Orders extends CI_Controller {\n${body}\n}\n` });
const CI4 = (body) => ({ 'app/Controllers/Orders.php': `<?php\nnamespace App\\Controllers;\nclass Orders extends BaseController {\n${body}\n}\n` });
const SYMFONY = (body) => ({ 'src/Controller/OrderController.php': `<?php\nnamespace App\\Controller;\nuse Symfony\\Component\\Routing\\Attribute\\Route;\nclass OrderController extends AbstractController {\n${body}\n}\n` });
const SLIM = (body) => ({ 'composer.json': '{"require":{"slim/slim":"^4.0"}}', 'public/index.php': `<?php\nuse Slim\\Factory\\AppFactory;\n$app = AppFactory::create();\n${body}\n$app->run();\n` });
const LARAVEL = (body) => ({ 'app/Http/Controllers/OrderController.php': `<?php\nnamespace App\\Http\\Controllers;\nclass OrderController extends Controller {\n${body}\n}\n` });
const ROUTES = (line) => ({ 'routes/web.php': `<?php\n${line}\n` });

// [name, files, rules that must be found (none = nothing at all)]
const CASES = [
  // --- Queries
  ['CodeIgniter 3: a form field in a query', CI3("  public function find() { $q = $this->input->post('q'); return $this->db->query(\"SELECT * FROM orders WHERE name = '$q'\")->result(); }"), ['sql-injection']],
  ['CodeIgniter 3: a form field in a condition', CI3("  public function find() { $this->db->where(\"name = '\" . $this->input->post('name') . \"'\"); return $this->db->get('orders'); }"), ['sql-injection']],
  ['CodeIgniter 3: a value of its own in a condition', CI3("  public function find() { $this->db->where('name', $this->input->post('name')); return $this->db->get('orders'); }"), []],
  ['CodeIgniter 3: an escaped value', CI3("  public function find() { $q = $this->db->escape($this->input->post('q')); return $this->db->query(\"SELECT * FROM orders WHERE name = $q\")->result(); }"), []],
  ['CodeIgniter 3: a part of the address without quotes around it', CI3("  public function show($id) { return $this->db->query(\"SELECT * FROM orders WHERE id = $id\")->row(); }"), ['sql-injection']],
  ['CodeIgniter 3: a part of the address, which cannot hold quotes, between quotes', CI3("  public function show($name) { return $this->db->query(\"SELECT * FROM orders WHERE name = '$name'\")->row(); }"), ['sql-string-building']],
  ['CodeIgniter 3: three parts of an address between the same quotes', CI3("  public function show($y, $m) { return $this->db->query(\"SELECT * FROM orders WHERE day = '{$y}-{$m}-01'\")->row(); }"), ['sql-string-building']],
  ['CodeIgniter 3: the address may hold every sign', { ...CI3("  public function show($name) { return $this->db->query(\"SELECT * FROM orders WHERE name = '$name'\")->row(); }"), 'application/config/config.php': "<?php\n$config['permitted_uri_chars'] = '';\n" }, ['sql-injection']],
  ['CodeIgniter 4: a word from the address in a query', CI4("  public function find() { $q = $this->request->getGet('q'); return $this->db->query(\"SELECT * FROM orders WHERE name LIKE '%$q%'\")->getResult(); }"), ['sql-injection']],
  ['CodeIgniter 4: a number', CI4("  public function find() { $id = $this->request->getGet('id', FILTER_SANITIZE_NUMBER_INT); return $this->db->query(\"SELECT * FROM orders WHERE id = $id\")->getResult(); }"), []],
  ['CodeIgniter 4: (:num) only lets numbers through', { ...CI4('  public function show($id) { return $this->db->query("SELECT * FROM orders WHERE id = $id")->getRow(); }'), 'app/Config/Routes.php': "<?php\n$routes->get('orders/(:num)', 'Orders::show/$1');\n" }, []],
  ['Symfony: a word from the address in a query', SYMFONY("  #[Route('/orders/search')]\n  public function find(Request $request, Connection $db): Response { $q = $request->query->get('q'); $db->fetchAllAssociative(\"SELECT * FROM orders WHERE name LIKE '%$q%'\"); return $this->render('a.html.twig'); }"), ['sql-injection']],
  ['Symfony: a condition built from text', SYMFONY("  #[Route('/orders/search')]\n  public function find(Request $request, OrderRepository $orders): Response { $orders->createQueryBuilder('o')->andWhere(\"o.name = '\" . $request->query->get('q') . \"'\"); return $this->render('a.html.twig'); }"), ['sql-injection']],
  ['Symfony: a condition with a place for the value', SYMFONY("  #[Route('/orders/search')]\n  public function find(Request $request, OrderRepository $orders): Response { $orders->createQueryBuilder('o')->andWhere('o.name = :name')->setParameter('name', $request->query->get('q')); return $this->render('a.html.twig'); }"), []],
  ['Symfony: a part of the address', SYMFONY("  #[Route('/orders/{name}')]\n  public function show(string $name, Connection $db): Response { $db->fetchAssociative(\"SELECT * FROM orders WHERE name = '$name'\"); return $this->render('a.html.twig'); }"), ['sql-injection']],
  ['Symfony: a part of the address that is a number', SYMFONY("  #[Route('/orders/{id}')]\n  public function show(int $id, Connection $db): Response { $db->fetchAssociative(\"SELECT * FROM orders WHERE id = $id\"); return $this->render('a.html.twig'); }"), []],
  ['Symfony: a part of the address that must be a number', SYMFONY("  #[Route('/orders/{id<\\d+>}')]\n  public function show($id, Connection $db): Response { $db->fetchAssociative(\"SELECT * FROM orders WHERE id = $id\"); return $this->render('a.html.twig'); }"), []],
  ['Slim: a part of the address', SLIM("$app->get('/orders/{name}', function ($request, $response, $args) use ($db) {\n  $name = $args['name'];\n  $db->query(\"SELECT * FROM orders WHERE name = '$name'\");\n  return $response;\n});"), ['sql-injection']],
  ['Slim: a part of the address that must be a number', SLIM("$app->get('/orders/{id:[0-9]+}', function ($request, $response, $args) use ($db) {\n  $id = $args['id'];\n  $db->query(\"SELECT * FROM orders WHERE id = $id\");\n  return $response;\n});"), []],
  ['Slim: a word from the address', SLIM("$app->get('/search', function ($request, $response) use ($db) {\n  $q = $request->getQueryParams()['q'] ?? '';\n  $db->query(\"SELECT * FROM orders WHERE name = '$q'\");\n  return $response;\n});"), ['sql-injection']],
  ['Laravel: $request->name', LARAVEL("  public function find(Request $request) { return DB::select(\"select * from orders where name = '$request->name'\"); }"), ['sql-injection']],
  ['Laravel: a record that is called $request', LARAVEL("  public function list() { foreach (Friend::all() as $request) { DB::select(\"select * from orders where name = '$request->name'\"); } }"), ['sql-string-building']],
  ['Laravel: a part of the address', { ...LARAVEL("  public function show($name) { return DB::select(\"select * from orders where name = '$name'\"); }"), ...ROUTES("Route::get('/orders/{name}', [OrderController::class, 'show']);") }, ['sql-injection']],
  ['Laravel: a part of the address that must be a number', { ...LARAVEL("  public function show($id) { return DB::select(\"select * from orders where id = '$id'\"); }"), ...ROUTES("Route::get('/orders/{id}', [OrderController::class, 'show'])->whereNumber('id');") }, []],
  ['plain PHP: filter_input without a filter', { 'a.php': "<?php\n$name = filter_input(INPUT_GET, 'name');\n$db->query(\"select * from orders where name = '$name'\");\n" }, ['sql-injection']],
  ['plain PHP: filter_input that gives a number', { 'a.php': "<?php\n$id = filter_input(INPUT_GET, 'id', FILTER_VALIDATE_INT);\n$db->query(\"select * from orders where id = $id\");\n" }, []],

  ['plain PHP: a price times a number is a number', { 'a.php': "<?php\n$total = 0;\nforeach ($_POST as $key => $value) { $price = 5 * $value; $total = $total + $price; }\n$db->query(\"update orders set total = $total\");\n" }, []],
  ['plain PHP: the names of the fields come from outside too', { 'a.php': "<?php\nforeach ($_POST as $key => $value) { $db->query(\"update items set price = 1 where id = $key\"); }\n" }, ['sql-injection']],
  ['plain PHP: names of a list of its own', { 'a.php': "<?php\nforeach (['a' => 1, 'b' => 2] as $key => $value) { $db->query(\"update items set price = 1 where id = '$key'\"); }\n" }, ['sql-string-building']],
  ['plain PHP: its own password_hash() for old versions', { 'compat.php': "<?php\nif (!function_exists('password_hash')) {\n  function password_hash($password, $kind) { return crypt($password, 'x'); }\n}\n", 'a.php': "<?php\n$hash = password_hash($_POST['password'], PASSWORD_DEFAULT);\n$db->query(\"insert into users (hash) values ('$hash')\");\n" }, []],
  ['plain PHP: two lists put together', { 'a.php': "<?php\n$data = $_POST + $more;\n$db->query(\"update orders set name = '$data[name]'\");\n" }, ['sql-injection']],
  ['plain PHP: one value is checked, the other is not', { 'a.php': "<?php\nif (!in_array($_GET['sort'], ['id', 'name'])) { exit; }\n$db->query('select * from orders where name = \\'' . $_GET['name'] . '\\' order by ' . $_GET['sort']);\n" }, ['sql-injection']],
  ['plain PHP: put together from checked values', { 'a.php': "<?php\n$part = explode('.', $_GET['ip']);\nif (is_numeric($part[0]) && is_numeric($part[1])) {\n  $ip = $part[0] . '.' . $part[1];\n  $db->query(\"select * from visits where ip = '$ip'\");\n}\n" }, []],

  // --- Pages
  ['CodeIgniter 3: a word in the page', CI3("  public function find() { $q = $this->input->get('q'); echo \"Results for $q\"; }"), ['xss-from-input']],
  ['CodeIgniter 3: a cleaned word in the page', CI3("  public function find() { $q = html_escape($this->input->get('q')); echo \"Results for $q\"; }"), []],
  ['CodeIgniter 3: a word that is cleaned while it is read', CI3("  public function find() { $q = $this->input->get('q', TRUE); echo \"Results for $q\"; }"), []],
  ['CodeIgniter 3: everything is cleaned', { ...CI3("  public function find() { $q = $this->input->get('q'); echo \"Results for $q\"; }"), 'application/config/config.php': "<?php\n$config['global_xss_filtering'] = TRUE;\n" }, []],
  ['CodeIgniter 3: form_input() cleans what it shows', { 'application/views/edit.php': "<?= form_input(['name' => 'title', 'value' => $this->input->post('title')]) ?>\n" }, []],
  ['CodeIgniter 4: a word in the page', CI4("  public function find() { $q = $this->request->getGet('q'); return \"<p>Results for $q</p>\"; }"), ['xss-from-input']],
  ['CodeIgniter 4: a cleaned word in the page', CI4("  public function find() { $q = esc($this->request->getGet('q')); return \"<p>Results for $q</p>\"; }"), []],
  ['Symfony: a word in the answer', SYMFONY("  #[Route('/search')]\n  public function find(Request $request): Response { $q = $request->query->get('q'); return new Response(\"<p>Results for $q</p>\"); }"), ['xss-from-input']],
  ['Symfony: an answer that is no page', SYMFONY("  #[Route('/search')]\n  public function find(Request $request): Response { $q = $request->query->get('q'); return new JsonResponse(\"Results for $q\"); }"), []],
  ['Symfony: an answer of plain text', SYMFONY("  #[Route('/search')]\n  public function find(Request $request): Response { $q = $request->query->get('q'); return new Response(\"Results for $q\", 200, ['Content-Type' => 'text/plain']); }"), []],
  ['Slim: a word in the answer', SLIM("$app->get('/hello/{name}', function ($request, $response, $args) {\n  $name = $args['name'];\n  $response->getBody()->write(\"<h1>Hello $name</h1>\");\n  return $response;\n});"), ['xss-from-input']],
  ['Slim: JSON', SLIM("$app->get('/hello/{name}', function ($request, $response, $args) {\n  $response->getBody()->write(json_encode(['name' => $args['name']]));\n  return $response->withHeader('Content-Type', 'application/json');\n});"), []],
  ['plain PHP: a row from the database is not what the visitor sent', { 'a.php': "<?php\n$id = $_GET['id'];\n$r = mysqli_query($c, 'select * from items where id = ' . (int) $id);\n$row = mysqli_fetch_assoc($r);\necho htmlspecialchars($row['name']);\n" }, []],
  ['Laravel: a record found by its name', LARAVEL("  public function show(Request $request) { $order = Order::where('name', $request->input('name'))->first(); echo '<b>' . (int) $order->id . '</b>'; }"), []],
  ['plain PHP: another cookie is compared with a list, this one is not', { 'a.php': "<?php\nif (!in_array($_COOKIE['level'], ['low', 'high'])) { exit; }\necho '<body class=\"' . $_COOKIE['theme'] . '\">';\n" }, ['xss-from-input']],
  ['plain PHP: this cookie is compared with a list', { 'a.php': "<?php\nif (!in_array($_COOKIE['theme'], ['light', 'dark'])) { exit; }\necho '<body class=\"' . $_COOKIE['theme'] . '\">';\n" }, []],

  ['plain PHP: a value that failed its check is shown', { 'a.php': "<?php\n$name = $_POST['name'];\nif (!preg_match('/^[a-z]+$/', $name)) {\n  echo \"$name is not a name\";\n  exit;\n}\n" }, ['xss-from-input']],
  ['plain PHP: a value that failed its check, without brackets', { 'a.php': "<?php\n$name = $_POST['name'];\nif (!ctype_alpha($name)) die(\"$name is not a name\");\n" }, ['xss-from-input']],
  ['plain PHP: a word shown behind a condition', { 'a.php': "<?php\nif (isset($_GET['q'])) echo 'Results for ' . $_GET['q'];\n" }, ['xss-from-input']],
  ['plain PHP: a comparison is no output', { 'a.php': '<?php\n$id = $_GET[\'id\'];\nreturn ($item->{$field} == $id || $item->{$other} == 0);\n' }, []],
  ['plain PHP: a word only in the condition', { 'a.php': "<?php\nif ($_GET['q'] === 'all') echo 'Everything';\nelse echo 'Something';\n" }, []],
  ['plain PHP: a value that failed its check, in the else', { 'a.php': "<?php\n$price = $_POST['price'];\nif (is_numeric($price)) {\n  echo $price;\n} else {\n  echo \"$price is not a price\";\n}\n" }, ['xss-from-input']],
  ['plain PHP: a value that passed its check', { 'a.php': "<?php\n$price = $_POST['price'];\nif (is_numeric($price)) {\n  echo $price;\n} else {\n  echo 'Not a price';\n}\n" }, []],
  ['plain PHP: a value that passed its check, after the block', { 'a.php': "<?php\n$price = $_POST['price'];\nif (!is_numeric($price)) {\n  exit('Not a price');\n}\necho $price;\n" }, []],

  // --- Checks that are none
  ['plain PHP: a pattern that may stand anywhere in the text', { 'a.php': "<?php\n$id = $_GET['id'];\nif (preg_match('/[0-9]+/', $id)) { $db->query(\"select * from orders where id = $id\"); }\n" }, ['sql-injection']],
  ['plain PHP: a pattern for the whole text', { 'a.php': "<?php\n$id = $_GET['id'];\nif (preg_match('/^[0-9]+$/', $id)) { $db->query(\"select * from orders where id = $id\"); }\n" }, []],
  ['plain PHP: a pattern for signs that should not be there', { 'a.php': "<?php\n$name = $_GET['name'];\nif (preg_match('/[^a-z]/', $name)) { exit('No'); }\n$db->query(\"select * from orders where name = '$name'\");\n" }, []],
  ['plain PHP: a field is there, which says nothing about its value', { 'a.php': "<?php\nif (array_key_exists('id', $_GET)) { $db->query('select * from orders where id = ' . $_GET['id']); }\n" }, ['sql-injection']],
  ['plain PHP: a word looked up in a list', { 'a.php': "<?php\n$columns = ['name' => 'name', 'price' => 'unit_price'];\n$sort = $columns[$_GET['sort']] ?? 'name';\n$db->query(\"select * from orders order by $sort\");\n" }, []],

  // --- Where visitors are sent
  ['a page that is fixed, with an id behind it', { 'a.php': "<?php\nheader('Location: order.php?id=' . $_GET['id']);\n" }, []],
  ['the same in a variable', { 'a.php': "<?php\n$url = 'order.php?id=' . $_GET['id'];\nheader(\"Location: $url\");\n" }, []],
  ['the id is added later', { 'a.php': "<?php\n$url = 'order.php';\n$url .= '?id=' . $_GET['id'];\nheader('Location: ' . $url);\n" }, []],
  ['a website that is fixed', { 'a.php': "<?php\nheader('Location: https://shop.example/' . $_GET['page']);\n" }, []],
  ['the visitor chooses everything', { 'a.php': "<?php\n$next = $_GET['next'];\nheader(\"Location: $next\");\n" }, ['open-redirect']],
  ['the visitor chooses the website', { 'a.php': "<?php\nheader('Location: https://' . $_GET['host'] . '/login');\n" }, ['open-redirect']],
  ['the visitor chooses, or there is a fixed page', { 'a.php': "<?php\n$next = $_GET['next'] ?? 'index.php';\nheader('Location: ' . $next);\n" }, ['open-redirect']],
  ['two pages that both begin with something fixed', { 'a.php': "<?php\n$next = $_GET['id'] ? 'a.php?id=' . $_GET['id'] : 'b.php';\nheader('Location: ' . $next);\n" }, []],
  ['sprintf with a fixed beginning', { 'a.php': "<?php\nheader(sprintf('Location: order.php?id=%s', $_GET['id']));\n" }, []],
  ['a list of allowed pages', { 'a.php': "<?php\n$next = $_GET['next'];\nif (!in_array($next, ['a.php', 'b.php'])) { $next = 'a.php'; }\nheader('Location: ' . $next);\n" }, []],
  ['a list for another field', { 'a.php': "<?php\nif (!in_array($_GET['lang'], ['en', 'fr'])) { exit; }\nheader('Location: ' . $_GET['next']);\n" }, ['open-redirect']],
  ['a header that no link can carry', { 'a.php': "<?php\nheader('Location: ' . $_SERVER['HTTP_X_FORWARDED_PREFIX'] . '/login');\n" }, []],
  ['Laravel: redirect()', LARAVEL("  public function go(Request $request) { return redirect($request->input('next')); }"), ['open-redirect']],
  ['Laravel: redirect() to a fixed page', LARAVEL("  public function go(Request $request) { return redirect('/orders/' . $request->input('id')); }"), []],
  ['Laravel: redirect()->route()', LARAVEL("  public function go(Request $request) { return redirect()->route('orders.show', ['id' => $request->input('id')]); }"), []],
  ['CodeIgniter 3: redirect()', CI3("  public function go() { redirect($this->input->get('next')); }"), ['open-redirect']],
  ['CodeIgniter 4: redirect()->to()', CI4("  public function go() { return redirect()->to($this->request->getGet('next')); }"), ['open-redirect']],
  ['Symfony: RedirectResponse', SYMFONY("  #[Route('/go')]\n  public function go(Request $request): Response { return new RedirectResponse($request->query->get('next')); }"), ['open-redirect']],
  ['Symfony: the address is made from the name of a page', SYMFONY("  #[Route('/go')]\n  public function go(Request $request): Response { return $this->redirect($this->generateUrl('order', ['id' => $request->query->get('id')])); }"), []],
  ['Slim: the Location header', SLIM("$app->get('/go', function ($request, $response) {\n  $next = $request->getQueryParams()['next'];\n  return $response->withHeader('Location', $next)->withStatus(302);\n});"), ['open-redirect']],

  // --- Files
  ['Laravel: the visitor chooses the file', LARAVEL("  public function get(Request $request) { return response()->download(storage_path('files/' . $request->input('file'))); }"), ['path-traversal']],
  ['Laravel: only the name of the file', LARAVEL("  public function get(Request $request) { return response()->download(storage_path('files/' . basename($request->input('file')))); }"), []],
  ['Symfony: BinaryFileResponse', SYMFONY("  #[Route('/file')]\n  public function get(Request $request): Response { return new BinaryFileResponse('files/' . $request->query->get('file')); }"), ['path-traversal']],

  // --- Whole forms
  ['CodeIgniter 3: the whole form is saved', CI3("  public function save() { $this->db->insert('users', $this->input->post()); }"), ['mass-assignment']],
  ['CodeIgniter 3: chosen fields are saved', CI3("  public function save() { $this->db->insert('users', ['name' => $this->input->post('name')]); }"), []],
  ['CodeIgniter 3: the form waits in a variable', CI3("  public function save() {\n    $data = $this->input->post();\n    $this->db->where('id', 5)->update('users', $data);\n  }"), ['mass-assignment']],
  ['CodeIgniter 4: the whole form goes into a table', CI4("  public function save() { $this->db->table('users')->insert($this->request->getPost()); }"), ['mass-assignment']],
  ['CodeIgniter 4: the whole form changes a row', CI4("  public function save() {\n    $data = $this->request->getRawInput();\n    $this->db->table('users')->where('id', 5)->update($data);\n  }"), ['mass-assignment']],
  ['CodeIgniter 4: a builder in a variable', CI4("  public function save() {\n    $builder = $this->db->table('users');\n    $builder->insert($this->request->getPost());\n  }"), ['mass-assignment']],
  ['CodeIgniter 4: a model has a list of its own', CI4('  public function save() { $this->model->insert($this->request->getPost()); }'), []],
  ['CodeIgniter 4: a model without its list', { 'app/Models/UserModel.php': "<?php\nnamespace App\\Models;\nclass UserModel extends Model {\n  protected $table = 'users';\n  protected $protectFields = false;\n}\n" }, ['mass-assignment']],
  ['CodeIgniter 4: chosen fields', CI4("  public function save() {\n    $data = $this->request->getPost(['name', 'email']);\n    $this->db->table('users')->insert($data);\n  }"), []],
  ['CodeIgniter 4: the fields are written out', CI4("  public function save() {\n    $data = $this->request->getPost();\n    $data = ['name' => $data['name']];\n    $this->db->table('users')->insert($data);\n  }"), []],
  ['Laravel: everything but the token goes into a table', LARAVEL("  public function store(Request $request) { DB::table('orders')->insert($request->except('_token')); }"), ['mass-assignment']],
  ['Laravel: checked fields go into a table', LARAVEL("  public function store(Request $request) {\n    $data = $request->validate(['title' => 'required']);\n    DB::table('orders')->insert($data);\n  }"), []],
  ['Slim: the whole form goes into a table', SLIM("$app->post('/users', function ($request, $response) use ($conn) {\n  $conn->insert('users', $request->getParsedBody());\n  return $response;\n});"), ['mass-assignment']],
  ['Symfony: the whole form goes into a table', SYMFONY("  #[Route('/save', methods: ['POST'])]\n  public function save(Request $request, Connection $connection): Response { $connection->insert('users', $request->request->all()); return new Response('ok'); }"), ['mass-assignment']],
  ['WordPress: the whole form goes into a table', { 'wp-content/plugins/shop/shop.php': "<?php\nfunction shop_save() {\n  global $wpdb;\n  check_admin_referer('save');\n  $wpdb->insert($wpdb->prefix . 'orders', $_POST);\n}\n" }, ['mass-assignment']],
  ['WordPress: chosen fields go into a table', { 'wp-content/plugins/shop/shop.php': "<?php\nfunction shop_save() {\n  global $wpdb;\n  check_admin_referer('save');\n  $wpdb->insert($wpdb->prefix . 'orders', ['name' => sanitize_text_field($_POST['name'])]);\n}\n" }, []],
  ['CakePHP: an entity that takes every field', { 'src/Model/Entity/User.php': "<?php\nnamespace App\\Model\\Entity;\nclass User extends Entity {\n  protected array $_accessible = [\n    '*' => true,\n    'id' => false,\n  ];\n}\n" }, ['mass-assignment']],
  ['plain PHP: the form chooses which fields of an object are set', { 'save.php': '<?php\nforeach ($_POST as $name => $value) {\n  $user->$name = $value;\n}\n' }, ['mass-assignment']],
  ['plain PHP: the form chooses which variables are set', { 'save.php': '<?php\nforeach ($_POST as $name => $value) $$name = $value;\n' }, ['mass-assignment']],
  ['plain PHP: only names from a list are set', { 'save.php': "<?php\nforeach ($_POST as $name => $value) {\n  if (!in_array($name, ['title', 'text'])) continue;\n  $post->$name = $value;\n}\n" }, []],
  ['plain PHP: fields that the database gave', { 'show.php': '<?php\nforeach ($row as $name => $value) $order->$name = $value;\n' }, []],
];

for (const [name, files, want] of CASES) {
  test(`PHP input: ${name}`, async () => {
    const hits = await look(files);
    assert.deepEqual([...new Set(hits.map((h) => h.rule))].sort(), [...want].sort(), JSON.stringify(hits));
  });
}

test('PHP input: the note names the field and the way it went', async () => {
  const hits = await look({
    ...CI3("  public function find() { $this->load->model('Order_model'); return $this->Order_model->find($this->input->post('name')); }"),
    'application/models/Order_model.php': "<?php\nclass Order_model extends CI_Model {\n  public function find($name) { return $this->db->query(\"SELECT * FROM orders WHERE name = '$name'\")->result(); }\n}\n",
  });
  assert.equal(hits.length, 1);
  assert.match(hits[0].note, /\$this->input->post\('name'\) \(sent by application\/controllers\/Orders\.php, line 3\) goes into the query/);
});

// Forms without a one-time code, where the framework has a setting for it
const LOGIN = "<?php\nclass Auth extends CI_Controller {\n  public function login() { $this->session->set_userdata('user', 1); redirect('orders'); }\n}\n";
const FORM = { 'application/controllers/Auth.php': LOGIN, 'application/views/edit.php': "<?= form_open('orders/save') ?><input name=\"title\"></form>\n" };
const SETTING = (value) => ({ 'application/config/config.php': `<?php\n$config['csrf_protection'] = ${value};\n$config['csrf_token_name'] = 'code';\n` });
const FOUR = (before, sameSite) => ({
  'app/Controllers/Auth.php': "<?php\nclass Auth extends BaseController {\n  public function login() { session()->set('user', 1); return redirect()->to('/orders'); }\n}\n",
  'app/Config/Routes.php': "<?php\n$routes->post('login', 'Auth::login');\n",
  'app/Views/edit.php': '<form action="/orders" method="post"><input name="title"></form>\n',
  'app/Config/Filters.php': `<?php\nclass Filters extends BaseConfig {\n    public array $aliases = [\n        'csrf' => CSRF::class,\n    ];\n    public array $globals = [\n        'before' => [\n            ${before}\n        ],\n    ];\n}\n`,
  'app/Config/Cookie.php': `<?php\nclass Cookie extends BaseConfig {\n    public string $samesite = '${sameSite}';\n}\n`,
});
const SYMFONY_FORM = (code, session) => ({
  'config/packages/framework.yaml': `framework:\n    secret: '%env(APP_SECRET)%'\n${code}    session:\n        handler_id: null\n${session}`,
  'src/Form/OrderType.php': "<?php\nclass OrderType extends AbstractType { }\n",
  'src/Controller/SecurityController.php': "<?php\nuse Symfony\\Component\\Routing\\Attribute\\Route;\nclass SecurityController extends AbstractController {\n  #[Route('/login')]\n  public function login(AuthenticationUtils $utils): Response { return $this->render('login.html.twig'); }\n}\n",
});
const CODES = [
  ['CodeIgniter 3: switched off', { ...FORM, ...SETTING('FALSE') }, true],
  ['CodeIgniter 3: switched on', { ...FORM, ...SETTING('TRUE') }, false],
  ['CodeIgniter 3: the line is only a comment', { ...FORM, 'application/config/config.php': "<?php\n// $config['csrf_protection'] = FALSE;\n$config['csrf_protection'] = TRUE;\n" }, false],
  ['CodeIgniter 3: no logins', { 'application/views/edit.php': FORM['application/views/edit.php'], ...SETTING('FALSE') }, false],
  ['CodeIgniter 3: no forms', { 'application/controllers/Auth.php': LOGIN, ...SETTING('FALSE') }, false],
  ['CodeIgniter 3: a code of its own', { ...FORM, ...SETTING('FALSE'), 'application/core/MY_Controller.php': "<?php\nclass MY_Controller extends CI_Controller {\n  protected function check_nonce() { return $this->session->userdata('nonce') === $this->input->post('nonce'); }\n}\n" }, false],
  ['CodeIgniter 4: the filter is a comment, and other websites may send the cookie', FOUR("// 'csrf',", 'None'), true],
  ['CodeIgniter 4: the filter is a comment, but the cookie stays on this website', FOUR("// 'csrf',", 'Lax'), false],
  ['CodeIgniter 4: the filter is on', FOUR("'csrf',", 'None'), false],
  ['CodeIgniter 4: the filter is on, with an exception', FOUR("'csrf' => ['except' => ['api/*']],", 'None'), false],
  ['Symfony: switched off', SYMFONY_FORM('    csrf_protection: false\n', ''), true],
  ['Symfony: switched off, but the cookie stays on this website', SYMFONY_FORM('    csrf_protection: false\n', '        cookie_samesite: lax\n'), false],
  ['Symfony: as it comes', SYMFONY_FORM('', ''), false],
];
for (const [name, files, isFound] of CODES) {
  test(`One-time codes in forms: ${name}`, async () => {
    const hits = (await look(files)).filter((h) => h.rule === 'csrf-off');
    assert.equal(hits.length, isFound ? 1 : 0, JSON.stringify(hits));
    if (isFound) assert.equal(hits[0].certainty, 'likely');
  });
}
