// PHP apps with a small or home-made router, and those in which names make the address: Yii, CakePHP, Phalcon and Laminas.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CODE_CHECKS } from '../src/checks/index.js';
import { runChecks } from '../src/engine/scan.js';
import { makeProject } from './helpers.js';

const php = (code) => `<?php\n${code}`;
const composer = (name) => ({ 'composer.json': JSON.stringify({ require: { [name]: '*' } }) });
const ORDERS = php(`class OrderController {
  public function destroy($id) { $this->db->prepare('DELETE FROM orders WHERE id = ?')->execute([$id]); }
  public function mine() { if (!isset($_SESSION['user_id'])) { header('Location: /login'); exit; } return $this->db->query('SELECT * FROM orders WHERE user_id = ' . (int) $_SESSION['user_id']); }
}
`);

async function look(files) {
  const project = makeProject(files, { pkg: null });
  const { hits, notes } = await runChecks(CODE_CHECKS, project, { project, online: false });
  assert.deepEqual(notes.filter((n) => /stopped|could not be read/.test(n)), []);
  return {
    addresses: (project.endpoints ?? []).map((e) => `${e.method} ${e.path} ${e.login}`),
    open: hits.filter((h) => /^(?:no-login-check|admin-no-role-check|change-by-link)$/.test(h.rule)).map((h) => `${h.certainty} ${h.rule} ${h.file}:${h.line}`),
    notes,
  };
}

const ROUTERS = {
  'a router of their own': { 'public/index.php': php("require '../src/Router.php';\n$router = new Router();\n$router->delete('/orders/{id}', 'OrderController@destroy');\n$router->get('/my-orders', 'OrderController@mine');\n$router->run();\n"), 'src/OrderController.php': ORDERS, 'src/Router.php': php('class Router { public function get($p, $h) {} public function delete($p, $h) {} public function run() {} }\n') },
  'a static router': { 'routes.php': php("Router::delete('/orders/{id}', [OrderController::class, 'destroy']);\nRouter::get('/my-orders', [OrderController::class, 'mine']);\n"), 'app/OrderController.php': ORDERS },
  'a router that gets an object': { 'index.php': php("$router = new Router();\n$orders = new OrderController($db);\n$router->delete('/orders/{id}', [$orders, 'destroy']);\n$router->get('/my-orders', [$orders, 'mine']);\n"), 'app/OrderController.php': ORDERS },
  'a list with names': { 'config/routes.php': php("$router->add('/orders/{id}', ['controller' => 'Order', 'action' => 'destroy']);\n$router->add('/my-orders', ['controller' => 'Order', 'action' => 'mine']);\n"), 'app/OrderController.php': ORDERS },
  AltoRouter: { ...composer('altorouter/altorouter'), 'index.php': php("$router = new AltoRouter();\n$router->map('DELETE', '/orders/[i:id]', 'OrderController#destroy', 'orders.delete');\n$router->map('GET', '/my-orders', 'OrderController#mine');\n"), 'src/OrderController.php': ORDERS },
  FastRoute: { ...composer('nikic/fast-route'), 'index.php': php("$dispatcher = FastRoute\\simpleDispatcher(function (FastRoute\\RouteCollector $r) {\n  $r->addRoute('DELETE', '/orders/{id:\\d+}', ['OrderController', 'destroy']);\n  $r->addRoute(['GET'], '/my-orders', ['OrderController', 'mine']);\n});\n"), 'src/OrderController.php': ORDERS },
};
for (const [name, files] of Object.entries(ROUTERS)) {
  test(`${name}: the open address is found, and the one that asks for a login is not reported`, async () => {
    const { addresses, open } = await look(files);
    assert.match(addresses.join(' | '), /(?:DELETE|ALL) \/orders\/\{id\} no/);
    assert.match(addresses.join(' | '), /(?:GET|ALL) \/my-orders yes/);
    assert.equal(open.length, 1, open.join());
    assert.match(open[0], /^likely no-login-check .*(?:index|routes)\.php:\d+$/);
  });
}

test('functions written on the spot: Flight, Fat-Free, Leaf and Bramus', async () => {
  const remove = "$db->prepare('DELETE FROM orders WHERE id = ?')->execute([$id]);";
  for (const [name, line] of [
    ['flightphp/core', `Flight::route('DELETE /orders/@id', function ($id) { ${remove} });`],
    ['bcosca/fatfree', `$f3 = Base::instance();\n$f3->route('DELETE /orders/@id', function ($f3, $args) { ${remove} });`],
    ['leafs/leaf', `app()->delete('/orders/{id}', function ($id) { ${remove} });`],
    ['bramus/router', `$router = new \\Bramus\\Router\\Router();\n$router->delete('/orders/(\\d+)', function ($id) use ($db) { ${remove} });`],
  ]) {
    const { addresses, open } = await look({ ...composer(name), 'index.php': php(`${line}\n`) });
    assert.deepEqual(addresses, ['DELETE /orders/{id} no'], name);
    assert.equal(open.length, 1, name);
  }
});

test('a check in front of a group, behind an address, or ahead of some addresses', async () => {
  const remove = (id) => `function ($id) { $db->query("DELETE FROM ${id} WHERE id = 1"); }`;
  const bramus = await look({
    ...composer('bramus/router'),
    'index.php': php(`$router = new \\Bramus\\Router\\Router();
$router->before('GET|POST|DELETE', '/admin/.*', function () { if (!isset($_SESSION['user'])) { header('Location: /login'); exit(); } });
$router->mount('/admin', function () use ($router) {
  $router->delete('/users/{id}', ${remove('users')});
});
$router->delete('/orders/{id}', ${remove('orders')});
`),
  });
  assert.deepEqual(bramus.addresses, ['DELETE /admin/users/{id} yes', 'DELETE /orders/{id} no']);

  const own = await look({
    'routes.php': php(`$router->delete('/orders/{id}', ${remove('orders')})->only('auth');
$router->delete('/notes/{id}', ${remove('notes')})->middleware('auth');
$router->delete('/bills/{id}', ${remove('bills')}, ['auth']);
$router->delete('/carts/{id}', ${remove('carts')})->name('auth.carts');
$router->delete('/seats/{id}', ${remove('seats')})->only('guest');
`),
  });
  assert.deepEqual(own.addresses, ['DELETE /bills/{id} yes', 'DELETE /carts/{id} no', 'DELETE /notes/{id} yes', 'DELETE /orders/{id} yes', 'DELETE /seats/{id} no']);
});

test('a router that opens files: each file belongs to its address, with the check behind it', async () => {
  const { addresses, open } = await look({
    'routes.php': php("$router->get('/notes', 'notes/index.php')->only('auth');\n$router->delete('/note', 'notes/destroy.php');\n$router->patch('/note', 'notes/update.php')->only('auth');\n"),
    'Http/controllers/notes/index.php': php("$notes = App::resolve(Database::class)->query('select * from notes where user_id = :id', ['id' => $_SESSION['user']['id']])->get();\nrequire 'notes.view.php';\n"),
    'Http/controllers/notes/destroy.php': php("$db = App::resolve(Database::class);\n$db->query('delete from notes where id = :id', ['id' => $_POST['id']]);\nheader('location: /notes');\nexit();\n"),
    'Http/controllers/notes/update.php': php("$db = App::resolve(Database::class);\n$db->query('update notes set body = :body where id = :id', ['id' => $_POST['id'], 'body' => $_POST['body']]);\nheader('location: /notes');\nexit();\n"),
  });
  assert.deepEqual(addresses, ['DELETE /note no', 'PATCH /note yes', 'GET /notes yes']);
  assert.deepEqual(open, ['likely no-login-check Http/controllers/notes/destroy.php:3']);
});

const YII = php(`namespace app\\controllers;
use yii\\web\\Controller;
use yii\\filters\\AccessControl;
use yii\\filters\\VerbFilter;
class OrderController extends Controller {
  public function behaviors() {
    return [
      'access' => ['class' => AccessControl::class, 'only' => ['create', 'mark-paid', 'report'], 'rules' => [
        ['allow' => true, 'actions' => ['create', 'mark-paid'], 'roles' => ['@']],
        ['allow' => true, 'actions' => ['report'], 'roles' => ['admin']],
      ]],
      'verbs' => ['class' => VerbFilter::class, 'actions' => ['delete' => ['POST'], 'mark-paid' => ['POST']]],
    ];
  }
  public function actionIndex() { return $this->render('index', ['orders' => Order::find()->all()]); }
  public function actionCreate() { $model = new Order(); $model->save(); return $this->redirect(['index']); }
  public function actionMarkPaid($id) { $model = Order::findOne($id); $model->paid = 1; $model->save(); }
  public function actionReport() { return Order::find()->sum('total'); }
  public function actionDelete($id) { Order::findOne($id)->delete(); return $this->redirect(['index']); }
}
`);

test('Yii 2: the rules of AccessControl and VerbFilter count for the pages they name', async () => {
  const { addresses, open } = await look({ ...composer('yiisoft/yii2'), 'controllers/OrderController.php': YII });
  assert.deepEqual(addresses, ['ALL /order no', 'ALL /order/create yes', 'POST /order/delete/{id} no', 'POST /order/mark-paid/{id} yes', 'ALL /order/report yes']);
  assert.deepEqual(open.filter((x) => /likely/.test(x)), ['likely no-login-check controllers/OrderController.php:20']);

  // Without "only", everybody is turned away from the pages that no rule names.
  const closed = await look({ ...composer('yiisoft/yii2'), 'controllers/OrderController.php': YII.replace(", 'only' => ['create', 'mark-paid', 'report']", '') });
  assert.deepEqual(closed.open, []);

  // One rule for the whole app
  const central = await look({ ...composer('yiisoft/yii2'), 'controllers/OrderController.php': YII, 'config/web.php': php("return ['id' => 'shop', 'as access' => ['class' => 'yii\\filters\\AccessControl', 'rules' => [['allow' => true, 'roles' => ['@']]]]];\n") });
  assert.deepEqual(central.open.filter((x) => /likely/.test(x)), []);
});

test('Yii 2: modules, an API that answers by itself, and programs for the command line', async () => {
  const { addresses, open } = await look({
    ...composer('yiisoft/yii2'),
    'modules/admin/controllers/UserController.php': php("namespace app\\modules\\admin\\controllers;\nclass UserController extends \\yii\\web\\Controller {\n  public function actionDelete($id) { User::findOne($id)->delete(); }\n}\n"),
    'modules/api/controllers/BillController.php': php("namespace app\\modules\\api\\controllers;\nuse yii\\rest\\ActiveController;\nuse yii\\filters\\auth\\HttpBearerAuth;\nclass BillController extends ActiveController {\n  public $modelClass = 'app\\models\\Bill';\n  public function behaviors() {\n    $behaviors = parent::behaviors();\n    $behaviors['authenticator'] = ['class' => HttpBearerAuth::class, 'except' => ['index']];\n    return $behaviors;\n  }\n}\n"),
    'modules/api/controllers/CartController.php': php("namespace app\\modules\\api\\controllers;\nuse yii\\rest\\ActiveController;\nclass CartController extends ActiveController {\n  public $modelClass = 'app\\models\\Cart';\n  public function actions() { $actions = parent::actions(); unset($actions['delete']); return $actions; }\n}\n"),
    'commands/CleanController.php': php("namespace app\\commands;\nuse yii\\console\\Controller;\nclass CleanController extends Controller {\n  public function actionIndex() { Order::deleteAll(); }\n}\n"),
  });
  assert.deepEqual(addresses.filter((a) => /admin|clean/.test(a)), ['ALL /admin/user/delete/{id} no']);

  const composite = async (methods) => (await look({
    ...composer('yiisoft/yii2'),
    'controllers/BillController.php': php(`namespace app\\controllers;\nuse yii\\rest\\Controller;\nuse yii\\filters\\auth\\CompositeAuth;\nclass BillController extends Controller {\n  public function behaviors() {\n    $behaviors = parent::behaviors();\n    $behaviors['authenticator'] = ['class' => CompositeAuth::class${methods}];\n    return $behaviors;\n  }\n  public function actionDelete($id) { Bill::findOne($id)->delete(); }\n}\n`),
  })).addresses;
  assert.deepEqual(await composite(", 'authMethods' => [HttpBasicAuth::class, HttpBearerAuth::class]"), ['ALL /bill/delete/{id} yes']);
  assert.deepEqual(await composite(''), ['ALL /bill/delete/{id} no']);
  assert.deepEqual(addresses.filter((a) => /bill/.test(a)), ['GET /api/bill no', 'POST /api/bill yes', 'DELETE /api/bill/{id} yes', 'GET /api/bill/{id} yes', 'PUT /api/bill/{id} yes']);
  assert.deepEqual(addresses.filter((a) => /cart/.test(a)), ['GET /api/cart no', 'POST /api/cart no', 'GET /api/cart/{id} no', 'PUT /api/cart/{id} no']);
  assert.ok(open.some((x) => /admin\/controllers\/UserController\.php:4/.test(x)));
  assert.ok(!open.some((x) => /BillController|CleanController/.test(x)), open.join());
});

test('Yii 1: accessRules() and "postOnly + delete"', async () => {
  const code = (rules) => php(`class PostController extends Controller {
  public function filters() { return array('accessControl', 'postOnly + delete'); }
  public function accessRules() {
    return array(
      array('allow', 'actions'=>array('index'), 'users'=>array('*')),
      array('allow', 'actions'=>array('create'), 'users'=>array('@')),
      ${rules}
    );
  }
  public function actionIndex() { $this->render('index', array('posts' => Post::model()->findAll())); }
  public function actionCreate() { $model = new Post; $model->save(); }
  public function actionDelete($id) { Post::model()->findByPk($id)->delete(); $this->redirect(Yii::app()->homeUrl); }
}
`);
  const closed = await look({ 'protected/controllers/PostController.php': code("array('deny', 'users'=>array('*')),") });
  assert.deepEqual(closed.addresses, ['ALL /post no', 'ALL /post/create yes', 'POST /post/delete/{id} yes']);
  assert.deepEqual(closed.open, []);
  const open = await look({ 'protected/controllers/PostController.php': code("array('deny', 'actions'=>array('admin'), 'users'=>array('*')),") });
  assert.deepEqual(open.open, ['likely no-login-check protected/controllers/PostController.php:13']);
});

test('CakePHP: the Authentication component closes every page, except those that a controller names', async () => {
  const app = (component) => php(`namespace App\\Controller;
use Cake\\Controller\\Controller;
class AppController extends Controller {
  public function initialize(): void { parent::initialize(); $this->loadComponent('Flash');${component} }
}
`);
  const files = (component, allowed) => ({
    ...composer('cakephp/cakephp'),
    'src/Controller/AppController.php': app(component),
    'src/Controller/ArticlesController.php': php(`namespace App\\Controller;
class ArticlesController extends AppController {
  public function beforeFilter($event) { parent::beforeFilter($event); ${allowed} }
  public function index() { $this->set('articles', $this->Articles->find()->all()); }
  public function delete($id) { $this->request->allowMethod(['post', 'delete']); $this->Articles->delete($this->Articles->get($id)); return $this->redirect(['action' => 'index']); }
}
`),
    'src/Controller/Admin/UsersController.php': php("namespace App\\Controller\\Admin;\nuse App\\Controller\\AppController;\nclass UsersController extends AppController {\n  public function delete($id) { $this->Users->delete($this->Users->get($id)); return $this->redirect('/'); }\n}\n"),
  });
  const closed = await look(files(" $this->loadComponent('Authentication.Authentication');", "$this->Authentication->allowUnauthenticated(['index']);"));
  assert.deepEqual(closed.addresses, ['ALL /admin/users/delete/{id} yes', 'ALL /articles no', 'DELETE /articles/delete/{id} yes', 'POST /articles/delete/{id} yes']);
  assert.deepEqual(closed.open.filter((x) => /no-login-check/.test(x)), []);
  const open = await look(files('', ''));
  assert.deepEqual(open.addresses.filter((a) => /delete/.test(a)), ['ALL /admin/users/delete/{id} no', 'DELETE /articles/delete/{id} no', 'POST /articles/delete/{id} no']);
  assert.ok(open.open.some((x) => /no-login-check src\/Controller\/ArticlesController\.php:6/.test(x)), open.open.join());
});

test('Phalcon and Laminas: a check that runs first counts for the whole controller', async () => {
  const phalcon = (first) => ({ 'app/controllers/OrdersController.php': php(`use Phalcon\\Mvc\\Controller;\nclass OrdersController extends Controller {\n  ${first}\n  public function deleteAction($id) { Orders::findFirst($id)->delete(); return $this->response->redirect('orders'); }\n}\n`) });
  assert.deepEqual((await look(phalcon(''))).addresses, ['ALL /orders/delete/{id} no']);
  assert.deepEqual((await look(phalcon("public function initialize() { if (!$this->session->has('auth')) { $this->response->redirect('login'); return false; } }"))).addresses, ['ALL /orders/delete/{id} yes']);

  const { addresses } = await look({ ...composer('laminas/laminas-mvc'), 'module/Shop/src/Controller/OrderController.php': php("namespace Shop\\Controller;\nuse Laminas\\Mvc\\Controller\\AbstractActionController;\nclass OrderController extends AbstractActionController {\n  public function deleteAction() { $this->table->delete($this->params()->fromRoute('id')); }\n  public function mineAction() { if (!$this->auth->hasIdentity()) { return $this->redirect()->toRoute('login'); } return []; }\n}\n") });
  assert.deepEqual(addresses, ['ALL /shop/order/delete no', 'ALL /shop/order/mine yes']);
});

test('other things with the same names are no addresses', async () => {
  const { addresses } = await look({
    'src/Cache.php': php("class Cache { public function get($k, $d) {} }\n$cache->get('/orders', 'x');\n$collection->map('GET', '/x', 'strtoupper');\n$client = new Client();\n$client->get('/orders', ['timeout' => 5]);\n$response = $http->delete('/orders/1', ['headers' => []]);\n"),
    'src/Settings.php': php("$config->add('paths', ['a' => '/tmp']);\n$map->put('/orders', 'x');\n"),
  });
  assert.deepEqual(addresses, []);
});
