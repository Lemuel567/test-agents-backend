// The addresses of Java, Kotlin, C#, Go, Ruby and Laravel apps, and what stands in front of them.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import api from '../src/checks/project/api.js';
import { readApp } from '../src/checks/code/index.js';
import { makeProject, runCheck } from './helpers.js';

const app = (files) => makeProject(files, { pkg: null });
const listOf = (files) => readApp(app(files)).routes.map((r) => `${r.method} ${r.path}${r.guards.length ? ` [${r.guards.join(', ')}]` : ''}${r.isOpen ? ' (open)' : ''}`);
const findings = async (files) => (await runCheck(api, app(files))).map((h) => `${h.rule}: ${h.note ?? ''}`);

const SPRING = {
  'pom.xml': '<project><dependencies><dependency><artifactId>spring-boot-starter-security</artifactId></dependency></dependencies></project>',
  'src/main/java/shop/Safety.java': `package shop;
@Configuration
public class Safety {
  @Bean SecurityFilterChain chain(HttpSecurity http) throws Exception {
    return http.authorizeHttpRequests(a -> a
      .requestMatchers("/login", "/public/**").permitAll()
      .requestMatchers("/admin/**").hasRole("ADMIN")
      .requestMatchers(HttpMethod.DELETE, "/orders/*").permitAll()
      .anyRequest().authenticated()).build();
  }
}
`,
  'src/main/java/shop/OrderController.java': `package shop;
@RestController
@RequestMapping("/orders")
public class OrderController {
  private final OrderRepository orders;
  @GetMapping public List<Order> mine(Principal me) { return orders.findByOwner(me.getName()); }
  @GetMapping("/{id}") public Order one(@PathVariable Long id) { return orders.findById(id).orElseThrow(); }
  @DeleteMapping("/{id}") public void remove(@PathVariable Long id) { orders.deleteById(id); }
  @PutMapping("/{id}") public Order change(@PathVariable Long id, @RequestBody OrderForm form) { return orders.save(form.toOrder(id)); }
  @PreAuthorize("hasRole('ADMIN')") @PostMapping(path = {"/import", "/load"}) public void load() { orders.saveAll(read()); }
}
`,
};

test('Spring: prefixes, several paths, the rules of the security settings', async () => {
  assert.deepEqual(listOf(SPRING), [
    'GET /orders [login check]',
    'GET /orders/{id} [login check]',
    'DELETE /orders/{id} (open)',
    'PUT /orders/{id} [login check]',
    "POST /orders/import [PreAuthorize('hasRole('ADMIN')'), login check]",
    "POST /orders/load [PreAuthorize('hasRole('ADMIN')'), login check]",
  ]);
  const found = await findings(SPRING);
  assert.ok(found.includes('no-login-check: DELETE /orders/{id}'), String(found));
  assert.ok(found.includes('no-owner-check: GET /orders/{id}'), String(found));
  assert.ok(found.includes('no-owner-check: PUT /orders/{id}'), String(found));
  assert.ok(!found.some((f) => f.endsWith('GET /orders') || f.includes('import')), String(found));
});

test('servlets: addresses in notes and in web.xml', () => {
  assert.deepEqual(listOf({
    'src/main/java/shop/A.java': '@WebServlet(urlPatterns = {"/a", "/b"})\npublic class A extends HttpServlet {\n  protected void doGet(HttpServletRequest q, HttpServletResponse s) { }\n}\n',
    'src/main/java/shop/B.java': 'public class B extends HttpServlet {\n  protected void doPost(HttpServletRequest q, HttpServletResponse s) { }\n}\n',
    'src/main/webapp/WEB-INF/web.xml': '<web-app><servlet><servlet-name>b</servlet-name><servlet-class>shop.B</servlet-class></servlet><servlet-mapping><servlet-name>b</servlet-name><url-pattern>/buy</url-pattern></servlet-mapping></web-app>',
  }).sort(), ['GET /a', 'GET /b', 'POST /buy']);
});

test('Ktor: routes inside each other', () => {
  assert.deepEqual(listOf({ 'src/main/kotlin/App.kt': `import io.ktor.server.routing.*

fun Application.module() {
  routing {
    get("/") { call.respondText("hello") }
    route("/orders") {
      authenticate("jwt") {
        post { orders.add(call.receive()) }
        delete("/{id}") { orders.remove(call.parameters["id"]) }
      }
    }
  }
}
` }).filter((r) => !r.startsWith('POST')), ['GET /', 'DELETE /orders/{id} [authenticate]']);
});

const DOTNET = {
  'Controllers/OrdersController.cs': `[ApiController]
[Route("api/[controller]")]
[Authorize]
public class OrdersController : ControllerBase {
  private readonly ShopContext _context;
  [HttpGet] public IActionResult Mine() { return Ok(_context.Orders.Where(o => o.UserId == User.GetId()).Take(10)); }
  [HttpGet("{id}")] public async Task<IActionResult> One(int id) { return Ok(await _context.Orders.FindAsync(id)); }
  [HttpDelete("{id}")] [AllowAnonymous] public IActionResult Remove(int id) { _context.Orders.Remove(new Order { Id = id }); _context.SaveChanges(); return Ok(); }
  [HttpPost] [Authorize(Roles = "Admin")] public IActionResult Add(OrderForm form) { _context.Orders.Add(form.ToOrder()); _context.SaveChanges(); return Ok(); }
}
`,
  'Program.cs': `var app = builder.Build();
app.MapGet("/health", () => "ok");
var admin = app.MapGroup("/admin").RequireAuthorization("admins");
admin.MapDelete("/users/{id}", async (int id, ShopContext db) => { db.Users.Remove(await db.Users.FindAsync(id)); await db.SaveChangesAsync(); });
app.MapPost("/notes", async (Note note, ShopContext db) => { db.Notes.Add(note); await db.SaveChangesAsync(); });
app.Run();
`,
};

test('ASP.NET: controllers and addresses that are mapped by hand', async () => {
  assert.deepEqual(listOf(DOTNET), [
    'GET /api/Orders [Authorize]',
    'GET /api/Orders/{id} [Authorize]',
    'DELETE /api/Orders/{id} (open)',
    "POST /api/Orders [Authorize, Authorize(Roles='Admin')]",
    'GET /health',
    'DELETE /admin/users/{id} [RequireAuthorization("admins")]',
    'POST /notes',
  ]);
  const found = await findings(DOTNET);
  assert.ok(found.includes('no-login-check: POST /notes'), String(found));
  assert.ok(found.includes('no-owner-check: GET /api/Orders/{id}'), String(found));
  assert.ok(!found.some((f) => /health|GET \/api\/Orders$|POST \/api/.test(f)), String(found));
});

test('Go: net/http, gin, chi, echo and gorilla', () => {
  assert.deepEqual(listOf({ 'main.go': `package main

func main() {
	mux := http.NewServeMux()
	mux.HandleFunc("GET /items", items)
	mux.Handle("DELETE /items/{id}", requireLogin(http.HandlerFunc(remove)))
	http.ListenAndServe(":8080", mux)
}
func items(w http.ResponseWriter, r *http.Request) {}
func remove(w http.ResponseWriter, r *http.Request) { db.Exec("DELETE FROM items WHERE id = $1", r.PathValue("id")) }
` }), ['GET /items', 'DELETE /items/{id} [requireLogin]']);

  assert.deepEqual(listOf({
    'main.go': `package main

func main() {
	r := gin.Default()
	v1 := r.Group("/api/v1")
	v1.GET("/items", items)
	users.Register(v1.Group("/users", AuthRequired()))
	r.Run()
}
func items(c *gin.Context) {}
func AuthRequired() gin.HandlerFunc { return nil }
`,
    'users/routes.go': `package users

func Register(r *gin.RouterGroup) {
	r.GET("/:id", show)
	r.PUT("/:id", change)
}
func show(c *gin.Context) {}
func change(c *gin.Context) {}
`,
  }), ['GET /api/v1/items', 'GET /api/v1/users/:id [AuthRequired]', 'PUT /api/v1/users/:id [AuthRequired]']);

  assert.deepEqual(listOf({ 'main.go': `package main

func main() {
	r := chi.NewRouter()
	r.Use(middleware.Logger)
	r.Get("/", home)
	r.Route("/admin", func(r chi.Router) {
		r.Use(adminOnly)
		r.Delete("/users/{id}", removeUser)
	})
	r.With(authenticated).Post("/orders", buy)
}
func home(w http.ResponseWriter, r *http.Request) {}
func removeUser(w http.ResponseWriter, r *http.Request) {}
func buy(w http.ResponseWriter, r *http.Request) {}
` }), ['GET /', 'DELETE /admin/users/{id} [adminOnly]', 'POST /orders [authenticated]']);

  assert.deepEqual(listOf({ 'main.go': `package main

func main() {
	r := mux.NewRouter()
	api := r.PathPrefix("/api").Subrouter()
	api.HandleFunc("/items", items).Methods("GET", "POST")
}
func items(w http.ResponseWriter, r *http.Request) {}
` }), ['GET /api/items', 'POST /api/items']);
});

const RAILS = {
  'config/routes.rb': `Rails.application.routes.draw do
  root "pages#home"
  resources :orders, only: [:index, :show, :destroy] do
    member { post :pay }
  end
  namespace :admin do
    resources :users, only: [:destroy]
  end
  post "/login", to: "sessions#create"
end
`,
  'app/controllers/orders_controller.rb': `class OrdersController < ApplicationController
  before_action :authenticate_user!, except: [:destroy]
  def index
    @orders = current_user.orders.limit(20)
  end
  def show
    @order = Order.find(params[:id])
  end
  def destroy
    Order.find(params[:id]).destroy
  end
  def pay
    current_user.orders.find(params[:id]).update(paid: true)
  end
end
`,
  'app/controllers/admin/users_controller.rb': `class Admin::UsersController < ApplicationController
  before_action :authenticate_user!
  def destroy
    User.find(params[:id]).destroy
  end
end
`,
  'app/controllers/sessions_controller.rb': 'class SessionsController < ApplicationController\n  def create\n    user = User.find_by(email: params[:email])\n    session[:user_id] = user.id if user&.authenticate(params[:password])\n  end\nend\n',
};

test('Rails: resources, members, namespaces and checks in controllers', async () => {
  assert.deepEqual(listOf(RAILS), [
    'GET /',
    'GET /orders [authenticate_user!]',
    'GET /orders/:id [authenticate_user!]',
    'DELETE /orders/:id (open)',
    'POST /orders/:id/pay [authenticate_user!]',
    'DELETE /admin/users/:id [authenticate_user!]',
    'POST /login',
  ]);
  const found = await findings(RAILS);
  assert.ok(found.includes('no-login-check: DELETE /orders/:id'), String(found));
  assert.ok(found.includes('no-owner-check: GET /orders/:id'), String(found));
  assert.ok(found.includes('admin-no-role-check: DELETE /admin/users/:id'), String(found));
  assert.ok(found.includes('login-no-rate-limit: POST /login'), String(found));
  assert.ok(!found.some((f) => /pay|GET \/orders$|no-login-check: POST \/login/.test(f)), String(found));
  const limited = await findings({ ...RAILS, 'config/initializers/rack_attack.rb': 'Rack::Attack.throttle("logins", limit: 5, period: 60) { |r| r.ip }\n' });
  assert.ok(!limited.some((f) => f.startsWith('login-no-rate-limit')), String(limited));
});

test('logging out is not deleting something of another person', async () => {
  const app = (path, name, body) => ({
    Gemfile: 'gem "rails"\n',
    'config/routes.rb': `Rails.application.routes.draw do\n  resources :${path}, only: [:destroy]\nend\n`,
    [`app/controllers/${path}_controller.rb`]: `class ${name}Controller < ApplicationController\n  before_action :authenticate_user!\n  def destroy\n    ${body}\n  end\nend\n`,
  });
  assert.ok((await findings(app('orders', 'Orders', 'Order.find(params[:id]).destroy'))).includes('no-owner-check: DELETE /orders/:id'));
  assert.ok(!(await findings(app('sessions', 'Sessions', 'cookies.delete(:auth_token)\n    reset_session'))).includes('no-owner-check: DELETE /sessions/:id'));
});

test('Sinatra: addresses with their own block', () => {
  assert.deepEqual(listOf({ 'app.rb': "require 'sinatra'\n\nget '/items/:id' do\n  Item.find(params[:id]).to_json\nend\n\ndelete '/items/:id' do\n  protected!\n  Item.find(params[:id]).destroy\nend\n" }), ['GET /items/:id', 'DELETE /items/:id [protected!]']);
});

const LARAVEL = {
  'composer.json': '{"require":{"laravel/framework":"^11.0"}}',
  'routes/api.php': `<?php
use App\\Http\\Controllers\\OrderController;
Route::get('/items', [ItemController::class, 'index']);
Route::middleware('auth:sanctum')->group(function () {
    Route::apiResource('orders', OrderController::class)->only(['show', 'destroy']);
});
Route::post('/notes', [NoteController::class, 'store']);
`,
  'app/Http/Controllers/OrderController.php': `<?php
class OrderController extends Controller {
  public function show($id) { return Order::findOrFail($id); }
  public function destroy(Request $request, $id) { return $request->user()->orders()->findOrFail($id)->delete(); }
}
`,
  'app/Http/Controllers/NoteController.php': `<?php
class NoteController extends Controller {
  public function store(Request $request) { return Note::create($request->validate(['text' => 'required'])); }
}
`,
};

test('Laravel: groups, resources and middleware', async () => {
  assert.deepEqual(listOf(LARAVEL), ['GET /api/items', 'GET /api/orders/{id} [auth:sanctum]', 'DELETE /api/orders/{id} [auth:sanctum]', 'POST /api/notes']);
  const found = await findings(LARAVEL);
  assert.ok(found.includes('no-login-check: POST /api/notes'), String(found));
  assert.ok(found.includes('no-owner-check: GET /api/orders/{id}'), String(found));
  assert.ok(!found.some((f) => f.includes('DELETE /api/orders')), String(found));
});

test('Laravel asks the class of a form who may send it', async () => {
  const files = (check) => ({
    ...LARAVEL,
    'routes/api.php': "<?php\nRoute::middleware('auth')->put('/articles/{id}', [ArticleController::class, 'update']);\n",
    'app/Http/Controllers/ArticleController.php': '<?php\nclass ArticleController extends Controller {\n  public function update(UpdateArticle $request, $id) { return Article::findOrFail($id)->update($request->validated()); }\n}\n',
    'app/Http/Requests/UpdateArticle.php': `<?php\nclass UpdateArticle extends FormRequest {\n  public function authorize() { return ${check}; }\n}\n`,
  });
  assert.deepEqual(await findings(files('true')), ['no-owner-check: PUT /api/articles/{id}']);
  assert.deepEqual(await findings(files("Article::find($this->route('id'))->user_id === auth()->id()")), []);
});

test('a page of a person is public, and so is an address that is open on purpose', async () => {
  const files = (path, note) => ({ 'Controllers/PeopleController.cs': `public class PeopleController : ControllerBase {\n  [HttpGet("/me")] [Authorize] public IActionResult Me() { return Ok(_people.Find(User.GetId())); }\n  [HttpGet("${path}")] ${note} public IActionResult Show(string id) { return Ok(_people.FindById(id)); }\n}\n` });
  assert.deepEqual((await findings(files('/users/{username}', '[Authorize]'))).filter((f) => /users/.test(f)), []);
  assert.deepEqual((await findings(files('/account/{id}', '[AllowAnonymous]'))).filter((f) => /account/.test(f)), []);
  assert.equal((await findings(files('/account/{id}', ''))).filter((f) => /account/.test(f)).length, 1);
});

test('a page that somebody left out of the login check is open on purpose, so it only needs a look', async () => {
  const sure = async (files) => (await runCheck(api, app(files))).filter((h) => h.rule === 'no-login-check').map((h) => `${h.certainty} ${h.note}`);
  const rails = (check) => ({
    'config/routes.rb': "Rails.application.routes.draw do\n  post '/login' => 'login#create'\n  resources :requests, only: [:index, :create]\nend\n",
    'app/controllers/requests_controller.rb': `class RequestsController < ApplicationController\n${check}  def index\n    @requests = Request.all\n  end\n  def create\n    Request.create!(name: params[:name])\n  end\nend\n`,
  });
  assert.deepEqual(await sure(rails('  before_action :authenticate_user!, except: [:create]\n')), ['potential POST /requests']);
  assert.deepEqual(await sure(rails('  before_action :authenticate_user!\n  skip_before_action :authenticate_user!, only: [:create]\n')), ['potential POST /requests']);
  assert.deepEqual(await sure(rails('  before_action :authenticate_user!, only: [:index]\n')), ['likely POST /requests']);
  const laravel = (check) => ({
    artisan: '', 'routes/web.php': "<?php\nRoute::post('/login', [LoginController::class, 'store']);\nRoute::post('/requests', [RequestController::class, 'store']);\n",
    'app/Http/Controllers/RequestController.php': `<?php\nclass RequestController extends Controller {\n    public function __construct() {\n${check}    }\n    public function store(Request $request) {\n        Wish::create(['name' => $request->input('name')]);\n    }\n}\n`,
  });
  assert.deepEqual(await sure(laravel("        $this->middleware('auth')->except('store');\n")), ['potential POST /requests']);
  assert.deepEqual(await sure(laravel("        $this->middleware('auth')->only('index');\n")), ['likely POST /requests']);
});

test('new passwords need a rule, in every language', async () => {
  const files = (rule) => ({
    'src/main/java/shop/SignUpController.java': '@RestController\npublic class SignUpController {\n  private final PasswordEncoder encoder;\n  @PostMapping("/register")\n  public String add(@RequestBody SignUp form) {\n    users.save(new User(form.getEmail(), encoder.encode(form.getPassword())));\n    return "ok";\n  }\n}\n',
    'src/main/java/shop/SignUp.java': `public class SignUp {\n  private String email;\n  ${rule} private String password;\n}\n`,
  });
  assert.ok((await findings(files(''))).some((f) => f.startsWith('no-password-rule')));
  assert.ok(!(await findings(files('@Size(min = 10)'))).some((f) => f.startsWith('no-password-rule')));
});

test('forms need a one-time code when a cookie keeps people logged in', async () => {
  const files = (extra) => ({
    'main.go': `package main

func main() {
	http.HandleFunc("POST /login", login)
	http.HandleFunc("POST /email", changeEmail)
	http.ListenAndServe(":8080", ${extra})
}
func login(w http.ResponseWriter, r *http.Request) { http.SetCookie(w, &http.Cookie{Name: "session", Value: start(r.FormValue("email")), HttpOnly: true, Secure: true}) }
func changeEmail(w http.ResponseWriter, r *http.Request) { users.SetEmail(current(r), r.FormValue("email")) }
`,
    'templates/email.html': '<html lang="en"><body><form method="post" action="/email"><input name="email"></form></body></html>',
  });
  assert.ok((await findings(files('nil'))).some((f) => f.startsWith('csrf-off')));
  assert.ok(!(await findings(files('nosurf.New(mux)'))).some((f) => f.startsWith('csrf-off')));
});
