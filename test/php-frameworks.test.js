// The addresses of apps made with Symfony, API Platform, Slim and Lumen, and who may open them.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CODE_CHECKS } from '../src/checks/index.js';
import { phpClasses } from '../src/checks/code/php-classes.js';
import { runChecks } from '../src/engine/scan.js';
import { makeProject } from './helpers.js';

async function look(files) {
  const project = makeProject(files, { pkg: null });
  const { hits, notes } = await runChecks(CODE_CHECKS, project, { project, online: false });
  assert.deepEqual(notes.filter((n) => /stopped|could not be read/.test(n.text ?? '')), []);
  const about = hits.filter((h) => /^(?:no-login-check|no-owner-check|admin-no-role-check)$/.test(h.rule)).map((h) => `${h.rule} ${h.certainty} ${/[A-Z]+ \/[^ .,]*/.exec(h.note ?? '')?.[0]}`);
  return { addresses: (project.endpoints ?? []).map((e) => `${e.method} ${e.path} ${e.login}`), about: about.sort(), hits, project };
}

const SYMFONY = { 'composer.json': '{"require":{"symfony/framework-bundle":"^8.0","symfony/security-bundle":"^8.0"}}' };
const USES = 'use Symfony\\Component\\Routing\\Attribute\\Route;\nuse Symfony\\Component\\Security\\Http\\Attribute\\IsGranted;\n';
const LOGIN = { 'src/Controller/SecurityController.php': `<?php\nnamespace App\\Controller;\n${USES}class SecurityController extends AbstractController {\n    #[Route('/login', name: 'app_login')]\n    public function login(AuthenticationUtils $utils): Response { return $this->render('login.html.twig', ['error' => $utils->getLastAuthenticationError()]); }\n}\n` };
const REMOVE = '$em->remove($em->find(Order::class, $id)); $em->flush(); return new Response();';
const orders = ({ top = '', above = '', route = "#[Route('/orders/{id}', name: 'order_delete', methods: ['DELETE'])]", params = 'int $id, EntityManagerInterface $em', body = REMOVE } = {}) => ({
  ...SYMFONY, ...LOGIN,
  'src/Controller/OrderController.php': `<?php\nnamespace App\\Controller;\n${USES}${top}\nclass OrderController extends AbstractController {\n    ${above}\n    ${route}\n    public function delete(${params}): Response { ${body} }\n}\n`,
});
const security = (rules, more = '') => ({ 'config/packages/security.yaml': `security:\n  firewalls:\n    dev: { pattern: ^/(_(profiler|wdt)|css|images|js)/, security: false }\n    main: { lazy: true, form_login: { login_path: app_login } }\n${more}  access_control:\n${rules.map((r) => `    - ${r}\n`).join('')}` });
const OWNED = "$order = $em->find(Order::class, $id); $this->denyAccessUnlessGranted('EDIT', $order); $em->remove($order); $em->flush(); return new Response();";

const SYMFONY_APPS = [
  ['no check at all', orders(), 'no', ['no-login-check likely DELETE /orders/{id}']],
  ['a check above the class', orders({ top: "#[IsGranted('ROLE_USER')]", body: OWNED }), 'yes', []],
  ['a check above the method', orders({ above: "#[IsGranted('ROLE_USER')]", body: OWNED }), 'yes', []],
  ['a login, but every order can be named', orders({ above: "#[IsGranted('ROLE_USER')]" }), 'yes', ['no-owner-check likely DELETE /orders/{id}']],
  ['a check of the record above the method', orders({ above: "#[IsGranted('DELETE', subject: 'order')]", params: 'Order $order, EntityManagerInterface $em', body: '$em->remove($order); $em->flush(); return new Response();' }), 'yes', []],
  ['a check in the code', orders({ body: `$this->denyAccessUnlessGranted('ROLE_USER'); ${OWNED}` }), 'yes', []],
  ['a rule in security.yaml', { ...orders({ body: OWNED }), ...security(['{ path: ^/login, roles: PUBLIC_ACCESS }', '{ path: ^/, roles: ROLE_USER }']) }, 'yes', []],
  ['a rule in security.yaml for other pages', { ...orders(), ...security(['{ path: ^/account, roles: ROLE_USER }']) }, 'no', ['no-login-check likely DELETE /orders/{id}']],
  ['a rule in security.yaml for another method', { ...orders(), ...security(['{ path: ^/orders, roles: ROLE_USER, methods: [GET] }']) }, 'no', ['no-login-check likely DELETE /orders/{id}']],
  ['the older way, in the comment', orders({ route: '/**\n     * Removes an order.\n     *\n     * @Route("/orders/{id<\\d+>}", name="order_delete", methods={"DELETE"})\n     * @IsGranted("ROLE_USER")\n     */', body: OWNED }), 'yes', []],
  ['the older way without a check', orders({ route: '/**\n     * @Route("/orders/{id}", name="order_delete")\n     * @Method("DELETE")\n     */' }), 'no', ['no-login-check likely DELETE /orders/{id}']],
  ['a manager may remove every order', orders({ above: "#[IsGranted('ROLE_MANAGER')]" }), 'yes', []],
];

for (const [name, files, login, about] of SYMFONY_APPS) {
  test(`Symfony: ${name}`, async () => {
    const found = await look(files);
    assert.ok(found.addresses.includes(`DELETE /orders/{id} ${login}`), String(found.addresses));
    assert.deepEqual(found.about, about);
  });
}

test('Symfony: paths come from the class, from config/routes.yaml and from several routes on one method', async () => {
  const { addresses } = await look({
    ...SYMFONY, ...LOGIN,
    'config/routes.yaml': 'controllers:\n    resource: { path: ../src/Controller/Api/, namespace: App\\Controller\\Api }\n    type: attribute\n    prefix: /api\n',
    'src/Controller/Api/NoteController.php': `<?php\nnamespace App\\Controller\\Api;\n${USES}use Symfony\\Component\\HttpFoundation\\Request;\n#[Route('/notes', name: 'note_')]\nfinal class NoteController extends AbstractController {\n    #[Route('', name: 'list', methods: 'GET')]\n    #[Route('/page/{page<\\d+>?1}', name: 'page', methods: 'GET')]\n    public function list(): Response { return $this->json([]); }\n    #[Route(path: ['en' => '/new', 'nl' => '/nieuw'], name: 'new', methods: [Request::METHOD_POST])]\n    public function new(Request $request, EntityManagerInterface $em): Response { $em->persist(new Note($request->getPayload()->get('text'))); $em->flush(); return $this->json([]); }\n}\n`,
    'src/Controller/ExportController.php': `<?php\nnamespace App\\Controller;\n${USES}#[Route('/export', methods: ['POST'])]\nfinal class ExportController { public function __construct(private Exporter $exporter) {} public function __invoke(): Response { return $this->exporter->run(); } }\n`,
  });
  assert.deepEqual(addresses, ['GET /api/notes no', 'POST /api/notes/new no', 'GET /api/notes/page/{page} no', 'POST /export no', 'ALL /login public']);
});

test('Symfony: pages for the staff that everybody with an account can open', async () => {
  const admin = (check) => look({ ...SYMFONY, ...LOGIN, 'src/Controller/Admin/UserController.php': `<?php\nnamespace App\\Controller\\Admin;\n${USES}#[IsGranted(${check})]\n#[Route('/admin/users')]\nclass UserController extends AbstractController {\n    #[Route('/{id}', methods: ['DELETE'])]\n    public function delete(User $user, EntityManagerInterface $em): Response { $em->remove($user); $em->flush(); return new Response(); }\n}\n` });
  assert.deepEqual((await admin("'ROLE_USER'")).about, ['admin-no-role-check likely DELETE /admin/users/{id}']);
  assert.deepEqual((await admin("'ROLE_ADMIN'")).about, []);
  assert.deepEqual((await admin('User::ROLE_ADMIN')).about, []);
});

test('Symfony: a page for every method only counts as a change when its code changes something', async () => {
  const page = (body) => look(orders({ route: "#[Route('/orders/{id}/note', name: 'order_note')]", body }));
  assert.deepEqual((await page("return $this->render('note.html.twig');")).about, []);
  assert.deepEqual((await page(REMOVE)).about, ['no-login-check likely ALL /orders/{id}/note']);
});

test('Symfony: a rule that is too hard to judge does not lead to a finding', async () => {
  const found = await look({ ...orders(), ...security(['{ path: "^/(?!(public|login))(.*)+$", roles: ROLE_USER }']) });
  assert.equal(found.about.some((x) => x.includes(' likely ')), false, String(found.about));
  const broken = await look({ ...orders(), 'config/packages/security.yaml': 'security: [1, {', 'config/routes.yaml': '- 1\n- { resource: 3 }\n' });
  assert.deepEqual(broken.about, ['no-login-check likely DELETE /orders/{id}']);
});

const resource = (attribute, more = '') => ({
  'composer.json': '{"require":{"symfony/framework-bundle":"^8.0","api-platform/symfony":"^4.0"}}', ...LOGIN,
  'config/routes/api_platform.yaml': 'api_platform:\n    resource: .\n    type: api_platform\n    prefix: /api\n',
  'src/Entity/OrderLine.php': `<?php\nnamespace App\\Entity;\nuse ApiPlatform\\Metadata\\ApiResource;\nuse ApiPlatform\\Metadata\\{Get, Post, Delete};\n${attribute}\n#[ORM\\Entity]\nclass OrderLine { public ?int $id = null; }\n`, ...more,
});

test('API Platform: records that anyone can change', async () => {
  const open = await look(resource('#[ApiResource]'));
  assert.deepEqual(open.addresses, ['GET /api/order_lines no', 'POST /api/order_lines no', 'DELETE /api/order_lines/{id} no', 'GET /api/order_lines/{id} no', 'PATCH /api/order_lines/{id} no', 'ALL /login public']);
  assert.equal(open.about.filter((x) => x.startsWith('no-login-check likely')).length, 3);
  const closed = await look(resource('#[ApiResource(security: "is_granted(\'ROLE_USER\') and object.owner == user")]'));
  assert.deepEqual(closed.about, []);
  const some = await look(resource('#[ApiResource(operations: [new Get(), new Post(security: "is_granted(\'ROLE_USER\')"), new Delete(uriTemplate: \'/lines/{id}/remove\')])]'));
  assert.deepEqual(some.addresses, ['DELETE /api/lines/{id}/remove no', 'POST /api/order_lines yes', 'GET /api/order_lines/{id} no', 'ALL /login public']);
  assert.deepEqual(some.about, ['no-login-check likely DELETE /api/lines/{id}/remove']);
  const older = await look(resource('/**\n * @ApiResource(\n *     collectionOperations={"get", "post"={"security"="is_granted(\'ROLE_USER\')"}},\n *     itemOperations={"get", "delete"={"security"="is_granted(\'ROLE_ADMIN\')"}},\n * )\n */'));
  assert.deepEqual(older.addresses, ['GET /api/order_lines no', 'POST /api/order_lines yes', 'DELETE /api/order_lines/{id} yes', 'GET /api/order_lines/{id} no', 'ALL /login public']);
  const byRule = await look(resource('#[ApiResource]', security(['{ path: ^/api, roles: ROLE_USER }'])));
  assert.equal(byRule.about.some((x) => x.startsWith('no-login-check')), false);
});

const SLIM = { 'composer.json': '{"require":{"slim/slim":"^4.0"}}' };
const AUTH = { 'src/Middleware/Members.php': "<?php\nnamespace App\\Middleware;\nfinal class Members { public function __invoke($request, $handler) { $user = JWT::decode($request->getHeaderLine('Authorization'), $this->key); if (!$user) { return (new Response())->withStatus(401); } return $handler->handle($request->withAttribute('user', $user)); } }\n" };
const ACTIONS = { 'src/Controller/OrderController.php': "<?php\nnamespace App\\Controller;\nfinal class OrderController { public function __construct(private PDO $db) {} public function remove($request, $response, $args) { $this->db->prepare('DELETE FROM orders WHERE id = ?')->execute([$args['id']]); return $response; } }\n" };
const slim = (lines, more = {}) => ({ ...SLIM, ...AUTH, ...ACTIONS, ...more, 'public/index.php': `<?php\nuse App\\Controller\\OrderController;\nuse App\\Middleware\\Members;\nuse Slim\\Factory\\AppFactory;\nuse Slim\\Routing\\RouteCollectorProxy;\n$app = AppFactory::create();\n$app->post('/login', function ($request, $response) { return $response; });\n${lines}\n$app->run();\n` });

test('Slim: checks that are added to an address, to a group or to the whole app', async () => {
  const answers = [
    ["$app->delete('/orders/{id:[0-9]+}', [OrderController::class, 'remove']);", 'no'],
    ["$app->delete('/orders/{id}', OrderController::class . ':remove')->add(new Members());", 'yes'],
    ["$app->delete('/orders/{id}', [OrderController::class, 'remove'])->add(Members::class);", 'yes'],
    ["$app->delete('/orders/{id}', [OrderController::class, 'remove'])->add(new Timing());", 'no'],
    ["$app->group('/orders', function (RouteCollectorProxy $group): void { $group->delete('/{id}', [OrderController::class, 'remove']); })->add(new Members());", 'yes'],
    ["$app->group('/orders', function (RouteCollectorProxy $group) { $group->delete('/{id}', [OrderController::class, 'remove']); });", 'no'],
    ["$app->add(new Members());\n$app->delete('/orders/{id}', [OrderController::class, 'remove']);", 'yes'],
    ["$app->add(new Tuupola\\Middleware\\JwtAuthentication(['path' => ['/orders'], 'ignore' => ['/login'], 'secret' => getenv('K')]));\n$app->delete('/orders/{id}', [OrderController::class, 'remove']);", 'yes'],
    ["$app->add(new Tuupola\\Middleware\\JwtAuthentication(['path' => ['/account'], 'secret' => getenv('K')]));\n$app->delete('/orders/{id}', [OrderController::class, 'remove']);", 'no'],
    ["$app->delete('/orders/{id}', function ($request, $response, $args) { $user = $request->getAttribute('user'); $this->get('db')->prepare('DELETE FROM orders WHERE id = ? AND user_id = ?')->execute([$args['id'], $user['id']]); return $response; });", 'yes'],
  ];
  for (const [lines, login] of answers) {
    const found = await look(slim(lines));
    assert.ok(found.addresses.includes(`DELETE /orders/{id} ${login}`), `${lines} ${found.addresses}`);
    assert.equal(found.about.includes('no-login-check likely DELETE /orders/{id}'), login === 'no', lines);
  }
  const lost = await look(slim("$app->map(['GET', 'POST', 'PUT', 'DELETE', 'PATCH'], '/{routes:.+}', function ($request, $response) { throw new HttpNotFoundException($request); });"));
  assert.deepEqual(lost.about, []);
});

const lumen = (lines, start = '') => ({
  'composer.json': '{"require":{"laravel/lumen-framework":"^10.0"}}', 'bootstrap/app.php': `<?php\n$app = new Laravel\\Lumen\\Application(dirname(__DIR__));\n${start}\nreturn $app;\n`,
  'routes/web.php': `<?php\n$router->post('login', 'AuthController@login');\n${lines}\n`,
  'app/Http/Middleware/Members.php': "<?php\nnamespace App\\Http\\Middleware;\nclass Members { public function handle($request, Closure $next) { if (Auth::guest()) { return response('Unauthorized.', 401); } return $next($request); } }\n",
  'app/Http/Controllers/OrderController.php': "<?php\nnamespace App\\Http\\Controllers;\nclass OrderController extends Controller { public function destroy($id) { Order::findOrFail($id)->delete(); return response('', 204); } }\n",
});

test('Lumen: checks that are named in a group, at an address or in bootstrap/app.php', async () => {
  const answers = [
    ["$router->delete('orders/{id}', 'OrderController@destroy');", '', 'no'],
    ["$router->delete('orders/{id}', ['middleware' => 'auth', 'uses' => 'OrderController@destroy']);", '', 'yes'],
    ["$router->group(['prefix' => 'orders', 'middleware' => ['auth:api']], function () use ($router) { $router->delete('{id}', 'OrderController@destroy'); });", '', 'yes'],
    ["$router->group(['prefix' => 'orders'], function () use ($router) { $router->delete('{id}', ['uses' => 'OrderController@destroy']); });", '', 'no'],
    ["$router->delete('orders/{id}', ['middleware' => 'throttle:60', 'uses' => 'OrderController@destroy']);", '', 'no'],
    ["$router->delete('orders/{id}', 'OrderController@destroy');", '$app->middleware([App\\Http\\Middleware\\Members::class]);', 'yes'],
  ];
  for (const [lines, start, login] of answers) {
    const found = await look(lumen(lines, start));
    assert.ok(found.addresses.includes(`DELETE /orders/{id} ${login}`), `${lines} ${found.addresses}`);
    assert.equal(found.about.some((x) => x.startsWith('no-login-check')), login === 'no', lines);
  }
});

test('Laravel: a check with a name of its own is followed to its class', async () => {
  const laravel = (body) => look({
    'composer.json': '{"require":{"laravel/framework":"^12.0"}}',
    'routes/web.php': "<?php\nRoute::post('/login', [LoginController::class, 'login']);\nRoute::middleware('company.staff')->delete('/orders/{id}', [App\\Http\\Controllers\\OrderController::class, 'destroy']);\n",
    'bootstrap/app.php': "<?php\nreturn Application::configure()->withMiddleware(function ($middleware) { $middleware->alias(['company.staff' => \\App\\Http\\Middleware\\Company::class]); })->create();\n",
    'app/Http/Middleware/Company.php': `<?php\nnamespace App\\Http\\Middleware;\nclass Company { public function handle($request, $next) { ${body} return $next($request); } }\n`,
    'app/Http/Controllers/OrderController.php': "<?php\nnamespace App\\Http\\Controllers;\nclass OrderController extends Controller { public function destroy($id) { Order::findOrFail($id)->delete(); return back(); } }\n",
  });
  assert.deepEqual((await laravel('if (!$request->user()) { abort(403); }')).about.filter((x) => x.startsWith('no-login')), []);
  assert.deepEqual((await laravel("app()->setLocale('en');")).about, ['no-login-check likely DELETE /orders/{id}']);
});

test('PHP: a class is found by its name, its imports and its folder', () => {
  const file = (space, body, uses = '') => `<?php\nnamespace ${space};\n${uses}\n${body}\n`;
  const project = makeProject({
    'src/Admin/OrderService.php': file('App\\Admin', 'class OrderService { public function place() { return 1; } }'),
    'src/Shop/OrderService.php': file('App\\Shop', 'final class OrderService extends Base { use Checks; #[Pure]\n    public function place(int $id): bool { return $this->check($id); } }'),
    'src/Shop/Base.php': file('App\\Shop', 'abstract class Base { protected function log(string $text): void {} }'),
    'src/Shop/Checks.php': file('App\\Shop', 'trait Checks { private function check(int $id): bool { $this->log("x"); return true; } }'),
    'src/Web/Orders.php': file('App\\Web', 'class Orders { public function __construct(private readonly OrderService $orders) {}\n    #[Route("/a", methods: ["POST"])]\n    public function store() { $this->orders->place(1); }\n    protected function shop(): Shop { return $this->x; }\n    public function all() { $this->shop()->list(); } }', 'use App\\Shop\\OrderService;\nuse App\\Web\\Shop;'),
    'src/Web/Shop.php': file('App\\Web', 'class Shop { public function list() {} }'),
  }, { pkg: null });
  const php = phpClasses(project);
  const web = php.find('App\\Web\\Orders');
  assert.deepEqual(web.methods.map((m) => `${m.name} ${m.isPublic} ${m.notes.map((n) => n.name)}`), ['__construct true ', 'store true Route', 'shop false ', 'all true ']);
  assert.equal(php.classOf('orders', php.methodOf(web, 'store'), web).info.file.path, 'src/Shop/OrderService.php');
  assert.deepEqual(php.calledBy(php.methodOf(web, 'store')).map((m) => m.name), ['place', 'check']);
  assert.deepEqual(php.calledBy(php.methodOf(web, 'store'), { depth: 5 }).map((m) => m.name), ['place', 'check', 'log']);
  assert.deepEqual(php.calledBy(php.methodOf(web, 'all')).map((m) => m.name), ['shop', 'list']);
  assert.equal(php.find('Missing'), null);
  assert.equal(php.find('constructor'), null);
});
