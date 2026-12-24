// Frameworks that write their addresses in ways of their own. Each app has one address that is open by mistake and one that is not.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CODE_CHECKS } from '../src/checks/index.js';
import { runChecks } from '../src/engine/scan.js';
import { makeProject } from './helpers.js';

async function look(files, pkg = null) {
  const project = makeProject(files, { pkg });
  const { hits, notes, runs } = await runChecks(CODE_CHECKS, project, { project, online: false });
  assert.deepEqual(notes.filter((n) => /stopped|could not be read/.test(n)), []);
  return {
    addresses: (project.endpoints ?? []).map((e) => `${e.method} ${e.path} ${e.login}`),
    open: hits.filter((h) => h.rule === 'no-login-check').map((h) => `${h.certainty} ${h.file}:${h.line}`),
    notes, run: runs.find((r) => r.id === 'api'),
  };
}
const npm = (name) => ({ dependencies: { [name]: '*' } });
const py = (name) => ({ 'requirements.txt': `${name}\n` });

// name: [files, package.json, addresses, what is reported as open]
const APPS = {
  // --- JavaScript and TypeScript ---
  'AdonisJS 6': [{
    'start/routes.ts': "import router from '@adonisjs/core/services/router'\nimport { middleware } from '#start/kernel'\nconst OrdersController = () => import('#controllers/orders_controller')\nrouter.group(() => {\n  router.delete('/orders/:id', [OrdersController, 'destroy'])\n  router.group(() => {\n    router.get('/me', [OrdersController, 'me'])\n    router.resource('bills', OrdersController).apiOnly()\n  }).prefix('/account').use(middleware.auth())\n}).prefix('/api')\n",
    'app/controllers/orders_controller.ts': "import Order from '#models/order'\nexport default class OrdersController {\n  async destroy({ params }) { await (await Order.findOrFail(params.id)).delete() }\n  async me({ auth }) { return auth.user }\n}\n",
  }, { ...npm('@adonisjs/core'), imports: { '#controllers/*': './app/controllers/*.js' } },
  ['GET /api/account/bills yes', 'POST /api/account/bills yes', 'DELETE /api/account/bills/:id yes', 'GET /api/account/bills/:id yes', 'PUT /api/account/bills/:id yes', 'GET /api/account/me yes', 'DELETE /api/orders/:id no'], ['likely start/routes.ts:5']],
  'AdonisJS 5': [{
    'start/routes.ts': "import Route from '@ioc:Adonis/Core/Route'\nRoute.group(() => {\n  Route.delete('/orders/:id', 'OrdersController.destroy')\n  Route.get('/me', 'OrdersController.me').middleware('auth')\n  Route.resource('posts', 'OrdersController').only(['store', 'destroy']).middleware({ store: ['auth'] })\n}).prefix('api')\n",
    'app/Controllers/Http/OrdersController.ts': "import Order from 'App/Models/Order'\nexport default class OrdersController {\n  public async destroy({ params }) { const order = await Order.findOrFail(params.id)\n    await order.delete() }\n  public async store({ request }) { await Order.create(request.only(['name'])) }\n  public async me({ auth }) { return auth.user }\n}\n",
  }, npm('@adonisjs/core'), ['GET /api/me yes', 'DELETE /api/orders/:id no', 'POST /api/posts yes', 'DELETE /api/posts/:id no'], ['likely start/routes.ts:3', 'likely start/routes.ts:5']],
  LoopBack: [{ 'src/controllers/order.controller.ts': "import { del, get, operation, param } from '@loopback/rest';\nimport { authenticate } from '@loopback/authentication';\nexport class OrderController {\n  @del('/orders/{id}')\n  async remove(@param.path.number('id') id: number) { await this.repo.deleteById(id); }\n  @authenticate('jwt')\n  @get('/me')\n  async me() { return this.user; }\n  @authenticate('jwt')\n  @operation('patch', '/me')\n  async change() { await this.repo.updateById(this.user.id, {}); }\n}\n" }, npm('@loopback/rest'), ['GET /me yes', 'PATCH /me yes', 'DELETE /orders/{id} no'], ['likely src/controllers/order.controller.ts:4']],
  'routing-controllers': [{ 'src/OrderController.ts': "import { JsonController, Param, Get, Delete, Authorized, UseBefore } from 'routing-controllers';\nimport { AuthMiddleware } from './auth';\n@JsonController('/orders')\nexport class OrderController {\n  @Delete('/:id')\n  async remove(@Param('id') id: number) { await this.repo.delete(id); }\n  @Authorized()\n  @Get('/mine')\n  async mine() { return this.repo.find(); }\n  @UseBefore(AuthMiddleware)\n  @Get('/late')\n  async late() { return this.repo.find(); }\n}\n" }, npm('routing-controllers'), ['DELETE /orders/:id no', 'GET /orders/late yes', 'GET /orders/mine yes'], ['likely src/OrderController.ts:5']],
  tsoa: [{ 'src/orderController.ts': "import { Route, Get, Delete, Path, Security, Controller } from 'tsoa';\n@Route('orders')\nexport class OrderController extends Controller {\n  @Delete('{id}')\n  public async remove(@Path() id: number) { await repo.delete(id); }\n  @Security('jwt')\n  @Get('mine')\n  public async mine() { return repo.find(); }\n}\n" }, npm('tsoa'), ['DELETE /orders/{id} no', 'GET /orders/mine yes'], ['likely src/orderController.ts:4']],
  InversifyJS: [{ 'src/orders.ts': "import { controller, httpGet, httpDelete } from 'inversify-express-utils';\nimport { requireLogin } from './auth';\n@controller('/orders')\nexport class Orders {\n  @httpDelete('/:id') async remove(req, res) { await this.repo.delete(req.params.id); }\n  @httpGet('/mine', requireLogin) async mine(req, res) { return this.repo.find(); }\n}\n" }, npm('inversify-express-utils'), ['DELETE /orders/:id no', 'GET /orders/mine yes'], ['likely src/orders.ts:5']],
  Polka: [{ 'server.js': "const polka = require('polka');\npolka()\n  .delete('/orders/:id', async (req, res) => { await db.query('DELETE FROM orders WHERE id = $1', [req.params.id]); res.end(); })\n  .get('/me', requireLogin, (req, res) => res.end(req.user.name))\n  .listen(3000);\n" }, npm('polka'), ['GET /me yes', 'DELETE /orders/:id no'], ['likely server.js:2']],
  'Azure Functions in JavaScript': [{ 'src/functions/orders.js': "const { app } = require('@azure/functions');\napp.http('removeOrder', { methods: ['DELETE'], authLevel: 'anonymous', route: 'orders/{id}', handler: async (request) => { await db.query('DELETE FROM orders WHERE id = $1', [request.params.id]); return { body: 'ok' }; } });\napp.http('clean', { methods: ['POST'], authLevel: 'function', handler: async () => { await db.query('DELETE FROM carts'); return { body: 'ok' }; } });\n" }, npm('@azure/functions'), ['POST /api/clean yes', 'DELETE /api/orders/{id} no'], ['likely src/functions/orders.js:2']],
  'Azure Functions with function.json': [{
    'RemoveOrder/function.json': '{"bindings":[{"authLevel":"anonymous","type":"httpTrigger","direction":"in","name":"req","methods":["delete"],"route":"orders/{id}"},{"type":"http","direction":"out","name":"res"}]}',
    'RemoveOrder/index.js': "module.exports = async function (context, req) { await db.query('DELETE FROM orders WHERE id = $1', [req.params.id]); context.res = { body: 'ok' }; };\n",
    'Clean/function.json': '{"bindings":[{"authLevel":"function","type":"httpTrigger","methods":["post"]}]}',
    'Clean/index.js': "module.exports = async function (context, req) { await db.query('DELETE FROM carts'); context.res = { body: 'ok' }; };\n",
  }, npm('pg'), ['POST /api/Clean yes', 'DELETE /api/orders/{id} no'], ['likely RemoveOrder/index.js:1']],

  // --- Python ---
  'Flask-RESTful': [{ ...py('flask-restful'), 'app.py': "from flask import Flask, session\nfrom flask_restful import Api, Resource\napp = Flask(__name__)\napi = Api(app, prefix='/api')\nclass Order(Resource):\n    def get(self, id):\n        if 'user' not in session:\n            abort(401)\n        return db.orders.get(id)\n    def delete(self, id):\n        db.session.delete(db.orders.get(id))\n        db.session.commit()\nclass Bill(Resource):\n    method_decorators = [login_required]\n    def delete(self, id):\n        db.session.delete(db.bills.get(id))\napi.add_resource(Order, '/orders/<int:id>')\napi.add_resource(Bill, '/bills/<int:id>', '/old/<int:id>')\n" }, null, ['DELETE /api/bills/<int:id> yes', 'DELETE /api/old/<int:id> yes', 'DELETE /api/orders/<int:id> no', 'GET /api/orders/<int:id> yes'], ['likely app.py:10']],
  'Flask-RESTX': [{ ...py('flask-restx'), 'app.py': "from flask_restx import Api, Namespace, Resource\nns = Namespace('orders', path='/shop/orders')\n@ns.route('/<int:id>')\nclass Order(Resource):\n    @jwt_required()\n    def get(self, id):\n        return db.orders.get(id)\n    def delete(self, id):\n        db.session.delete(db.orders.get(id))\napi = Api()\napi.add_namespace(ns)\n" }, null, ['DELETE /shop/orders/<int:id> no', 'GET /shop/orders/<int:id> yes'], ['likely app.py:8']],
  'Flask with add_url_rule': [{ ...py('flask'), 'app.py': "from flask import Flask\nfrom flask.views import MethodView\napp = Flask(__name__)\ndef remove(id):\n    db.session.delete(db.orders.get(id))\nclass Bill(MethodView):\n    decorators = [login_required]\n    def delete(self, id):\n        db.session.delete(db.bills.get(id))\napp.add_url_rule('/orders/<int:id>', view_func=remove, methods=['DELETE'])\napp.add_url_rule('/notes/<int:id>', view_func=login_required(remove), methods=['DELETE'])\napp.add_url_rule('/bills/<int:id>', view_func=Bill.as_view('bill'))\n" }, null, ['DELETE /bills/<int:id> yes', 'DELETE /notes/<int:id> yes', 'DELETE /orders/<int:id> no'], ['likely app.py:4']],
  Tornado: [{ ...py('tornado'), 'app.py': "import tornado.web\nclass Base(tornado.web.RequestHandler):\n    def get_current_user(self):\n        return self.get_secure_cookie('user')\nclass Order(Base):\n    def delete(self, id):\n        db.execute('DELETE FROM orders WHERE id = %s', (id,))\nclass Me(Base):\n    @tornado.web.authenticated\n    def get(self):\n        self.write(self.current_user)\ndef make_app():\n    return tornado.web.Application([(r'/orders/(\\d+)', Order), tornado.web.url(r'/me', Me)])\n" }, null, ['GET /me yes', 'DELETE /orders/<id> no'], ['likely app.py:6']],
  Bottle: [{ ...py('bottle'), 'app.py': "from bottle import delete, get, route, run\n@delete('/orders/<id>')\ndef remove(id):\n    db.execute('DELETE FROM orders WHERE id = ?', (id,))\n@route('/bills/<id>', method='DELETE')\n@login_required\ndef remove_bill(id):\n    db.execute('DELETE FROM bills WHERE id = ?', (id,))\nrun()\n" }, null, ['DELETE /bills/<id> yes', 'DELETE /orders/<id> no'], ['likely app.py:3']],
  Litestar: [{ ...py('litestar'), 'app.py': "from litestar import Controller, Litestar, delete, get\nclass OrderController(Controller):\n    path = '/orders'\n    @delete('/{id:int}')\n    async def remove(self, id: int) -> None:\n        await repo.delete(id)\n    @get('/mine', guards=[requires_login])\n    async def mine(self) -> list:\n        return await repo.list()\napp = Litestar([OrderController])\n" }, null, ['DELETE /orders/{id:int} no', 'GET /orders/mine yes'], ['likely app.py:5']],
  Falcon: [{ ...py('falcon'), 'app.py': "import falcon\nclass Order:\n    def on_delete(self, req, resp, id):\n        db.execute('DELETE FROM orders WHERE id = %s', (id,))\n    @falcon.before(authenticate)\n    def on_get(self, req, resp, id):\n        resp.media = db.fetch(id)\napp = falcon.App()\norder = Order()\napp.add_route('/orders/{id}', order)\n" }, null, ['DELETE /orders/{id} no', 'GET /orders/{id} yes'], ['likely app.py:3']],
  Starlette: [{ ...py('starlette'), 'app.py': "from starlette.applications import Starlette\nfrom starlette.authentication import requires\nfrom starlette.routing import Mount, Route\nasync def remove(request):\n    await db.execute('DELETE FROM orders WHERE id = :id', {'id': request.path_params['id']})\n@requires('authenticated')\nasync def me(request):\n    return JSONResponse(request.user.name)\napp = Starlette(routes=[Mount('/api', routes=[Route('/orders/{id:int}', remove, methods=['DELETE']), Route('/me', me)])])\n" }, null, ['GET /api/me yes', 'DELETE /api/orders/{id:int} no'], ['likely app.py:4']],
  aiohttp: [{ ...py('aiohttp'), 'app.py': "from aiohttp import web\nasync def remove(request):\n    await db.execute('DELETE FROM orders WHERE id = $1', request.match_info['id'])\nasync def clean(request):\n    await db.execute('DELETE FROM carts')\n@login_required\nasync def me(request):\n    return web.json_response({'name': request['user']})\napp = web.Application()\napp.add_routes([web.delete('/orders/{id}', remove), web.get('/me', me)])\napp.router.add_route('POST', '/clean', clean)\n" }, null, ['POST /clean no', 'GET /me yes', 'DELETE /orders/{id} no'], ['likely app.py:2', 'likely app.py:4']],
  Pyramid: [{ ...py('pyramid'), 'app.py': "from pyramid.config import Configurator\nfrom pyramid.view import view_config\n@view_config(route_name='order', request_method='DELETE', renderer='json')\ndef remove(request):\n    request.dbsession.delete(request.dbsession.get(Order, request.matchdict['id']))\n@view_config(route_name='bill', request_method='DELETE', permission='edit')\ndef remove_bill(request):\n    request.dbsession.delete(request.dbsession.get(Bill, request.matchdict['id']))\nconfig = Configurator()\nconfig.add_route('order', '/orders/{id}')\nconfig.add_route('bill', '/bills/{id}')\n" }, null, ['DELETE /bills/{id} yes', 'DELETE /orders/{id} no'], ['likely app.py:4']],
  'Django Ninja': [{ ...py('django-ninja'), 'shop/api.py': "from ninja import NinjaAPI\napi = NinjaAPI()\n@api.delete('/orders/{order_id}')\ndef remove(request, order_id: int):\n    Order.objects.get(id=order_id).delete()\n@api.delete('/bills/{bill_id}', auth=django_auth)\ndef remove_bill(request, bill_id: int):\n    request.user.bills.get(id=bill_id).delete()\n" }, null, ['DELETE /bills/{bill_id} yes', 'DELETE /orders/{order_id} no'], ['likely shop/api.py:4']],
  Odoo: [{ 'controllers/main.py': "from odoo import http\nfrom odoo.http import request\nclass Shop(http.Controller):\n    @http.route('/shop/orders/<int:order_id>/delete', type='http', auth='public')\n    def remove(self, order_id, **kw):\n        request.env['shop.order'].sudo().browse(order_id).unlink()\n    @http.route('/shop/mine', type='http', auth='user')\n    def mine(self, **kw):\n        return request.render('shop.mine', {})\n    @http.route('/shop/orders/<int:order_id>/change', type='json')\n    def change(self, order_id, state):\n        request.env['shop.order'].browse(order_id).write({'state': state})\n" }, null, ['ALL /shop/mine yes', 'POST /shop/orders/<int:order_id>/change yes', 'ALL /shop/orders/<int:order_id>/delete no'], ['likely controllers/main.py:5']],
  'Azure Functions in Python': [{ ...py('azure-functions'), 'function_app.py': "import azure.functions as func\napp = func.FunctionApp(http_auth_level=func.AuthLevel.FUNCTION)\n@app.route(route='orders/{id}', methods=['DELETE'], auth_level=func.AuthLevel.ANONYMOUS)\ndef remove(req: func.HttpRequest) -> func.HttpResponse:\n    db.execute('DELETE FROM orders WHERE id = %s', (req.route_params['id'],))\n    return func.HttpResponse('ok')\n@app.route(route='clean')\ndef clean(req: func.HttpRequest) -> func.HttpResponse:\n    db.execute('DELETE FROM carts')\n    return func.HttpResponse('ok')\n" }, null, ['ALL /api/clean yes', 'DELETE /api/orders/{id} no'], ['likely function_app.py:4']],

  // --- Java and Kotlin ---
  'Vert.x': [{ 'src/main/java/Main.java': 'import io.vertx.ext.web.Router;\npublic class Main extends AbstractVerticle {\n  public void start() {\n    Router router = Router.router(vertx);\n    router.route().handler(BodyHandler.create());\n    router.route("/account/*").handler(JWTAuthHandler.create(jwt));\n    router.delete("/orders/:id").handler(this::remove);\n    router.delete("/account/bills/:id").handler(this::remove);\n    router.get("/me").handler(this::requireLogin).handler(this::me);\n    router.post("/notes").handler(ctx -> { client.query("INSERT INTO notes VALUES (1)").execute(); ctx.end(); });\n  }\n  void remove(RoutingContext ctx) { client.preparedQuery("DELETE FROM orders WHERE id = $1").execute(Tuple.of(ctx.pathParam("id"))); }\n  void me(RoutingContext ctx) { ctx.json(ctx.user().principal()); }\n}\n' }, null, ['DELETE /account/bills/:id yes', 'GET /me yes', 'POST /notes no', 'DELETE /orders/:id no'], ['likely src/main/java/Main.java:10', 'likely src/main/java/Main.java:7']],
  'Javalin with the function in another class': [{
    'src/main/java/App.java': 'import io.javalin.Javalin;\npublic class App {\n  public static void main(String[] args) {\n    Javalin app = Javalin.create().start(7000);\n    app.delete("/orders/{id}", OrderController::delete);\n    app.delete("/bills/{id}", BillController::delete);\n    app.delete("/notes/{id}", new RemoveNote());\n  }\n}\n',
    'src/main/java/OrderController.java': 'public class OrderController {\n  public static void delete(Context ctx) { dao.delete(ctx.pathParam("id")); }\n}\n',
    'src/main/java/BillController.java': 'public class BillController {\n  public static void delete(Context ctx) { if (ctx.sessionAttribute("user") == null) throw new UnauthorizedResponse(); dao.delete(ctx.pathParam("id")); }\n}\n',
    'src/main/java/RemoveNote.java': 'public class RemoveNote implements Handler {\n  public void handle(Context ctx) { if (ctx.sessionAttribute("user") == null) throw new UnauthorizedResponse(); dao.delete(ctx.pathParam("id")); }\n}\n',
  }, null, ['DELETE /bills/{id} yes', 'DELETE /notes/{id} yes', 'DELETE /orders/{id} no'], ['likely src/main/java/App.java:5']],
  Dropwizard: [{ 'src/main/java/OrderResource.java': 'import jakarta.ws.rs.*;\n@Path("/orders")\npublic class OrderResource {\n  @DELETE @Path("/{id}")\n  public void remove(@PathParam("id") long id) { dao.delete(id); }\n  @DELETE @Path("/mine/{id}")\n  public void removeMine(@Auth User user, @PathParam("id") long id) { dao.deleteFor(user.getId(), id); }\n}\n' }, null, ['DELETE /orders/{id} no', 'DELETE /orders/mine/{id} yes'], ['likely src/main/java/OrderResource.java:4']],
  Play: [{
    'conf/routes': '# Orders\nDELETE  /orders/:id        controllers.OrderController.delete(id: Long)\nDELETE  /bills/:id         controllers.BillController.delete(id: Long)\nGET     /assets/*file      controllers.Assets.versioned(path="/public", file: Asset)\n',
    'app/controllers/OrderController.java': 'package controllers;\nimport play.mvc.*;\npublic class OrderController extends Controller {\n  public Result delete(Long id) { orders.delete(id); return ok(); }\n}\n',
    'app/controllers/BillController.java': 'package controllers;\nimport play.mvc.*;\n@Security.Authenticated(Secured.class)\npublic class BillController extends Controller {\n  public Result delete(Long id) { bills.delete(id); return ok(); }\n}\n',
  }, null, ['DELETE /bills/:id yes', 'DELETE /orders/:id no'], ['likely conf/routes:2']],
  'Azure Functions in Java': [{ 'src/main/java/Remove.java': 'import com.microsoft.azure.functions.annotation.*;\npublic class Remove {\n  @FunctionName("RemoveOrder")\n  public HttpResponseMessage run(@HttpTrigger(name = "req", methods = {HttpMethod.DELETE}, authLevel = AuthorizationLevel.ANONYMOUS, route = "orders/{id}") HttpRequestMessage<Optional<String>> request, @BindingName("id") String id) { dao.delete(id); return ok(request); }\n  @FunctionName("Clean")\n  public HttpResponseMessage clean(@HttpTrigger(name = "req", methods = {HttpMethod.POST}, authLevel = AuthorizationLevel.FUNCTION) HttpRequestMessage<Optional<String>> request) { dao.deleteAll(); return ok(request); }\n}\n' }, null, ['POST /api/Clean yes', 'DELETE /api/orders/{id} no'], ['likely src/main/java/Remove.java:3']],

  // --- C# ---
  'Razor Pages': [{
    'Program.cs': 'builder.Services.AddRazorPages(options => {\n  options.Conventions.AuthorizeFolder("/Orders");\n  options.Conventions.AllowAnonymousToPage("/Orders/Index");\n});\n',
    'Pages/Orders/Delete.cshtml': '@page "{id:int}"\n@model DeleteModel\n',
    'Pages/Orders/Delete.cshtml.cs': 'using Microsoft.AspNetCore.Mvc.RazorPages;\npublic class DeleteModel : PageModel {\n  public async Task<IActionResult> OnPostAsync(int id) { _db.Orders.Remove(await _db.Orders.FindAsync(id)); await _db.SaveChangesAsync(); return RedirectToPage("./Index"); }\n}\n',
    'Pages/Notes/Index.cshtml': '@page\n@model NotesModel\n',
    'Pages/Notes/Index.cshtml.cs': 'using Microsoft.AspNetCore.Mvc.RazorPages;\npublic class NotesModel : PageModel {\n  public async Task<IActionResult> OnPostClearAsync() { _db.Notes.RemoveRange(_db.Notes); await _db.SaveChangesAsync(); return Page(); }\n}\n',
    'Areas/Admin/Pages/Users.cshtml': '@page\n@model UsersModel\n',
    'Areas/Admin/Pages/Users.cshtml.cs': 'using Microsoft.AspNetCore.Mvc.RazorPages;\n[Authorize(Roles = "Admin")]\npublic class UsersModel : PageModel {\n  public async Task OnPostAsync(int id) { _db.Users.Remove(await _db.Users.FindAsync(id)); await _db.SaveChangesAsync(); }\n}\n',
  }, null, ['POST /Admin/Users yes', 'POST /Notes?handler=Clear no', 'POST /Orders/Delete/{id:int} yes'], ['likely Pages/Notes/Index.cshtml.cs:3']],
  Blazor: [{
    'Components/Pages/Orders.razor': '@page "/orders"\n@inject ShopDb Db\n<button @onclick="() => Delete(1)">Delete</button>\n@code {\n  async Task Delete(int id) { Db.Orders.Remove(await Db.Orders.FindAsync(id)); await Db.SaveChangesAsync(); }\n}\n',
    'Components/Pages/Account.razor': '@page "/account"\n@attribute [Authorize]\n@code { async Task Save() { Db.Update(user); await Db.SaveChangesAsync(); } }\n',
    'Components/Pages/Admin/_Imports.razor': '@attribute [Authorize(Roles = "Admin")]\n',
    'Components/Pages/Admin/Users.razor': '@page "/admin/users"\n@code { async Task Delete(int id) { Db.Users.Remove(await Db.Users.FindAsync(id)); await Db.SaveChangesAsync(); } }\n',
  }, null, ['ALL /account yes', 'ALL /admin/users yes', 'ALL /orders no'], ['likely Components/Pages/Orders.razor:1']],
  'Web Forms': [{
    'Web.config': '<configuration>\n  <location path="Bills.aspx"><system.web><authorization><deny users="?" /></authorization></system.web></location>\n</configuration>\n',
    'Admin/Web.config': '<configuration><system.web><authorization><allow roles="Admin"/><deny users="*" /></authorization></system.web></configuration>',
    'Admin/Users.aspx': '<%@ Page Language="C#" Inherits="Shop.Users" %>',
    'Admin/Users.aspx.cs': 'using System.Web.UI;\nnamespace Shop { public partial class Users : Page { void Page_Load() { Db.Execute("DELETE FROM Users WHERE Id=@id", Request["id"]); } } }\n',
    'Bills.aspx': '<%@ Page Language="C#" CodeBehind="Bills.aspx.cs" Inherits="Shop.Bills" %>',
    'Bills.aspx.cs': 'using System.Web.UI;\nnamespace Shop { public partial class Bills : Page { void Page_Load() { Db.Execute("DELETE FROM Bills WHERE Id=@id", Request["id"]); } } }\n',
    'Orders.aspx': '<%@ Page Language="C#" Inherits="Shop.Orders" MasterPageFile="~/Site.Master" %>',
    'Orders.aspx.cs': 'using System.Web.UI;\nnamespace Shop { public partial class Orders : Page { void Page_Load() { Db.Execute("DELETE FROM Orders WHERE Id=@id", Request["id"]); } } }\n',
    'Site.Master.cs': 'using System.Web.UI;\nnamespace Shop { public partial class SiteMaster : MasterPage { void Page_Load() { if (Session["user"] == null) Response.Redirect("~/Login.aspx"); } } }\n',
    'Carts.aspx': '<%@ Page Language="C#" Inherits="Shop.Carts" %>',
    'Carts.aspx.cs': 'using System.Web.UI;\nnamespace Shop {\n  public partial class Carts : Page {\n    void Page_Load() { Db.Execute("DELETE FROM Carts WHERE Id=@id", Request["id"]); }\n    [WebMethod] public static string Rename(int id, string name) { Db.Execute("UPDATE Carts SET Name=@n WHERE Id=@id", name, id); return "ok"; }\n  }\n}\n',
  }, null, ['ALL /Admin/Users.aspx yes', 'ALL /Bills.aspx yes', 'ALL /Carts.aspx no', 'POST /Carts.aspx/Rename no', 'ALL /Orders.aspx yes'], ['likely Carts.aspx.cs:3', 'likely Carts.aspx.cs:5']],
  'Azure Functions in C#': [{ 'RemoveOrder.cs': 'using Microsoft.Azure.Functions.Worker;\npublic class Orders {\n  [Function("RemoveOrder")]\n  public async Task<HttpResponseData> Remove([HttpTrigger(AuthorizationLevel.Anonymous, "delete", Route = "orders/{id}")] HttpRequestData req, string id) { await _db.Orders.Where(o => o.Id == id).ExecuteDeleteAsync(); return req.CreateResponse(); }\n  [Function("Clean")]\n  public async Task<HttpResponseData> Clean([HttpTrigger(AuthorizationLevel.Function, "post")] HttpRequestData req) { await _db.Carts.ExecuteDeleteAsync(); return req.CreateResponse(); }\n}\n' }, null, ['POST /api/Clean yes', 'DELETE /api/orders/{id} no'], ['likely RemoveOrder.cs:3']],

  // --- Go and Ruby ---
  Revel: [{ 'conf/routes': 'DELETE  /orders/:id   Orders.Delete\nGET     /me           Orders.Me\n', 'app/controllers/orders.go': 'package controllers\n\nimport "github.com/revel/revel"\n\ntype Orders struct {\n\t*revel.Controller\n}\n\nfunc (c Orders) Delete(id int) revel.Result {\n\tdb.Delete(&Order{}, id)\n\treturn c.Redirect("/")\n}\n\nfunc (c Orders) Me() revel.Result {\n\tif c.Session["user"] == nil {\n\t\treturn c.Forbidden("401")\n\t}\n\treturn c.Render()\n}\n' }, null, ['GET /me yes', 'DELETE /orders/:id no'], ['likely conf/routes:1']],
  Grape: [{ 'app/api/orders.rb': "class Orders < Grape::API\n  prefix :api\n  version 'v1', using: :path\n  resource :orders do\n    delete ':id' do\n      Order.find(params[:id]).destroy\n    end\n    get :mine do\n      authenticate!\n      current_user.orders\n    end\n    route_param :id do\n      put do\n        authenticate!\n        current_user.orders.find(params[:id]).update(state: params[:state])\n      end\n    end\n  end\nend\n" }, null, ['DELETE /api/v1/orders/:id no', 'PUT /api/v1/orders/:id yes', 'GET /api/v1/orders/mine yes'], ['likely app/api/orders.rb:5']],
};

for (const [name, [files, pkg, addresses, open]] of Object.entries(APPS)) {
  test(`${name}: the addresses are found, and only the open ones are reported`, async () => {
    const found = await look(files, pkg);
    assert.deepEqual(found.addresses, addresses);
    assert.deepEqual(found.open.filter((x) => x.startsWith('likely')).sort(), open);
    assert.equal(found.run.status, 'checked');
  });
}

// --- Frameworks that are not read ---
test('the report says so when an app uses a framework whose addresses are not read', async () => {
  for (const [name, files, pkg] of [
    ['Feathers', { 'src/app.js': "import { feathers } from '@feathersjs/feathers';\nconst app = feathers();\napp.use('orders', new OrderService());\n" }, npm('@feathersjs/feathers')],
    ['Strapi', { 'src/index.js': 'module.exports = { register() {} };\n' }, npm('@strapi/strapi')],
    ['Meteor', { 'server/main.js': "import { Meteor } from 'meteor/meteor';\nMeteor.methods({ 'orders.remove'(id) { Orders.remove(id); } });\n" }, npm('meteor-node-stubs')],
    ['CherryPy', { 'app.py': "import cherrypy\nclass Shop:\n    @cherrypy.expose\n    def remove(self, id):\n        db.execute('DELETE FROM orders WHERE id = ?', (id,))\ncherrypy.quickstart(Shop())\n" }, null],
    ['Drupal', { 'composer.json': '{"require":{"drupal/core-recommended":"^11"}}', 'web/modules/custom/shop/src/Controller/Orders.php': '<?php\nnamespace Drupal\\shop\\Controller;\nclass Orders extends ControllerBase { public function delete($id) { return []; } }\n' }, null],
    ['Struts', { 'src/main/java/OrderAction.java': 'import com.opensymphony.xwork2.ActionSupport;\npublic class OrderAction extends ActionSupport { public String delete() { return SUCCESS; } }\n' }, null],
    ['FastEndpoints', { 'Remove.cs': 'using FastEndpoints;\npublic class Remove : Endpoint<RemoveRequest> { public override void Configure() { Delete("/orders/{id}"); AllowAnonymous(); } }\n' }, null],
    ['Beego', { 'main.go': 'package main\n\nimport beego "github.com/beego/beego/v2/server/web"\n\nfunc main() {\n\tbeego.Run()\n}\n' }, null],
    ['Hanami', { 'config/routes.rb': "module Shop\n  class Routes < Hanami::Routes\n    delete '/orders/:id', to: 'orders.destroy'\n  end\nend\n" }, null],
    ['Vapor', { 'Package.swift': 'let package = Package(dependencies: [.package(url: "https://github.com/vapor/vapor.git", from: "4.0.0")])\n', 'Sources/App/routes.swift': 'import Vapor\nfunc routes(_ app: Application) throws { }\n' }, null],
    ['Shelf', { 'pubspec.yaml': 'name: shop\ndependencies:\n  shelf: ^1.4.0\n  shelf_router: ^1.1.0\n', 'bin/server.dart': 'final router = Router();\n' }, null],
  ]) {
    const { addresses, run, notes } = await look(files, pkg);
    assert.deepEqual(addresses, [], name);
    assert.equal(run.status, 'failed', name);
    assert.equal(run.why, `This app uses ${name}. SENTINEL cannot read which addresses it answers, so it did not check whether each of them asks for a login.`);
    assert.ok(notes.includes(run.why), name);
  }
});

test('with other addresses in the app, the check counts as done in part', async () => {
  const { addresses, run } = await look({ 'server.js': "const grpc = require('@grpc/grpc-js');\nconst app = require('express')();\napp.get('/health', (req, res) => res.send('ok'));\nconst server = new grpc.Server();\nserver.addService(shopProto.Shop.service, { deleteOrder });\n" }, { dependencies: { '@grpc/grpc-js': '1', express: '5', sails: '1' } });
  assert.deepEqual(addresses, ['GET /health public']);
  assert.equal(run.status, 'partial');
  assert.equal(run.why, 'This app uses Sails and gRPC. SENTINEL cannot read which addresses they answer, so it did not check whether each of them asks for a login.');
});

test('a known framework without a single address is named, unless it only hands out files', async () => {
  const loaded = await look({ 'server.js': "const express = require('express');\nconst { loadAll } = require('some-loader');\nconst app = express();\nloadAll(app, __dirname + '/api');\napp.listen(3000);\n" }, npm('express'));
  assert.equal(loaded.run.status, 'failed');
  assert.match(loaded.run.why, /^This app uses Express, but SENTINEL did not find any address in its code\./);
  const files = await look({ 'server.js': "const express = require('express');\nconst app = express();\napp.use(express.static('public'));\napp.listen(3000);\n" }, npm('express'));
  assert.equal(files.run.status, 'not-applicable');
  for (const other of [
    { 'pay/pp_express.php': '<?php\nclass PpExpress { public function express() { return $this->load->view("pay"); } }\n' }, // Only the name is the same.
    { 'mock-server.ts': "import express from 'express';\nconst app = express();\napp.use(createMiddleware(...handlers));\n" },
    { 'requirements.txt': 'cherrypy\n', 'main.py': "from cherrypy import wsgiserver\nprint('hi')\n" },
  ]) assert.doesNotMatch((await look(other)).notes.join(' '), /This app uses/);
  const page = await look({ 'index.html': '<!doctype html><html lang="en"><title>Hi</title><h1>Hi</h1></html>' });
  assert.equal(page.run.status, 'not-applicable');
});
