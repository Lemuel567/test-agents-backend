// The pages of apps made with CodeIgniter 3 and 4, and which of them ask for a login.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CODE_CHECKS } from '../src/checks/index.js';
import { runChecks } from '../src/engine/scan.js';
import { makeProject } from './helpers.js';

async function look(files) {
  const project = makeProject(files, { pkg: null });
  const { hits, notes } = await runChecks(CODE_CHECKS, project, { project, online: false });
  assert.deepEqual(notes.filter((n) => /stopped|could not be read/.test(n.text ?? '')), []);
  const about = hits.filter((h) => /^(?:no-login-check|no-owner-check|admin-no-role-check|change-by-link)$/.test(h.rule)).map((h) => `${h.rule} ${h.certainty} ${/[A-Z]+ \/[^ .,]*/.exec(h.note ?? '')?.[0]}`);
  return { addresses: (project.endpoints ?? []).map((e) => `${e.method} ${e.path} ${e.login}`), about: about.sort(), hits };
}

const APP = 'application/';
const controller = (name, body, base = 'CI_Controller') => ({ [`${APP}controllers/${name}.php`]: `<?php\ndefined('BASEPATH') OR exit('No direct script access allowed');\nclass ${name.split('/').at(-1)} extends ${base} {\n${body}\n}\n` });
const LOGIN = controller('Auth', "    public function login() { $u = $this->db->get_where('users', ['email' => $this->input->post('email')])->row(); if ($u && password_verify($this->input->post('password'), $u->password)) { $this->session->set_userdata(['user_id' => $u->id, 'logged_in' => TRUE]); redirect('orders'); } $this->load->view('login'); }\n    public function logout() { $this->session->sess_destroy(); redirect('auth/login'); }");
const REGISTER = controller('Register', "    public function index() { $this->db->insert('users', ['email' => $this->input->post('email'), 'password' => password_hash($this->input->post('password'), PASSWORD_DEFAULT)]); redirect('auth/login'); }");
const MODEL = { [`${APP}models/Order_model.php`]: "<?php\nclass Order_model extends CI_Model {\n    public function remove($id) { return $this->db->where('id', $id)->delete('orders'); }\n    public function all() { return $this->db->get('orders')->result(); }\n}\n" };
const REMOVE = "    public function delete($id) { $this->load->model('Order_model'); $this->Order_model->remove($id); redirect('orders'); }";
const ASK = "if (!$this->session->userdata('logged_in')) { redirect('auth/login'); }";

const THREE = [
  ['no check at all', controller('Orders', REMOVE), 'no'],
  ['a check in the constructor', controller('Orders', `    public function __construct() { parent::__construct(); ${ASK} }\n${REMOVE}`), 'yes'],
  ['a constructor that only reads the name', controller('Orders', `    public function __construct() { parent::__construct(); $this->data['user'] = $this->session->userdata('user_name'); }\n${REMOVE}`), 'no'],
  ['a check in the page', controller('Orders', REMOVE.replace('{ ', `{ ${ASK} `)), 'yes'],
  ['a check in the class it is built on', { ...controller('Orders', REMOVE, 'MY_Controller'), [`${APP}core/MY_Controller.php`]: `<?php\nclass MY_Controller extends CI_Controller {\n    public function __construct() { parent::__construct(); $this->ask(); }\n    protected function ask() { ${ASK} }\n}\n` }, 'yes'],
  ['its own constructor calls that of the class it is built on', { ...controller('Orders', `    public function __construct() { parent::__construct(); $this->load->helper('url'); }\n${REMOVE}`, 'Members_Controller'), [`${APP}core/MY_Controller.php`]: `<?php\nclass Members_Controller extends CI_Controller {\n    public function __construct() { parent::__construct(); ${ASK} }\n}\n` }, 'yes'],
  ['a check by a library', { ...controller('Orders', `    public function __construct() { parent::__construct(); $this->load->library('gate'); $this->gate->enter(); }\n${REMOVE}`), [`${APP}libraries/Gate.php`]: "<?php\nclass Gate {\n    public function enter() { $CI = &get_instance(); if (empty($CI->session->userdata('user_id'))) { redirect('auth/login'); } }\n}\n" }, 'yes'],
  ['a check by a library that is not here', controller('Orders', `    public function __construct() { parent::__construct(); $this->load->library('ion_auth'); if (!$this->ion_auth->logged_in()) { redirect('auth/login'); } }\n${REMOVE}`), 'yes'],
  ['a check by a helper', { ...controller('Orders', `    public function __construct() { parent::__construct(); only_members(); }\n${REMOVE}`), [`${APP}helpers/members_helper.php`]: "<?php\nfunction only_members() { $ci = get_instance(); if (!$ci->session->userdata('user_id')) { redirect('auth/login'); } }\n" }, 'yes'],
  ['a check in config/hooks.php', { ...controller('Orders', REMOVE), [`${APP}config/hooks.php`]: "<?php\n$hook['post_controller_constructor'][] = array('class' => 'Entry', 'function' => 'check', 'filename' => 'Entry.php', 'filepath' => 'hooks');\n", [`${APP}hooks/Entry.php`]: "<?php\nclass Entry {\n    public function check() { $CI = &get_instance(); if (!$CI->session->userdata('user_id') && $CI->router->class !== 'auth') { redirect('auth/login'); } }\n}\n" }, 'unknown'],
];

for (const [name, files, login] of THREE) {
  test(`CodeIgniter 3: ${name}`, async () => {
    const found = await look({ ...LOGIN, ...MODEL, ...files });
    assert.ok(found.addresses.includes(`ALL /orders/delete/{id} ${login}`), String(found.addresses));
    assert.deepEqual(found.about.filter((x) => x.startsWith('no-login-check')), login === 'yes' ? [] : [`no-login-check ${login === 'no' ? 'likely' : 'potential'} ALL /orders/delete/{id}`]);
  });
}

test('CodeIgniter 3: every public method is a page, in folders and modules too', async () => {
  const { addresses } = await look({
    ...LOGIN,
    ...controller('admin/Reports', "    public function index() { $this->load->view('reports'); }\n    public function _helper() {}\n    protected function hidden() {}\n    public function nightly() { if (!$this->input->is_cli_request()) { show_404(); } $this->db->truncate('reports'); }\n    public function month($year, $month = 1) { $this->load->view('month'); }"),
    [`${APP}modules/shop/controllers/Shop.php`]: "<?php\nclass Shop extends MX_Controller {\n    public function items() { $this->load->view('items'); }\n}\n",
    [`${APP}controllers/api/Notes.php`]: "<?php\nclass Notes extends REST_Controller {\n    public function list_get() { $this->response([]); }\n    public function item_delete($id) { $this->db->delete('notes', ['id' => $id]); }\n    public function helper() {}\n}\n",
  });
  assert.deepEqual(addresses, ['ALL /admin/reports no', 'ALL /admin/reports/month/{year}/{month} no', 'DELETE /api/notes/item/{id} no', 'GET /api/notes/list no', 'ALL /auth/login public', 'ALL /auth/logout public', 'ALL /shop/items no']);
});

test('CodeIgniter 3: what everybody may send, and what only the staff should', async () => {
  const send = async (table) => (await look({ ...LOGIN, ...controller('Site', `    public function send() { $this->db->insert('${table}', ['text' => $this->input->post('text')]); redirect('site'); }`) })).about;
  assert.deepEqual(await send('messages'), []);
  assert.deepEqual(await send('products'), ['no-login-check likely ALL /site/send']);
  assert.deepEqual(await send('orders'), ['no-login-check potential ALL /site/send']);
  const cart = await look({ ...LOGIN, ...controller('Shop', "    public function add($id) { $this->cart->insert(['id' => $id, 'qty' => 1]); redirect('shop'); }\n    public function empty_it() { $this->cart->destroy(); $this->session->unset_userdata('cart'); }") });
  assert.deepEqual(cart.about, []);
  const sql = await look({ ...LOGIN, ...controller('Orders', "    public function wipe() { $this->db->query('DELETE FROM orders WHERE paid = 0'); }") });
  assert.deepEqual(sql.about, ['no-login-check likely ALL /orders/wipe']);
});

test('CodeIgniter 3: whose record it is only matters when visitors can make an account', async () => {
  const guarded = (body) => controller('Orders', `    public function __construct() { parent::__construct(); ${ASK} }\n    public function delete($id) { ${body} redirect('orders'); }`);
  const plain = "$this->db->where('id', $id)->delete('orders');";
  assert.deepEqual((await look({ ...LOGIN, ...guarded(plain) })).about, ['change-by-link likely GET /orders/delete/{id}']);
  assert.deepEqual((await look({ ...LOGIN, ...REGISTER, ...guarded(plain) })).about, ['change-by-link likely GET /orders/delete/{id}', 'no-owner-check likely ALL /orders/delete/{id}']);
  assert.deepEqual((await look({ ...LOGIN, ...REGISTER, ...guarded("$this->db->where('id', $id)->where('user_id', $this->session->userdata('user_id'))->delete('orders');") })).about, ['change-by-link likely GET /orders/delete/{id}']);
  const posted = await look({ ...LOGIN, ...guarded(`if ($this->input->method() !== 'post') { show_404(); } ${plain}`) });
  assert.deepEqual(posted.about, []);
});

test('CodeIgniter 3: pages for the staff that every member can open', async () => {
  const admin = (ask) => look({ ...LOGIN, ...REGISTER, ...controller('admin/Users', `    public function __construct() { parent::__construct(); ${ask} }\n    public function remove() { $this->db->delete('users', ['id' => $this->input->post('id')]); }`) });
  assert.deepEqual((await admin(ASK)).about, ['admin-no-role-check likely ALL /admin/users/remove']);
  assert.deepEqual((await admin("if ($this->session->userdata('role') !== 'admin') { redirect('auth/login'); }")).about, []);
});

const four = (routes, { filters = '', methods = "    public function delete($id) { (new OrderModel())->delete($id); return redirect()->to('/orders'); }", more = {} } = {}) => ({
  'composer.json': '{"require":{"codeigniter4/framework":"^4.6"}}',
  'app/Config/Routes.php': `<?php\nuse CodeIgniter\\Router\\RouteCollection;\n/** @var RouteCollection $routes */\n$routes->match(['GET', 'POST'], 'login', 'Auth::login');\n${routes}\n`,
  'app/Config/Filters.php': `<?php\nnamespace Config;\nuse CodeIgniter\\Config\\Filters as BaseFilters;\nclass Filters extends BaseFilters {\n    public array $aliases = ['csrf' => CSRF::class, 'members' => \\App\\Filters\\Members::class, 'throttle' => \\App\\Filters\\Throttle::class];\n${filters}\n}\n`,
  'app/Filters/Members.php': "<?php\nnamespace App\\Filters;\nclass Members implements FilterInterface {\n    public function before(RequestInterface $request, $arguments = null) { if (!session()->get('user_id')) { return redirect()->to('/login'); } }\n}\n",
  'app/Controllers/Auth.php': "<?php\nnamespace App\\Controllers;\nclass Auth extends BaseController {\n    public function login() { if (password_verify($this->request->getPost('password'), $this->users->first()['password'])) { session()->set('user_id', 1); } return view('login'); }\n}\n",
  'app/Controllers/Orders.php': `<?php\nnamespace App\\Controllers;\nuse App\\Models\\OrderModel;\nclass Orders extends BaseController {\n${methods}\n}\n`,
  'app/Models/OrderModel.php': "<?php\nnamespace App\\Models;\nclass OrderModel extends Model { protected $table = 'orders'; }\n", ...more,
});

test('CodeIgniter 4: checks at an address, around a group and in Filters.php', async () => {
  const globals = (list) => `    public array $globals = ['before' => [${list}], 'after' => ['toolbar']];`;
  const answers = [
    [four("$routes->post('orders/delete/(:num)', 'Orders::delete/$1');"), 'no'],
    [four("$routes->post('orders/delete/(:num)', 'Orders::delete/$1', ['filter' => 'members']);"), 'yes'],
    [four("$routes->post('orders/delete/(:num)', [Orders::class, 'delete'], ['filter' => 'throttle']);"), 'no'],
    [four("$routes->group('orders', ['filter' => 'members'], static function ($routes) { $routes->post('delete/(:num)', 'Orders::delete/$1'); });"), 'yes'],
    [four("$routes->group('orders', static function ($routes) { $routes->post('delete/(:num)', 'Orders::delete/$1'); });"), 'no'],
    [four("$routes->post('orders/delete/(:num)', 'Orders::delete/$1');", { filters: globals("'csrf', 'members' => ['except' => ['login', 'register/*']]") }), 'yes'],
    [four("$routes->post('orders/delete/(:num)', 'Orders::delete/$1');", { filters: globals("'members' => ['except' => ['login', 'orders/*']]") }), 'no'],
    [four("$routes->post('orders/delete/(:num)', 'Orders::delete/$1');", { filters: globals("'members' => ['except' => ['shops/*/delete']]") }), 'yes'],
    [four("$routes->post('orders/delete/(:num)', 'Orders::delete/$1');", { filters: "    public array $filters = ['members' => ['before' => ['orders/*']]];" }), 'yes'],
    [four("$routes->post('orders/delete/(:num)', 'Orders::delete/$1');", { filters: "    public array $filters = ['members' => ['before' => ['account/*']]];" }), 'no'],
    [four("$routes->post('orders/delete/(:num)', 'Orders::delete/$1');", { methods: "    public function delete($id) { if (!session()->get('user_id')) { return redirect()->to('/login'); } (new OrderModel())->delete($id); }" }), 'yes'],
  ];
  for (const [files, login] of answers) {
    const found = await look(files);
    const what = `${files['app/Config/Routes.php']} ${files['app/Config/Filters.php']}`;
    assert.ok(found.addresses.includes(`POST /orders/delete/{id} ${login}`), `${what} ${found.addresses}`);
    assert.deepEqual(found.about.filter((x) => x.startsWith('no-login-check')), login === 'no' ? ['no-login-check likely POST /orders/delete/{id}'] : [], what);
  }
});

test('CodeIgniter 4: with automatic addresses, methods that nobody listed can be opened too', async () => {
  const files = four("$routes->get('orders', 'Orders::index');\n$routes->setAutoRoute(true);", { methods: "    public function index() { return view('orders'); }\n    public function delete($id) { model('OrderModel')->delete($id); }" });
  const found = await look(files);
  assert.deepEqual(found.addresses, ['ALL /auth/login public', 'GET /login public', 'POST /login public', 'GET /orders no', 'ALL /orders/delete/{id} no'].filter((x) => found.addresses.includes(x)));
  assert.ok(found.addresses.includes('ALL /orders/delete/{id} no'), String(found.addresses));
  const off = await look(four("$routes->get('orders', 'Orders::index');", { methods: "    public function index() { return view('orders'); }\n    public function delete($id) { model('OrderModel')->delete($id); }" }));
  assert.equal(off.addresses.some((x) => x.includes('delete')), false);
});
