// Ordinary code that only looks like a smaller flaw: cookies that are deleted, loops over days, tests with their own helpers.
import { cases, line } from './pairs.js';

const LARAVEL = { 'composer.json': '{"require":{"laravel/framework":"^12.0"}}', artisan: '#!/usr/bin/env php\n' };
const express = (...rows) => ({ 'server.js': line("import express from 'express';", 'const app = express();', 'app.use(express.json());', ...rows, 'app.listen(3000);') });
const EXPRESS = { express: '^5.1.0' };

// ---------- Loops and lines that do something ----------

const DAYS = (step) => ({ 'src/days.js': line('export function days(from, to) {', '  const out = [];', '  const day = new Date(from);', '  while (day <= to) {', '    out.push(day.toISOString());', ...step, '  }', '  return out;', '}') });
const PICKER = (end) => ({ 'public/js/picker.js': line('!function ($) {', '  $.fn.pick = function () { return this; };', end) });

cases([
  { rule: 'broken-logic', about: 'a date moves on by itself', fine: DAYS(['    day.setDate(day.getDate() + 1);']), flawed: DAYS([]) },
  { rule: 'broken-logic', about: 'a function that is called right away', fine: PICKER('}( window.jQuery )'),
    flawed: [PICKER('}'), { 'src/cart.js': line('export function reset(cart) {', '  cart.total == 0;', '  cart.items = [];', '}') }] },
]);

// ---------- Pages and labels ----------

const OPEN_SEARCH = line('<?php echo \'<?xml version="1.0" encoding="UTF-8"?>\'; ?>', '<OpenSearchDescription xmlns="http://a9.com/-/spec/opensearch/1.1/">', '  <ShortName>Shop</ShortName>', '  <Image width="16" height="16" type="image/png">{{ url(\'/icon.png\') }}</Image>', '</OpenSearchDescription>');
const SETTING = (more) => ({ 'src/app/sender.component.html': line(`<app-setting-item title="Sender" ${more}>`, '  <input type="text" class="form-control" id="sender-address">', '</app-setting-item>') });

cases([
  { rule: 'image-no-alt', about: 'a file for search engines has its own picture tag', fine: { ...LARAVEL, 'resources/views/opensearch.blade.php': OPEN_SEARCH },
    flawed: { ...LARAVEL, 'resources/views/shop.blade.php': line('<div>', '  <img src="{{ url(\'/icon.png\') }}">', '</div>') } },
  { rule: 'input-no-label', about: 'the part around the field makes the label', pkg: { '@angular/core': '^21.0.0' }, fine: SETTING('labelId="sender-address"'), flawed: [SETTING(''), SETTING('labelId="other-field"')] },
]);

// ---------- Records and tests ----------

const RECORD = (end) => ({
  'Shop.csproj': '<Project Sdk="Microsoft.NET.Sdk.Web"/>',
  'Services/Numbers.cs': line('using Microsoft.EntityFrameworkCore;', 'public class Numbers(ShopContext context)', '{', '  public async Task Save(int year)', '  {', `    var record = await context.Years.SingleOrDefaultAsync(s => s.Year == year)${end};`, '    record.Year = year;', '    await context.SaveChangesAsync();', '  }', '}'),
});
const PY_TEST = (call) => ({ 'requirements.txt': 'pytest==8.4.0\n', 'shop/tests/test_search.py': line('from django.test import TestCase', '', 'class SearchTest(TestCase):', '    def _assert_finds(self, query, count):', '        self.assertEqual(len(find(query)), count)', '', '    def test_shoes(self):', `        ${call}`) });
const CS_TEST = (...rows) => ({ 'Shop.Tests/Shop.Tests.csproj': '<Project Sdk="Microsoft.NET.Sdk"/>', 'Shop.Tests/MailTests.cs': line('public class MailTests', '{', '  [Fact]', '  public async Task NoOrders_SendsNothing()', '  {', '    await _orders.SendAll();', ...rows, '  }', '}') });

cases([
  { rule: 'missing-record', about: 'C#, a new one takes its place', fine: RECORD(' ?? new YearNumbers()'), flawed: RECORD('') },
  { rule: 'test-no-check', about: 'Python, a helper with its own name checks', fine: PY_TEST("self._assert_finds('shoes', 3)"), flawed: PY_TEST("find('shoes')") },
  { rule: 'test-no-check', about: 'C#, nothing may have been sent', fine: CS_TEST('    await _mail.DidNotReceiveWithAnyArgs().Send(default!);'), flawed: CS_TEST() },
]);

// ---------- Settings of servers and tools ----------

const APACHE = (options) => ({ 'docker/site.conf': line('<VirtualHost *:80>', '  DocumentRoot /var/www/html/public', '  <Directory "/var/www/html/public">', `    Options ${options}`, '    Require all granted', '  </Directory>', '</VirtualHost>') });
const ANGULAR = { '@angular/core': '^21.0.0' };
const ENVIRONMENT = "export const environment = { production: false, api: 'http://localhost:8000/api/' };\n";

cases([
  { rule: 'directory-listing', about: 'Apache, the list is switched off again', fine: [APACHE('All +MultiViews -ExecCGI -Indexes'), APACHE('-Indexes +FollowSymLinks')], flawed: [APACHE('All'), APACHE('Indexes FollowSymLinks'), APACHE('-ExecCGI +Indexes')] },
  { rule: 'hardcoded-localhost', about: 'only needed to take an address apart', fine: { 'src/lib/path.js': "export const pathOf = (value) => new URL(value, 'https://localhost').pathname;\n" },
    flawed: { 'src/lib/api.js': "export const load = () => fetch('http://localhost:3000/api/orders');\n" } },
  { rule: 'hardcoded-localhost', about: 'Angular has another file for the real app', pkg: ANGULAR,
    fine: { 'src/environments/environment.ts': ENVIRONMENT, 'src/environments/environment.prod.ts': "export const environment = { production: true, api: '/api/' };\n" },
    flawed: { 'src/environments/environment.ts': ENVIRONMENT } },
  { rule: 'blocking-call', about: 'the settings of a tool for developers', pkg: EXPRESS,
    fine: { 'vite.config.js': line("import { readFileSync } from 'node:fs';", 'export default {', '  plugins: [{', "    name: 'fonts',", "    configureServer(server) { server.middlewares.use((req, res) => { res.end(readFileSync('fonts/a.woff')); }); },", '  }],', '};') },
    flawed: express("app.get('/font', (req, res) => { res.end(readFileSync('fonts/a.woff')); });") },
  { rule: 'settings-not-documented', about: 'the app has a value for when it is missing',
    fine: [
      { ...LARAVEL, 'config/debugbar.php': line('<?php', 'return [', "    'time' => env('DEBUGBAR_COLLECTORS_TIME', true),", '];') },
      { 'src/config.js': "export const locale = process.env.SHOP_LOCALE || 'en';\nexport const size = Number(process.env.SHOP_PAGE_SIZE ?? 20);\n" },
      { 'shop/settings.py': "import os\n\nLOCALE = os.environ.get('SHOP_LOCALE', 'en')\nSIZE = int(os.getenv('SHOP_PAGE_SIZE', '20'))\n" },
      { Gemfile: "gem 'rails'\n", 'config/initializers/shop.rb': "SHOP_LOCALE = ENV[\"SHOP_LOCALE\"] || \"en\"\nSHOP_SIZE = ENV.fetch(\"SHOP_PAGE_SIZE\", 20)\n" },
      { 'go.mod': 'module shop\n\ngo 1.25\n', 'home.go': 'package shop\n\nimport "os"\n\nfunc home() string { return os.Getenv("HOMEDRIVE") + os.Getenv("HOMEPATH") }\n' },
    ],
    flawed: [
      { ...LARAVEL, 'config/services.php': line('<?php', 'return [', "    'key' => env('SHOP_MAP_KEY'),", '];') },
      { 'src/config.js': "export const key = process.env.SHOP_MAP_KEY;\nexport const other = process.env.SHOP_OTHER_KEY || '';\n" },
      { 'shop/settings.py': "import os\n\nKEY = os.environ['SHOP_MAP_KEY']\n" },
    ] },
]);

// ---------- Commands, passwords and cookies ----------

const NEST = (dto) => ({
  'src/users.controller.ts': line("import { Body, Controller, Post } from '@nestjs/common';", "import { CreateUserDto } from './create-user.dto';", "import { UsersService } from './users.service';", "@Controller('users')", 'export class UsersController {', '  constructor(private readonly users: UsersService) {}', '  @Post()', '  async signupUser(@Body() data: CreateUserDto) {', '    return this.users.create(data);', '  }', '}'),
  'src/create-user.dto.ts': line("import { IsOptional, IsString } from 'class-validator';", 'export class CreateUserDto {', ...dto, '}'),
  'src/users.service.ts': line("import bcrypt from 'bcrypt';", 'export class UsersService {', '  constructor(private readonly store: any) {}', '  async create(data: any) {', '    const secret = await bcrypt.hash(data.password ?? makeKey(), 12);', '    return this.store.user.create({ data: { secret } });', '  }', '}'),
});
const CLOCK = (name, value) => ({
  'Shop.csproj': '<Project Sdk="Microsoft.NET.Sdk.Web"/>',
  'Services/Folders.cs': line('public class Folders(ILogger<Folders> logger)', '{', '  public void Look(Stopwatch clock, string typed)', '  {', `    var ${name} = ${value};`, `    logger.LogInformation("Folders took {Time}", ${name});`, '  }', '}'),
});
const GO_HASH = (value) => ({ 'go.mod': 'module shop\n\ngo 1.25\n', 'cmd/hash.go': line('package cmd', '', 'import "fmt"', '', 'func show(args []string) error {', `\tpwd, err := ${value}`, '\tif err != nil {', '\t\treturn err', '\t}', '\tfmt.Println(pwd)', '\treturn nil', '}') });

cases([
  { rule: 'command-string-building', about: 'PHP, the other values only take the answer', fine: { 'upgrade.php': "<?php\n$back = exec('php artisan down', $lines, $code);\nif ($code !== 0) { echo implode(\"\\n\", $lines); }\n" },
    flawed: { 'upgrade.php': "<?php\nfunction pack_up($name) {\n  exec('tar czf ' . $name, $lines, $code);\n  return $code;\n}\n" } },
  { rule: 'command-string-building', about: 'Ruby, the parts of the command stay apart', fine: { Gemfile: "gem 'rails'\n", 'bin/update': '#!/usr/bin/env ruby\ndef system!(*args)\n  system(*args) || abort("failed")\nend\nsystem! "bin/rails db:migrate"\n', 'lib/run.rb': 'def run(*args)\n  system(*args) || abort("failed")\nend\n' },
    flawed: { Gemfile: "gem 'rails'\n", 'lib/run.rb': 'def pack(name)\n  system("tar czf #{name}")\nend\n' } },
  { rule: 'no-password-rule', about: 'NestJS, people sign up without a password', pkg: { '@nestjs/common': '^11.0.0', bcrypt: '^6.0.0' }, fine: NEST(['  @IsString() @IsOptional() country?: string;']), flawed: NEST(['  @IsString() email: string;', '  @IsString() password: string;']) },
  { rule: 'personal-data-in-logs', about: 'C#, a pass over the folders', fine: CLOCK('pass', 'clock.Elapsed'), flawed: CLOCK('password', 'typed') },
  { rule: 'personal-data-in-logs', about: 'Go, a command that shows the hash of a password', fine: GO_HASH('users.HashPwd(args[0])'), flawed: GO_HASH('users.NewPwd(args[0])') },
  { rule: 'weak-login-cookie', about: 'the cookie is deleted', pkg: EXPRESS,
    fine: [
      express("app.post('/logout', (req, res) => { res.cookie('jwt', '', { maxAge: 0 }); res.json({ ok: true }); });"),
      express("app.post('/logout', (req, res) => { res.cookie('token', '', { expires: new Date(0) }); res.json({ ok: true }); });"),
      { 'src/logout.js': "export function logout() {\n  document.cookie = 'auth=; Max-Age=0; Path=/; SameSite=Strict;';\n}\n" },
    ],
    flawed: [
      express("app.post('/login', (req, res) => { res.cookie('jwt', sign(req.body.name), { maxAge: 900000 }); res.json({ ok: true }); });"),
      { 'src/login.js': 'export function keep(token) {\n  document.cookie = `auth=${token}; Path=/; SameSite=Strict;`;\n}\n' },
    ] },
]);

// ---------- Where visitors are sent ----------

const FILE_LINK = (target) => ({
  ...LARAVEL,
  'routes/web.php': "<?php\nuse App\\Http\\Controllers\\FileController;\nRoute::get('/files/{name}', [FileController::class, 'show'])->middleware('auth');\n",
  'app/Http/Controllers/FileController.php': line('<?php', 'namespace App\\Http\\Controllers;', 'class FileController extends Controller', '{', '    public function show($name)', '    {', `        return redirect()->away(${target});`, '    }', '}'),
});
const GO_NEXT = (...rows) => ({ 'go.mod': 'module shop\n\ngo 1.25\n', 'main.go': line('package main', '', 'import (', '\t"net/http"', '\t"shop/links"', ')', '', 'func next(w http.ResponseWriter, r *http.Request) {', '\tto := r.URL.Query().Get("to")', ...rows, '\thttp.Redirect(w, r, to, http.StatusSeeOther)', '}', '', 'func main() {', '\thttp.HandleFunc("/next", next)', '\thttp.ListenAndServe(":8080", nil)', '}') });

cases([
  { rule: 'open-redirect', about: "Laravel, a short-lived link to the app's own storage", fine: [FILE_LINK("Storage::disk('s3')->temporaryUrl(Folder::Orders->key().$name, now()->addMinutes(5))"), FILE_LINK("Storage::disk('s3')->temporaryUrl('orders/'.$name, now()->addMinutes(5))")], flawed: FILE_LINK('$name') },
  { rule: 'open-redirect', about: 'Go, only addresses of the same site', fine: GO_NEXT('\tif !links.IsSameSite(to) {', '\t\tto = "/"', '\t}'), flawed: GO_NEXT() },
]);

// ---------- The same in the other languages ----------

const FLASK = { 'requirements.txt': 'flask==3.1.0\n' };
const flask = (...rows) => ({ ...FLASK, 'app.py': line('from flask import Flask, make_response, redirect, request', 'from links import is_same_site', '', 'app = Flask(__name__)', '', ...rows) });
const SPRING = (...rows) => ({ 'pom.xml': '<project/>', 'src/main/java/shop/LoginController.java': line('package shop;', 'import jakarta.servlet.http.*;', 'import org.springframework.web.bind.annotation.*;', '@RestController', 'public class LoginController {', ...rows, '}') });
const DOTNET = (...rows) => ({ 'Shop.csproj': '<Project Sdk="Microsoft.NET.Sdk.Web"/>', 'Controllers/LoginController.cs': line('using Microsoft.AspNetCore.Mvc;', '[ApiController]', '[Route("login")]', 'public class LoginController : ControllerBase', '{', ...rows, '}') });

cases([
  { rule: 'weak-login-cookie', about: 'PHP and Python, the cookie is deleted',
    fine: [
      { 'logout.php': "<?php\nsetcookie('token', '', time() - 3600, '/');\nheader('Location: /');\nexit;\n" },
      flask("@app.post('/logout')", 'def logout():', "    answer = make_response('ok')", "    answer.set_cookie('session_token', '', expires=0)", '    return answer'),
    ],
    flawed: [
      { 'login.php': "<?php\nsetcookie('token', make_token($name), time() + 3600, '/');\n" },
      flask("@app.post('/login')", 'def login():', "    answer = make_response('ok')", "    answer.set_cookie('session_token', make_token(request.form['name']))", '    return answer'),
    ] },
  { rule: 'weak-login-cookie', about: 'Java and C#, the cookie is deleted',
    fine: [
      SPRING('  @PostMapping("/logout")', '  public void logout(HttpServletResponse response) {', '    Cookie cookie = new Cookie("token", null);', '    cookie.setPath("/");', '    response.addCookie(cookie);', '  }'),
      DOTNET('  [HttpPost("out")]', '  public IActionResult Leave()', '  {', '    Response.Cookies.Append("token", "", new CookieOptions { Expires = DateTimeOffset.Now.AddDays(-1) });', '    return Ok();', '  }'),
    ],
    flawed: [
      SPRING('  @PostMapping("/login")', '  public void login(@RequestParam String name, HttpServletResponse response) {', '    Cookie cookie = new Cookie("token", tokens.make(name));', '    cookie.setPath("/");', '    response.addCookie(cookie);', '  }'),
      DOTNET('  [HttpPost("in")]', '  public IActionResult Enter(string name)', '  {', '    Response.Cookies.Append("token", tokens.Make(name), new CookieOptions { Expires = DateTimeOffset.Now.AddDays(1) });', '    return Ok();', '  }'),
    ] },
  { rule: 'open-redirect', about: 'only addresses of the same site, in JavaScript and Python', pkg: EXPRESS,
    fine: [
      express("app.get('/next', (req, res) => {", '  const to = String(req.query.to);', "  if (!isSameOrigin(to)) return res.redirect('/');", '  res.redirect(to);', '});'),
      flask("@app.get('/next')", 'def go_on():', "    to = request.args.get('to', '/')", '    if not is_same_site(to):', "        to = '/'", '    return redirect(to)'),
    ],
    flawed: [
      express("app.get('/next', (req, res) => {", '  const to = String(req.query.to);', '  res.redirect(to);', '});'),
      flask("@app.get('/next')", 'def go_on():', "    to = request.args.get('to', '/')", '    return redirect(to)'),
    ] },
]);
