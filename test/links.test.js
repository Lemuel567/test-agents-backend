// Addresses that change or delete something as soon as a link to them is opened, in every language.
import assert from 'node:assert/strict';
import test from 'node:test';
import { CODE_CHECKS } from '../src/checks/index.js';
import { runChecks } from '../src/engine/scan.js';
import { makeProject } from './helpers.js';

async function links(files, pkg = null) {
  const project = makeProject(files, { pkg });
  const { hits } = await runChecks(CODE_CHECKS, project, { project, online: false });
  return hits.filter((h) => h.rule === 'change-by-link').map((h) => h.note);
}

const express = (route) => ({
  'server.js': `const express = require('express');\nconst session = require('express-session');\nconst Order = require('./order');\nconst app = express();\napp.use(session({ secret: process.env.SESSION_SECRET }));\nconst requireLogin = (req, res, next) => (req.session.userId ? next() : res.redirect('/login'));\n${route}\napp.listen(3000);\n`,
  'order.js': "const mongoose = require('mongoose');\nmodule.exports = mongoose.model('Order', new mongoose.Schema({ user: String }));\n",
});
const EXPRESS = { dependencies: { express: '^5.0.0', 'express-session': '^1.18.0', mongoose: '^8.0.0' } };
const REMOVE = "requireLogin, async (req, res) => {\n  await Order.deleteOne({ _id: req.params.id, user: req.session.userId });\n  res.redirect('/orders');\n}";

test('Express', async () => {
  assert.deepEqual(await links(express(`app.get('/orders/delete/:id', ${REMOVE});`), EXPRESS), ['GET /orders/delete/:id']);
  assert.deepEqual(await links(express(`app.post('/orders/delete/:id', ${REMOVE});`), EXPRESS), []);
  assert.deepEqual(await links(express("app.get('/orders/delete/:id', requireLogin, async (req, res) => {\n  const order = await Order.findOne({ _id: req.params.id, user: req.session.userId });\n  res.render('sure', { order });\n});"), EXPRESS), []); // Only asks "Are you sure?"
  assert.deepEqual(await links(express(`app.get('/cart/remove/:id', ${REMOVE});`), EXPRESS), []);
});

test('an address for programs that send a token in a header cannot be used by a link', async () => {
  const api = "const express = require('express');\nconst jwt = require('jsonwebtoken');\nconst Order = require('./order');\nconst app = express();\nfunction auth(req, res, next) {\n  try {\n    req.user = jwt.verify(req.headers.authorization.split(' ')[1], process.env.JWT_SECRET, { algorithms: ['HS256'] });\n    next();\n  } catch {\n    res.status(401).end();\n  }\n}\napp.get('/orders/delete/:id', auth, async (req, res) => {\n  await Order.deleteOne({ _id: req.params.id, user: req.user.id });\n  res.end();\n});\napp.listen(3000);\n";
  assert.deepEqual(await links({ ...express(''), 'server.js': api }, { dependencies: { express: '^5.0.0', jsonwebtoken: '^9.0.0' } }), []);
});

test('Flask', async () => {
  const flask = (route, body = '') => ({
    'app.py': `import os\nfrom flask import Flask, redirect, request\nfrom flask_login import LoginManager, login_required, current_user\nfrom models import db, Order\n\napp = Flask(__name__)\napp.secret_key = os.environ["SECRET_KEY"]\nLoginManager(app)\n\n\n${route}\n@login_required\ndef remove(id):\n${body}    order = Order.query.filter_by(id=id, user_id=current_user.id).first_or_404()\n    db.session.delete(order)\n    db.session.commit()\n    return redirect("/orders")\n`,
    'requirements.txt': 'flask==3.1.0\nflask-login==0.6.3\n',
  });
  assert.deepEqual(await links(flask('@app.route("/orders/delete/<int:id>")')), ['GET /orders/delete/<int:id>']);
  assert.deepEqual(await links(flask('@app.route("/orders/delete/<int:id>", methods=["GET", "POST"])')), ['GET /orders/delete/<int:id>']);
  assert.deepEqual(await links(flask('@app.route("/orders/delete/<int:id>", methods=["POST"])')), []);
  assert.deepEqual(await links(flask('@app.route("/orders/delete/<int:id>", methods=["GET", "POST"])', '    if request.method == "GET":\n        return render_template("sure.html")\n')), []);
});

test('Django', async () => {
  const django = (view) => ({
    'manage.py': 'import django\n',
    'shop/urls.py': 'from django.urls import path\nfrom . import views\n\nurlpatterns = [path("orders/<int:pk>/delete/", views.remove)]\n',
    'shop/views.py': `from django.contrib.auth.decorators import login_required\nfrom django.shortcuts import get_object_or_404, redirect, render\nfrom django.views.decorators.http import require_POST\nfrom .models import Order\n\n\n${view}`,
    'requirements.txt': 'django==5.2.0\n',
  });
  const body = 'def remove(request, pk):\n    order = get_object_or_404(Order, pk=pk, user=request.user)\n    order.delete()\n    return redirect("orders")\n';
  assert.deepEqual(await links(django(`@login_required\n${body}`)), ['GET /orders/<int:pk>/delete']);
  assert.deepEqual(await links(django(`@login_required\n@require_POST\n${body}`)), []);
  assert.deepEqual(await links(django('@login_required\ndef remove(request, pk):\n    order = get_object_or_404(Order, pk=pk, user=request.user)\n    if request.method == "POST":\n        order.delete()\n        return redirect("orders")\n    return render(request, "sure.html")\n')), []);
});

test('Laravel', async () => {
  const laravel = (method) => ({
    artisan: '#!/usr/bin/env php\n', 'composer.json': '{"require":{"laravel/framework":"^12.0"}}',
    'routes/web.php': `<?php\nuse App\\Http\\Controllers\\OrderController;\nuse Illuminate\\Support\\Facades\\Route;\nRoute::${method}('/orders/{id}/delete', [OrderController::class, 'remove'])->middleware('auth');\n`,
    'app/Http/Controllers/OrderController.php': "<?php\nnamespace App\\Http\\Controllers;\nuse App\\Models\\Order;\nclass OrderController extends Controller\n{\n    public function remove($id)\n    {\n        Order::where('id', $id)->where('user_id', auth()->id())->firstOrFail()->delete();\n        return redirect('/orders');\n    }\n}\n",
  });
  assert.deepEqual(await links(laravel('get')), ['GET /orders/{id}/delete']);
  assert.deepEqual(await links(laravel('delete')), []);
});

test('Spring', async () => {
  const spring = (annotation) => ({
    'pom.xml': '<project><dependencies><dependency><groupId>org.springframework.boot</groupId><artifactId>spring-boot-starter-security</artifactId></dependency></dependencies></project>',
    'src/main/java/shop/Security.java': 'package shop;\nimport org.springframework.context.annotation.*;\nimport org.springframework.security.config.annotation.web.builders.HttpSecurity;\nimport org.springframework.security.web.SecurityFilterChain;\n@Configuration\npublic class Security {\n  @Bean SecurityFilterChain chain(HttpSecurity http) throws Exception {\n    return http.authorizeHttpRequests(a -> a.anyRequest().authenticated()).formLogin(f -> {}).build();\n  }\n}\n',
    'src/main/java/shop/OrderController.java': `package shop;\nimport java.security.Principal;\nimport org.springframework.stereotype.Controller;\nimport org.springframework.web.bind.annotation.*;\n@Controller\npublic class OrderController {\n  private final OrderRepository orders;\n  OrderController(OrderRepository orders) { this.orders = orders; }\n  ${annotation}("/orders/{id}/delete")\n  public String remove(@PathVariable Long id, Principal person) {\n    orders.deleteByIdAndOwner(id, person.getName());\n    return "redirect:/orders";\n  }\n}\n`,
  });
  assert.deepEqual(await links(spring('@GetMapping')), ['GET /orders/{id}/delete']);
  assert.deepEqual(await links(spring('@PostMapping')), []);
});

test('Rails', async () => {
  const rails = (method) => ({
    Gemfile: "gem 'rails', '~> 8.0'\n", 'config/application.rb': 'module Shop\n  class Application < Rails::Application\n  end\nend\n',
    'config/routes.rb': `Rails.application.routes.draw do\n  ${method} '/orders/:id/delete', to: 'orders#remove'\nend\n`,
    'app/controllers/application_controller.rb': 'class ApplicationController < ActionController::Base\n  before_action :require_login\n\n  def require_login\n    redirect_to "/login" unless session[:user_id]\n  end\n\n  def current_user\n    @current_user ||= User.find(session[:user_id])\n  end\nend\n',
    'app/controllers/orders_controller.rb': 'class OrdersController < ApplicationController\n  def remove\n    current_user.orders.find(params[:id]).destroy\n    redirect_to "/orders"\n  end\nend\n',
  });
  assert.deepEqual(await links(rails('get')), ['GET /orders/:id/delete']);
  assert.deepEqual(await links(rails('post')), []);
});

test('plain PHP', async () => {
  const START = "<?php\nsession_start();\nif (!isset($_SESSION['user_id'])) { header('Location: login.php'); exit; }\nrequire 'db.php';\n";
  const php = (code) => links({ 'orders.php': START + code, 'db.php': "<?php\n$con = mysqli_connect(getenv('H'), getenv('U'), getenv('P'), 'shop');\n" });
  const remove = (from) => `if (isset(${from}['delete'])) {\n  $q = $con->prepare('DELETE FROM orders WHERE id = ? AND user_id = ?');\n  $q->execute([${from}['delete'], $_SESSION['user_id']]);\n}\n`;
  assert.deepEqual(await php(remove('$_GET')), ['GET /orders.php']);
  assert.deepEqual(await php(remove('$_POST')), []);
  assert.deepEqual(await php(`${remove('$_GET')}if (isset($_POST['name'])) {\n  echo 'Saved';\n}\n`), ['GET /orders.php']);
  assert.deepEqual(await php(`if (!hash_equals($_SESSION['csrf'], $_GET['csrf'])) exit;\n${remove('$_GET')}`), []);
  assert.deepEqual(await php("$id = (int) $_GET['id'];\n$q = $con->prepare('SELECT total FROM orders WHERE id = ? AND user_id = ?');\n$q->execute([$id, $_SESSION['user_id']]);\necho $q->get_result()->fetch_row()[0];\n"), []);
});
