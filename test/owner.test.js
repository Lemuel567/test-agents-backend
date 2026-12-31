// Somebody else's record: the page asks for a login, but takes the ID of the record from whoever sends it.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CODE_CHECKS } from '../src/checks/index.js';
import { runChecks } from '../src/engine/scan.js';
import { makeProject } from './helpers.js';

const php = (body) => ({ 'composer.json': '{"require":{"laravel/framework":"^11"}}', 'routes/web.php': "<?php\nuse App\\Http\\Controllers\\OrderController;\nRoute::middleware('auth')->group(function () {\n  Route::post('/orders/pay', [OrderController::class, 'pay']);\n});\n", 'app/Http/Controllers/OrderController.php': `<?php\nnamespace App\\Http\\Controllers;\nclass OrderController extends Controller {\n  public function pay(Request $request) {\n    ${body}\n    return back();\n  }\n}\n` });
const java = (params, body, service = '') => ({ 'pom.xml': '<project><dependencies><dependency><artifactId>spring-boot-starter-web</artifactId></dependency></dependencies></project>', 'src/main/java/OrderController.java': `import org.springframework.web.bind.annotation.*;\n@RestController\npublic class OrderController {\n  @PreAuthorize("isAuthenticated()")\n  @PostMapping("/orders/pay")\n  public Order pay(${params}) {\n    ${body}\n  }\n}\n`, ...(service && { 'src/main/java/OrderService.java': `@Service\npublic class OrderService {\n  ${service}\n}\n` }) });
const rb = (body) => ({ 'Gemfile': "gem 'rails'\n", 'config/routes.rb': "Rails.application.routes.draw do\n  post '/orders/pay', to: 'orders#pay'\nend\n", 'app/controllers/orders_controller.rb': `class OrdersController < ApplicationController\n  before_action :authenticate_user!\n  def pay\n    ${body}\n    redirect_to root_path\n  end\nend\n` });
const cs = (params, body) => ({ 'Shop.csproj': '<Project Sdk="Microsoft.NET.Sdk.Web"></Project>', 'Controllers/OrderController.cs': `[Authorize]\npublic class OrderController : Controller {\n  [HttpPost("/orders/pay")]\n  public async Task<IActionResult> Pay(${params}) {\n    ${body}\n    return Ok();\n  }\n}\n` });
const go = (body) => ({ 'go.mod': 'module shop\n\ngo 1.24\n', 'main.go': `package main\n\nimport "net/http"\n\nfunc main() {\n\thttp.HandleFunc("POST /orders/pay", requireLogin(pay))\n\thttp.ListenAndServe(":8080", nil)\n}\n\nfunc pay(w http.ResponseWriter, r *http.Request) {\n\t${body}\n}\n` });
const CASES = {
  'php update': [php('$order = Order::findOrFail($request->order_id);\n    $order->paid = true;\n    $order->save();'), true],
  'php delete': [php("Order::where('id', $request->input('id'))->delete();"), true],
  'php own': [php('$order = auth()->user()->orders()->findOrFail($request->order_id);\n    $order->paid = true;\n    $order->save();'), false],
  'php new': [php('$comment = new Comment();\n    $comment->post_id = $request->post_id;\n    $comment->save();'), false],
  'php create': [php("Comment::create(['post_id' => $request->post_id, 'text' => $request->text]);"), false],
  'php redirect': [php("$post = new Post($request->only('title'));\n    $post->save();\n    return redirect()->route('posts.show', $post->id);"), false],
  'java find': [java('@RequestParam Long orderId', 'Order order = repo.findById(orderId).orElseThrow();\n    order.setPaid(true);\n    return repo.save(order);'), true],
  'java service': [java('@RequestParam("id") Long id', 'return orderService.pay(id);', 'public Order pay(Long id) { Order o = repo.findById(id).orElseThrow(); o.setPaid(true); return repo.save(o); }'), true],
  'java new': [java('@RequestParam Long productId', 'Order order = new Order();\n    order.setProductId(productId);\n    return repo.save(order);'), false],
  'java own': [java('@RequestParam Long orderId, Principal principal', 'Order order = repo.findByIdAndOwner(orderId, principal.getName());\n    order.setPaid(true);\n    return repo.save(order);'), false],
  'ruby update': [rb('Order.find(params[:order_id]).update(paid: true)'), true],
  'ruby own': [rb('current_user.orders.find(params[:order_id]).update(paid: true)'), false],
  'ruby new': [rb('Comment.create(post_id: params[:post_id], text: params[:text])'), false],
  'cs update': [cs('[FromForm] int orderId', 'var order = await _db.Orders.FindAsync(orderId);\n    order.Paid = true;\n    await _db.SaveChangesAsync();'), true],
  'cs new': [cs('[FromForm] int productId', 'var order = new Order { ProductId = productId };\n    _db.Orders.Add(order);\n    await _db.SaveChangesAsync();'), false],
  'go update': [go('db.Exec("UPDATE orders SET paid = true WHERE id = $1", r.FormValue("id"))'), true],
  'go new': [go('db.Exec("INSERT INTO comments (post_id, text) VALUES ($1, $2)", r.FormValue("post_id"), r.FormValue("text"))'), false],
};
for (const [name, [files, isWrong]] of Object.entries(CASES)) {
  test(`${name}: ${isWrong ? 'anybody can change the record of somebody else' : 'fine'}`, async () => {
    const project = makeProject(files, { pkg: null });
    const { hits } = await runChecks(CODE_CHECKS, project, { project, online: false });
    assert.deepEqual((project.endpoints ?? []).map((e) => `${e.method} ${e.path} ${e.login}`), ['POST /orders/pay yes']);
    assert.deepEqual(hits.filter((h) => h.rule === 'no-owner-check').map((h) => `${h.certainty} ${h.note}`), isWrong ? ['likely POST /orders/pay. The visitor sends the ID'] : []);
  });
}

test('python: whoever has the number in their session may see the record', async () => {
  const page = (check) => ({
    'requirements.txt': 'flask==3.1.0\nflask-login==0.6.3\n',
    'app.py': `from flask import Flask, abort, render_template, session\nfrom flask_login import login_required\nfrom models import Order\n\napp = Flask(__name__)\n\n@app.route("/orders/<int:order_id>")\n@login_required\ndef show(order_id):\n${check}    return render_template("order.html", order=Order.query.get_or_404(order_id))\n`,
    'models.py': 'class Order:\n    user_id = 1\n', 'templates/order.html': '<p>{{ order.total }}</p>\n',
  });
  const found = async (check) => {
    const project = makeProject(page(check), { pkg: null });
    return (await runChecks(CODE_CHECKS, project, { project, online: false })).hits.filter((h) => h.rule === 'no-owner-check').length;
  };
  for (const fine of ['    if session.get("last_order_id") != order_id:\n        abort(404)\n', '    if order_id not in session.get("orders", []):\n        abort(404)\n', '    mine = session["orders"]\n    if order_id not in mine:\n        abort(404)\n', '    if str(order_id) != session.get("last"):\n        abort(404)\n']) assert.equal(await found(fine), 0, fine);
  // The same in Django, as a function and as a class
  const django = async (views, view) => {
    const project = makeProject({
      'requirements.txt': 'Django==5.2\n', 'manage.py': 'import django\n', 'shop/urls.py': `from django.urls import path\nfrom . import views\n\nurlpatterns = [path("orders/<int:order_id>/", ${view}, name="order")]\n`,
      'shop/views.py': `from django.contrib.auth.decorators import login_required\nfrom django.contrib.auth.mixins import LoginRequiredMixin\nfrom django.shortcuts import get_object_or_404, redirect, render\nfrom django.views import View\nfrom .models import Order\n\n\n${views}`,
      'shop/models.py': 'from django.db import models\n\n\nclass Order(models.Model):\n    user = models.ForeignKey("auth.User", on_delete=models.CASCADE)\n    total = models.IntegerField()\n', 'shop/templates/order.html': '<p>{{ order.total }}</p>\n',
    }, { pkg: null });
    return (await runChecks(CODE_CHECKS, project, { project, online: false })).hits.filter((h) => h.rule === 'no-owner-check').length;
  };
  const asks = (n) => `${' '.repeat(n)}if request.session.get("last_order_id") != order_id:\n${' '.repeat(n)}    return redirect("/")\n`;
  const views = (check) => [`@login_required\ndef order(request, order_id):\n${check(4)}    return render(request, "order.html", {"order": get_object_or_404(Order, id=order_id)})\n`, `class OrderView(LoginRequiredMixin, View):\n    def get(self, request, order_id):\n${check(8)}        return render(request, "order.html", {"order": get_object_or_404(Order, id=order_id)})\n`];
  const results = [];
  for (const check of [asks, () => '']) {
    const [plain, inClass] = views(check);
    results.push(await django(plain, 'views.order'), await django(inClass, 'views.OrderView.as_view()'));
  }
  assert.deepEqual(results, [0, 0, 1, 1]);
  for (const flawed of ['', '    if session.get("cart") is None:\n        abort(404)\n', '    pages = session.get("pages", 0)\n    if order_id != 0:\n        pages += 1\n']) assert.equal(await found(flawed), 1, flawed);
});
