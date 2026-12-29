// False alarms found in 18 well-known projects that SENTINEL had never seen before.
// "fine" is harmless code that was reported once. "flawed" is the real flaw next to it, which must still be found.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CODE_CHECKS } from '../src/checks/index.js';
import { runChecks } from '../src/engine/scan.js';
import { makeProject } from './helpers.js';

const line = (...lines) => `${lines.join('\n')}\n`;
const NODE = { express: '^5.0.0', jsonwebtoken: '^9.0.0', mongoose: '^9.0.0', knex: '^3.0.0' };
const REACT = { react: '^19.0.0', 'react-dom': '^19.0.0' };

// Values that look like secrets are put together from two parts, so that no scanner takes this file for a leak.
const KEY = 'q8Zr2Wv7Lk1' + 'Xn5Tb9Yc3Md6';
const PEM = (name) => `-----${name} RSA PRIVATE ` + 'KEY-----';

const CASES = [
  { rule: 'hardcoded-secret', about: 'a value that only repeats its own name',
    fine: { 'src/storage.js': line("export const KEYS = { api_secret: 'api_secret', accessToken: 'accessToken', refresh_token: 'refresh_token' };") },
    flawed: { 'src/storage.js': line(`export const KEYS = { api_secret: '${KEY}' };`) } },
  { rule: 'hardcoded-secret', about: 'a search pattern',
    fine: { 'src/find.js': line("export const RULES = { api_key: '(?:api|private)[-_]?key[A-Za-z0-9]{20,40}' };") },
    flawed: { 'src/find.js': line(`export const RULES = { api_key: '${KEY}' };`) } },
  { rule: 'private-key-file', about: 'a private key with nothing in it but dots',
    fine: { 'docs/setup.md': line(PEM('BEGIN'), '...', PEM('END')) },
    flawed: { 'config/server.js': line('module.exports = `' + PEM('BEGIN'), `${'MIIEowIBAAKCAQEA'}${KEY.repeat(4)}`, `${PEM('END')}\`;`) } },
  { rule: 'database-password-in-url', about: 'a database in the container next door, in an example', sure: true,
    fine: { '.env.example': line('DATABASE_URL=postgres://app:' + 'Kd83hs92kLq@postgres:5432/app') },
    flawed: { 'src/db.js': line("const { Pool } = require('pg');", "module.exports = new Pool({ connectionString: 'postgres://app:" + "Kd83hs92kLq@db.shop-app.com:5432/app' });") } },
  { rule: 'default-secret', about: 'a filler for the key of another service',
    fine: { 'config/search.php': line('<?php', "return ['key' => env('TYPESENSE_API_KEY', 'xyz')];") },
    flawed: { 'config/app.php': line('<?php', "return ['key' => env('APP_SECRET', 'xyz')];") }, pkg: null },
  { rule: 'default-secret', about: 'a filler for storage, and the database of the tests',
    fine: { 'config/files.php': line('<?php', "return ['secret' => env('STORAGE_S3_SECRET', 'your-secret'), 'password' => env('MYSQL_PASSWORD', 'bookstack-test')];") },
    flawed: { 'config/app.php': line('<?php', "return ['secret' => env('JWT_SECRET', 'your-secret')];") }, pkg: null },
  { rule: 'will-crash', about: 'a value that is never missing',
    fine: { 'src/list.jsx': line('export function List({ items }) {', '  return <ul>{(items || [])?.map((i) => <li key={i.id}>{i.name}</li>)}</ul>;', '}') },
    flawed: { 'src/list.jsx': line('export function List({ data }) {', '  const [first] = data?.items;', '  return <p>{first.name}</p>;', '}') }, pkg: REACT },
  { rule: 'hook-rules', about: 'a hook that is a method of a plain class',
    fine: { 'src/keys.js': line("import { useState, useEffect } from 'react';", 'class Keys {', '  useHeld() {', '    const [held, setHeld] = useState(false);', '    useEffect(() => { this.onChange = setHeld; }, []);', '    return held;', '  }', '}', 'export const keys = new Keys();') },
    flawed: { 'src/page.jsx': line("import React, { useState } from 'react';", 'export class Page extends React.Component {', '  render() {', '    const [open] = useState(false);', '    return <p>{String(open)}</p>;', '  }', '}') }, pkg: REACT },
  { rule: 'undefined-name', about: 'a name that another script or a package adds',
    fine: { 'public/sw.js': line("importScripts('/engine.js');", 'Engine.start();'), 'src/box.js': line("import 'autosize';", "export const grow = () => autosize(document.querySelector('textarea'));") },
    flawed: { 'src/box.js': line("import { grow } from './grow.js';", 'export const go = () => grow(resizer);'), 'src/grow.js': line('export const grow = (x) => x;') } },
  { rule: 'broken-logic', about: 'a loop with a second condition, and a fraction that is rounded',
    fine: { 'src/loop.js': line('export function end(lines, all) {', '  let i = 0;', '  while (', '    !all &&', '    i < lines.length', '  ) {', '    i++;', '  }', '  return i * 0.33333333333333333333;', '}') },
    flawed: { 'src/loop.js': line('export const big = 12345678901234567890;') } },
  { rule: 'broken-import', about: "an app's own package with the name of a shortcut",
    fine: { 'package.json': '{"name":"all","private":true,"workspaces":["packages/*"]}', 'packages/common/package.json': '{"name":"@shop/common","version":"1.0.0"}', 'packages/common/src/platform/instance.ts': line('export const instance = 1;'),
      'packages/web/package.json': '{"name":"@shop/web","version":"1.0.0","dependencies":{"@shop/common":"workspace:^"}}', 'packages/web/tsconfig.json': '{"compilerOptions":{"paths":{"@shop/common/*":["../common/src/*"]}}}', 'packages/web/src/main.ts': line("import { instance } from '@shop/common/src/platform/instance';", 'console.info(instance);') },
    flawed: { 'src/main.js': line("import { instance } from './platform/instance.js';", 'console.info(instance);') } },
  { rule: 'cors-any-site-login', about: 'every website is only let in on the own computer of a developer',
    fine: { 'server.js': line("const express = require('express');", "const cors = require('cors');", 'const app = express();', "if (process.env.NODE_ENV === 'production') {", "  app.use(cors({ origin: 'https://shop.example', credentials: true }));", '} else {', '  app.use(cors({ origin: true, credentials: true }));', '}', 'app.listen(process.env.PORT);') },
    flawed: { 'server.js': line("const express = require('express');", "const cors = require('cors');", 'const app = express();', "if (process.env.NODE_ENV !== 'development') {", '  app.use(cors({ origin: true, credentials: true }));', '}', 'app.listen(process.env.PORT);') } },
  { rule: 'message-any-origin', about: 'a worker, which only the own page can reach',
    fine: { 'src/search.worker.js': line("self.addEventListener('message', (event) => {", '  localIndex.add(event.data);', '  self.postMessage(event.data.length);', '});', 'const localIndex = new Set();') },
    flawed: { 'src/frame.js': line("window.addEventListener('message', (event) => {", "  document.getElementById('box').innerHTML = event.data;", '});') } },
  { rule: 'weak-hash', about: 'logging in to a camera with HTTP Digest, which prescribes MD5',
    fine: { 'src/digest.js': line("const crypto = require('node:crypto');", "const md5 = (s) => crypto.createHash('md5').update(s).digest('hex');", 'exports.answer = ({ realm, nonce, uri }, user, password) => {', "  const a = crypto.createHash('md5').update(`${user}:${realm}:${password}`).digest('hex');", "  return md5(`${a}:${nonce}:${md5(`GET:${uri}`)}`);", '};') },
    flawed: { 'src/users.js': line("const crypto = require('node:crypto');", 'exports.save = (password) => {', "  return crypto.createHash('md5').update(password).digest('hex');", '};') }, orRule: 'fast-password-hash' },
  { rule: 'mass-assignment', about: 'one word from the address',
    fine: { 'app/controllers/reports_controller.rb': line('class ReportsController < ApplicationController', '  def show', '    @report = Report.new(params[:period])', '  end', 'end'), 'app/models/report.rb': line('class Report', '  def initialize(period)', '    @period = period', '  end', 'end') },
    flawed: { 'app/controllers/users_controller.rb': line('class UsersController < ApplicationController', '  def create', '    @user = User.new(params[:user])', '    @user.save!', '  end', 'end'), 'app/models/user.rb': line('class User < ApplicationRecord', 'end') }, pkg: null },
  { rule: 'mass-assignment', about: 'a request that is passed on to another server',
    fine: { 'app/Http/Controllers/ProxyController.php': line('<?php', 'class ProxyController extends Controller {', '    public function send(Request $request) {', "        $inner = Request::create('/internal', 'POST', $request->all());", '        return app()->handle($inner);', '    }', '}') },
    flawed: { 'app/Http/Controllers/UserController.php': line('<?php', 'class UserController extends Controller {', '    public function store(Request $request) {', '        return User::create($request->all());', '    }', '}') }, pkg: null },
  { rule: 'docker-secret', about: 'an example of settings that is copied under the name .env',
    fine: { Dockerfile: line('FROM php:8.4-cli', 'USER app', 'COPY .env.docker .env', 'CMD ["php", "index.php"]') },
    flawed: { Dockerfile: line('FROM php:8.4-cli', 'USER app', 'COPY .env .env', 'CMD ["php", "index.php"]') }, pkg: null },
  { rule: 'jwt-not-verified', about: 'only the number and the end of a token are read',
    fine: { 'src/Logout.php': line('<?php', 'function endOf(string $jwt): array {', "    $parts = explode('.', $jwt);", '    $payload = json_decode(base64_decode($parts[1]), true);', "    return [$payload['jti'], $payload['exp']];", '}') },
    flawed: { 'src/Who.php': line('<?php', 'function who(string $jwt): string {', "    $parts = explode('.', $jwt);", '    $payload = json_decode(base64_decode($parts[1]), true);', "    return $payload['user_id'];", '}') }, pkg: null },
  { rule: 'csrf-off', about: 'an address for programs, which send a key along',
    fine: { 'api/views.py': line('from django.http import JsonResponse', 'from django.views.decorators.csrf import csrf_exempt', '', '@csrf_exempt', 'def ping(request):', "    if request.headers.get('X-Api-Key') != settings.PING_KEY:", '        return JsonResponse({}, status=403)', "    return JsonResponse({'ok': True})") },
    flawed: { 'api/views.py': line('from django.http import JsonResponse', 'from django.views.decorators.csrf import csrf_exempt', '', '@csrf_exempt', 'def rename(request):', "    request.user.name = request.POST['name']", '    request.user.save()', "    return JsonResponse({'ok': True})") }, pkg: null },
  { rule: 'open-redirect', about: "the app's own check of the address",
    fine: { 'web/views.py': line('from django.shortcuts import redirect', 'from web.urls import is_safe_redirect', '', 'def after(request):', "    target = request.GET.get('next')", '    if not is_safe_redirect(target):', "        return redirect('/')", '    return redirect(target)'), 'web/urls.py': line('def is_safe_redirect(url):', '    return bool(url) and url.startswith("/") and not url.startswith("//")') },
    flawed: { 'web/views.py': line('from django.shortcuts import redirect', '', 'def after(request):', "    target = request.GET.get('next')", '    return redirect(target)') }, pkg: null },
  { rule: 'html-from-variable', about: 'parts of an address that were made safe first',
    fine: { 'web/tags.py': line('from django.utils.safestring import mark_safe', '', 'def link(params):', '    query = params.urlencode()', '    return mark_safe("?" + query)') },
    flawed: { 'web/tags.py': line('from django.utils.safestring import mark_safe', '', 'def link(name):', '    return mark_safe("<b>" + name + "</b>")') }, pkg: null },
  { rule: 'no-owner-check', about: 'a key in the address that only the right person has',
    fine: { 'app.py': line('from flask import Flask, request', 'from flask_login import login_required', 'app = Flask(__name__)', '', "@app.route('/login', methods=['POST'])", 'def login():', "    return start(request.form['name'])", '', "@app.route('/ping/<ping_key>', methods=['POST'])", 'def ping(ping_key):', '    Check.query.filter_by(key=ping_key).update({"alive": True})', "    return 'ok'") },
    flawed: { 'app.py': line('from flask import Flask, request', 'from flask_login import login_required', 'app = Flask(__name__)', '', "@app.route('/login', methods=['POST'])", 'def login():', "    return start(request.form['name'])", '', "@app.route('/checks/<int:check_id>', methods=['DELETE'])", '@login_required', 'def drop(check_id):', '    Check.query.filter_by(id=check_id).delete()', "    return 'ok'") }, pkg: null, alsoNot: 'no-login-check' },
  { rule: 'left-open', about: 'a file that is closed under another type',
    fine: { 'go.mod': line('module shop', 'go 1.26'), 'read.go': line('package main', '', 'import "os"', '', 'func size(name string) (int64, error) {', '\tf, err := os.Open(name)', '\tif err != nil {', '\t\treturn 0, err', '\t}', '\tdefer f.Close()', '\ts, err := f.Stat()', '\tif err != nil {', '\t\treturn 0, err', '\t}', '\treturn s.Size(), nil', '}') },
    flawed: { 'go.mod': line('module shop', 'go 1.26'), 'read.go': line('package main', '', 'import "os"', '', 'func size(name string) (int64, error) {', '\tf, err := os.Open(name)', '\tif err != nil {', '\t\treturn 0, err', '\t}', '\ts, err := f.Stat()', '\tif err != nil {', '\t\treturn 0, err', '\t}', '\treturn s.Size(), nil', '}') }, pkg: null },
  { rule: 'focus-hidden', about: 'a link without an address, which the keyboard never reaches',
    fine: { 'src/base.scss': line('a:not([href]):not([tabindex]) {', '  color: inherit;', '  &:focus { outline: 0; }', '}') },
    flawed: { 'src/base.scss': line('.menu {', '  color: red;', '  a:focus { outline: 0; }', '}') }, pkg: REACT },
  { rule: 'oauth-no-state', about: 'only the address of the other service is written down',
    fine: { 'go.mod': line('module shop', 'go 1.26'), 'login.go': line('package main', '', 'import "golang.org/x/oauth2"', '', 'var provider = oauth2.Endpoint{AuthURL: "https://accounts.google.com/o/oauth2/auth"}'), 'start.go': line('package main', '', 'func link(state string) string {', '\treturn config.AuthCodeURL(state)', '}') },
    flawed: { 'src/login.js': line('export const link = (id) => `https://accounts.google.com/o/oauth2/v2/auth?response_type=code&client_id=${id}&redirect_uri=https://shop.example/back`;') }, pkg: null },
  { rule: 'predictable-token', about: 'a number that only has to change each time',
    fine: { 'src/redraw.js': line('export function redraw(state) {', '  state.versionNonce = Math.random();', '  return state;', '}') },
    flawed: { 'src/reset.js': line('export function link(user) {', '  user.resetToken = Math.random().toString(36);', '  return user;', '}') } },
  { rule: 'webhook-not-verified', about: 'a webhook with its own check of the sender',
    fine: { 'server.js': line("const express = require('express');", 'const app = express();', "app.post('/webhooks/pay', async (req, res) => {", '  if (!isAuthorized(req)) return res.status(401).end();', '  await Order.updateOne({ _id: req.body.id }, { paid: true });', '  res.end();', '});', "function isAuthorized(req) { return require('node:crypto').timingSafeEqual(Buffer.from(req.get('x-hook-signature') ?? ''), Buffer.from(process.env.HOOK_SIGNATURE)); }", 'app.listen(process.env.PORT);') },
    flawed: { 'server.js': line("const express = require('express');", 'const app = express();', "app.post('/webhooks/pay', async (req, res) => {", '  await Order.updateOne({ _id: req.body.id }, { paid: true });', '  res.end();', '});', 'app.listen(process.env.PORT);') } },
  { rule: 'webhook-not-verified', about: 'a webhook that compares the secret of Telegram',
    fine: { 'routes/web.php': line('<?php', "Route::post('telegram/webhook', [HookController::class, 'handle']);"), 'app/Http/Controllers/HookController.php': line('<?php', 'class HookController extends Controller {', '    public function handle(Request $request) {', "        $header = $request->header('X-Telegram-Bot-Api-Secret-Token');", "        abort_unless(hash_equals(config('services.telegram.key'), (string) $header), 403);", "        User::where('chat', $request->input('chat'))->update(['linked' => true]);", '    }', '}'), artisan: '#!/usr/bin/env php\n' },
    flawed: { 'routes/web.php': line('<?php', "Route::post('telegram/webhook', [HookController::class, 'handle']);"), 'app/Http/Controllers/HookController.php': line('<?php', 'class HookController extends Controller {', '    public function handle(Request $request) {', "        User::where('chat', $request->input('chat'))->update(['linked' => true]);", '    }', '}'), artisan: '#!/usr/bin/env php\n' }, pkg: null },
  { rule: 'no-login-check', about: 'a check from another file that also answers the request',
    fine: { 'pages/api/links/[id].ts': line("import verifyUser from '../../../lib/verifyUser';", 'export default async function link(req, res) {', '  const user = await verifyUser({ req, res });', '  if (!user) return;', "  if (req.method === 'DELETE') await prisma.link.delete({ where: { id: Number(req.query.id), ownerId: user.id } });", '  res.end();', '}'), 'lib/verifyUser.ts': line("import { getToken } from 'next-auth/jwt';", 'export default async function verifyUser({ req, res }) {', '  const token = await getToken({ req });', "  if (!token?.id) { res.status(401).json({ response: 'You must be logged in.' }); return null; }", '  return prisma.user.findUnique({ where: { id: token.id } });', '}') },
    flawed: { 'pages/api/links/[id].ts': line("import { log } from '../../../lib/log';", 'export default async function link(req, res) {', '  log(req.url);', "  if (req.method === 'DELETE') await prisma.link.delete({ where: { id: Number(req.query.id) } });", '  res.end();', '}'), 'lib/log.ts': line("import { getToken } from 'next-auth/jwt';", 'export const read = (req) => getToken({ req });', 'export const log = (url) => console.info(url);') }, pkg: { next: '^16.0.0', react: '^19.0.0', 'next-auth': '^4.0.0', '@prisma/client': '^7.0.0' } },
  { rule: 'no-login-check', about: 'the check of a Rails app, and one that lets everybody through',
    fine: { 'config/routes.rb': line('Rails.application.routes.draw do', "  post '/login' => 'login#create'", '  resources :stories', 'end'), 'app/controllers/application_controller.rb': line('class ApplicationController < ActionController::Base', '  def require_logged_in_user', "    redirect_to '/login' unless @user", '  end', 'end'), 'app/controllers/stories_controller.rb': line('class StoriesController < ApplicationController', '  before_action :require_logged_in_user', '  def destroy', '    @user.stories.find(params[:id]).destroy!', '  end', 'end') },
    flawed: { 'config/routes.rb': line('Rails.application.routes.draw do', "  post '/login' => 'login#create'", '  resources :stories', 'end'), 'app/controllers/application_controller.rb': line('class ApplicationController < ActionController::Base', '  def authenticate_user', '    @user = User.find_by(session_token: session[:u]) if session[:u]', '    true', '  end', 'end'), 'app/controllers/stories_controller.rb': line('class StoriesController < ApplicationController', '  before_action :authenticate_user', '  def destroy', '    Story.find(params[:id]).destroy!', '  end', 'end') }, pkg: null },
  { rule: 'admin-no-role-check', about: 'only moderators may do this',
    fine: { 'config/routes.rb': line('Rails.application.routes.draw do', "  post '/login' => 'login#create'", '  namespace :admin do', '    resources :users', '  end', 'end'), 'app/controllers/admin/users_controller.rb': line('class Admin::UsersController < ApplicationController', '  before_action :authenticate_user!, :require_logged_in_moderator', '  def destroy', '    User.find(params[:id]).destroy!', '  end', 'end') },
    flawed: { 'config/routes.rb': line('Rails.application.routes.draw do', "  post '/login' => 'login#create'", '  namespace :admin do', '    resources :users', '  end', 'end'), 'app/controllers/admin/users_controller.rb': line('class Admin::UsersController < ApplicationController', '  before_action :authenticate_user!', '  def destroy', '    User.find(params[:id]).destroy!', '  end', 'end') }, pkg: null },
  { rule: 'missing-record', about: 'a record that is asked for before it is used',
    fine: { 'app/controllers/x_controller.rb': line('class XController < ApplicationController', '  def show', '    if (user = User.find_by(name: params[:name]))', '      render plain: user.name', '    end', '  end', 'end') },
    flawed: { 'app/controllers/x_controller.rb': line('class XController < ApplicationController', '  def show', '    user = User.find_by(name: params[:name])', '    render plain: user.name', '  end', 'end') }, pkg: null },
  { rule: 'password-change-no-check', about: 'the first password of somebody who has none yet',
    fine: { 'Controllers/ManageController.cs': line('public class ManageController : Controller', '{', '    [Authorize]', '    [HttpPost]', '    public async Task<IActionResult> SetPassword(SetPasswordViewModel model)', '    {', '        var user = await _userManager.GetUserAsync(User);', '        await _userManager.AddPasswordAsync(user, model.NewPassword);', '        return RedirectToAction("Index");', '    }', '}') },
    flawed: { 'routes/account.js': line("const router = require('express').Router();", "router.post('/account/password', requireLogin, async (req, res) => {", '  req.user.password = await bcrypt.hash(req.body.newPassword, 12);', '  await req.user.save();', '  res.end();', '});', 'module.exports = router;') }, pkg: null },
  { rule: 'no-login-check', about: 'a login check on a short C# address',
    fine: { 'Program.cs': line('var builder = WebApplication.CreateBuilder(args);', 'builder.Services.AddAuthentication().AddJwtBearer();', 'var app = builder.Build();', 'app.MapDelete("/orders/{id}", [Authorize(Roles = "Admin")] async (int id, Shop db) => { db.Orders.Remove(await db.Orders.FindAsync(id)); await db.SaveChangesAsync(); });', 'app.Run();') },
    flawed: { 'Program.cs': line('var builder = WebApplication.CreateBuilder(args);', 'builder.Services.AddAuthentication().AddJwtBearer();', 'var app = builder.Build();', 'app.MapDelete("/orders/{id}", async (int id, Shop db) => { db.Orders.Remove(await db.Orders.FindAsync(id)); await db.SaveChangesAsync(); });', 'app.Run();') }, pkg: null },
  { rule: 'no-login-check', about: 'a login check around all of a Go server',
    fine: { 'go.mod': line('module shop', 'go 1.26'), 'main.go': line('package main', '', 'import (', '\t"net/http"', '\t"github.com/golang-jwt/jwt/v5"', ')', '', 'func requireLogin(next http.Handler) http.Handler {', '\treturn http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {', '\t\tif _, err := jwt.Parse(r.Header.Get("Authorization"), key); err != nil {', '\t\t\thttp.Error(w, "no", http.StatusUnauthorized)', '\t\t\treturn', '\t\t}', '\t\tnext.ServeHTTP(w, r)', '\t})', '}', '', 'func main() {', '\tmux := http.NewServeMux()', '\tmux.HandleFunc("DELETE /orders/{id}", drop)', '\thttp.ListenAndServe(":8080", logged(requireLogin(mux)))', '}', '', 'func drop(w http.ResponseWriter, r *http.Request) {', '\tdb.Exec("DELETE FROM orders WHERE id = ?", r.PathValue("id"))', '}') },
    flawed: { 'go.mod': line('module shop', 'go 1.26'), 'main.go': line('package main', '', 'import (', '\t"net/http"', '\t"github.com/golang-jwt/jwt/v5"', ')', '', 'func readLogin(next http.Handler) http.Handler {', '\treturn http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {', '\t\ttoken, _ := jwt.Parse(r.Header.Get("Authorization"), key)', '\t\tnext.ServeHTTP(w, r.WithContext(context.WithValue(r.Context(), "token", token)))', '\t})', '}', '', 'func main() {', '\tmux := http.NewServeMux()', '\tmux.HandleFunc("DELETE /orders/{id}", drop)', '\thttp.ListenAndServe(":8080", logged(readLogin(mux)))', '}', '', 'func drop(w http.ResponseWriter, r *http.Request) {', '\tdb.Exec("DELETE FROM orders WHERE id = ?", r.PathValue("id"))', '}') }, pkg: null },
  { rule: 'weak-login-cookie', about: 'a cookie that the app sends to another server',
    fine: { 'go.mod': line('module shop', 'go 1.26'), 'ask.go': line('package main', '', 'import "net/http"', '', 'func ask(session string) (*http.Response, error) {', '\treq, _ := http.NewRequest("GET", "https://other.example/me", nil)', '\treq.AddCookie(&http.Cookie{Name: "session", Value: session})', '\treturn http.DefaultClient.Do(req)', '}') },
    flawed: { 'go.mod': line('module shop', 'go 1.26'), 'login.go': line('package main', '', 'import "net/http"', '', 'func login(w http.ResponseWriter, session string) {', '\thttp.SetCookie(w, &http.Cookie{Name: "session", Value: session})', '}') }, pkg: null },
  { rule: 'open-redirect', about: 'an address on the own site, checked in Go',
    fine: { 'go.mod': line('module shop', 'go 1.26'), 'back.go': line('package main', '', 'import "net/http"', '', 'func back(w http.ResponseWriter, r *http.Request) {', '\ttarget := r.FormValue("back")', '\tif !urllib.IsRelativePath(target) {', '\t\ttarget = "/"', '\t}', '\thttp.Redirect(w, r, target, http.StatusFound)', '}') },
    flawed: { 'go.mod': line('module shop', 'go 1.26'), 'back.go': line('package main', '', 'import "net/http"', '', 'func back(w http.ResponseWriter, r *http.Request) {', '\ttarget := r.FormValue("back")', '\thttp.Redirect(w, r, target, http.StatusFound)', '}') }, pkg: null },
  { rule: 'open-redirect', about: 'the page that is open already',
    fine: { 'src/reload.js': line('export function reload() {', '  window.location.href = window.location.pathname;', '}') },
    flawed: { 'src/reload.js': line('export function next() {', "  window.location.href = new URLSearchParams(window.location.search).get('next');", '}') } },
  { rule: 'file-include-input', about: 'the name of the script itself, which visitors cannot choose',
    fine: { 'router.php': line('<?php', "if (is_file($_SERVER['DOCUMENT_ROOT'] . '/index.php')) {", "    require $_SERVER['SCRIPT_FILENAME'];", '}') },
    flawed: { 'router.php': line('<?php', "require $_GET['page'];") }, pkg: null },
  { rule: 'no-viewport', about: 'a comment about the <head> of a page',
    fine: { 'resources/views/part.blade.php': line('{{-- This goes into the <head> of <html> pages. --}}', '<p>Hello</p>') },
    flawed: { 'resources/views/page.blade.php': line('<!doctype html>', '<html lang="en">', '<head><title>Shop</title></head>', '<body><p>Hello</p></body>', '</html>') }, pkg: null },
  { rule: 'swallowed-error', about: 'a file that Emscripten wrote, and one that only mentions it',
    fine: { 'src/engine.js': line('var Module = (function (moduleOverrides) {', '  var HEAPU8 = new Uint8Array(8);', '  Object.assign(moduleOverrides, { HEAPU8 });', '  try { run(); } catch (e) {}', '})({});') },
    flawed: { 'src/files.js': line('// The Module of Emscripten keeps its files here.', 'export function read(FS, name) {', '  try {', '    return FS.readFile(name);', '  } catch (e) {}', '}') } },
];

async function allRules(files, pkg) {
  const project = makeProject(files, { pkg: pkg === undefined ? { dependencies: NODE } : pkg && { dependencies: pkg } });
  const { hits } = await runChecks(CODE_CHECKS, project, { project, online: false });
  return hits;
}

for (const { rule, about, fine, flawed, pkg, sure, orRule, alsoNot } of CASES) {
  test(`${rule}: ${about}`, async () => {
    const shown = (hits) => hits.filter((h) => (h.rule === rule || h.rule === orRule || h.rule === alsoNot) && !(sure && h.certainty === 'potential')).map((h) => `${h.rule} ${h.file}:${h.line} ${h.note ?? ''}`);
    assert.deepEqual(shown(await allRules(fine, pkg)), [], 'the harmless code is reported');
    assert.ok(shown(await allRules(flawed, pkg)).some((s) => s.startsWith(rule) || (orRule && s.startsWith(orRule))), 'the flaw is missed');
  });
}
