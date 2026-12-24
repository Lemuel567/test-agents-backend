// What stands in front of a page is not always a login check. OPEN: small apps in which everyone can delete an order, although something
// that sounds like a check comes first. CLOSED: apps with a real check. SENTINEL must report the first ones and leave the others alone.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import js from '../src/checks/js/index.js';
import api from '../src/checks/project/api.js';
import python from '../src/checks/text/python.js';
import { makeProject, runCheck } from './helpers.js';

const express = (use, guard = '') => ({ 'server.js': `const express = require('express');\nconst jwt = require('jsonwebtoken');\nconst Order = require('./order');\nconst app = express();\n${use}\napp.post('/login', async (req, res, next) => { try { res.json({ token: jwt.sign({ id: 1 }, process.env.S, { expiresIn: '1h' }) }); } catch (e) { next(e); } });\napp.delete('/orders/:id', ${guard}async (req, res, next) => { try { await Order.findByIdAndDelete(req.params.id); res.end(); } catch (e) { next(e); } });\napp.listen(3000);\n`, 'order.js': "module.exports = require('mongoose').model('Order');\n" });
const hono = (use) => ({ 'src/index.ts': `import { Hono } from 'hono';\nimport { jwt, sign } from 'hono/jwt';\nimport { secureHeaders } from 'hono/secure-headers';\nimport { db, orders } from './db';\nimport { eq } from 'drizzle-orm';\nconst app = new Hono();\n${use}\napp.post('/login', async (c) => c.json({ token: await sign({ id: 1, exp: 1 }, process.env.S!) }));\napp.delete('/orders/:id', async (c) => { await db.delete(orders).where(eq(orders.id, c.req.param('id'))); return c.body(null, 204); });\nexport default app;\n`, 'src/db.ts': "export const db: any = {}; export const orders: any = {};\n" });
const go = (use, more = '') => ({ 'main.go': `package main\n\nfunc main() {\n\tr := gin.Default()\n\t${use}\n\tr.POST("/login", login)\n\tr.DELETE("/orders/:id", removeOrder)\n\tr.Run(":8080")\n}\n\nfunc removeOrder(c *gin.Context) {\n\tdb.Delete(&Order{}, c.Param("id"))\n\tc.Status(204)\n}\n\nfunc login(c *gin.Context) {\n\ttoken := jwt.NewWithClaims(jwt.SigningMethodHS256, claims)\n\tc.JSON(200, token)\n}\n${more}` });
const net = (wrap) => ({ 'main.go': `package main\n\nfunc main() {\n\tmux := http.NewServeMux()\n\tmux.HandleFunc("POST /login", login)\n\tmux.HandleFunc("DELETE /orders/{id}", removeOrder)\n\thttp.ListenAndServe(":8080", ${wrap})\n}\n\nfunc removeOrder(w http.ResponseWriter, r *http.Request) {\n\tdb.Exec("DELETE FROM orders WHERE id = $1", r.PathValue("id"))\n}\n\nfunc login(w http.ResponseWriter, r *http.Request) {\n\ttoken := jwt.NewWithClaims(jwt.SigningMethodHS256, claims)\n\tw.Write(token)\n}\n` });
const laravel = (middleware) => ({ 'routes/api.php': `<?php\nuse App\\Http\\Controllers\\OrderController;\nRoute::post('/login', [LoginController::class, 'login']);\nRoute::delete('/orders/{id}', [OrderController::class, 'destroy'])${middleware};\n`, 'app/Http/Controllers/OrderController.php': "<?php\nnamespace App\\Http\\Controllers;\nclass OrderController extends Controller {\n  public function destroy($id) { Order::findOrFail($id)->delete(); return response()->noContent(); }\n}\n", 'app/Http/Controllers/LoginController.php': "<?php\nnamespace App\\Http\\Controllers;\nclass LoginController extends Controller {\n  public function login(Request $request) { if (Auth::attempt($request->only('email', 'password'))) { return ['ok' => true]; } abort(401); }\n}\n" });
const rails = (before, more = '') => ({ 'config/routes.rb': "Rails.application.routes.draw do\n  post '/login', to: 'sessions#create'\n  resources :orders, only: [:destroy]\nend\n", 'app/controllers/application_controller.rb': `class ApplicationController < ActionController::Base\n  ${before}\n${more}end\n`, 'app/controllers/orders_controller.rb': "class OrdersController < ApplicationController\n  def destroy\n    Order.find(params[:id]).destroy\n    head :no_content\n  end\nend\n", 'app/controllers/sessions_controller.rb': "class SessionsController < ApplicationController\n  def create\n    user = User.find_by(email: params[:email])\n    if user&.authenticate(params[:password])\n      session[:user_id] = user.id\n    end\n  end\nend\n" });
const drf = (notes) => ({ 'shop/urls.py': "from django.urls import path\nfrom . import views\nurlpatterns = [path('login/', views.login_view), path('orders/<int:pk>/', views.remove_order)]\n", 'shop/views.py': `from rest_framework.decorators import api_view, permission_classes\nfrom rest_framework.permissions import AllowAny, IsAuthenticated\nfrom django.contrib.auth import login, authenticate\n\n@api_view(['POST'])\ndef login_view(request):\n    user = authenticate(request, username=request.data['u'], password=request.data['p'])\n    login(request, user)\n    return Response({})\n\n@api_view(['DELETE'])\n${notes}\ndef remove_order(request, pk):\n    Order.objects.filter(pk=pk).delete()\n    return Response(status=204)\n` });
const fast = (more, param) => ({ 'main.py': `from fastapi import FastAPI, Depends, HTTPException\nfrom auth import ${/Depends\((\w+)/.exec(param + more)?.[1] ?? 'login'}, create_token\napp = FastAPI()\n\n@app.post('/login')\ndef login(form: Form):\n    return create_token(form)\n\n@app.delete('/orders/{order_id}'${more})\ndef remove_order(order_id: int, db: Session = Depends(get_db)${param}):\n    db.query(Order).filter(Order.id == order_id).delete()\n    db.commit()\n`, 'auth.py': 'def create_token(form):\n    return jwt.encode({"sub": 1}, KEY)\n' });
const flask = (note) => ({ 'app.py': `from flask import Flask, session\nfrom flask_login import login_required, login_user\nfrom flask_limiter import Limiter\nfrom flask_jwt_extended import jwt_required\napp = Flask(__name__)\n\n@app.post('/login')\ndef login():\n    login_user(find(request.form['name']))\n    return ''\n\n@app.delete('/orders/<int:order_id>')\n${note}\ndef remove_order(order_id):\n    db.session.query(Order).filter_by(id=order_id).delete()\n    db.session.commit()\n    return ''\n` });
const spring = (note, config = '') => ({ 'src/main/java/a/OrderController.java': `package a;\n@RestController\n@RequestMapping("/orders")\npublic class OrderController {\n  private final OrderRepository orders;\n  public OrderController(OrderRepository orders) { this.orders = orders; }\n  ${note}\n  @DeleteMapping("/{id}")\n  public void remove(@PathVariable Long id) { orders.deleteById(id); }\n}\n`, 'src/main/java/a/LoginController.java': `package a;\n@RestController\npublic class LoginController {\n  @PostMapping("/login")\n  public String login(@RequestBody Form form) { return Jwts.builder().subject(form.name()).compact(); }\n}\n${config}` });
const OPEN = {
  'express session': express("app.use(require('express-session')({ secret: process.env.S }));"),
  'express passport.session': express("const passport = require('passport');\napp.use(passport.initialize());\napp.use(passport.session());"),
  'express json verify': express('app.use(express.json({ verify: (req, res, buf) => { req.raw = buf; } }));'),
  'express clerkMiddleware': express("const { clerkMiddleware } = require('@clerk/express');\napp.use(clerkMiddleware());"),
  'express ensureDb': express('const ensureDb = async (req, res, next) => { await connect(); next(); };\napp.use(ensureDb);'),
  'express requireHttps': express('const requireHttps = (req, res, next) => (req.secure ? next() : res.redirect(301, `https://${req.headers.host}${req.url}`));\napp.use(requireHttps);'),
  'express optionalAuth': express('const optionalAuth = (req, res, next) => { try { req.user = jwt.verify(req.headers.authorization, process.env.S); } catch {} next(); };', 'optionalAuth, '),
  'express helmet csrf limit': express("app.use(require('helmet')());\napp.use(require('csurf')());\napp.use(require('express-rate-limit')());"),
  'express protect from pollution': express("app.use(require('hpp')());\napp.use(require('express-mongo-sanitize')());\napp.use(require('lusca').xssProtection(true));"),
  'hono secureHeaders': hono("app.use('*', secureHeaders());"),
  'gin sessions': go('r.Use(sessions.Sessions("mysession", store))'),
  'gin csrf': go('r.Use(csrf.Middleware(csrf.Options{Secret: key}))'),
  'gin secure': go('r.Use(secure.New(secure.Config{SSLRedirect: true}))'),
  'gin own session loader': go('r.Use(SessionLoader())', '\nfunc SessionLoader() gin.HandlerFunc {\n\treturn func(c *gin.Context) {\n\t\tc.Set("session", load(c))\n\t\tc.Next()\n\t}\n}\n'),
  'net csrf': net('csrf.Protect(key)(mux)'),
  'net loadandsave': net('sessionManager.LoadAndSave(mux)'),
  'net nosurf': net('nosurf.New(mux)'),
  'laravel throttle': laravel("->middleware('throttle:login')"),
  'laravel guest': laravel("->middleware('guest')"),
  'laravel csrf': laravel('->middleware(VerifyCsrfToken::class)'),
  'laravel stateful': laravel('->middleware(EnsureFrontendRequestsAreStateful::class)'),
  'rails ensure json': rails('before_action :ensure_json_request', "  def ensure_json_request\n    head :not_acceptable unless request.format.json?\n  end\n"),
  'rails require ssl': rails('before_action :require_ssl'),
  'rails csrf': rails('before_action :verify_authenticity_token'),
  'rails only looks': rails('before_action :authenticate_user', "  def authenticate_user\n    @user = User.find_by(id: session[:user_id])\n  end\n"),
  'drf allow any': drf('@permission_classes([AllowAny])'),
  'fastapi optional user': fast('', ', user = Depends(get_current_user_optional)'),
  'fastapi plain': fast('', ''),
  'fastapi verify csrf': fast(', dependencies=[Depends(verify_csrf_token)]', ''),
  'flask limiter': flask("@limiter.limit('5/minute', key_func=lambda: current_user.id)"),
  'flask jwt optional': flask('@jwt_required(optional=True)'),
  'flask csrf exempt': flask('@csrf.exempt'),
  'django ratelimit': { 'shop/urls.py': "from django.urls import path\nfrom . import views\nurlpatterns = [path('login/', views.login_view), path('orders/<int:pk>/delete/', views.remove_order)]\n", 'shop/views.py': "from django.contrib.auth import login, authenticate\nfrom ratelimit.decorators import ratelimit\nfrom django.views.decorators.http import require_POST\n\ndef login_view(request):\n    user = authenticate(request, username=request.POST['u'], password=request.POST['p'])\n    login(request, user)\n    return redirect('/')\n\n@require_POST\n@ratelimit(key='user_or_ip', rate='5/m')\ndef remove_order(request, pk):\n    Order.objects.filter(pk=pk).delete()\n    return redirect('/')\n" },
  'spring permitAll': spring('@PreAuthorize("permitAll()")'),
  'spring PermitAll': spring('@PermitAll'),
};
const CLOSED = {
  'express passport': express('', "require('passport').authenticate('jwt', { session: false }), "),
  'express requireAuth': express("const { requireAuth } = require('@clerk/express');\napp.use(requireAuth());"),
  'express own': express('const auth = (req, res, next) => { try { req.user = jwt.verify(req.headers.authorization, process.env.S); next(); } catch { res.status(401).end(); } };', 'auth, '),
  'express validateSession': express("const { validateSession } = require('./session');", 'validateSession, '),
  'hono jwt': hono("app.use('/orders/*', jwt({ secret: process.env.S! }));"),
  'gin jwt': go('r.Use(authMiddleware.MiddlewareFunc())'),
  'fiber jwtware': go('r.Use(jwtware.New(jwtware.Config{SigningKey: key}))'),
  'gin own': go('r.Use(AuthRequired())', '\nfunc AuthRequired() gin.HandlerFunc {\n\treturn func(c *gin.Context) {\n\t\tif sessions.Default(c).Get("user") == nil {\n\t\t\tc.AbortWithStatus(401)\n\t\t\treturn\n\t\t}\n\t\tc.Next()\n\t}\n}\n'),
  'gin basic': go('r.Use(gin.BasicAuth(gin.Accounts{"a": pass}))'),
  'net own': net('requireLogin(mux)'),
  'net csrf and own': net('csrf.Protect(key)(requireLogin(mux))'),
  'net method': net('authMiddleware.Handler(mux)'),
  'laravel auth': laravel("->middleware('auth:sanctum')"),
  'laravel can': laravel("->middleware(['auth', 'can:delete,order'])"),
  'rails devise': rails('before_action :authenticate_user!'),
  'rails own': rails('before_action :require_login', "  def require_login\n    redirect_to '/login' unless session[:user_id]\n  end\n"),
  'drf auth': drf('@permission_classes([IsAuthenticated])'),
  'fastapi user': fast('', ', user = Depends(get_current_user)'),
  'fastapi dependencies': fast(', dependencies=[Depends(verify_token)]', ''),
  'fastapi jwt bearer': fast(', dependencies=[Depends(JWTBearer())]', ''),
  'fastapi security': fast('', ', user: User = Security(get_current_user, scopes=["orders"])'),
  'fastapi annotated': fast('', ', user: Annotated[User, Depends(get_current_user)] = None'),
  'fastapi alias': { ...fast('', ', user: UserDep'), 'deps.py': 'from typing import Annotated\nUserDep = Annotated[User, Depends(get_current_user)]\n' },
  'flask login': flask('@login_required'),
  'flask jwt': flask('@jwt_required()'),
  'spring role': spring('@PreAuthorize("hasRole(\'ADMIN\')")'),
};

const RAILS = (body, before = '') => ({
  'config/routes.rb': "Rails.application.routes.draw do\n  post '/login' => 'login#create'\n  delete '/stories/:id' => 'stories#destroy'\nend\n",
  'app/controllers/concerns/authenticatable.rb': 'module Authenticatable\n  extend ActiveSupport::Concern\n  def authenticate_user\n    if session[:u]\n      @user = User.find_by(session_token: session[:u])\n      logger.info(@user.name) if @user\n    end\n    true\n  end\nend\n',
  'app/controllers/application_controller.rb': 'class ApplicationController < ActionController::Base\n  include Authenticatable\n  before_action :authenticate_user\n  before_action :set_theme\n  def set_theme\n    @theme = @user ? @user.theme : :light\n  end\nend\n',
  'app/controllers/stories_controller.rb': `class StoriesController < ApplicationController\n${before}  def destroy\n    ${body}\n    redirect_to '/'\n  end\n  private\n  def find_own_story\n    @story = @user.stories.find(params[:id])\n  end\nend\n`,
});
OPEN['rails, the visitor is only looked up'] = RAILS('Story.find(params[:id]).destroy!');
CLOSED['rails, the page uses the visitor'] = RAILS('story = Story.find(params[:id])\n    story.destroy! if story.deletable_by?(@user)');
CLOSED['rails, a check of the controller uses the visitor'] = RAILS('@story.destroy!', '  before_action :find_own_story\n');

const PACKAGES = { express: '^5.0.0', hono: '^4.0.0', jsonwebtoken: '^9.0.0', mongoose: '^9.0.0', 'drizzle-orm': '^1.0.0' };

async function isOpen(files) {
  const has = (end) => Object.keys(files).some((f) => end.test(f));
  const project = makeProject(files, { pkg: has(/\.(js|ts)$/) ? { dependencies: PACKAGES } : null });
  if (has(/\.(js|ts)$/)) await runCheck(js, project);
  if (has(/\.py$/)) await runCheck(python, project);
  return (await runCheck(api, project)).some((h) => h.rule === 'no-login-check' && /DELETE|\/delete/.test(h.note));
}

for (const [name, files] of Object.entries(OPEN)) test(`no login check: ${name}`, async () => assert.equal(await isOpen(files), true));
for (const [name, files] of Object.entries(CLOSED)) test(`a login check: ${name}`, async () => assert.equal(await isOpen(files), false));
