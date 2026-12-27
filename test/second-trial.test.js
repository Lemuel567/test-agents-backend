// Mistakes that a second trial, with other unseen apps, showed: harmless code that was reported, next to the flaw that must still be found.
import { cases, line } from './pairs.js';

// ---------- Who is logged in ----------

const RAILS = {
  Gemfile: "source 'https://rubygems.org'\ngem 'rails', '~> 8.0'\n",
  'config/routes.rb': line('Rails.application.routes.draw do', '  resource :session', '  resources :notes', 'end'),
  'app/models/current.rb': line('class Current < ActiveSupport::CurrentAttributes', '  attribute :session', '  delegate :user, to: :session, allow_nil: true', 'end'),
  'app/controllers/sessions_controller.rb': line('class SessionsController < ApplicationController', '  allow_unauthenticated_access only: %i[ new create ]', '  def create', '    user = User.authenticate_by(params.permit(:email_address, :password))', '    user ? start_new_session_for(user) : redirect_to(new_session_path)', '  end', 'end'),
  'app/controllers/application_controller.rb': line('class ApplicationController < ActionController::Base', '  include Authentication', 'end'),
  'app/controllers/concerns/authentication.rb': line('module Authentication', '  extend ActiveSupport::Concern', '', '  included do', '    before_action :require_authentication', '  end', '', '  private', '    def require_authentication', '      Current.session ||= Session.find_by(id: cookies.signed[:session_id])',
    '      redirect_to new_session_path unless Current.session', '    end', 'end'),
};
const NOTES = (find, more = {}) => ({ ...RAILS, ...more, 'app/controllers/notes_controller.rb': line('class NotesController < ApplicationController', ...(more.first ?? []), '  def destroy', `    ${find}`, '    @note.destroy!', '    head :no_content', '  end', 'end') });
const SCOPED = (find) => ({ 'app/controllers/concerns/note_scoped.rb': line('module NoteScoped', '  extend ActiveSupport::Concern', '', '  included do', '    before_action :set_note', '  end', '', '  private', '    def set_note', `      ${find}`, '    end', 'end') });
const IN_CONCERN = (find) => ({ ...RAILS, ...SCOPED(find), 'app/controllers/notes_controller.rb': line('class NotesController < ApplicationController', '  include NoteScoped', '', '  def destroy', '    @note.destroy!', '    head :no_content', '  end', 'end') });

const GIN = (check, name = 'GetUserID') => ({
  'go.mod': 'module notes\n\ngo 1.24\n\nrequire github.com/gin-gonic/gin v1.11.0\n',
  'main.go': line('package main', '', 'import "github.com/gin-gonic/gin"', '', 'func main() {', '\tr := gin.Default()', '\tg := r.Group("/", RequireLogin())', '\tg.DELETE("/notes/:id", DeleteNote)', '\tr.Run()', '}'),
  'login.go': line('package main', '', 'import "github.com/gin-gonic/gin"', '', 'func RequireLogin() gin.HandlerFunc {', '\treturn func(ctx *gin.Context) {', '\t\tid := userFromToken(ctx.GetHeader("Authorization"))', '\t\tif id == 0 {', '\t\t\tctx.AbortWithStatus(401)', '\t\t\treturn', '\t\t}', '\t\tctx.Set("userid", id)', '\t}', '}', '',
    `func ${name}(ctx *gin.Context) uint {`, '\treturn currentID(ctx)', '}', '', 'func currentID(ctx *gin.Context) uint {', '\treturn idOf(ctx)', '}', '', 'func idOf(ctx *gin.Context) uint {', '\tid, _ := ctx.Get("userid")', '\treturn id.(uint)', '}'),
  'notes.go': line('package main', '', 'import "github.com/gin-gonic/gin"', '', 'func DeleteNote(ctx *gin.Context) {', '\twithID(ctx, "id", func(id uint) {', '\t\tnote, err := db.GetNoteByID(id)', '\t\tif err != nil {', '\t\t\tctx.AbortWithStatus(500)', '\t\t\treturn', '\t\t}', ...check, '\t\tdb.DeleteNoteByID(id)', '\t})', '}', '',
    'func withID(ctx *gin.Context, name string, f func(id uint)) {', '\tid, err := strconv.ParseUint(ctx.Param(name), 10, 64)', '\tif err != nil {', '\t\tctx.AbortWithStatus(400)', '\t\treturn', '\t}', '\tf(uint(id))', '}'),
});

const SPRING_POM = '<project><dependencies><dependency><groupId>org.springframework.boot</groupId><artifactId>spring-boot-starter-web</artifactId></dependency></dependencies></project>';
const LOGIN_CHECK = (name, ...rows) => ({ [`src/main/java/shop/${name}.java`]: line('package shop;', '', 'import org.springframework.web.servlet.HandlerInterceptor;', '', '@Component', `public class ${name} implements HandlerInterceptor {`, '    @Override', '    public boolean preHandle(HttpServletRequest request, HttpServletResponse response, Object handler) throws Exception {', ...rows, '        return true;', '    }', '}') });
const SPRING = (...paths) => ({
  'pom.xml': SPRING_POM,
  ...LOGIN_CHECK('LoginInterceptor', '        if (request.getSession().getAttribute("loginUser") == null) {', '            response.sendRedirect("/login");', '            return false;', '        }'),
  ...LOGIN_CHECK('CartInterceptor', '        Object user = request.getSession().getAttribute("loginUser");', '        if (user != null) request.setAttribute("cartSize", carts.count(user));'),
  'src/main/java/shop/WebConfig.java': line('package shop;', '', '@Configuration', 'public class WebConfig implements WebMvcConfigurer {', '    @Autowired', '    private LoginInterceptor loginInterceptor;', '    @Autowired', '    private CartInterceptor cartInterceptor;', '',
    '    public void addInterceptors(InterceptorRegistry registry) {', '        registry.addInterceptor(cartInterceptor).addPathPatterns("/**");', ...paths.map((p) => `        ${p}`), '    }', '}'),
  'src/main/java/shop/ItemController.java': line('package shop;', '', '@RestController', '@RequestMapping("/admin")', 'public class ItemController {', '    private final ItemRepository items;', '', '    @PostMapping("/items/delete")', '    public String delete(@RequestBody Integer[] ids) {', '        items.deleteBatch(ids);', '        return "ok";', '    }', '}'),
});


cases([
  { rule: 'no-owner-check', about: 'Rails 8 keeps the person who is logged in in "Current"',
    fine: [NOTES('@note = Current.user.notes.find(params[:id])'), IN_CONCERN('@note = Current.user.notes.find(params[:id])')],
    flawed: [NOTES('@note = Note.find(params[:id])'), IN_CONCERN('@note = Note.find(params[:id])')] },
  { rule: 'no-owner-check', about: 'Go, the owner is compared inside a function without a name',
    fine: [GIN(['\t\tif note == nil || note.UserID != GetUserID(ctx) {', '\t\t\tctx.AbortWithStatus(404)', '\t\t\treturn', '\t\t}']), GIN(['\t\tif note.UserID != getUserID(ctx) {', '\t\t\tctx.AbortWithStatus(404)', '\t\t\treturn', '\t\t}'], 'getUserID')],
    flawed: GIN(['\t\tif note == nil {', '\t\t\tctx.AbortWithStatus(404)', '\t\t\treturn', '\t\t}']) },
  { rule: 'no-login-check', about: 'Spring, the check in front of the addresses says for which ones it is',
    fine: [
      SPRING('registry.addInterceptor(loginInterceptor)', '        .addPathPatterns("/admin/**")', '        .excludePathPatterns("/admin/login")', '        .excludePathPatterns("/admin/dist/**");'),
      SPRING('registry.addInterceptor(new LoginInterceptor()).excludePathPatterns("/login", "/css/**");'),
      SPRING('registry.addInterceptor(loginInterceptor).addPathPatterns("/admin/items/delete", "/admin/items/save");'),
      SPRING('registry.addInterceptor(loginInterceptor);'),
    ],
    flawed: [
      SPRING('registry.addInterceptor(loginInterceptor).addPathPatterns("/orders/**");'),
      SPRING('registry.addInterceptor(loginInterceptor).addPathPatterns("/**").excludePathPatterns("/login", "/admin/**");'),
      SPRING(),
    ] },
]);

// ---------- Names and files that come from somewhere else ----------

const PAGE_WITH = (first) => ({
  'index.html': '<!doctype html><html lang="en"><head><title>Notes</title></head><body><script type="module" src="/js/main.js"></script></body></html>\n',
  'js/main.js': line("import './person.js';", "import { show } from './show.js';", '', 'show();'),
  'js/person.js': line('class Person {', '  get name() { return document.body.dataset.name; }', '}', '', ...first, '', 'export { Person };'),
  'js/show.js': line("import { Person } from './person.js';", '', 'export function show() {', '  document.title = Notes.name + Person.name;', '}'),
});

cases([
  { rule: 'undefined-name', about: 'another file adds the name to the window',
    fine: [PAGE_WITH(['window.Notes = new Person();']), PAGE_WITH(['globalThis.Notes = new Person();']), PAGE_WITH(['if (!window.Notes) {', '  window.Notes = new Person();', '}']), PAGE_WITH(['Object.assign(window, { Notes: new Person() });'])],
    flawed: [PAGE_WITH(['window.Books = new Person();']), PAGE_WITH(['if (window.Notes === undefined) console.log(1);'])] },
  { rule: 'undefined-name', about: 'Node, another file adds the name for all files', pkg: { ws: '^8.18.0' },
    fine: { 'index.js': line("import './people.js';", "import { tell } from './tell.js';", '', 'tell(1);'), 'people.js': line('global.onlinePeople = new Map();'), 'tell.js': line('export function tell(id) {', '  return onlinePeople.get(id);', '}') },
    flawed: { 'index.js': line("import './people.js';", "import { tell } from './tell.js';", '', 'tell(1);'), 'people.js': line('const onlinePeople = new Map();', 'export default onlinePeople;'), 'tell.js': line('export function tell(id) {', '  return onlinePeople.get(id);', '}') } },
  { rule: 'broken-import', about: 'React Router makes the files with the types itself', pkg: { react: '^19.2.0', '@react-router/dev': '^7.9.0' },
    fine: { 'app/routes/home.tsx': line("import type { Route } from './+types/home';", '', 'export default function Home({ loaderData }: Route.ComponentProps) {', '  return <p>{loaderData.name}</p>;', '}') },
    flawed: { 'app/routes/home.tsx': line("import type { Route } from './types/home';", '', 'export default function Home({ loaderData }: Route.ComponentProps) {', '  return <p>{loaderData.name}</p>;', '}') } },
  { rule: 'database-in-browser-code', about: 'only the names of the states come from the database package', pkg: { react: '^19.2.0', 'react-dom': '^19.2.0', '@prisma/client': '^6.19.0' },
    fine: { 'src/State.tsx': line("import { useState } from 'react';", "import { DocumentStatus, type Envelope } from '@prisma/client';", '', 'export function State({ envelope }: { envelope: Envelope }) {', '  const [isOpen, setIsOpen] = useState(false);', '  return <button type="button" onClick={() => setIsOpen(!isOpen)}>{envelope.status === DocumentStatus.DRAFT ? "Draft" : "Sent"}</button>;', '}') },
    flawed: { 'src/State.tsx': line("import { useEffect, useState } from 'react';", "import { PrismaClient } from '@prisma/client';", '', 'const db = new PrismaClient();', '', 'export function State() {', '  const [all, setAll] = useState<{ id: number }[]>([]);', '  useEffect(() => { db.envelope.findMany().then(setAll); }, []);', '  return <p>{all.length}</p>;', '}') } },
]);

const HOOK_APP = (handler) => ({
  'package.json': JSON.stringify({ name: 'shop', private: true, workspaces: ['apps/*', 'packages/*'] }),
  'apps/web/package.json': JSON.stringify({ name: '@shop/web', private: true, dependencies: { express: '^5.1.0', '@shop/pay': '*' } }),
  'apps/web/server.js': line("import express from 'express';", "import { stripeHook } from '@shop/pay/server/hook';", '', 'const app = express();', "app.post('/stripe/webhook', express.raw({ type: 'application/json' }), (req, res) => stripeHook(req, res));", 'app.listen(3000);'),
  'packages/pay/package.json': JSON.stringify({ name: '@shop/pay', private: true, main: './index.js', dependencies: { stripe: '^19.0.0' } }),
  'packages/pay/index.js': line("export * from './server/hook.js';"),
  'packages/pay/server/hook.js': line("import Stripe from 'stripe';", "import { orders } from './orders.js';", '', 'const stripe = new Stripe(process.env.STRIPE_KEY);', '', 'export async function stripeHook(req, res) {', ...handler, '  await orders.markPaid(event.data.object.id);', '  res.sendStatus(200);', '}'),
  'packages/pay/server/orders.js': line('export const orders = { async markPaid(id) { return id; } };'),
});

cases([
  { rule: 'webhook-not-verified', about: 'the check stands in another package of the same project',
    fine: HOOK_APP(["  const event = stripe.webhooks.constructEvent(req.body, req.headers['stripe-signature'], process.env.STRIPE_HOOK_SECRET);"]),
    flawed: HOOK_APP(['  const event = JSON.parse(req.body);']) },
]);

// ---------- Words that only look alike ----------

const NGINX = (...rows) => ({ 'nginx.conf': line('server {', '  listen 80;', '  location /media {', ...rows.map((r) => `    ${r}`), '  }', '}') });
const ANDROID = { 'app/build.gradle': "apply plugin: 'com.android.application'\n", 'app/src/main/AndroidManifest.xml': '<manifest xmlns:android="http://schemas.android.com/apk/res/android"><application android:allowBackup="false"><activity android:name=".Main" android:exported="true"/></application></manifest>\n' };
const FEED = line('package feed;', '', 'import java.io.InputStream;', 'import javax.xml.parsers.SAXParser;', 'import javax.xml.parsers.SAXParserFactory;', 'import org.xml.sax.helpers.DefaultHandler;', '', 'public class FeedReader {', '    public void read(InputStream in, DefaultHandler handler) throws Exception {', '        SAXParserFactory factory = SAXParserFactory.newInstance();', '        SAXParser parser = factory.newSAXParser();', '        parser.parse(in, handler);', '    }', '}');
const ACCOUNT = (method) => ({ 'pom.xml': SPRING_POM, 'src/main/java/shop/Account.java': line('package shop;', '', 'public class Account {', '    private String name;', '    private String password;', '', ...method, '}') });

cases([
  { rule: 'unsafe-deserialization', about: 'PHP, a method of the app has the same name',
    fine: { 'theme.php': line('<?php', 'class Theme {', '    public static function unserialize(object $json): self { return new self($json->name); }', '    public function load($text) { return self::unserialize(json_decode($text)); }', '    public function again($text) { return $this->reader->unserialize($text); }', '}') },
    flawed: { 'theme.php': line('<?php', 'class Theme {', '    public function load($text) { return unserialize($text); }', '    public function again() { return \\unserialize($_COOKIE["theme"]); }', '}') } },
  { rule: 'path-traversal', about: 'nginx, nobody can open these addresses from outside',
    fine: [NGINX('internal;', 'alias /data/media/;'), NGINX('alias /data/media/;', 'internal;')],
    flawed: NGINX('alias /data/media/;') },
  { rule: 'syntax-error', about: 'the server fills in this place before the page is sent',
    fine: { 'index.html': '<!doctype html><html lang="en"><head><title>Notes</title></head><body><script>window.config = %CONFIG%;</script></body></html>\n' },
    flawed: { 'index.html': '<!doctype html><html lang="en"><head><title>Notes</title></head><body><script>window.config = % 5;</script></body></html>\n' } },
  { rule: 'xxe', about: 'the readers of Android open nothing from outside',
    fine: { ...ANDROID, 'app/src/main/java/feed/FeedReader.java': FEED },
    flawed: { 'pom.xml': SPRING_POM, 'src/main/java/feed/FeedReader.java': FEED } },
  { rule: 'plain-text-password', about: 'Java, two records are compared with each other',
    fine: ACCOUNT(['    @Override', '    public boolean equals(Object other) {', '        if (!(other instanceof Account)) return false;', '        Account that = (Account) other;', '        return name.equals(that.name) && password.equals(that.password);', '    }']),
    flawed: ACCOUNT(['    public boolean mayEnter(LoginForm form) {', '        return name.equals(form.name) && password.equals(form.password);', '    }']) },
]);

const ACE_THEME = line("ace.define('ace/theme/night', ['require', 'exports', 'module', 'ace/lib/dom'], (require, exports) => {", "  exports.cssClass = 'ace-night';", '});', '(function () {', "  ace.require(['ace/theme/night'], function (m) { if (typeof module == 'object') module.exports = m; });", '})();');
cases([
  { rule: 'broken-import', about: 'the Ace editor was copied into the app',
    fine: { 'index.html': '<!doctype html><html lang="en"><head><title>Editor</title></head><body><script src="js/libs/ace.js"></script><script src="js/libs/theme-night.js"></script></body></html>\n', 'js/libs/theme-night.js': ACE_THEME, 'js/libs/ace.js': line('(function () {', "  var ace = window.ace = {};", '  ace.define = function () {};', "})();", "ace.define('ace/lib/dom', ['require', 'exports'], function (require, exports) { var event = require('./event'); exports.on = event.on; });") },
    flawed: { 'index.html': '<!doctype html><html lang="en"><head><title>Editor</title></head><body><script src="js/night.js"></script></body></html>\n', 'js/night.js': line("var event = require('./event');", 'event.on();') } },
]);

// ---------- What was missed ----------

const KEEPS = (...rows) => ({ 'pom.xml': SPRING_POM, 'src/main/java/shop/Login.java': line('package shop;', '', 'import jakarta.servlet.http.Cookie;', '', '@RestController', 'public class Login {', '    private static final String COOKIE_NAME = "auth_token";', '', '    @PostMapping("/login")', '    public String login(@RequestParam String name, @RequestParam String password, HttpServletResponse response) {', '        String token = accounts.enter(name, password);', ...rows.map((r) => `        ${r}`), '        return "ok";', '    }', '}') });
cases([
  { rule: 'weak-login-cookie', about: 'Java, the name of the cookie is a constant', sure: true,
    fine: [KEEPS('Cookie cookie = new Cookie(COOKIE_NAME, token);', 'cookie.setHttpOnly(true);', 'cookie.setSecure(true);', 'response.addCookie(cookie);'), KEEPS('Cookie cookie = new Cookie(COOKIE_NAME, "");', 'response.addCookie(cookie);')],
    flawed: [KEEPS('Cookie cookie = new Cookie(COOKIE_NAME, token);', 'cookie.setSecure(true);', 'response.addCookie(cookie);'), KEEPS('Cookie cookie = new Cookie(Login.COOKIE_NAME, token);', 'response.addCookie(cookie);')] },
]);

const HANDLER = (rows, base = 'BaseHTTPRequestHandler', more = []) => ({ 'server.py': line('import json', 'import os', 'import sqlite3', 'import subprocess', 'import urllib.request', 'from html import escape', 'from http.server import BaseHTTPRequestHandler, HTTPServer', 'from urllib.parse import parse_qs, urlparse', '', '', ...more, `class Handler(${base}):`, ...rows, '', '', "HTTPServer(('127.0.0.1', 8000), Handler).serve_forever()") });
const GET = (...rows) => HANDLER(['    def do_GET(self):', '        params = parse_qs(urlparse(self.path).query)', '        name = params.get("name", [""])[0]', ...rows.map((r) => `        ${r}`)]);
const POST = (...rows) => HANDLER(['    def do_POST(self):', '        size = int(self.headers["Content-Length"])', '        order = json.loads(self.rfile.read(size))', '        db = sqlite3.connect("shop.db")', ...rows.map((r) => `        ${r}`), '        self.send_response(204)', '        self.end_headers()']);
const HTML = ['self.send_response(200)', 'self.send_header("Content-Type", "text/html")', 'self.end_headers()'];
const JSON_BASE = ['class JsonHandler(BaseHTTPRequestHandler):', '    def answer(self, value):', '        self.send_response(200)', '        self.end_headers()', '        self.wfile.write(json.dumps(value).encode())', '', ''];
cases([
  { rule: 'xss-from-input', about: "Python's own web server writes the page", sure: true,
    fine: [GET(...HTML, 'self.wfile.write(("<h1>Hello " + escape(name) + "</h1>").encode())'), GET(...HTML, 'self.wfile.write(json.dumps({"name": name}).encode())'), GET('self.send_response(200)', 'self.send_header("Content-Type", "application/json")', 'self.end_headers()', 'self.wfile.write(name.encode())'), GET(...HTML, 'self.wfile.write(b"<h1>Hello</h1>")')],
    flawed: [GET(...HTML, 'self.wfile.write(("<h1>Hello " + name + "</h1>").encode())'), GET(...HTML, 'self.wfile.write(f"<h1>Hello {name}</h1>".encode("utf-8"))'), GET(...HTML, 'page = "<h1>Hello %s</h1>" % name', 'self.wfile.write(bytes(page, "utf-8"))')] },
  { rule: 'open-redirect', about: "Python's own web server sends visitors on",
    fine: [GET('self.send_response(302)', 'self.send_header("Location", "/people/" + name)', 'self.end_headers()'), GET('self.send_response(200)', 'self.send_header("X-Name", name)', 'self.end_headers()')],
    flawed: GET('self.send_response(302)', 'self.send_header("Location", name)', 'self.end_headers()') },
  { rule: 'path-traversal', about: "Python's own web server opens a file",
    fine: [GET('with open(os.path.join("files", os.path.basename(name))) as f:', '    text = f.read()'), HANDLER(['    def do_GET(self):', '        self.send_response(204)', '        self.end_headers()'], 'BaseHTTPRequestHandler', ['class Report:', '    def __init__(self, path):', '        self.path = path', '', '    def read(self):', '        with open(self.path) as f:', '            return f.read()', '', ''])],
    flawed: [GET('with open(os.path.join("files", name)) as f:', '    text = f.read()'), HANDLER(['    def do_GET(self):', '        with open("files" + self.path) as f:', '            text = f.read()']), HANDLER(['    def do_GET(self):', '        with open("files" + self.path) as f:', '            self.answer(f.read())'], 'JsonHandler', JSON_BASE)] },
  { rule: 'ssrf', about: "Python's own web server asks an address",
    fine: GET('text = urllib.request.urlopen("https://api.example.com/people/" + name, timeout=5).read()'),
    flawed: GET('text = urllib.request.urlopen(name, timeout=5).read()') },
  { rule: 'command-injection', about: "Python's own web server runs a command",
    fine: GET('subprocess.run(["ping", "-c", "1", "--", name], timeout=5)'),
    flawed: GET('subprocess.run("ping -c 1 " + name, shell=True, timeout=5)') },
  { rule: 'sql-injection', about: "Python's own web server asks the database", sure: true,
    fine: POST('db.execute("INSERT INTO orders (item) VALUES (?)", (order["item"],))'),
    flawed: POST('db.execute("INSERT INTO orders (item) VALUES (\'" + order["item"] + "\')")') },
]);

// ---------- PHP in files with another ending ----------

const DB_FILE = line('<?php', "define('DB_HOST', '127.0.0.1');", "define('DB_USERNAME', 'shop');", "define('DB_PASSWORD', 'hunting4trees-9');");
cases([
  { rule: 'hardcoded-secret', about: 'PHP, the settings are in a file that ends with .inc',
    fine: { 'index.php': line('<?php', "require 'includes/db.inc';"), 'includes/db.inc': DB_FILE.replace("'hunting4trees-9'", "getenv('DB_PASSWORD')") },
    flawed: { 'index.php': line('<?php', "require 'includes/db.inc';"), 'includes/db.inc': DB_FILE } },
  { rule: 'sql-injection', about: 'PHP, the query is in a file that ends with .inc', sure: true,
    fine: { 'index.php': line('<?php', "require 'includes/find.inc';"), 'includes/find.inc': line('<h1>Search</h1>', '<?php', "$q = (int) $_GET['q'];", 'mysqli_query($db, "SELECT * FROM t WHERE id = $q");') },
    flawed: { 'index.php': line('<?php', "require 'includes/find.inc';"), 'includes/find.inc': line('<h1>Search</h1>', '<?php', "$q = $_GET['q'];", 'mysqli_query($db, "SELECT * FROM t WHERE id = $q");') } },
]);

// ---------- Values that can only be one of a few ----------

const CSPROJ = { 'App.csproj': '<Project Sdk="Microsoft.NET.Sdk.Web"><PropertyGroup><TargetFramework>net9.0</TargetFramework></PropertyGroup></Project>' };
const IMAGE = (type) => ({
  ...CSPROJ,
  'Entities/ImageKind.cs': line('namespace Shop.Entities;', '', '/// <summary>The kinds of images.</summary>', 'public enum ImageKind', '{', '    Primary = 0,', '    Art = 1', '}'),
  'Controllers/ImageController.cs': line('using Microsoft.AspNetCore.Mvc;', 'using Shop.Entities;', '', 'namespace Shop.Controllers;', '', '[ApiController]', '[Route("images")]', 'public class ImageController : ControllerBase', '{', '    [HttpGet("{id}/{kind}")]',
    `    public ActionResult Get([FromRoute, Required] Guid id, [FromRoute, Required] ${type} kind)`, '    {', '        var path = Path.Combine("images", id.ToString(), kind.ToString());', '        return File(System.IO.File.ReadAllBytes(path), "image/png");', '    }', '}'),
});
const JAVA_IMAGE = (type) => ({
  'pom.xml': SPRING_POM,
  'src/main/java/shop/ImageKind.java': line('package shop;', '', 'public enum ImageKind {', '    PRIMARY, ART;', '', '    public String folder() {', '        return name().toLowerCase();', '    }', '}'),
  'src/main/java/shop/ImageController.java': line('package shop;', '', '@RestController', 'public class ImageController {', '    @GetMapping("/images/{kind}")', `    public byte[] get(@PathVariable ${type} kind) throws IOException {`, '        return Files.readAllBytes(Paths.get("images", kind + ".png"));', '    }', '}'),
});
const KOTLIN_IMAGE = (type) => ({
  'build.gradle.kts': 'plugins { id("org.springframework.boot") version "4.0.0" }\n',
  'src/main/kotlin/shop/ImageKind.kt': line('package shop', '', 'enum class ImageKind { PRIMARY, ART }'),
  'src/main/kotlin/shop/ImageController.kt': line('package shop', '', '@RestController', 'class ImageController {', '    @GetMapping("/images/{kind}")', `    fun get(@PathVariable kind: ${type}): ByteArray = File("images/$kind.png").readBytes()`, '}'),
});
const EXPORT = (type) => ({
  ...CSPROJ,
  'Models/ExportForm.cs': line('namespace Shop.Models;', '', 'public enum ExportKind { Csv, Pdf }', '', 'public class ExportForm', '{', `    public ${type} Kind { get; set; }`, '    public int Year { get; set; }', '}'),
  'Controllers/ExportController.cs': line('using Microsoft.AspNetCore.Mvc;', 'using Shop.Models;', '', 'namespace Shop.Controllers;', '', '[ApiController]', 'public class ExportController : ControllerBase', '{', '    [HttpPost("exports")]', '    public ActionResult Make([FromBody] ExportForm form)', '    {', '        var text = System.IO.File.ReadAllText($"templates/{form.Kind}.txt");', '        return Content(text);', '    }', '}'),
});
cases([
  { rule: 'path-traversal', about: 'C#, only a few fixed names (enum) are accepted', fine: [IMAGE('ImageKind'), EXPORT('ExportKind')], flawed: [IMAGE('string'), EXPORT('string')] },
  { rule: 'path-traversal', about: 'Java, only a few fixed names (enum) are accepted', fine: JAVA_IMAGE('ImageKind'), flawed: JAVA_IMAGE('String') },
  { rule: 'path-traversal', about: 'Kotlin, only a few fixed names (enum) are accepted', fine: KOTLIN_IMAGE('ImageKind'), flawed: KOTLIN_IMAGE('String') },
]);

// ---------- Names that only sound like a secret, and other small things ----------

const COMPOSE = (...env) => ({ 'compose.yaml': line('services:', '  web:', '    image: shop:1.2.3', '    environment:', ...env.map((e) => `      - ${e}`)) });
const REACT_ROUTER = { react: '^19.2.0', 'react-dom': '^19.2.0', 'react-router': '^7.9.0', '@react-router/node': '^7.9.0', '@prisma/client': '^6.18.0', jsonwebtoken: '^9.0.2' };
const ACCOUNT_PAGE = (...rows) => ({
  'app/routes.ts': line("import { flatRoutes } from '@react-router/fs-routes';", '', 'export default flatRoutes();'),
  'app/login.server.ts': line("import jwt from 'jsonwebtoken';", '', 'export function requireLogin(request: Request) {', "  return jwt.verify(request.headers.get('authorization') ?? '', process.env.JWT_SECRET!);", '}'),
  'app/routes/orders.tsx': line("import { requireLogin } from '../login.server';", '', 'export async function loader({ request }: { request: Request }) {', '  requireLogin(request);', '  return null;', '}', '', 'export default function Orders() {', '  return <h1>Orders</h1>;', '}'),
  'app/routes/account.settings.tsx': line("import { PrismaClient } from '@prisma/client';", '', 'const db = new PrismaClient();', "const LINKS = [{ to: '/account/settings/name', label: 'Name' }];", '', 'export async function loader({ request }: { request: Request }) {', ...rows, '}', '', 'export default function Settings() {', '  return <h1>Settings</h1>;', '}'),
});
cases([
  { rule: 'default-secret', about: 'how often someone may try a password is no secret',
    fine: [COMPOSE('PASSWORD_THROTTLE_RATE=${PASSWORD_THROTTLE_RATE:-10/hour}', 'PASSWORD_RETRY_LIMIT=${passwordRetryLimit:-30}'), COMPOSE('PASSWORD_THROTTLE_RATE=${passwordThrottleRate:-10/hour}')],
    flawed: [COMPOSE('ADMIN_PASSWORD=${ADMIN_PASSWORD:-hunting4trees}'), COMPOSE('ADMIN_PASSWORD=${adminPassword:-hunting4trees}')] },
  { rule: 'syntax-error', about: 'Python, a brace after a backslash in a text with values',
    fine: { 'check.py': line('import re', '', 'KEY = "size"', 'PLACE = re.compile(rf"\\$\\{{?{KEY}\\b")', 'OTHER = f"\\{{{KEY}\\}}"', 'print(PLACE, OTHER)') },
    flawed: { 'check.py': line('import re', '', 'KEY = "size"', 'PLACE = re.compile(rf"\\$\\{{?{KEY}\\b"', 'print(PLACE)') } },
  { rule: 'no-login-check', about: 'the loader of a page only looks through a list', pkg: REACT_ROUTER,
    fine: [ACCOUNT_PAGE('  const url = new URL(request.url);', '  return LINKS.find((link) => link.to === url.pathname) ?? null;'), ACCOUNT_PAGE("  const at = request.headers.get('x-page');", '  return { at };')],
    flawed: ACCOUNT_PAGE('  return db.setting.findMany();') },
]);

const PLAYLIST = (...rows) => ({
  ...CSPROJ,
  'Program.cs': line('var builder = WebApplication.CreateBuilder(args);', 'builder.Services.AddAuthentication().AddJwtBearer();', 'builder.Services.AddControllers();', 'var app = builder.Build();', 'app.UseAuthentication();', 'app.UseAuthorization();', 'app.MapControllers();', 'app.Run();'),
  'Controllers/PlaylistController.cs': line('using Microsoft.AspNetCore.Authorization;', 'using Microsoft.AspNetCore.Mvc;', '', 'namespace Shop.Controllers;', '', 'public class PlaylistForm', '{', '    public string Name { get; set; }', '    public Guid UserId { get; set; }', '}', '', '[ApiController]', '[Authorize]', 'public class PlaylistController : ControllerBase', '{', '    private readonly IPlaylists _playlists;', '',
    '    [HttpPost("playlists")]', '    public async Task<ActionResult> CreatePlaylist([FromBody] PlaylistForm form)', '    {', ...rows, '        return Ok();', '    }', '}'),
});
cases([
  { rule: 'identity-from-browser', about: 'C#, a function gets the sent number together with the person who is logged in',
    fine: PLAYLIST('        var userId = form.UserId;', '        userId = RequestHelpers.GetUserId(User, userId);', '        await _playlists.Create(new Playlist { Name = form.Name, UserId = userId });'),
    flawed: PLAYLIST('        var userId = form.UserId;', '        await _playlists.Create(new Playlist { Name = form.Name, UserId = userId });') },
]);

const USER_MODEL = (name) => ({ 'app/Model/UserModel.php': line('<?php', '', 'class UserModel', '{', `    public function ${name}(array $user)`, '    {', "        return hash('sha256', $user['password'] . $user['two_factor']);", '    }', '}') });
const MIGRATION = (path) => ({ 'composer.json': '{"require":{"laravel/framework":"^12.0"}}', [path]: line('<?php', '', "DB::table('settings')->get()->each(static function (object $setting): void {", "    DB::table('settings')->where('key', $setting->key)->update(['value' => json_encode(unserialize($setting->value))]);", '});') });
cases([
  { rule: 'fast-password-hash', about: 'PHP, a sign that tells when the stored password changed', fine: USER_MODEL('getCredentialsFingerprint'), flawed: USER_MODEL('hashPassword') },
  { rule: 'unsafe-deserialization', about: 'PHP, a one-time change of the own database',
    fine: MIGRATION('database/migrations/2022_07_07_203511_convert_settings_to_json.php'), flawed: MIGRATION('app/Services/SettingService.php') },
]);

const DJANGO = { 'requirements.txt': 'django==5.2.9\ndjangorestframework==3.16.1\n', 'manage.py': line('#!/usr/bin/env python', 'import sys', 'from django.core.management import execute_from_command_line', 'execute_from_command_line(sys.argv)') };
const SHARE = (data) => ({
  ...DJANGO,
  'api/params.py': line('def parse_body(request, form):', '    serializer = form(data=request.data)', '    serializer.is_valid(raise_exception=True)', '    return serializer.validated_data'),
  'api/models.py': line('from django.db import models', '', '', 'class Share(models.Model):', '    name = models.CharField(max_length=100)', '    is_admin = models.BooleanField(default=False)'),
  'api/views.py': line('from rest_framework import serializers, status, viewsets', 'from rest_framework.permissions import IsAuthenticated', 'from rest_framework.response import Response', '', 'from .models import Share', 'from .params import parse_body', '', '', 'class ShareForm(serializers.Serializer):', '    name = serializers.CharField(max_length=100)', '', '',
    'class ShareViewSet(viewsets.ViewSet):', '    permission_classes = [IsAuthenticated]', '', '    def partial_update(self, request, pk=None):', '        share = Share.objects.get(pk=pk, owner=request.user)', `        data = ${data}`, '        for name in data:', '            setattr(share, name, data[name])', '        share.save()', '        return Response(status=status.HTTP_204_NO_CONTENT)'),
});
const FOLDER = (...rows) => ({
  ...DJANGO,
  'api/paths.py': line('import os', '', '', 'def resolves_inside(path, root):', '    real_path, real_root = os.path.realpath(path), os.path.realpath(root)', '    return real_path == real_root or real_path.startswith(real_root + os.sep)'),
  'api/views.py': line('import os', '', 'from django.conf import settings', 'from django.http import FileResponse, HttpResponse', '', 'from .paths import resolves_inside', '', '', 'def file_view(request):', '    path = os.path.join(settings.MEDIA_ROOT, request.GET["path"])', ...rows, '    return FileResponse(open(path, "rb"))'),
});
cases([
  { rule: 'mass-assignment', about: 'Django, a form names the fields that may be changed', fine: SHARE('parse_body(request, ShareForm)'), flawed: SHARE('request.data') },
  { rule: 'path-traversal', about: 'Python, a function of the app says whether the path stays inside', fine: FOLDER('    if not resolves_inside(path, settings.MEDIA_ROOT):', '        return HttpResponse(status=404)'), flawed: FOLDER() },
]);

const BLOG = (folder) => ({
  'Blog.csproj': '<Project Sdk="Microsoft.NET.Sdk.Web"><PropertyGroup><TargetFramework>net10.0</TargetFramework></PropertyGroup></Project>',
  'Program.cs': line('var builder = WebApplication.CreateBuilder(args);', 'builder.Services.AddRazorComponents().AddInteractiveServerComponents();', 'builder.Services.AddAuthentication().AddCookie();', 'var app = builder.Build();', 'app.UseAuthentication();', 'app.UseAuthorization();', 'app.MapRazorComponents<App>().AddInteractiveServerRenderMode();', 'app.Run();'),
  [`Features/${folder}/UpdateNotePage.razor`]: line('@page "/update/{noteId}"', '@attribute [Authorize]', '@inject IRepository<Note> Notes', '', '<EditForm Model="note" OnValidSubmit="Store"></EditForm>', '', '@code {', '    [Parameter] public string NoteId { get; set; }', '    private Note note;', '', '    protected override async Task OnInitializedAsync()', '    {', '        note = await Notes.GetByIdAsync(NoteId);', '    }', '', '    private async Task Store()', '    {', '        await Notes.StoreAsync(note);', '    }', '}'),
});
const EMOJIS = (check) => ({ ...RAILS, 'app/controllers/notes_controller.rb': line('class NotesController < ApplicationController', '  before_action :set_note, :ensure_can_remove_note, only: :destroy', '', '  def destroy', '    @note.destroy!', '    head :no_content', '  end', '', '  private', '    def set_note', '      @note = Note.find(params[:id])', '    end', '', '    def ensure_can_remove_note', `      ${check}`, '    end', 'end') });
cases([
  { rule: 'no-owner-check', about: 'Blazor, the page stands in the folder of the administrators', fine: BLOG('Admin/Editor'), flawed: BLOG('Notes') },
  { rule: 'no-owner-check', about: 'Rails, a check of its own asks what the person may do', fine: EMOJIS('head :forbidden unless Current.user.can_administer?(@note)'), flawed: EMOJIS('head :not_found unless @note.persisted?') },
]);

const TURBO = (pins) => ({ ...RAILS, 'config/importmap.rb': line('pin "application"', ...pins), 'app/javascript/application.js': line('import "controllers"'), 'app/javascript/controllers/index.js': line('document.addEventListener("click", () => {', '  Turbo.visit("/notes");', '});') });
const EDITOR = (at) => ({
  'package.json': '{"private":true,"workspaces":["packages/*","web"]}',
  'packages/editor/package.json': '{"name":"@shop/editor","version":"1.0.0","type":"module"}',
  'packages/editor/src/mode.ts': line("import { save } from '@shop/editor-host';", '', 'export const store = (text: string) => save(text);'),
  'web/package.json': '{"name":"web","private":true,"type":"module","dependencies":{"react":"^19.2.0"}}',
  'web/tsconfig.json': JSON.stringify({ compilerOptions: { paths: at } }),
  'web/src/host.ts': line('export const save = (text: string) => localStorage.setItem("text", text);'),
  'web/src/main.ts': line("import { store } from '../../packages/editor/src/mode';", '', "store('hello');"),
});
const COPIED = (script) => ({
  'package.json': JSON.stringify({ private: true, type: 'module', scripts: { build: 'bash bin/build.sh', start: 'node build/server/main.js' } }),
  'bin/build.sh': line('#!/usr/bin/env bash', 'npx rollup -c', script),
  'rollup.config.js': line("export default { input: 'server/router.js', output: { dir: 'build/server' } };"),
  'server/router.js': line("export const routes = ['/'];"),
  'server/main.js': line("import { routes } from './hono/router.js';", '', 'console.log(routes.length);'),
});
cases([
  { rule: 'undefined-name', about: 'Rails, a package adds "Turbo" to the window', fine: TURBO(['pin "@hotwired/turbo-rails", to: "turbo.js"']), flawed: TURBO(['pin "@hotwired/stimulus", to: "stimulus.min.js"']) },
  { rule: 'missing-dependency', about: 'the app that uses the package says where this name leads', fine: EDITOR({ '@shop/editor-host': ['./src/host.ts'] }), flawed: EDITOR({ '@shop/other': ['./src/host.ts'] }) },
  { rule: 'broken-import', about: 'the file is copied to another folder before it runs', fine: COPIED('cp server/main.js build/server/main.js'), flawed: COPIED('cp server/router.js build/server/router.js') },
]);

// ---------- React Router: what stands in front of a page ----------

const LOGIN_FILE = { 'app/login.server.ts': line("import jwt from 'jsonwebtoken';", "import { redirect } from 'react-router';", '', 'export function personFrom(request: Request) {', "  return jwt.verify(request.headers.get('authorization') ?? '', process.env.JWT_SECRET!) as { role: string };", '}'),
  'app/checks.server.ts': line("import { redirect } from 'react-router';", "import { personFrom } from './login.server';", '', 'export async function onlyKnown({ request }: { request: Request }, next: () => Promise<Response>) {', '  const user = personFrom(request);', "  if (!user) throw redirect('/login');", '  return next();', '}', '',
    'export async function countVisits({ request }: { request: Request }, next: () => Promise<Response>) {', '  console.info(request.method);', '  return next();', '}') };
const LAYOUT = (list, ...more) => line("import { Outlet } from 'react-router';", "import { onlyKnown, countVisits } from '../../checks.server';", "import { personFrom } from '../../login.server';", '', ...(list ? [`export const middleware = [${list}];`, ''] : []), ...more, 'export default function Layout() {', '  return <Outlet />;', '}');
const LAYOUT_LOADER = ['export async function loader({ request }: { request: Request }) {', '  return { user: personFrom(request) };', '}', ''];
const ORDER_PAGE = line("import { PrismaClient } from '@prisma/client';", '', 'const db = new PrismaClient();', '', 'export async function loader({ params }: { params: { id: string } }) {', '  return db.order.findUnique({ where: { id: params.id } });', '}', '', 'export default function Order() {', '  return <h1>Order</h1>;', '}');
const FLAT = (layout) => ({ ...LOGIN_FILE, 'app/routes.ts': line("import { flatRoutes } from '@react-router/fs-routes';", '', 'export default flatRoutes();'), 'app/routes/customer+/_layout.tsx': layout, 'app/routes/customer+/orders.$id.tsx': ORDER_PAGE });
const DOTTED = (layout) => ({ ...LOGIN_FILE, 'app/routes.ts': line("import { flatRoutes } from '@react-router/fs-routes';", '', 'export default flatRoutes();'), 'app/routes/customer.tsx': layout.replaceAll('../../', '../'), 'app/routes/customer.orders.$id.tsx': ORDER_PAGE });
const LISTED = (layout) => ({ ...LOGIN_FILE, 'app/routes.ts': line("import { layout, route } from '@react-router/dev/routes';", '', "export default [layout('./frames/known.tsx', [route('orders/:id', './routes/orders.$id.tsx')])];"), 'app/frames/known.tsx': layout.replaceAll('../../', '../'), 'app/routes/orders.$id.tsx': ORDER_PAGE });
cases([
  { rule: 'no-login-check', about: 'React Router, the middleware of the layout runs first', pkg: REACT_ROUTER,
    fine: [FLAT(LAYOUT('onlyKnown')), DOTTED(LAYOUT('countVisits, onlyKnown')), LISTED(LAYOUT('onlyKnown'))],
    flawed: [FLAT(LAYOUT('countVisits')), DOTTED(LAYOUT('', ...LAYOUT_LOADER)), LISTED(LAYOUT('countVisits', ...LAYOUT_LOADER))] },
]);
