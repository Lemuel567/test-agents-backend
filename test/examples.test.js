// The example under "How to fix it" is written in the language and for the framework of the file where the flaw is.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { CODE_CHECKS } from '../src/checks/index.js';
import { buildFindings } from '../src/engine/report.js';
import { runChecks } from '../src/engine/scan.js';
import { mainlyWrittenWith, writtenWith } from '../src/engine/written-with.js';
import { exampleFor, EXAMPLES, readExamples } from '../src/rules/examples.js';
import { RULES } from '../src/rules/index.js';
import { makeProject } from './helpers.js';

const only = { pkg: null };
const kindsOf = (path, text, others = {}, check) => writtenWith(path, makeProject({ ...others, [path]: text }, only), check);
const shown = (rule, path, text, others = {}) => exampleFor({ rule, file: path }, makeProject({ ...others, [path]: text }, only));
const findings = async (files) => {
  const project = makeProject(files, only);
  const { hits } = await runChecks(CODE_CHECKS, project, { project, online: false });
  return buildFindings(hits, project);
};
const pack = (dependencies) => ({ 'package.json': JSON.stringify({ dependencies }) });
const composer = (name) => ({ 'composer.json': JSON.stringify({ require: { [name]: '*' } }) });

// Name → a file that is written with it, and the files around it where these decide.
const SAMPLES = {
  laravel: ['app/Http/Controllers/OrderController.php', '<?php\nuse Illuminate\\Http\\Request;\n'],
  blade: ['resources/views/order.blade.php', '<p>{!! $name !!}</p>\n'],
  symfony: ['src/Controller/OrderController.php', '<?php\nuse Symfony\\Bundle\\FrameworkBundle\\Controller\\AbstractController;\n'],
  slim: ['src/orders.php', '<?php\nfunction orders() {}\n', composer('slim/slim')],
  'codeigniter 4': ['app/Controllers/Orders.php', '<?php\nuse CodeIgniter\\Controller;\n'],
  'codeigniter 3': ['application/controllers/Orders.php', "<?php\nclass Orders extends CI_Controller {\n}\n"],
  yii: ['web/index.php', "<?php\ndefined('YII_DEBUG') or define('YII_DEBUG', true);\n"],
  wordpress: ['shop.php', "<?php\nadd_action('init', 'shop_start');\n"],
  php: ['order.php', '<?php\necho 1;\n'],
  django: ['shop/views.py', 'from django.http import HttpResponse\n'],
  fastapi: ['main.py', 'from fastapi import FastAPI\n'],
  'flask-sqlalchemy': ['models.py', 'class Order(db.Model):\n    id = db.Column(db.Integer, primary_key=True)\n'],
  sqlalchemy: ['models.py', 'from sqlalchemy import Column, Integer\nclass Order(Base):\n    id = Column(Integer, primary_key=True)\n'],
  python: ['app.py', 'from flask import Flask\n'],
  'android java': ['app/src/main/java/Login.java', 'import android.app.Activity;\nclass Login extends Activity {}\n'],
  'jax-rs': ['src/Orders.java', 'import jakarta.ws.rs.GET;\nclass Orders {}\n'],
  servlet: ['src/Orders.java', 'import jakarta.servlet.http.HttpServlet;\nclass Orders extends HttpServlet {}\n'],
  java: ['src/Orders.java', 'import org.springframework.web.bind.annotation.GetMapping;\nclass Orders {}\n'],
  'android kotlin': ['app/src/main/java/Login.kt', 'import androidx.appcompat.app.AppCompatActivity\nclass Login : AppCompatActivity()\n'],
  ktor: ['src/Orders.kt', 'import io.ktor.server.routing.get\n'],
  kotlin: ['src/Orders.kt', 'class Orders\n'],
  'old asp.net': ['Orders.aspx.cs', 'using System.Web.UI;\nclass Orders : Page {}\n'],
  csharp: ['Orders.cs', 'using Microsoft.AspNetCore.Mvc;\nclass Orders {}\n'],
  'rails settings': ['config/environments/production.rb', 'Rails.application.configure do\nend\n'],
  sinatra: ['app.rb', "require 'sinatra'\n"],
  ruby: ['app/controllers/orders_controller.rb', 'class OrdersController < ApplicationController\nend\n'],
  gorm: ['models.go', 'package main\nimport "gorm.io/gorm"\n'],
  go: ['main.go', 'package main\nfunc main() {}\n'],
  mongoose: ['models/Order.js', "const mongoose = require('mongoose')\n"],
  typeorm: ['src/order.entity.ts', "@Entity()\nexport class Order {\n  @Column()\n  name: string\n}\n"],
  drizzle: ['src/schema.ts', "import { pgTable } from 'drizzle-orm/pg-core'\n"],
  sequelize: ['models/order.js', "const { DataTypes } = require('sequelize')\n"],
  knex: ['migrations/1_orders.js', "exports.up = (knex) => knex.schema.createTable('orders', (table) => { table.increments('id') })\n"],
  nest: ['src/orders.controller.ts', "import { Controller } from '@nestjs/common'\n"],
  'react-native': ['App.js', "import { View } from 'react-native'\n"],
  react: ['src/Orders.jsx', 'export const Orders = () => <p>Orders</p>\n'],
  next: ['app/api/orders/route.js', 'export async function GET() {}\n', pack({ next: '16', react: '19' })],
  vite: ['src/api.js', "fetch('/api/orders').then((a) => document.body.append(a.status))\n", pack({ vite: '8' })],
  'react-scripts': ['src/api.js', "fetch('/api/orders').then((a) => document.body.append(a.status))\n", pack({ 'react-scripts': '5' })],
  browser: ['js/orders.js', "document.querySelector('form').addEventListener('submit', save)\n"],
  express: ['routes/orders.js', "module.exports = (req, res) => { res.send('ok') }\n"],
  koa: ['routes/orders.js', "module.exports = async (ctx) => { ctx.body = 'ok' }\n"],
  hono: ['src/orders.js', "app.get('/', (c) => c.html('<p>ok</p>'))\n"],
  response: ['src/worker.js', "export default { fetch: () => new Response('<p>ok</p>', { headers: { 'content-type': 'text/html' } }) }\n"],
  javascript: ['lib/total.js', 'module.exports = (list) => list.length\n'],
  vue: ['src/Orders.vue', '<template><p>Orders</p></template>\n'],
  svelte: ['src/Orders.svelte', '<p>Orders</p>\n'],
  astro: ['src/pages/index.astro', '<p>Orders</p>\n'],
  thymeleaf: ['templates/order.html', '<p th:utext="${name}"></p>\n'],
  angular: ['src/app/order.component.html', '<p *ngIf="order"></p>\n'],
  'go template': ['templates/order.html', '<p>{{ .Name }}</p>\n'],
  jinja: ['templates/order.html', '<p>{{ name }}</p>\n'],
  html: ['order.html', '<p>Orders</p>\n'],
  ejs: ['views/order.ejs', '<%- name %>\n'],
  handlebars: ['views/order.hbs', '{{{name}}}\n'],
  pug: ['views/order.pug', 'p!= name\n'],
  twig: ['templates/order.html.twig', '{{ name|raw }}\n'],
  erb: ['app/views/orders/show.html.erb', '<%= raw name %>\n'],
  razor: ['Views/Orders/Show.cshtml', '@Html.Raw(Model.Name)\n'],
  aspx: ['Order.aspx', '<%= name %>\n'],
  jsp: ['web/order.jsp', '<%= name %>\n'],
  freemarker: ['templates/order.ftl', '${name}\n'],
  compose: ['docker-compose.yml', 'services: {}\n'],
  workflow: ['.github/workflows/test.yml', 'on: push\n'],
  kubernetes: ['deploy/app.yaml', 'apiVersion: v1\nkind: Secret\n'],
  'symfony settings': ['config/services.yaml', 'parameters: {}\n', composer('symfony/framework-bundle')],
  yaml: ['src/main/resources/application.yml', 'spring: {}\n'],
  properties: ['src/main/resources/application.properties', 'a=b\n'],
  'web.config': ['Web.config', '<configuration />\n'],
  nginx: ['deploy/nginx.conf', 'server {\n  listen 80;\n}\n'],
  apache: ['.htaccess', 'Options +Indexes\n'],
  appsettings: ['appsettings.Production.json', '{}\n'],
  json: ['config.json', '{}\n'],
  prisma: ['prisma/schema.prisma', 'model Order {}\n'],
  'android xml': ['app/src/main/res/layout/order.xml', '<TextView android:text="Order" />\n'],
  requirements: ['requirements-dev.txt', 'flask\n'],
  docker: ['Dockerfile', 'FROM node:24\n'],
  terraform: ['main.tf', 'terraform {}\n'],
  shell: ['deploy.sh', 'echo ok\n'],
  rust: ['src/main.rs', 'fn main() {}\n'],
  scala: ['app/Orders.scala', 'class Orders\n'],
  dart: ['lib/main.dart', 'void main() {}\n'],
  swift: ['App/Orders.swift', 'struct Orders {}\n'],
  c: ['main.c', 'int main() { return 0; }\n'],
};
const TOOLS = ['pnpm', 'yarn', 'bun', 'gradle', 'maven'];

test('every framework and language is recognised, and closer names come first', () => {
  for (const [name, [path, text, others]] of Object.entries(SAMPLES)) assert.equal(kindsOf(path, text, others)[0], name, `${name}: ${path}`);
  assert.deepEqual(kindsOf(...SAMPLES.laravel), ['laravel', 'php', 'html']);
  assert.deepEqual(kindsOf(...SAMPLES.jsp), ['jsp', 'html', 'servlet', 'java']);
  assert.deepEqual(kindsOf(...SAMPLES.sequelize), ['sequelize', 'javascript']);
});

test('all examples belong to a rule and to a name that a file can get', () => {
  const problems = [];
  for (const [kind, rules] of EXAMPLES) {
    if (!(kind in SAMPLES) && !TOOLS.includes(kind) && kind !== 'any') problems.push(`no file is written with "${kind}"`);
    for (const [rule, example] of rules) {
      if (!RULES[rule]) problems.push(`${kind}: there is no rule "${rule}"`);
      if (example === '') problems.push(`${kind}: the example for ${rule} is empty`);
    }
  }
  assert.deepEqual(problems, []);
  const folder = new URL('../src/rules/examples/', import.meta.url);
  for (const name of readdirSync(folder)) {
    const written = readExamples(readFileSync(new URL(name, folder), 'utf8'), name).map(({ kind, rule }) => `${kind}: ${rule}`);
    assert.deepEqual(written.filter((place, i) => written.indexOf(place) !== i), [], `${name} has two examples for the same thing`);
  }
});

test('files with the line endings of Windows are read the same way', () => {
  const text = 'About these examples.\n\n== rule-a, rule-b\nfirst line\n  second line\n\n== [laravel, symfony] rule-a\n-\n';
  const read = [
    { kind: 'php', rule: 'rule-a', example: 'first line\n  second line' }, { kind: 'php', rule: 'rule-b', example: 'first line\n  second line' },
    { kind: 'laravel', rule: 'rule-a', example: null }, { kind: 'symfony', rule: 'rule-a', example: null },
  ];
  assert.deepEqual(readExamples(text, 'php'), read);
  assert.deepEqual(readExamples(text.replaceAll('\n', '\r\n'), 'php'), read);
});

test('the file itself decides first, then the package list that is closest to it', () => {
  const both = { 'requirements.txt': 'django\n', 'chat/requirements.txt': 'fastapi\n' };
  assert.equal(kindsOf('shop/tools.py', 'x = 1\n', both)[0], 'django');
  assert.equal(kindsOf('chat/tools.py', 'x = 1\n', both)[0], 'fastapi');
  assert.deepEqual(kindsOf('shop/live.py', 'from quart import Quart\n', both), ['python']);
  assert.equal(kindsOf('src/Orders.java', 'class Orders {}\n', { 'pom.xml': '<artifactId>spring-boot-starter-web</artifactId><groupId>org.springframework.boot</groupId>' })[0], 'java');
  assert.equal(kindsOf('src/Orders.java', 'class Orders {}\n')[0], 'servlet');
  assert.equal(kindsOf('lib/orders.rb', 'class Orders\nend\n', { Gemfile: "gem 'sinatra'\n" })[0], 'sinatra');
  assert.equal(kindsOf('lib/orders.rb', 'class Orders\nend\n', { Gemfile: "gem 'rails'\ngem 'sinatra'\n" })[0], 'ruby');
  assert.equal(kindsOf('Orders.cs', 'class Orders {}\n', { 'packages.config': '<package id="Microsoft.AspNet.Mvc" version="5.2.9" />', 'App.csproj': '<Reference Include="System.Web" />' })[0], 'old asp.net');
});

test('a script inside a page gets an example in JavaScript', () => {
  assert.deepEqual(kindsOf('orders.php', '<?php echo 1; ?>\n<script>eval(a)</script>\n', {}, 'code-js'), ['browser', 'javascript']);
  assert.equal(kindsOf('orders.php', '<?php echo 1; ?>\n', {}, 'code-php')[0], 'php');
});

test('findings show the example for the framework of their file', () => {
  const pick = (name, rule) => { const [path, text, others] = SAMPLES[name]; return shown(rule, path, text, others) ?? ''; };
  for (const [rule, name, expected] of [
    ['sql-injection', 'php', /prepare\(/], ['sql-injection', 'laravel', /DB::|where\(/], ['sql-injection', 'wordpress', /\$wpdb->prepare/], ['sql-injection', 'django', /objects|cursor/],
    ['sql-injection', 'go', /\$1|\?/], ['sql-injection', 'csharp', /@id|AddWithValue|Parameters|FromSql/], ['sql-injection', 'dart', /rawQuery/],
    ['csrf-off', 'laravel', /@csrf/], ['csrf-off', 'codeigniter 3', /csrf_protection/], ['csrf-off', 'codeigniter 4', /Filters\.php/], ['csrf-off', 'django', /csrf_protect/], ['csrf-off', 'ruby', /protect_from_forgery/],
    ['open-redirect', 'java', /redirect:/], ['open-redirect', 'servlet', /sendRedirect/], ['open-redirect', 'csharp', /LocalRedirect/], ['open-redirect', 'wordpress', /wp_safe_redirect/],
    ['xss-from-input', 'twig', /\{\{ name \}\}/], ['xss-from-input', 'razor', /@Model/], ['xss-from-input', 'jsp', /c:out/], ['xss-from-input', 'pug', /p= name/],
    ['hardcoded-secret', 'compose', /\$\{JWT_SECRET:\?/], ['hardcoded-secret', 'kubernetes', /secretKeyRef/], ['hardcoded-secret', 'workflow', /secrets\./], ['hardcoded-secret', 'php', /getenv/],
    ['email-not-unique', 'mongoose', /unique: true/], ['email-not-unique', 'prisma', /@unique/], ['email-not-unique', 'gorm', /uniqueIndex/], ['email-not-unique', 'laravel', /->unique\(\)/],
    ['directory-listing', 'nginx', /autoindex off/], ['directory-listing', 'apache', /Options -Indexes/], ['loose-version', 'requirements', /~=/], ['loose-version', 'json', /"express"/],
    ['ai-input-in-instructions', 'go', /Role: "system"/], ['ai-input-in-instructions', 'java', /system\(RULES\)/], ['personal-data-in-logs', 'android java', /Log\.i/],
    ['error-details-leak', 'rails settings', /consider_all_requests_local = false/], ['inside-page-open', 'properties', /exposure\.include=health/], ['inside-page-open', 'yaml', /exposure\.include: health/],
  ]) assert.match(pick(name, rule), expected, `${rule} with ${name}`);
});

test('no example is better than one in another language', () => {
  assert.equal(shown('inside-page-open', 'info.php', '<?php phpinfo();\n'), null);
  assert.equal(shown('hardcoded-secret', ...SAMPLES['android java']), null);
  assert.equal(shown('promise-no-catch', 'main.py', 'x = 1\n'), null);
  assert.equal(shown('mutable-default', 'main.js', 'x = 1\n'), null);
});

test('examples in SQL, HTML and commands fit every app', () => {
  assert.equal(shown('column-no-index', 'db/shop.sql', 'CREATE TABLE a (b INT);\n'), RULES['column-no-index'].example);
  assert.equal(shown('image-no-alt', 'order.php', '<img src="a.png">\n'), RULES['image-no-alt'].example);
  assert.match(shown('zoom-disabled', 'views/order.ejs', '<p>\n'), /width=device-width/);
});

test('flaws of a live site keep the example of their rule', () => {
  assert.equal(exampleFor({ rule: 'site-no-csp', url: 'https://shop.example/' }, null), RULES['site-no-csp'].example);
  assert.match(exampleFor({ rule: 'site-shows-version', url: 'https://shop.example/' }, null), /server_tokens off/);
});

test('findings about the whole app follow the language that most of it is written in', () => {
  const python = { 'app.py': 'x = 1\n'.repeat(40), 'static/menu.js': 'let x = 1\n'.repeat(5) };
  assert.deepEqual(mainlyWrittenWith(makeProject(python, only)), ['python']);
  assert.match(exampleFor({ rule: 'no-tests' }, makeProject(python, only)), /def test_total/);
  const web = { 'src/a.ts': 'let x = 1\n'.repeat(9), 'src/b.vue': '<template />\n'.repeat(9), 'tool.py': 'x = 1\n'.repeat(12) };
  assert.deepEqual(mainlyWrittenWith(makeProject(web, only)), ['javascript']);
  assert.match(exampleFor({ rule: 'no-ci' }, makeProject(web, only)), /npm ci/);
  for (const [name, file, code] of [['pnpm', 'pnpm-lock.yaml', 'src/a.ts'], ['yarn', 'yarn.lock', 'src/a.ts'], ['bun', 'bun.lock', 'src/a.ts'], ['gradle', 'app/build.gradle', 'app/A.java'], ['maven', 'pom.xml', 'src/A.kt']]) {
    const project = makeProject({ [code]: 'x\n'.repeat(9), [file]: 'x\n' }, only);
    assert.equal(mainlyWrittenWith(project)[0], name);
    assert.match(exampleFor({ rule: 'no-ci' }, project), new RegExp(name === 'gradle' ? 'gradlew' : name === 'maven' ? 'mvn' : name));
  }
  assert.deepEqual(mainlyWrittenWith(makeProject({ 'README.md': '# Shop\n' }, only)), []);
});

test('a report shows examples in the language of the app', async () => {
  const php = await findings({ 'order.php': "<?php\n$rows = mysqli_query($db, 'SELECT * FROM orders WHERE id = ' . $_GET['id']);\n" });
  assert.match(php.find((f) => f.rule === 'sql-injection').example, /\$\w+->prepare\(/);
  const flask = await findings({ 'app.py': "from flask import Flask, request\napp = Flask(__name__)\n\n@app.get('/orders')\ndef orders():\n    return str(db.execute('SELECT * FROM orders WHERE id = ' + request.args['id']).fetchall())\n" });
  assert.match(flask.find((f) => f.rule === 'sql-injection').example, /execute\(/);
  const express = await findings({ 'app.js': "app.get('/orders', async (req, res) => {\n  res.json(await db.query('SELECT * FROM orders WHERE id = ' + req.query.id))\n})\n" });
  assert.equal(express.find((f) => f.rule === 'sql-injection').example, RULES['sql-injection'].example);
});

test('every language that these flaws are looked for in shows how to fix them', () => {
  const languages = { python: 'app.py', php: 'order.php', java: 'Order.java', kotlin: 'Order.kt', csharp: 'Order.cs', go: 'order.go', ruby: 'order.rb', javascript: 'order.js' };
  for (const [language, file] of Object.entries(languages)) {
    const project = makeProject({ [file]: 'x\n' });
    const rules = ['archive-path', 'link-blocklist', 'slow-pattern', 'path-traversal', 'html-from-variable', ...(/php|csharp/.test(language) ? [] : ['replaced-once'])];
    for (const rule of rules) assert.ok(exampleFor({ rule, file }, project), `${language}: ${rule}`);
  }
});

test('a filter that can be left behind shows the cure for what it guards', async () => {
  const shown = async (files) => (await findings(files)).find((f) => f.rule === 'removed-once').example;
  assert.match(await shown({ 'app.py': "from flask import Flask, request, send_file\napp = Flask(__name__)\n\n@app.get('/file')\ndef show():\n    name = request.args['name'].replace('../', '')\n    return send_file('files/' + name)\n" }), /^return send_from_directory/);
  assert.match(await shown({ 'page.php': "<?php\n$name = str_replace('<script>', '', $_GET['name']);\necho '<p>' . $name . '</p>';\n" }), /^echo htmlspecialchars/);
});

test('settings that nobody wrote down are listed, ready to copy', async () => {
  const files = { 'app.js': "db.connect(process.env.DB_HOST, process.env.DB_NAME)\n", 'README.md': '# Shop\n' };
  const found = (await findings(files)).find((f) => f.rule === 'settings-not-documented');
  assert.equal(found.example, '# .env.example\nDB_HOST=\nDB_NAME=');
});
