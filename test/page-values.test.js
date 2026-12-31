// Pages that use a value which the code that shows them does not hand over: Jinja, Django and EJS.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cases, line, look } from './pairs.js';

const rule = 'value-not-handed';
const flask = (...rows) => line('from flask import Flask, render_template, request', '', 'app = Flask(__name__)', '', ...rows);
const show = (address, name, call, ...before) => [`@app.route('${address}')`, `def ${name}():`, ...before.map((b) => `    ${b}`), `    return ${call}`, ''];
const home = (call, page, ...before) => ({ 'app.py': flask(...show('/', 'home', call, ...before)), 'templates/home.html': `${page}\n` });
const django = (...rows) => line('from django.shortcuts import render', '', ...rows);
const view = (name, call, ...before) => [`def ${name}(request):`, ...before.map((b) => `    ${b}`), `    return ${call}`, ''];

const edit = (failed, page = '{% if error %}<p>{{ error }}</p>{% endif %}\n<input value="{{ post.title }}">') => ({
  'app.py': flask("@app.route('/edit/<int:n>', methods=['GET', 'POST'])", 'def edit(n):', '    post = load(n)', "    if request.method == 'POST' and not request.form['title']:", `        return ${failed}`, "    return render_template('edit.html', post=post)"),
  'templates/edit.html': `${page}\n`,
});
const menu = '<nav>{% for c in categories %}<a href="/{{ c.id }}">{{ c.name }}</a>{% endfor %}</nav>\n{% block content %}{% endblock %}\n';
const inBase = (text) => `{% extends "base.html" %}{% block content %}${text}{% endblock %}\n`;
const site = (about, ...more) => ({
  'app.py': flask(...more, ...show('/', 'home', "render_template('home.html', categories=load())"), ...show('/about', 'about', about)),
  'templates/base.html': menu, 'templates/home.html': inBase('Hi'), 'templates/about.html': inBase('About'),
});
const shop = (cart, settings = '') => ({
  'shop/settings.py': line("INSTALLED_APPS = ['shop']", `TEMPLATES = [{'OPTIONS': {'context_processors': ['django.template.context_processors.request'${settings}]}}]`),
  'shop/context.py': line('def menu(request):', "    return {'categories': load()}"),
  'shop/views.py': django(...view('home', "render(request, 'home.html', {'categories': load()})"), ...view('cart', cart)),
  'shop/templates/base.html': menu, 'shop/templates/home.html': inBase('Hi'), 'shop/templates/cart.html': inBase('Cart'),
});
const note = (failed) => ({
  'shop/urls.py': line('from django.urls import path', 'from . import views', "urlpatterns = [path('note/<int:pk>/', views.note, name='note')]"),
  'shop/views.py': django('def note(request, pk):', "    if request.method == 'POST':", `        return ${failed}`, "    return render(request, 'note.html', {'note': load(pk)})"),
  'shop/templates/note.html': '<form method="post" action="{% url \'note\' note.pk %}">{% csrf_token %}{{ error }}</form>\n',
});

const express = (...rows) => ({ 'server.js': line("const express = require('express');", 'const app = express();', "app.set('view engine', 'ejs');", ...rows, 'app.listen(3000);') });
const get = (address, page, values) => `app.get('${address}', async (req, res) => res.render('${page}'${values ? `, ${values}` : ''}));`;
const post = (address, page, values) => get(address, page, values).replace('app.get', 'app.post');
const pages = (all) => Object.fromEntries(Object.entries(all).map(([name, text]) => [`views/${name}.ejs`, `${text}\n`]));
const pkg = { express: '5.1.0', ejs: '3.1.10' };
const header = '<nav><% if (user) { %><%= user.name %><% } %></nav>';
const withHeader = (text) => `<%- include('partials/header') %><h1>${text}</h1>`;

cases([
  {
    rule, about: 'a page of Flask that shows an error, but not what it edits',
    fine: [edit("render_template('edit.html', post=post, error='The title is missing')"), edit("render_template('edit.html', error='The title is missing')", '{% if error %}<p>{{ error }}</p>{% else %}<input value="{{ post.title }}">{% endif %}'), edit("render_template('edit.html', error='The title is missing')", '{% if not error and post %}<input value="{{ post.title }}">{% endif %}')],
    flawed: [edit("render_template('edit.html', error='The title is missing')"), edit("render_template('edit.html', error=None)", '{% if error %}<p>{{ error }}</p>{% else %}<input value="{{ post.title }}">{% endif %}')],
  },
  {
    rule, about: 'a page with two forms, of which each call shows one',
    fine: [
      { 'app.py': flask(...show('/new', 'new', "render_template('form.html', mode='new')"), ...show('/edit', 'edit', "render_template('form.html', mode='edit', post=load())")), 'templates/form.html': '{% if mode == "new" %}<input name="title">{% elif mode == "edit" %}<input value="{{ post.title }}">{% endif %}\n' },
    ],
    flawed: [
      { 'app.py': flask(...show('/new', 'new', "render_template('form.html', mode='new')"), ...show('/edit', 'edit', "render_template('form.html', mode='edit')"), ...show('/copy', 'copy', "render_template('form.html', mode='edit', post=load())")), 'templates/form.html': '{% if mode == "new" %}<input name="title">{% elif mode == "edit" %}<input value="{{ post.title }}">{% endif %}\n' },
    ],
  },
  {
    rule, about: 'a list with another name in the page than in the code',
    fine: [home("render_template('home.html', book_list=load())", '{% for b in book_list %}<p>{{ loop.index }} {{ b.title }}</p>{% endfor %}'), home("render_template('home.html', **context)", '{% for b in books %}<p>{{ b.title }}</p>{% endfor %}', "context = {'books': load()}")],
    flawed: [home("render_template('home.html', book_list=load())", '{% for b in books_list %}<p>{{ b.title }}</p>{% endfor %}'), home("render_template('home.html', **context)", '{% if books %}{% for b in books %}<p>{{ b.title }}</p>{% endfor %}{% endif %}', "context = {'booklist': load()}")],
  },
  {
    rule, about: 'a name that no call hands over',
    fine: [
      home("render_template('home.html')", '<h1>{{ title|default("Hello") }} {{ name or "you" }} {{ x if x else "" }}</h1>{% if y is defined %}{{ y }}{% endif %}'),
      home("render_template('home.html')", '{% set title = "Home" %}{% macro row(book) %}{{ book.title }}{% endmacro %}{% for i in range(3) %}{{ i }}{% endfor %}<h1>{{ title }} {{ request.path }} {{ session.name }} {{ url_for("home") }}</h1>'),
      home("render_template('home.html', **locals())", '<h1>Hello {{ username }}</h1>', 'username = who()'),
      { ...home("render_template('home.html')", '<h1>Hello {{ user.name }}</h1>'), 'extra.py': line('from app import app', '', '@app.context_processor', 'def inject():', '    return dict(user=who())') },
      home("render_template('home.html')", '{% include "card.html" %}'),
    ],
    flawed: [home("render_template('home.html')", '<h1>Hello {{ username }}</h1>'), { ...home("render_template('home.html')", '{% include "card.html" %}'), 'templates/card.html': '<p>{{ card.title }}</p>\n' }],
  },
  {
    rule, about: 'a function of Python in a template of Jinja',
    fine: [home("render_template('home.html', books=load())", '<h1>{{ books|length }} books</h1>')],
    flawed: [home("render_template('home.html', books=load())", '<h1>{{ len(books) }} books</h1>')],
  },
  {
    rule, about: 'a menu that only one page fills',
    fine: [site("render_template('about.html', categories=load())"), site("render_template('about.html')", '@app.context_processor', 'def menu():', "    return {'categories': load()}", ''), shop("render(request, 'cart.html', {'categories': load()})"), shop("render(request, 'cart.html')", ", 'shop.context.menu'")],
    flawed: [site("render_template('about.html')"), shop("render(request, 'cart.html')")],
  },
  {
    rule, about: 'a link of Django with a value that is missing',
    fine: [note("render(request, 'note.html', {'note': load(pk), 'error': 'Missing'})"), { 'shop/views.py': line('from django.views.generic import ListView', '', 'class Notes(ListView):', '    model = Note', "    template_name = 'notes.html'"), 'shop/templates/notes.html': '{% for n in object_list %}<a href="{% url \'note\' n.pk %}">{{ n }}</a>{% endfor %}\n' }],
    flawed: [note("render(request, 'note.html', {'error': 'Missing'})")],
  },
  {
    rule, about: 'a page of EJS that only sometimes gets its error', pkg,
    fine: [
      { ...express(get('/login', 'login', '{ error: null }'), post('/login', 'login', "{ error: 'Wrong password' }")), ...pages({ login: '<% if (error) { %><p><%= error %></p><% } %>' }) },
      { ...express(get('/login', 'login'), post('/login', 'login', "{ error: 'Wrong password' }")), ...pages({ login: "<% if (typeof error !== 'undefined' && error) { %><p><%= error %></p><% } %><% if (locals.note) { %><%= note %><% } %>" }) },
    ],
    flawed: [{ ...express(get('/login', 'login'), post('/login', 'login', "{ error: 'Wrong password' }")), ...pages({ login: '<% if (error) { %><p><%= error %></p><% } %>' }) }],
  },
  {
    rule, about: 'a part of a page of EJS that depends on a fixed value', pkg,
    fine: [{ ...express(get('/login', 'admin', '{ granted: false, next: req.query.next }'), get('/admin', 'admin', '{ granted: true }')), ...pages({ admin: '<% if (granted == false) { %><input name="next" value="<%= next %>"><% } else { %>Welcome<% } %>' }) }],
    flawed: [{ ...express(get('/login', 'admin', '{ granted: false }'), get('/again', 'admin', '{ granted: false, next: req.query.next }')), ...pages({ admin: '<% if (granted == false) { %><input name="next" value="<%= next %>"><% } else { %>Welcome<% } %>' }) }],
  },
  {
    rule, about: 'names and lists in a page of EJS', pkg,
    fine: [
      { ...express("app.get('/', async (req, res) => { const data = { title: 'Home' }; data.items = await load(); res.render('home', data); });"), ...pages({ home: '<title><%= title %></title><% for (const item of items) { %><%= item.name %><% } %><% items.map(function (x, i) { %><%= i %><%= x %><% }) %><%= new Date().getFullYear() %><%# old %><%% %>' }) },
      { ...express(get('/', 'home', '{ ...(await load()) }')), ...pages({ home: '<%= anything %>' }) },
      { ...express("app.use(require('express-flash')());", get('/', 'home')), ...pages({ home: '<%= messages.error %>' }) },
      { ...express('app.use((req, res, next) => { for (const k of Object.keys(req.shared)) res.locals[k] = req.shared[k]; next(); });', get('/', 'home')), ...pages({ home: '<%= shared %>' }) },
      { ...express(get('/', 'home'), get('/a', 'a'), get('/b', 'b')), ...pages({ home: '<%= fromPackage %>', a: '<%= fromPackage %>', b: '<%= fromPackage %>' }) },
    ],
    flawed: [{ ...express(get('/', 'home', '{ bookList: await load() }')), ...pages({ home: '<% booksList.forEach((b) => { %><p><%= b.title %></p><% }) %>' }) }],
  },
  {
    rule, about: 'a header of EJS that needs the user on every page', pkg,
    fine: [
      { ...express('app.use((req, res, next) => { res.locals.user = req.user ?? null; next(); });', get('/', 'home'), get('/about', 'about')), ...pages({ home: withHeader('Home'), about: withHeader('About'), 'partials/header': header }) },
      { ...express(get('/', 'home', '{ user: req.user }'), get('/about', 'about')), ...pages({ home: withHeader('Home'), about: "<%- include('partials/header', { user: null }) %>", 'partials/header': header }) },
    ],
    flawed: [
      { ...express(get('/', 'home', '{ user: req.user }'), get('/about', 'about')), ...pages({ home: withHeader('Home'), about: withHeader('About'), 'partials/header': header }) },
      { ...express(get('/new', 'new', '{ author: {} }'), post('/new', 'new', "{ error: 'The name is missing' }")), ...pages({ new: "<%- include('fields') %>", fields: '<input name="name" value="<%= author.name %>">' }) },
    ],
  },
]);

test('a report names the page, the value and what may be meant', async () => {
  const told = async (files, more) => (await look(files, more)).hits.filter((h) => h.rule === rule).map((h) => [`${h.file}:${h.line}`, h.certainty, h.severity, h.note]);
  assert.deepEqual(await told(home("render_template('home.html', book_list=load())", '{% for b in books_list %}{{ b.title }}{% endfor %}')), [['app.py:7', 'confirmed', 'medium', '"home.html" uses "books_list" (line 1), but this call does not hand it over. It hands over "book_list"']]);
  assert.deepEqual(await told(edit("render_template('edit.html', error='The title is missing')")), [['app.py:9', 'confirmed', 'high', '"edit.html" uses "post" (line 2), but this call does not hand it over']]);
  assert.deepEqual(await told(site("render_template('about.html')")), [['templates/base.html:1', 'confirmed', 'medium', '"categories" is only handed over for home.html. about.html shows nothing here']]);
  assert.deepEqual(await told({ ...express(get('/', 'home', '{ user: req.user }'), get('/about', 'about'), get('/help', 'help')), ...pages({ home: withHeader('Home'), about: withHeader('About'), help: withHeader('Help'), 'partials/header': header }) }, pkg), [['views/partials/header.ejs:1', 'confirmed', 'high', '"user" is only handed over for home. 2 other pages, such as about, stop with an error']]);
  // One report for each call, whatever it leaves out
  assert.deepEqual(await told({ ...express(get('/', 'home', '{ title: "Home" }'), get('/again', 'home', '{ title: "Home", a: 1, b: 2 }')), ...pages({ home: '<%= title %>\n<%= a %>\n<%= b %>' }) }, pkg), [['server.js:4', 'confirmed', 'high', '"home.ejs" uses "a" and "b" (line 2), but this call does not hand them over']]);
});
