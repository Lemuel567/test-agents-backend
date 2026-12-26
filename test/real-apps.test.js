// Mistakes that a trial with 50 unseen apps showed: harmless code that was reported, next to the flaw that must still be found.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CODE_CHECKS } from '../src/checks/index.js';
import { Project } from '../src/engine/project.js';
import { runChecks } from '../src/engine/scan.js';
import { cases, line, look } from './pairs.js';

// ---------- The login check is somewhere else ----------

const LARAVEL = { 'composer.json': '{"require":{"laravel/framework":"^12.0"}}', artisan: '#!/usr/bin/env php\n' };
const USERS = { 'app/Http/Controllers/Auth/LoginController.php': line('<?php', 'class LoginController extends Controller {', '    public function login(Request $request) { return Auth::attempt($request->only("email", "password")) ? redirect("/") : back(); }', '}') };
const ORDERS = (inside = '', body = 'Order::findOrFail($id)->delete(); return response()->noContent();') => ({
  'app/Http/Controllers/OrderController.php': line('<?php', 'namespace App\\Http\\Controllers;', 'class OrderController extends Controller {', inside, `    public function destroy($id) { ${body} }`, '}'),
});
const API = (first = '') => ({ 'routes/api.php': line('<?php', 'use App\\Http\\Controllers\\OrderController;', `${first}Route::delete('orders/{id}', [OrderController::class, 'destroy']);`) });
const WEB = (first = '') => ({ 'routes/web.php': line('<?php', 'use App\\Http\\Controllers\\OrderController;', `${first}Route::delete('orders/{id}', [OrderController::class, 'destroy']);`.replace('->Route::', '->')) });
const PAGES = (name, more = 'remove: []') => ({ 'bootstrap/app.php': line('<?php', 'return Application::configure()', '    ->withMiddleware(function (Middleware $middleware) {', `        $middleware->web(${more});`, `        $middleware->web(append: [${name}]);`, '    })->create();') });
const GO_START = (handler, path = 'start') => ({ 'go.mod': 'module shop\n\ngo 1.24\n', 'main.go': line('package main', '', 'import (', '\t"database/sql"', '\t"net/http"', ')', '', 'var db *sql.DB', '', 'func main() {', '\thttp.HandleFunc("POST /login", login)', `\thttp.HandleFunc("POST /${path}", ${handler})`, '\thttp.ListenAndServe(":8080", nil)', '}', '',
  'func adminOnly(next http.HandlerFunc) http.HandlerFunc {', '\treturn func(w http.ResponseWriter, r *http.Request) {', '\t\tif userOf(r) == nil {', '\t\t\thttp.Error(w, "Log in first", http.StatusUnauthorized)', '\t\t\treturn', '\t\t}', '\t\tnext(w, r)', '\t}', '}', '',
  'func setup(w http.ResponseWriter, r *http.Request) {', '\tmakeTables()', '\tw.Write([]byte("Done"))', '}', '', 'func makeTables() {', '\tdb.Exec(`DROP TABLE users`)', '\tdb.Exec(`CREATE TABLE users (id INT, name TEXT, password TEXT)`)', '\tdb.Exec(`INSERT INTO users VALUES (1, \'admin\', $1)`, firstPassword())', '}', '',
  'func signUp(w http.ResponseWriter, r *http.Request) {', '\tpassword := hash(r.FormValue("password"))', '\tdb.Exec(`INSERT INTO users (name, password) VALUES ($1, $2)`, r.FormValue("name"), password)', '\tw.WriteHeader(http.StatusCreated)', '}') });
const DJANGO_PERSON = (path, params, user) => ({
  'requirements.txt': 'django==5.2.1\n', 'manage.py': 'import django\n',
  'shop/urls.py': line('from django.urls import path', 'from shop import views', '', 'urlpatterns = [', "    path('login/', views.log_in),", `    path('${path}/', views.person),`, ']'),
  'shop/views.py': line('from django.contrib.auth import authenticate, login', 'from django.contrib.auth.models import User', 'from django.shortcuts import redirect, render', '', '', 'def log_in(request):', "    user = authenticate(username=request.POST['name'], password=request.POST['password'])", '    login(request, user)', "    return redirect('/')", '', '',
    `def person(${params}):`, `    user = ${user}`, "    if request.method == 'POST':", "        user.email = request.POST.get('email')", "        user.set_password(request.POST.get('password'))", '        user.save()', "    return render(request, 'person.html')"),
});
const provider = (middleware) => ({
  'app/Providers/RouteServiceProvider.php': line('<?php', 'class RouteServiceProvider extends ServiceProvider {', '    protected function mapApiRoutes() {', '        Route::group([', '            // The key is looked at first.', `            'middleware' => ${middleware},`, "            'prefix' => 'api',", '        ], function ($router) {', "            require base_path('routes/api.php');", '        });', '    }', '}'),
});
const kernel = (...api) => ({
  'app/Http/Kernel.php': line('<?php', 'class Kernel extends HttpKernel {', '    protected $middlewareGroups = [', "        'web' => [\\App\\Http\\Middleware\\EncryptCookies::class, \\App\\Http\\Middleware\\ActiveOnly::class],", `        'api' => [`, "            // 'auth:sanctum',", ...api.map((x) => `            ${x},`), '        ],', '    ];', '}'),
});
const CHECK_KEY = { 'app/Http/Middleware/KeyRequired.php': line('<?php', 'namespace App\\Http\\Middleware;', 'class KeyRequired {', '    public function handle($request, $next) {', '        if (! Auth::guard("api")->check()) { abort(401); }', '        return $next($request);', '    }', '}') };
// Only looks at people who are logged in, and lets everybody else through.
const ACTIVE = { 'app/Http/Middleware/ActiveOnly.php': line('<?php', 'namespace App\\Http\\Middleware;', 'class ActiveOnly {', '    public function handle($request, $next) {', '        if ($request->user() && ! $request->user()->active) { Auth::logout(); return redirect("login"); }', '        return $next($request);', '    }', '}') };

cases([
  { rule: 'no-login-check', about: 'Laravel, the login check stands where the file with the addresses is loaded',
    fine: [{ ...LARAVEL, ...USERS, ...ORDERS(), ...API(), ...provider("'auth:sanctum'") }, { ...LARAVEL, ...USERS, ...ORDERS(), ...API(), ...provider("['throttle:60,1', 'auth:api']") }],
    flawed: { ...LARAVEL, ...USERS, ...ORDERS(), ...API(), ...provider("'throttle:60,1'") } },
  { rule: 'no-login-check', about: 'Laravel, the login check belongs to a group of checks',
    fine: [
      { ...LARAVEL, ...USERS, ...ORDERS(), ...API(), ...provider("'api'"), ...kernel("'throttle:api'", "'auth:api'") },
      { ...LARAVEL, ...USERS, ...ORDERS(), ...API(), ...CHECK_KEY, ...kernel('\\App\\Http\\Middleware\\KeyRequired::class') },
      { ...LARAVEL, ...USERS, ...ORDERS(), ...API("Route::middleware(['api'])->"), ...kernel("'auth:api'") },
      { ...LARAVEL, ...USERS, ...ORDERS(), ...API(), 'bootstrap/app.php': line('<?php', 'return Application::configure()', "    ->withRouting(api: __DIR__.'/../routes/api.php')", '    ->withMiddleware(function (Middleware $middleware) {', "        $middleware->api(prepend: ['auth:sanctum']);", '    })->create();') },
    ],
    flawed: [
      { ...LARAVEL, ...USERS, ...ORDERS(), ...API(), ...provider("'api'"), ...kernel("'throttle:api'") },
      { ...LARAVEL, ...USERS, ...ORDERS(), ...API(), ...ACTIVE, ...kernel('\\App\\Http\\Middleware\\ActiveOnly::class') },
    ] },
  { rule: 'no-login-check', about: 'Laravel, the group for pages only ends the logins on other devices',
    fine: { ...LARAVEL, ...USERS, ...ORDERS(), ...WEB("Route::middleware('auth')->"), ...PAGES('AuthenticateSession::class') },
    flawed: [{ ...LARAVEL, ...USERS, ...ORDERS(), ...WEB(), ...PAGES('AuthenticateSession::class') }, { ...LARAVEL, ...USERS, ...ORDERS(), ...WEB(), ...PAGES('SetLocale::class', "remove: ['auth']") }] },
  { rule: 'no-login-check', about: 'Django, a page that changes the person with this ID is no sign-up', sure: true,
    fine: DJANGO_PERSON('people/new', 'request', 'User()'), flawed: DJANGO_PERSON('people/<int:user_id>', 'request, user_id', 'User.objects.get(pk=user_id)') },
  { rule: 'no-login-check', about: 'Go, an address that sets up all tables again is no sign-up',
    fine: [GO_START('adminOnly(setup)'), GO_START('signUp', 'person')],
    flawed: [GO_START('setup'), { ...GO_START('setup'), 'main.go': GO_START('setup')['main.go'].replace(/`DROP TABLE [^`]*`/, 'dropUsersTable').replace(/`CREATE TABLE [^`]*`/, 'createUsersTable') }] },
  { rule: 'no-owner-check', about: 'Laravel, every page of the controller asks for a permission',
    fine: [
      { ...LARAVEL, ...USERS, ...API("Route::middleware('auth')->"), ...ORDERS('    public function __construct() {\n        $this->middleware(function ($request, $next) {\n            $this->checkPermission(Permission::SettingsManage);\n            return $next($request);\n        });\n    }') },
      { ...LARAVEL, ...USERS, ...API("Route::middleware('auth')->"), ...ORDERS('', '$order = $this->orders->findVisibleOrFail($id); $order->delete(); return back();') },
      { ...LARAVEL, ...USERS, ...API("Route::middleware('auth')->"), ...ORDERS('    public function __construct() { $this->middleware([Can::permission(Permission::SettingsManage)]); }') },
      { ...LARAVEL, ...USERS, ...API("Route::middleware('auth')->"), ...ORDERS('', 'Order::visible()->findOrFail($id)->delete(); return back();') },
    ],
    flawed: { ...LARAVEL, ...USERS, ...API("Route::middleware('auth')->"), ...ORDERS('    public function __construct() {\n        $this->middleware(function ($request, $next) {\n            view()->share("page", "orders");\n            return $next($request);\n        });\n    }') } },
]);

const GO_MAIN = 'package main\n\nimport "github.com/flamego/flamego"\n\n';
const GO_HANDLERS = 'func deleteKey(c flamego.Context, db *sql.DB) { db.Exec("DELETE FROM keys WHERE id = $1", c.Param("id")) }\nfunc listKeys(c flamego.Context, db *sql.DB) { db.Query("SELECT * FROM keys") }\nfunc signIn(c flamego.Context, s session.Session) { s.Set("user", 1) }\nfunc reqToken() flamego.Handler { return func(c *Context) { if !c.IsTokenAuth { c.Status(401); return } } }\n';
const goApp = (group) => ({ 'main.go': `${GO_MAIN}func main() {\n\tf := flamego.Classic()\n\tf.Post("/sign-in", signIn)\n${group}\n\tf.Run()\n}\n\n${GO_HANDLERS}` });

cases([
  { rule: 'no-login-check', about: 'Go, the login check stands at the end of the group',
    fine: goApp('\tf.Group("/user", func() {\n\t\tf.Delete("/keys/{id}", deleteKey)\n\t\tf.Combo("/old/{id}").Get(listKeys).Delete(deleteKey)\n\t}, reqToken())'),
    flawed: [goApp('\tf.Group("/user", func() {\n\t\tf.Delete("/keys/{id}", deleteKey)\n\t})'), goApp('\tf.Group("/user", func() {\n\t\tf.Combo("/keys/{id}").Get(listKeys).Delete(deleteKey)\n\t})'), goApp('\tf.Group("/me", func() {\n\t\tf.Get("/keys", listKeys)\n\t}, reqToken())\n\tf.Delete("/keys/{id}", deleteKey)')] },
]);

const GO_TASK = (check) => ({ 'main.go': `${GO_MAIN}func main() {\n\tf := flamego.Classic()\n\tf.Post("/sign-in", signIn)\n\tf.Get("/{owner}/tasks/{id}", runTask)\n\tf.Run()\n}\n\nfunc runTask(c flamego.Context, r *http.Request) {\n\towner := store.UserByName(c.Param("owner"))\n\t${check}\n\t\tc.ResponseWriter().WriteHeader(403)\n\t\treturn\n\t}\n\ttask := store.GetTask(owner.ID, c.Param("id"))\n\tstore.Delete(task)\n}\n` });
const GO_OWNER = 'func withKey(c flamego.Context, db *sql.DB, viewer *User) { k := load(db, c.Param("id")); if k.UserID != viewer.ID { c.ResponseWriter().WriteHeader(403) } }\n';
const owned = (check) => goApp(`\tf.Group("/user", func() {\n\t\tf.Group("/keys/{id: /[0-9]+/}", func() {\n\t\t\tf.Delete("", deleteKey)\n\t\t}${check})\n\t}, reqToken())`);

cases([
  { rule: 'no-owner-check', about: 'Go, another server proves with the secret of the owner that it may do this',
    fine: GO_TASK('if r.URL.Query().Get("secret") != hashOf(owner.Salt) {'), flawed: GO_TASK('if !isLoggedIn(r) {') },
  { rule: 'no-owner-check', about: 'Go, a function in front of the group looks at the owner',
    fine: { 'main.go': owned(', withKey')['main.go'] + GO_OWNER }, flawed: { 'main.go': owned('')['main.go'] + GO_OWNER } },
  { rule: 'no-login-check', about: 'Go, the check is written on the spot',
    fine: goApp('\tf.Use(func(c flamego.Context) {\n\t\tif c.Request().Header.Get("X-Api-Key") != os.Getenv("API_KEY") { c.ResponseWriter().WriteHeader(401); return }\n\t\tc.Next()\n\t})\n\tf.Delete("/keys/{id}", deleteKey)'),
    flawed: goApp('\tf.Use(func(c flamego.Context) {\n\t\tlog.Println(c.Request().URL)\n\t\tc.Next()\n\t})\n\tf.Delete("/keys/{id}", deleteKey)') },
]);

test('Go, addresses in groups without a name for the router, and several methods at one address', async () => {
  const { endpoints } = await look(goApp('\tf.Group("/user", func() {\n\t\tf.Combo("/keys/{id}", reqToken()).Get(listKeys).Delete(deleteKey)\n\t\tf.Group("/deep", func() {\n\t\t\tf.Post("/x", deleteKey)\n\t\t})\n\t})\n\tf.Delete("/last/{id}", deleteKey)'));
  assert.deepEqual(endpoints.map((e) => `${e.method} ${e.path} ${e.login}`), ['DELETE /last/{id} no', 'POST /sign-in public', 'POST /user/deep/x no', 'DELETE /user/keys/{id} yes', 'GET /user/keys/{id} yes']);
});

const SPRING = { 'pom.xml': '<project><dependencies><dependency><groupId>org.springframework.boot</groupId><artifactId>spring-boot-starter-security</artifactId></dependency></dependencies></project>' };
const JAVA_ORDERS = (path = '/orders/delete') => ({ 'admin/src/main/java/shop/OrderController.java': line('package shop;', 'import org.springframework.web.bind.annotation.*;', '@RestController', 'public class OrderController {', '    @Autowired OrderRepository orders;', `    @PostMapping("${path}")`, '    public int delete(@RequestParam List<Long> ids) { return orders.deleteByIdIn(ids); }', '}') });
const securityOf = (rules, fields = '    @Autowired private OpenUrls openUrls;') => ({ 'security/src/main/java/shop/SecurityConfig.java': line('package shop;', '@Configuration', 'public class SecurityConfig {', fields, '    @Bean SecurityFilterChain chain(HttpSecurity http) throws Exception {', rules, '        return http.build();', '    }', '}') });
const OPEN_URLS = { 'security/src/main/java/shop/OpenUrls.java': line('package shop;', '@Component @ConfigurationProperties(prefix = "secure.ignored")', 'public class OpenUrls { private List<String> urls = new ArrayList<>(); public List<String> getUrls() { return urls; } }') };
const LAMBDA = line('        http.authorizeHttpRequests(registry -> {', '            for (String url : openUrls.getUrls()) { registry.requestMatchers(url).permitAll(); }', '        }).authorizeHttpRequests(registry -> registry.anyRequest().authenticated());');
const yml = (...urls) => ({ 'admin/src/main/resources/application.yml': line('server:', '  port: 8080', 'secure:', '  ignored:', '    urls: # open to everybody', ...urls.map((u) => `      - ${u}`)) });
const FROM_VALUE = ['        http.authorizeRequests().antMatchers(openPages).permitAll().anyRequest().authenticated().and().formLogin();', '    @Value("${shop.open.pages}") private String[] openPages;'];

// Two apps in one project. The shop is open to everybody, the back office is not.
const pom = (name, ...uses) => ({ [`${name}/pom.xml`]: `<project><parent><artifactId>shop-parent</artifactId></parent><artifactId>${name}</artifactId><dependencies>${uses.map((u) => `<dependency><groupId>shop</groupId><artifactId>${u}</artifactId></dependency>`).join('')}</dependencies></project>` });
const TWO_APPS = { ...SPRING, ...pom('admin', 'security'), ...pom('security'), ...pom('store'), ...JAVA_ORDERS() };
const STORE = { 'store/src/main/java/shop/StoreConfig.java': line('package shop;', '@Configuration', 'public class StoreConfig {', '    @Bean SecurityFilterChain chain(HttpSecurity http) throws Exception { http.authorizeHttpRequests(r -> r.requestMatchers("/**").permitAll()); return http.build(); }', '}'), 'store/src/main/resources/application.yml': line('secure:', '  ignored:', '    urls: [/orders/**]') };

cases([
  { rule: 'no-login-check', about: 'Spring, two apps in one project',
    fine: { ...TWO_APPS, ...STORE, ...securityOf(LAMBDA), ...OPEN_URLS, ...yml('/admin/login') },
    flawed: { ...TWO_APPS, ...STORE, ...securityOf(LAMBDA), ...OPEN_URLS, ...yml('/orders/**') } },
  { rule: 'no-login-check', about: 'Spring, the list of open addresses is in the settings',
    fine: [
      { ...SPRING, ...JAVA_ORDERS(), ...securityOf(LAMBDA), ...OPEN_URLS, ...yml('/admin/login', '/swagger-ui/**') },
      { ...SPRING, ...JAVA_ORDERS(), ...securityOf(LAMBDA), ...OPEN_URLS },
      { ...SPRING, ...JAVA_ORDERS(), ...securityOf(...FROM_VALUE), 'admin/src/main/resources/application.properties': 'server.port=8080\nshop.open.pages = /css/**, /js/**\n' },
    ],
    flawed: [
      { ...SPRING, ...JAVA_ORDERS(), ...securityOf(LAMBDA), ...OPEN_URLS, ...yml('/admin/login', '/orders/**') },
      { ...SPRING, ...JAVA_ORDERS(), ...securityOf(...FROM_VALUE), 'admin/src/main/resources/application.properties': 'server.port=8080\nshop.open.pages = /css/**, /orders/**\n' },
      { ...SPRING, ...JAVA_ORDERS(), ...securityOf('        http.authorizeHttpRequests(r -> r.requestMatchers("/account/**").authenticated().anyRequest().permitAll());') },
    ] },
]);

// C#: the ID of the person who is logged in is a property of the base controller, or a filter of the app asks who may open the record.
const DOTNET = {
  'Shop.csproj': '<Project Sdk="Microsoft.NET.Sdk.Web"><PropertyGroup><TargetFramework>net10.0</TargetFramework></PropertyGroup></Project>\n',
  'Program.cs': line('var builder = WebApplication.CreateBuilder(args);', 'builder.Services.AddAuthentication().AddJwtBearer();', 'builder.Services.AddControllers();', 'var app = builder.Build();', 'app.UseAuthentication();', 'app.UseAuthorization();', 'app.MapControllers();', 'app.Run();'),
  'Controllers/BaseController.cs': line('namespace Shop;', '[Authorize]', '[ApiController]', '[Route("api/[controller]")]', 'public class BaseController : ControllerBase', '{', '    protected int UserId => UserContext.GetUserIdOrThrow();', '}'),
};
const orders = (note, find) => ({ 'Controllers/OrdersController.cs': line('namespace Shop;', 'public class OrdersController(ShopContext db, ITexts texts) : BaseController', '{', `    ${note}`, '    [HttpDelete("{orderId}")]', '    public async Task<IActionResult> Remove(int orderId)', '    {', `        var order = await db.Orders.FirstOrDefaultAsync(${find});`, '        if (order == null) return NotFound(await texts.TranslateAsync(UserId, "no-order"));', '        db.Orders.Remove(order);', '        await db.SaveChangesAsync();', '        return NoContent();', '    }', '}') });
const FILTER = (check) => ({ 'Filters/OrderAccessAttribute.cs': line('namespace Shop;', 'public class OrderAccessAttribute(string key = "orderId") : AccessAttribute(key)', '{', '    protected override Task<bool> CheckAccess(IStore store, int userId, int id) { return store.HasAccessToOrder(userId, id); }', '}', 'public abstract class AccessAttribute(string key) : Attribute, IAsyncAuthorizationFilter', '{', '    public async Task OnAuthorizationAsync(AuthorizationFilterContext context)', '    {', `        ${check}`, '    }', '    protected abstract Task<bool> CheckAccess(IStore store, int userId, int id);', '}') });
const ASKS = 'if (!await CheckAccess(Store(context), context.HttpContext.User.GetUserId(), IdOf(context, key))) context.Result = new NotFoundResult();';

cases([
  { rule: 'no-owner-check', about: 'C#, the ID of the person is a property of the base controller, or a filter asks who may open the record',
    fine: [{ ...DOTNET, ...orders('', 'o => o.Id == orderId && o.BuyerId == UserId') }, { ...DOTNET, ...orders('[OrderAccess]', 'o => o.Id == orderId'), ...FILTER(ASKS) }],
    flawed: [{ ...DOTNET, ...orders('', 'o => o.Id == orderId') }, { ...DOTNET, ...orders('[OrderLog]', 'o => o.Id == orderId'), 'Filters/OrderLogAttribute.cs': line('namespace Shop;', 'public class OrderLogAttribute : ActionFilterAttribute', '{', '    public override void OnActionExecuting(ActionExecutingContext context) { Log.Information("order opened"); }', '}') }] },
]);

// NestJS: the app's own note in another file puts several checks together.
const NEST = (note, more = '') => ({
  'src/orders.controller.ts': line("import { Controller, Delete, Param } from '@nestjs/common';", `import { ${note} } from './notes';`, "import { PrismaService } from './prisma.service';", "@Controller('orders')", 'export class OrdersController {', '  constructor(private readonly prisma: PrismaService) {}', "  @Delete(':id')", `  @${note}('orders')`, "  async remove(@Param('id') id: string) { return this.prisma.order.delete({ where: { id } }); }", '}'),
  'src/notes.ts': line("import { applyDecorators, SetMetadata, UseGuards } from '@nestjs/common';", "import { AuthGuard } from '@nestjs/passport';", `export function ${note}(...names: string[]) {`, `  return applyDecorators(SetMetadata('names', names)${more});`, '}'),
  'src/prisma.service.ts': line("import { PrismaClient } from '@prisma/client';", 'export class PrismaService extends PrismaClient {}'),
  'src/auth.controller.ts': line("import { Body, Controller, Post } from '@nestjs/common';", "import { JwtService } from '@nestjs/jwt';", "@Controller('auth')", 'export class AuthController {', '  constructor(private readonly jwt: JwtService) {}', "  @Post('login') login(@Body() body: { email: string }) { return { token: this.jwt.sign({ sub: body.email }) }; }", '}'),
});
const NEST_PACKAGES = { '@nestjs/common': '^11.0.0', '@nestjs/core': '^11.0.0', '@nestjs/jwt': '^11.0.0', '@nestjs/passport': '^11.0.0', '@prisma/client': '^6.0.0' };

cases([
  { rule: 'no-login-check', about: "NestJS, the check is inside the app's own note", pkg: NEST_PACKAGES,
    fine: NEST('Needs', ", UseGuards(AuthGuard('jwt'))"), flawed: NEST('Needs') },
]);

// ---------- Harmless code that looks like a flaw ----------

const EXPRESS = { express: '^5.1.0', jsonwebtoken: '^9.0.0' };
// The library calls the function with an error when the token is wrong.
const tokenCheck = (fn) => ({ 'src/auth.js': line("const jwt = require('jsonwebtoken');", 'module.exports = (req, res, next) => {', '  const token = req.headers.authorization;', `  jwt.verify(token, process.env.JWT_SECRET, ${fn}`, '};') });
const HASHES = (...rows) => ({ 'requirements.txt': 'flask==3.1.0\n', 'hashes.py': line('import hashlib', 'from datetime import datetime', '', 'from shop import app, count', '', '', ...rows) });
const PY_APP = (save, more = '') => ({
  'app/routes.py': line('from flask import Flask, request', 'from app.db import save_user', 'from app.password import Password', 'app = Flask(__name__)', '@app.route("/register", methods=["POST"])', 'def register():', '    password = request.form["password"]', `    save_user(request.form["name"], ${save})`, '    return "ok"'),
  'app/db.py': line('import sqlite3', 'db = sqlite3.connect("app.db")', 'def save_user(name, password):', '    db.execute("INSERT INTO users (name, password) VALUES (?, ?)", (name, password))'),
  'app/password.py': line('import hashlib, os', 'class Password:', '    def __init__(self, text):', '        self.text = text', '    def get_hashed_password(self):', '        return self._make_hash(self.text)', '    def _make_hash(self, text):', `        return ${more || 'hashlib.sha256(text.encode()).hexdigest()'}`),
});

cases([
  { rule: 'check-fails-open', about: 'the token check answers when the library reports an error', pkg: EXPRESS,
    fine: [
      tokenCheck('function (err, decoded) {\n    if (err) return res.status(401).end();\n    req.user = decoded;\n    next();\n  });'),
      tokenCheck('function (error, decoded) {\n    if (error) {\n      return res.status(401).json({ message: "No" });\n    }\n    req.user = decoded;\n    next();\n  });'),
      tokenCheck('(err, decoded) => {\n    if (err) return res.sendStatus(403);\n    req.user = decoded;\n    next();\n  });'),
    ],
    flawed: [
      tokenCheck('function (err, decoded) {\n    if (err) console.log(err);\n    req.user = decoded;\n    next();\n  });'),
      tokenCheck('(err, decoded) => {\n    req.user = decoded;\n    next();\n  });'),
    ] },
  { rule: 'plain-text-password', about: 'Python, the password is hashed by a class of the app', fine: PY_APP('Password(password).get_hashed_password()'), flawed: PY_APP('password') },
  { rule: 'fast-password-hash', about: 'Python, the function is about passwords, but it hashes something else',
    fine: [HASHES('def authorize_login_password(email):', "    name = hashlib.sha1((email + app.config['SECRET_KEY']).encode()).hexdigest()", "    return count(f'pw-{name}')"), HASHES('def reset_password(email):', '    return hashlib.md5(f"{email}:{datetime.now()}".encode()).hexdigest()')],
    flawed: [HASHES('def hash_password(text):', '    return hashlib.sha1(text.encode()).hexdigest()'), HASHES('def check_user_password(text, kept):', '    return hashlib.sha256(text.encode()).hexdigest() == kept')] },
  { rule: 'fast-password-hash', about: 'Python, a class of the app hashes passwords too fast', fine: PY_APP('Password(password).get_hashed_password()', 'hashlib.pbkdf2_hmac("sha256", text.encode(), os.urandom(16), 600000).hex()'), flawed: PY_APP('Password(password).get_hashed_password()') },
  { rule: 'broken-import', about: 'a page that a build tool made without its files',
    fine: [{ 'public/index.html': '<!doctype html><html lang="en"><head><title>A</title><link href="/_app/immutable/entry/start.DIUjEK4v.js" rel="modulepreload"></head><body></body></html>\n' }, { 'web/index.html': '<!doctype html><html lang="en"><head><title>A</title><script type="module" src="/assets/index-Bs_O-8AT.js"></script></head><body></body></html>\n' }],
    flawed: { 'public/index.html': '<!doctype html><html lang="en"><head><title>A</title><script src="/js/start.js"></script></head><body></body></html>\n' } },
  { rule: 'broken-import', about: 'a library that is put together in one file',
    fine: { 'lib/tiny.js': `/*! Tiny things */\n(function(f){if(typeof exports==="object"&&typeof module!=="undefined"){module.exports=f()}else{window.tiny=f()}})(function(){return (function e(t,n,r){function s(o,u){if(!n[o]){return t[o]}}return s})({1:[function(require,module,exports){\nvar other = require("./other");\nmodule.exports = other;\n},{"./other":2}],2:[function(require,module,exports){\nmodule.exports = 1;\n},{}]},{},[1])(1)});\n` },
    flawed: { 'lib/tiny.js': 'var other = require("./other");\nmodule.exports = other;\n' } },
  { rule: 'will-crash', about: 'TypeScript, a type inside a list on the left', pkg: {},
    fine: { 'src/a.ts': line("import { TextNode } from './node';", 'export function split(parts: TextNode[], first: unknown) {', '  [, first as TextNode] = parts;', '  return first;', '}'), 'src/node.ts': 'export class TextNode {}\n' },
    flawed: { 'src/a.ts': line("import { TextNode } from './node';", 'export function split(parts: any[]) {', '  [, TextNode] = parts;', '  return TextNode;', '}'), 'src/node.ts': 'export class TextNode {}\n' } },
  { rule: 'undefined-name', about: 'a name that a file or a package without an import adds', pkg: { 'canvas-confetti': '^1.9.3', 'tom-select': '^2.4.0' },
    fine: { 'src/a.js': line("import 'TomSelect_remove_button';", "import TomSelect from 'tom-select';", "TomSelect.define('remove_button', remove_button);", 'confetti({ spread: 70 });') },
    flawed: { 'src/a.js': line("import TomSelect from 'tom-select';", "TomSelect.define('remove_button', remove_button);") } },
  { rule: 'undefined-name', about: 'a server file with a name that begins with "import"', pkg: EXPRESS,
    fine: { 'src/users.js': line("const list = require('./list');", 'module.exports = {', '  importUsers: (req, res) => res.send("ok"),', '  check: (req, res) => {', '    result = list.find(req.query.id);', '    if (result.ok) res.send(result.name);', '  },', '};'), 'src/list.js': 'module.exports = { find: (id) => ({ ok: true, name: id }) };\n' },
    flawed: { 'src/users.js': line('module.exports = {', '  importUsers: (req, res) => res.send(result.name),', '};') } },
  { rule: 'missing-dependency', about: 'a package that another one brings along', pkg: { jest: '^30.0.0' },
    fine: { 'setup.js': "import { jest } from '@jest/globals';\njest.setTimeout(1000);\n" }, flawed: { 'setup.js': "import { chalk } from 'chalk-more';\nchalk.red('x');\n" } },
]);

test('broken-import: the files of a page are in a folder that is left out', async () => {
  const page = (path) => ({ path: 'app/templates/admin.html', text: `<!doctype html><html lang="en"><head><title>A</title><link rel="stylesheet" href="${path}"></head><body></body></html>\n` });
  const found = async (path) => {
    const project = new Project({ name: 'sample', origin: 'zip', texts: [page(path)], skippedFolders: [{ path: 'app/static/login/vendor', kind: 'library' }] });
    return (await runChecks(CODE_CHECKS, project, { project, online: false })).hits.filter((h) => h.rule === 'broken-import').length;
  };
  assert.equal(await found('/static/login/vendor/animate/animate.css'), 0);
  assert.equal(await found('/static/login/shop/animate.css'), 1);
});

// ---------- Input that was checked, or that is no input ----------

const laravel = (files) => ({ ...LARAVEL, ...files });
const LARAVEL_LIST = (order) => laravel({
  'routes/api.php': line('<?php', 'use App\\Http\\Controllers\\ItemController;', "Route::middleware('auth:sanctum')->get('/items', [ItemController::class, 'index']);"),
  'app/Http/Controllers/ItemController.php': line('<?php', 'namespace App\\Http\\Controllers;', 'use App\\Models\\Item;', 'use Illuminate\\Http\\Request;', 'class ItemController extends Controller', '{', '    public function index(Request $request)', '    {', ...order, "        return Item::query()->orderByRaw('(qty * price) '.$order)->paginate(20);", '    }', '}'),
});
const ELASTIC = (code, more = []) => ({
  'src/main/java/shop/SearchController.java': line('package shop;', 'import org.springframework.web.bind.annotation.*;', 'import java.util.List;', '@RestController', 'public class SearchController {', '  private final SearchService service;', '  public SearchController(SearchService service) { this.service = service; }', '  @GetMapping("/search")', '  public List<String> search(@RequestParam String keyword) { return service.find(keyword); }', '}'),
  'src/main/java/shop/SearchService.java': line('package shop;', 'import java.util.List;', ...more, '@Service', 'public class SearchService {', '  public List<String> find(String keyword) {', ...code, '  }', '}'),
});
const JAX = (path, more = []) => ({
  'src/main/java/shop/PictureResource.java': line('package shop;', 'import jakarta.ws.rs.*;', 'import java.nio.file.*;', '@Path("/pictures")', 'public class PictureResource {', '  private final PictureDao pictureDao = new PictureDao();', '  @GET', `  @Path("${path}")`, '  public byte[] show(@PathParam("id") String id) throws Exception {', ...more, '    return Files.readAllBytes(Paths.get("/data/pictures").resolve(id));', '  }', '}'),
});
const UPLOADS = (code, more = []) => ({
  'Controllers/FontController.cs': line('using Microsoft.AspNetCore.Authorization;', 'using Microsoft.AspNetCore.Mvc;', 'namespace Shop.Controllers;', '[ApiController]', '[Authorize]', '[Route("api/fonts")]', 'public class FontController : ControllerBase', '{', '  private const string Folder = "/data/fonts";', '  [HttpPost]', '  public async Task<IActionResult> Upload(IFormFile file)', '  {', ...code, '    return Ok(await Keep(file));', '  }', '  private async Task<string> Keep(IFormFile file)', '  {', '    var target = Path.Join(Folder, file.FileName);', '    await using var stream = System.IO.File.Create(target);', '    await file.CopyToAsync(stream);', '    return target;', '  }', ...more, '}'),
});
const WITHIN = ['  private static bool IsWithin(string folder, string name)', '  {', '    var root = Path.GetFullPath(folder);', '    return Path.GetFullPath(Path.Combine(root, name)).StartsWith(root + Path.DirectorySeparatorChar);', '  }'];
const FOLDERS = (check) => ({
  'Controllers/FolderController.cs': line('using Microsoft.AspNetCore.Authorization;', 'using Microsoft.AspNetCore.Mvc;', 'namespace Shop.Controllers;', '[ApiController]', '[Authorize(Roles = "Admin")]', '[Route("api/folders")]', 'public class FolderController(FolderService folders) : ControllerBase', '{', '  [HttpGet]', '  public IActionResult List([FromQuery] string path)', '  {', ...check, '    return Ok(folders.Names(path));', '  }', '}'),
  'Services/FolderService.cs': line('namespace Shop.Services;', 'public class FolderService', '{', '  public string[] Names(string path)', '  {', '    return Directory.GetFiles(path);', '  }', '}'),
});
const CSHARP = (params, code, more = []) => ({
  'Controllers/ReportController.cs': line('using Microsoft.AspNetCore.Authorization;', 'using Microsoft.AspNetCore.Mvc;', 'namespace Shop.Controllers;', '[ApiController]', '[Authorize]', '[Route("api/reports")]', 'public class ReportController(HttpClient client, ICacheProvider provider, Shop.Data.ReportStore store) : ControllerBase', '{', '  [HttpGet]', `  public async Task<IActionResult> Show(${params})`, '  {', ...code, '  }', ...more, '}'),
});
const RAILS_ERRORS = (list) => ({
  Gemfile: "source 'https://rubygems.org'\ngem 'rails', '~> 8.0'\n",
  'config/routes.rb': line('Rails.application.routes.draw do', '  post "/people", to: "people#create"', 'end'),
  'app/controllers/people_controller.rb': line('class PeopleController < ApplicationController', '  before_action :authenticate_user!', '  def create', '    @person = Person.new(name: params[:name])', '    @person.nick = params[:nick]', '    render :new unless @person.save', '  end', 'end'),
  'app/helpers/application_helper.rb': line('module ApplicationHelper', '  def errors_for(object)', '    html = +""', '    html << "<h2>#{object.errors.count} #{object.class.name.downcase}</h2>"', `    html << ${list}`, '    raw(html)', '  end', 'end'),
  'app/views/people/new.html.erb': '<h1>New</h1>\n<%= errors_for(@person) %>\n',
});

cases([
  { rule: 'sql-injection', about: 'Laravel, only asc or desc can come out',
    fine: [
      LARAVEL_LIST(["        $order = $request->input('order') === 'asc' ? 'asc' : 'desc';"]),
      LARAVEL_LIST(["        $order = ($request->input('order') == 'asc') ? 'asc' : 'desc';"]),
      LARAVEL_LIST(["        $order = strtolower($request->input('order', 'asc')) === 'asc' ? 'asc' : 'desc';"]),
    ],
    flawed: [
      LARAVEL_LIST(["        $order = $request->has('order') ? $request->input('order') : 'desc';"]),
      LARAVEL_LIST(["        $order = $request->input('order') ?: 'desc';"]),
      LARAVEL_LIST(["        $order = $request->input('order') ?? 'desc';"]),
    ] },
  { rule: 'sql-injection', about: 'Java, a search engine and a payment service have calls named query and execute too',
    fine: [
      ELASTIC(['    return client.search(s -> s.query(q -> q.match(m -> m.field("name").query(keyword)))).hits();'], ['import co.elastic.clients.elasticsearch.ElasticsearchClient;']),
      ELASTIC(['    AlipayTradeQueryRequest request = new AlipayTradeQueryRequest();', '    request.setBizContent(keyword);', '    return alipayClient.execute(request).getNames();'], ['import com.alipay.api.AlipayClient;', 'import com.alipay.api.request.AlipayTradeQueryRequest;']),
    ],
    flawed: [
      ELASTIC(['    return jdbcTemplate.query("select name from item where name like \'%" + keyword + "%\'", (rs, i) -> rs.getString(1));'], ['import org.springframework.jdbc.core.JdbcTemplate;']),
      ELASTIC(['    String sql = "select name from item where name = \'" + keyword + "\'";', '    statement.execute(sql);', '    return List.of();'], ['import java.sql.Statement;']),
      ELASTIC(['    return template.query(keyword, (rs, i) -> rs.getString(1));'], ['import org.springframework.jdbc.core.JdbcTemplate;']),
    ] },
  { rule: 'path-traversal', about: 'Java, the address only takes plain names',
    fine: [JAX('{id: [a-z0-9\\\\-]+}'), JAX('{id: logo|background}'), JAX('{id: \\\\d+}'), JAX('{id}', ['    Picture picture = pictureDao.getPicture(id);', '    if (picture == null) {', '      throw new NotFoundException();', '    }'])],
    flawed: [JAX('{id}'), JAX('{id: .+}'), JAX('{id: [^/]+}/{size: small|large}'.replace('[^/]+', '[a-z./]+')), JAX('{id}', ['    Picture picture = pictureDao.getPicture(id);'])] },
  { rule: 'path-traversal', about: "C#, a function of the app checks the name of the file",
    fine: [
      UPLOADS(['    if (!IsWithin(Folder, file.FileName)) return BadRequest();'], WITHIN),
      UPLOADS(['    var name = file.FileName;', '    if (await ValidateNameAsync(name) != null) return BadRequest();'], ['  private async Task<string?> ValidateNameAsync(string name)', '  {', '    if (!name.EndsWith(".ttf") || !IsWithin(Folder, name)) return "wrong";', '    return await Task.FromResult<string?>(null);', '  }', ...WITHIN]),
      FOLDERS(['    if (path.Contains("..")) return BadRequest();']),
    ],
    flawed: [
      UPLOADS([]),
      UPLOADS(['    if (!IsLong(file.FileName)) return BadRequest();'], ['  private static bool IsLong(string name)', '  {', '    return name.Length > 3;', '  }']),
      FOLDERS([]),
      FOLDERS(['    if (path.Contains(" ")) return BadRequest();']),
    ] },
  { rule: 'path-traversal', about: 'C#, the name of a file in the own database',
    fine: CSHARP('int id', ['    var row = await store.Find(id);', '    return File(System.IO.File.ReadAllBytes(Path.Join("/data/reports", row.FileName)), "application/pdf");']),
    flawed: CSHARP('IFormFile report', ['    await using var stream = System.IO.File.Create(Path.Join("/data/reports", report.FileName));', '    await report.CopyToAsync(stream);', '    return Ok();']) },
  { rule: 'path-traversal', about: 'Laravel, a function of the app takes the folders out',
    fine: laravel({ 'routes/web.php': line('<?php', 'use App\\Http\\Controllers\\BackupController;', "Route::middleware('auth')->get('/backups/{file}', [BackupController::class, 'show']);"), 'app/Http/Controllers/BackupController.php': line('<?php', 'namespace App\\Http\\Controllers;', 'class BackupController extends Controller', '{', '    public function show($file)', '    {', '        $file = $this->plainName($file);', '        if ($file === null) {', '            abort(404);', '        }', "        return response()->download(storage_path('backups').'/'.$file);", '    }', '    private function plainName($name)', '    {', '        $plain = basename($name);', '        return ($plain === $name) ? $plain : null;', '    }', '}') }),
    flawed: laravel({ 'routes/web.php': line('<?php', 'use App\\Http\\Controllers\\BackupController;', "Route::middleware('auth')->get('/backups/{file}', [BackupController::class, 'show']);"), 'app/Http/Controllers/BackupController.php': line('<?php', 'namespace App\\Http\\Controllers;', 'class BackupController extends Controller', '{', '    public function show($file)', '    {', "        return response()->download(storage_path('backups').'/'.$file);", '    }', '}') }) },
  { rule: 'ssrf', about: 'C#, a file on the disk and an entry in a cache are no web addresses',
    fine: [
      CSHARP('[FromQuery] string name', ['    using var stream = System.IO.File.OpenRead(Path.GetFileName(name));', '    return Ok(stream.Length);']),
      CSHARP('[FromQuery] string name', ['    var found = await provider.GetAsync<string>(name);', '    return Ok(found);']),
    ],
    flawed: [
      CSHARP('[FromQuery] string url', ['    var answer = await client.GetAsync(url);', '    return Ok(await answer.Content.ReadAsStringAsync());']),
      CSHARP('[FromQuery] string url', ['    using var web = new WebClient();', '    using var stream = web.OpenRead(url);', '    return Ok(stream.Length);']),
    ] },
  { rule: 'xss-from-input', about: 'PHP, saving a setting and packing a text show nothing',
    fine: [
      laravel({ 'routes/web.php': line('<?php', 'use App\\Http\\Controllers\\LabelController;', "Route::middleware(['auth', 'can:admin'])->post('/labels', [LabelController::class, 'save']);"), 'app/Http/Controllers/LabelController.php': line('<?php', 'namespace App\\Http\\Controllers;', 'use Illuminate\\Http\\Request;', 'class LabelController extends Controller', '{', '    public function save(Request $request)', '    {', '        $settings = \\App\\Models\\Setting::first();', "        foreach (['rows', 'columns'] as $key) {", '            $settings->{$key} = $request->input($key);', '        }', '        $settings->save();', "        return redirect('/labels');", '    }', '}') }),
      { 'show.php': line('<?php', "echo base64_encode($_GET['q']);") },
    ],
    flawed: [{ 'show.php': line('<!doctype html><html lang="en"><head><title>A</title></head><body>', "<?= $_GET['q'] ?>", '</body></html>') }, { 'show.php': line('<?php', "echo base64_decode($_GET['q']);") }] },
  { rule: 'xss-from-input', about: 'Rails, messages about wrong fields hold nothing that was typed', pkg: null,
    fine: RAILS_ERRORS('object.errors.full_messages.join(", ")'), flawed: RAILS_ERRORS('object.nick') },
]);

// ---------- Only one field of an object came from a visitor ----------

const BOOKMARK = (field, more = []) => ({
  'Models/Bookmark.cs': line('namespace Shop.Models;', 'public class Bookmark', '{', '  public int Page { get; set; }', '  public string Title { get; set; }', '  public string FileName { get; set; }', '}'),
  ...CSHARP('string title, int page', ['    var bookmark = new Shop.Models.Bookmark { Page = page, Title = title };', ...more, '    await store.Save(bookmark);', `    System.IO.File.Delete(Path.Join("/data/pictures", bookmark.${field}));`, '    return Ok();']),
});
const JAVA_ITEM = (getter) => ({
  'src/main/java/shop/Item.java': line('package shop;', 'public class Item {', '  private String name;', '  private String code;', '  public String getName() { return name; }', '  public void setName(String name) { this.name = name; }', '  public String getCode() { return code; }', '  public void setCode(String code) { this.code = code; }', '}'),
  'src/main/java/shop/ItemController.java': line('package shop;', 'import org.springframework.jdbc.core.JdbcTemplate;', 'import org.springframework.web.bind.annotation.*;', '@RestController', 'public class ItemController {', '  private final JdbcTemplate jdbcTemplate;', '  public ItemController(JdbcTemplate jdbcTemplate) { this.jdbcTemplate = jdbcTemplate; }', '  @GetMapping("/items")', '  public int count(@RequestParam String name) {', '    Item item = new Item();', '    item.setName(name);', '    item.setCode("A1");', `    return jdbcTemplate.queryForObject("select count(*) from item where code = '" + item.${getter}() + "'", Integer.class);`, '  }', '}'),
});
const GO_ITEM = (field, more = '') => ({
  'go.mod': 'module shop\n\ngo 1.25\n',
  'main.go': line('package main', '', 'import (', '\t"database/sql"', '\t"net/http"', ')', '', 'type Item struct {', '\tName string', '\tCode string', '}', '', 'func count(w http.ResponseWriter, r *http.Request, db *sql.DB) {', '\titem := Item{Name: r.FormValue("name"), Code: "A1"}', more, `\tdb.Query("select count(*) from item where code = '" + item.${field} + "'")`, '}', '', 'func main() {', '\thttp.HandleFunc("/items", func(w http.ResponseWriter, r *http.Request) { count(w, r, db) })', '\thttp.ListenAndServe(":8080", nil)', '}'),
});

cases([
  { rule: 'path-traversal', about: 'C#, another field of the object names the file', fine: BOOKMARK('FileName'), flawed: [BOOKMARK('Title'), BOOKMARK('FileName', ['    bookmark.FileName = title;'])] },
  { rule: 'sql-injection', about: 'Java, another field of the object is part of the query', fine: JAVA_ITEM('getCode'), flawed: JAVA_ITEM('getName') },
  { rule: 'sql-injection', about: 'Go, another field of the object is part of the query', fine: GO_ITEM('Code'), flawed: [GO_ITEM('Name'), GO_ITEM('Code', '\titem.Code = r.FormValue("code")')] },
]);

// ---------- Signing up under another name, and pages that only send visitors on ----------

const KEY = "app.use('/api', (req, res, next) => (req.headers.authorization === process.env.KEY ? next() : res.sendStatus(401)));";
const SHOP_JS = (...rows) => ({ 'server.js': line("import express from 'express';", "import { db } from './db.js';", "import { verifyJWT } from './auth.js';", 'const app = express();', 'app.use(express.json());', "app.post('/orders', verifyJWT, async (req, res) => { await db.orders.create({ name: req.body.name }); res.sendStatus(201); });", ...rows, 'app.listen(3000);'), 'auth.js': line("import jwt from 'jsonwebtoken';", 'export function verifyJWT(req, res, next) {', '  try {', '    req.user = jwt.verify(req.headers.authorization, process.env.KEY);', '    next();', '  } catch {', '    res.sendStatus(401);', '  }', '}') });
const JOIN = (path, call) => SHOP_JS(`app.post('${path}', async (req, res) => {`, '  const { username, password } = req.body;', "  if (password.length < 12) return res.status(400).json({ msg: 'Too short' });", `  await ${call};`, '  res.sendStatus(201);', '});');
const SHOP_CS = (name, ...rows) => ({
  'Shop.csproj': '<Project Sdk="Microsoft.NET.Sdk.Web"/>',
  'Controllers/OrdersController.cs': line('using Microsoft.AspNetCore.Authorization;', 'using Microsoft.AspNetCore.Mvc;', 'namespace Shop;', '[Authorize]', '[Route("api/[controller]")]', 'public class OrdersController(ShopContext context) : Controller', '{', '  [HttpGet]', '  public IActionResult All() => Ok(context.Orders.Where(o => o.UserId == User.Identity.Name));', '}'),
  [`Controllers/${name}Controller.cs`]: line('using Microsoft.AspNetCore.Mvc;', 'namespace Shop;', '[Route("api/[controller]")]', `public class ${name}Controller(ShopContext context) : Controller`, '{', '  [HttpPost]', '  public IActionResult Post([FromBody] NewItem item)', '  {', ...rows, '    context.SaveChanges();', '    return Ok();', '  }', '}'),
});
const SITE_PY = (...rows) => ({ 'requirements.txt': 'flask==3.1.0\n', 'routes.py': line('from flask import Flask, redirect, request, session', 'import database', 'from checks import login_required', '', 'app = Flask(__name__)', '', ...rows) });
const SEND_ON = (body) => ({
  'composer.json': '{"require":{"laravel/framework":"^12.0"}}', artisan: '#!/usr/bin/env php\n',
  'routes/web.php': line('<?php', 'use App\\Models\\Order;', 'use Illuminate\\Support\\Facades\\Route;', "Route::middleware('auth')->group(function () {", "    Route::get('/orders/{orderId}/view', function ($orderId) {", `        ${body}`, '    });', '});'),
});

cases([
  { rule: 'no-login-check', about: 'people make their account under another address', pkg: { express: '^5.1.0', jsonwebtoken: '^9.0.0' },
    fine: [JOIN('/create', 'db.createUser(username, password)'), SHOP_CS('Registrations', '    context.Users.Add(new User { Name = item.Name, Password = hasher.Hash(item.Password) });')],
    flawed: [JOIN('/create', 'db.products.create({ username, password })'), JOIN('/admin/create', 'db.createUser(username, password)'), SHOP_CS('Products', '    context.Products.Add(new Product { Name = item.Name });')] },
  { rule: 'no-owner-check', about: 'Python, the comment is stored for the person who is logged in',
    fine: SITE_PY("@app.route('/posts/<id>', methods=['GET', 'POST'])", '@login_required', 'def post(id):', "    if request.method == 'POST':", "        user = session.get('username')", "        message, success = database.post_comment(user, request.form.get('comment'), id)", '        if not success:', "            error('post', message, session.get('username'))", "        return redirect('/posts/{}'.format(id))", '    post, success = database.get_post(id)', "    return render_template('post.html', post=post)"),
    flawed: SITE_PY("@app.route('/posts/<id>', methods=['POST'])", '@login_required', 'def change(id):', "    database.execute('UPDATE posts SET text = ? WHERE id = ?', (request.form.get('text'), id))", "    return redirect('/posts')") },
  { rule: 'no-owner-check', about: 'Laravel, an old address that sends visitors on', fine: SEND_ON("return redirect()->route('orders.show', $orderId);"), flawed: SEND_ON("return view('order', ['order' => Order::find($orderId)]);") },
  { rule: 'whole-user-sent', about: 'Mongoose, the query says which fields it wants', pkg: { express: '^5.1.0', mongoose: '^9.0.0' },
    fine: ["User.find({}, 'username email')", 'User.find({}, { username: 1, email: 1 })'].map((query) => SHOP_JS(KEY, "app.get('/api/people', async (req, res) => {", `  const users = await ${query};`, '  res.json(users);', '});')),
    flawed: ['User.find({})', "User.find({}, 'username password')"].map((query) => SHOP_JS(KEY, "app.get('/api/people', async (req, res) => {", `  const users = await ${query};`, '  res.json(users);', '});')) },
]);
