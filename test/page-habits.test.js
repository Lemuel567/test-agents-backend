// Mistakes in pages that testers find in many small websites.
import { cases, line } from './pairs.js';

const page = (body, head = '', title = 'Shop') => `<!doctype html>\n<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${title}</title>${head}</head><body><h1>Shop</h1>\n${body}\n</body></html>\n`;
const react = { react: '19.0.0', 'react-dom': '19.0.0' };
const app = (...rows) => ({ 'src/App.jsx': line(...rows) });
const django = (more) => ({
  'manage.py': line('import os', 'import sys', "os.environ.setdefault('DJANGO_SETTINGS_MODULE', 'shop.settings')", 'from django.core.management import execute_from_command_line', 'execute_from_command_line(sys.argv)'),
  'store/views.py': line('from django.shortcuts import render', '', '', 'def cart(request):', "    return render(request, 'store/cart.html')"),
  'store/urls.py': line('from django.urls import path', 'from . import views', "urlpatterns = [path('cart/', views.cart, name='cart')]"),
  'store/static/js/main.js': 'console.info(1);\n',
  'store/templates/store/main.html': page('<nav><a href="/cart/">Cart</a></nav>\n{% block content %}{% endblock %}', '{% block title %}{% endblock %}{% block styles %}{% endblock %}'),
  ...more,
});
const cart = (...rows) => ({ 'store/templates/store/cart.html': line(...rows) });
const extend = "{% extends 'store/main.html' %}";
const B4 = '<link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/bootstrap@4.6.2/dist/css/bootstrap.min.css">';
const B5 = '<link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/bootstrap@5.3.3/dist/css/bootstrap.min.css">';
const JS4 = '<script src="https://cdn.jsdelivr.net/npm/bootstrap@4.6.2/dist/js/bootstrap.bundle.min.js"></script>';
const JS5 = '<script src="https://cdn.jsdelivr.net/npm/bootstrap@5.3.3/dist/js/bootstrap.bundle.min.js"></script>';
const JQ = '<script src="https://code.jquery.com/jquery-3.7.1.min.js"></script>';
const menu = (word) => `<button type="button" ${word}="collapse" data-target="#nav" data-bs-target="#nav" aria-label="Menu">=</button><div class="collapse" id="nav"><a href="#top">Top</a></div>`;
const css = (...rows) => ({ 'index.html': page('<div class="container"><p class="note">Hello</p><form action="/a" method="post"><button class="btn">Go</button></form></div>', '<link rel="stylesheet" href="style.css">'), 'style.css': line(...rows) });

cases([
  {
    rule: 'template-mistake', about: 'signs of Django and Jinja',
    fine: [
      django(cart(extend, '{% load static %}', '{% block content %}<script src="{% static \'js/main.js\' %}"></script><p>{{ total }}</p>{% endblock %}')),
      django(cart(extend, "{% load static humanize %}{% block content %}<img src=\"{% static 'a.png' %}\" alt=\"A\">{% if a %}<p>1</p>{% else %}<p>2</p>{% endif %}{% endblock content %}")),
      // Braces in a script belong to JavaScript.
      django(cart(extend, '{% block content %}<script>const { url } = window.setup; const o = { static: 1 };</script><style>.a { color: red }</style>{% endblock %}')),
      django(cart(extend, '{% block content %}{% verbatim %}<p>{ static }</p>{{ if x }}{% endverbatim %}{# { url "a" } #}{% endblock %}')),
      { 'shop/settings.py': "TEMPLATES = [{'OPTIONS': {'builtins': ['django.templatetags.static']}}]\n", ...django(cart(extend, "{% block content %}<img src=\"{% static 'a.png' %}\" alt=\"A\">{% endblock %}")) },
    ],
    flawed: [
      django(cart(extend, '{% load static %}', '{% block content %}<script src="{ static \'js/main.js\' }"></script>{% endblock %}')),
      django(cart(extend, "{% block content %}<a href=\"{ url 'cart' }\">Cart</a>{% endblock %}")),
      django(cart(extend, "{% block content %}<a href=\"{{ url 'cart' }}\">Cart</a>{% endblock %}")),
      django(cart(extend, '{% block content %}<p>{{ total %}</p>{% endblock %}')),
      django(cart(extend, "{% block content %}<img src=\"{% static 'a.png' %}\" alt=\"A\">{% endblock %}")), // {% load static %} is missing.
      django(cart(extend, '{% block content %}{% if a %}<p>1</p>{% endblock %}')),
      django(cart(extend, '{% block content %}{% for a in b %}<p>1</p>{% endif %}{% endblock %}')),
    ],
  },
  {
    rule: 'never-shown', about: 'parts of a page that the frame does not take over',
    fine: [
      django(cart(extend, '{% load static %}', '{% block title %}Cart{% endblock %}', '{% block content %}<p>Hello</p>{% endblock %}', '{# a note #}', '<!-- a note -->')),
      django({ ...cart("{% extends 'store/part.html' %}", '{% block lines %}<p>Hello</p>{% endblock %}'), 'store/templates/store/part.html': line(extend, '{% block content %}{% block lines %}{% endblock %}{% endblock %}') }),
      // The frame comes from a package.
      django(cart("{% extends 'admin/base_site.html' %}", '{% block extrahead %}<p>Hello</p>{% endblock %}')),
      django(cart(extend, '{% block content %}{% block own %}<p>Hello</p>{% endblock %}{% endblock %}')),
    ],
    flawed: [
      django(cart(extend, '{% block content %}<p>Hello</p>{% endblock %}', '<script>document.body.hidden = false;</script>')),
      django(cart(extend, '<head><title>Your cart</title></head>', '{% block content %}<p>Hello</p>{% endblock %}')),
      django(cart(extend, '{% block contents %}<p>Hello</p>{% endblock %}')),
    ],
  },
  {
    rule: 'wrong-checksum', about: 'one checksum for two scripts',
    fine: { 'index.html': page('<p>Hello</p><script src="https://cdn.example.net/a.min.js" integrity="sha384-AAAA" crossorigin="anonymous"></script><script src="https://cdn.example.net/b.min.js" integrity="sha384-BBBB" crossorigin="anonymous"></script>') },
    flawed: { 'index.html': page('<p>Hello</p><script src="https://cdn.example.net/a.min.js" integrity="sha384-AAAA" crossorigin="anonymous"></script><script src="js/main.js" integrity="sha384-AAAA" crossorigin="anonymous"></script>'), 'js/main.js': 'console.info(1);\n' },
  },
  {
    rule: 'library-missing', about: 'Bootstrap', sure: true,
    fine: [
      { 'index.html': page(menu('data-toggle') + JQ + JS4, B4) },
      { 'index.html': page(menu('data-bs-toggle') + JS5, B5) },
      { 'index.html': page('<p>Only the look</p>', B5) },
      { 'index.html': page(menu('data-toggle') + '<script src="menu.js"></script>', B4), 'menu.js': "for (const b of document.querySelectorAll('[data-toggle]')) b.addEventListener('click', () => document.querySelector(b.dataset.target).classList.toggle('show'));\n" },
      { 'index.html': page(menu('data-bs-toggle') + '<script type="module" src="/src/main.js"></script>'), 'src/main.js': "import 'bootstrap';\n", 'package.json': '{"dependencies":{"bootstrap":"5.3.3","vite":"6.0.0"}}' },
      django({ 'store/templates/store/main.html': page(`${menu('data-bs-toggle')}{% block content %}{% endblock %}{% include 'store/scripts.html' %}`, B5), 'store/templates/store/scripts.html': JS5 }),
    ],
    flawed: [
      { 'index.html': page(menu('data-toggle') + JS4, B4) }, // Bootstrap 4 without jQuery
      { 'index.html': page(menu('data-toggle') + JS5, B5) }, // The word of Bootstrap 4 with Bootstrap 5
      { 'index.html': page(menu('data-bs-toggle') + JQ + JS4, B4) },
      { 'index.html': page(menu('data-bs-toggle'), B5) }, // No script at all
    ],
  },
  {
    rule: 'unknown-tag', about: 'typing mistakes',
    fine: [
      { 'index.html': page('<main><details><summary>More</summary><p>Hello</p></details><center>Old</center><my-card>Own</my-card><svg viewBox="0 0 1 1"><g><path d="M0 0"/></g></svg></main>') },
      { 'src/App.vue': '<template><transition><p>Hello</p></transition></template>\n<script setup>\n</script>\n' },
      // Code that holds the end of PHP in a text
      { 'src/Rule.php': "<?php\nclass Rule {\n  /** @return array<string> */\n  public function names(): array { return preg_split('/\\?>/', $this->rule); }\n  /** @return list<number> */\n  public function all(): array { return []; }\n}\n" },
      { 'export.php': "<?php\n// Don't close it\n$xml = '<?xml version=\"1.0\"?>' . PHP_EOL;\n$xml .= '<accounts>' . PHP_EOL;\necho <<<END\n<account>?>\nEND;\necho $xml;\n" },
      { 'icons/arrow.html': '<path d="M0 0h5"/>\n<line x1="0" x2="5"/>\n<polyline points="1 1 2 2"/>\n' },
      { 'index.html': page('<products><p>Bread</p></products>') },
      { 'Prices.aspx': '<%@ Page Language="C#" %>\n<asp:GridView runat="server"><AlternatingRowStyle BackColor="White" /></asp:GridView>\n' },
      { 'server/site.conf.j2': '<VirtualHost *:80>\n  ServerName {{ name }}\n</VirtualHost>\n' },
    ],
    flawed: [
      { 'index.html': page('<dev class="box"><p>Hello</p></dev>') },
      { 'index.html': page('<p>Hello <sapn>you</sapn></p>') },
      { 'index.html': page('<p>Write it as <surname> in capital letters.</p>') },
      { 'index.php': `<?php $a = '?>'; ?>\n${page('<dev class="box"><p>Hello</p></dev>')}` },
    ],
  },
  {
    rule: 'empty-heading', about: 'headings without words', pkg: react,
    fine: [
      { 'index.html': page('<table><tr><th>Name</th><td></td></tr></table><h2><img src="a.svg" alt="Offers"></h2><h2 id="title"></h2>'), 'a.svg': '<svg xmlns="http://www.w3.org/2000/svg"></svg>\n' },
      app('export const T = ({ name }) => <table><thead><tr><th>{name}</th><td /></tr></thead></table>;'),
    ],
    flawed: [
      { 'index.html': page('<table><tr><th>Name</th><th></th></tr></table>') },
      { 'index.html': page('<h2></h2><p>Hello</p>') },
      app('export const T = () => <table><thead><tr><th>Name</th><th></th></tr></thead></table>;'),
    ],
  },
  {
    rule: 'vague-link', about: 'links that do not say where they lead', pkg: react,
    fine: [
      { 'index.html': page('<a href="prices.html">See all prices</a>'), 'prices.html': page('<a href="index.html">Home</a>') },
      { 'index.html': page('<a href="prices.html" aria-label="See all prices">here</a>'), 'prices.html': page('<a href="index.html">Home</a>') },
      { 'invite.html': page('<p>Open <a href="{{Link}}">{{Link}}</a></p>') },
    ],
    flawed: [
      { 'index.html': page('<p>For prices <a href="prices.html">click here</a>.</p>'), 'prices.html': page('<a href="index.html">Home</a>') },
      app('export const P = () => <p>For prices <a href="/prices">Click here</a></p>;'),
    ],
  },
  {
    rule: 'number-loses-digits', about: 'phone numbers in a field for amounts', pkg: react,
    fine: [
      { 'index.html': page('<form action="/save" method="post"><label>Phone <input type="tel" name="phone"></label><label>How many <input type="number" name="amount"></label><label>Phones <input type="number" name="phones_in_stock"></label><button>Go</button></form>') },
      app('export const F = (p) => <label>Age <input type="number" name="age" {...p} /></label>;'),
    ],
    flawed: [
      { 'index.html': page('<form action="/save" method="post"><label>Phone <input type="number" name="phone"></label><button>Go</button></form>') },
      { 'index.html': page('<form action="/save" method="post"><label>Card <input type="number" name="cardNumber"></label><button>Go</button></form>') },
      app('export const F = ({ v, set }) => <label>WhatsApp <input type="number" name="no_wa" placeholder="WhatsApp number" value={v} onChange={(e) => set(e.target.value)} /></label>;'),
    ],
  },
  {
    rule: 'same-title', about: 'every page has the same title', pkg: { ...react, 'react-router-dom': '7.0.0' },
    fine: [
      { 'index.html': page('<a href="a.html">A</a><a href="b.html">B</a>', '', 'Shop'), 'a.html': page('<p>A</p>', '', 'Offers - Shop'), 'b.html': page('<p>B</p>', '', 'Prices - Shop') },
      { 'src/App.jsx': line("import { Route, Routes } from 'react-router-dom';", "import Home from './Home';", "export default () => <Routes><Route path=\"/\" element={<Home />} /><Route path=\"/a\" element={<Home />} /><Route path=\"/b\" element={<Home />} /></Routes>;"), 'src/Home.jsx': line("import { useEffect } from 'react';", "export default function Home() { useEffect(() => { document.title = 'Home'; }, []); return <h1>Home</h1>; }"), 'index.html': page('<div id="root"></div>') },
      { 'src/App.jsx': line("import { Route, Routes } from 'react-router-dom';", "import Home from './Home';", 'export default () => <Routes><Route path="/" element={<Home />} /><Route path="/a" element={<Home />} /><Route path="/b" element={<Home />} /></Routes>;'), 'src/Home.jsx': line('export default function Home() { return <><title>Home</title><h1>Home</h1></>; }'), 'index.html': page('<div id="root"></div>') },
    ],
    flawed: [
      { 'index.html': page('<a href="a.html">A</a><a href="b.html">B</a>'), 'a.html': page('<p>A</p>'), 'b.html': page('<p>B</p>') },
      { 'src/App.jsx': line("import { Route, Routes } from 'react-router-dom';", "import Home from './Home';", 'export default () => <Routes><Route path="/" element={<Home />} /><Route path="/a" element={<Home />} /><Route path="/b" element={<Home />} /></Routes>;'), 'src/Home.jsx': line('export default function Home() { return <h1>Home</h1>; }'), 'index.html': page('<div id="root"></div>') },
      django({ 'store/templates/store/main.html': page('{% block content %}{% endblock %}'), 'store/templates/store/cart.html': `${extend}{% block content %}<p>1</p>{% endblock %}\n`, 'store/templates/store/a.html': `${extend}{% block content %}<p>2</p>{% endblock %}\n`, 'store/templates/store/b.html': `${extend}{% block content %}<p>3</p>{% endblock %}\n` }),
    ],
  },
  {
    rule: 'fonts-from-google', about: 'fonts',
    fine: { 'index.html': page('<p>Hello</p>', '<link rel="stylesheet" href="fonts/inter.css">'), 'fonts/inter.css': '@font-face { font-family: Inter; src: url(inter.woff2); }\n' },
    flawed: [{ 'index.html': page('<p>Hello</p>', '<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Inter">') }, css("@import url('https://fonts.googleapis.com/css2?family=Inter');", 'body { font-family: Inter; }')],
  },
  {
    rule: 'low-contrast', about: 'colours',
    fine: [
      css('.note { color: #333; background: #fff; }'), css('.note { color: #aaa; }'), css('.note:disabled { color: #aaa; background: #fff; }'), css('.note { color: rgba(0, 0, 0, .5); background: url(a.png); }'),
      css('.note { color: white; background: linear-gradient(red, blue); }'), css('.other { color: #ccc; background: #fff; }'), css(':root { --a: #222; }', '.dark { --a: #ddd; }', '.note { color: var(--a); background: #fff; }'), css('.btn { color: #fff; background-color: #0d6efd; }'),
    ],
    flawed: [css('.note { color: #ccc; background: #fff; }'), css('.note { background-color: yellow; padding: 4px; color: white; }'), css(':root { --a: #ddd; }', '.note { color: var(--a); background: #fff; }'), css('.container { .note { color: #ddd; background: #fff; } }'), { 'index.html': page('<p style="color: #ddd; background: white">Hello</p>') }],
  },
  {
    rule: 'mobile-overflow', about: 'fixed widths',
    fine: [
      // A box in a row gets narrower by itself.
      { 'index.html': page('<div class="around"><form class="login"><p>Hello</p></form></div>', '<link rel="stylesheet" href="style.css">'), 'style.css': line('.around { display: flex; flex-wrap: wrap; justify-content: center; }', '.login { width: 600px; }') },
      { ...app('export const N = () => <main className="around"><img src="/a.png" alt="A tree" /><div className="login-box"><p>Hello</p></div></main>;'), 'src/style.css': line('.around { display: flex; }', '.login-box { width: 600px; }') },
      { ...app('export const N = () => <main className="min-h-screen flex items-center"><div className="login-box"><p>Hello</p></div></main>;'), 'src/style.css': line('.login-box { width: 600px; }') },
      css('.container { width: 1200px; max-width: 100%; }'), css('.container { width: 1200px; }', '@media (max-width: 1240px) { .container { width: 100%; } }'), css('@media (min-width: 1300px) { .container { width: 1200px; } }'), css('.container { max-width: 1200px; }'), css('.logo { width: 600px; }')],
    flawed: [
      css('.container { width: 1200px; margin: 0 auto; }'), css('body { min-width: 960px; }'), css('form { width: 600px; }'),
      // A column does not make its boxes narrower, and neither does a row when the box says no.
      { 'index.html': page('<div class="around"><form class="login"><p>Hello</p></form></div>', '<link rel="stylesheet" href="style.css">'), 'style.css': line('.around { display: flex; flex-direction: column; }', '.login { width: 600px; }') },
      { 'index.html': page('<div class="around"><form class="login"><p>Hello</p></form></div>', '<link rel="stylesheet" href="style.css">'), 'style.css': line('.around { display: flex; }', '.login { width: 600px; flex-shrink: 0; }') },
    ],
  },
  {
    rule: 'click-no-keyboard', about: 'menus that only open with a mouse', pkg: react,
    fine: [
      css('.menu { display: none; }', '.drop:hover .menu, .drop:focus-within .menu { display: block; }'),
      css('.menu { display: none; }', '.drop:hover .menu { display: block; }', '.menu.open { display: block; }'),
      css('.tip { opacity: .6; }', '.drop:hover .tip { opacity: 1; }'),
      app("import { useState } from 'react';", 'export const N = () => { const [open, setOpen] = useState(false); return <li onMouseEnter={() => setOpen(true)} onMouseLeave={() => setOpen(false)}><button onClick={() => setOpen(!open)}>Schools</button>{open && <a href="/a">A</a>}</li>; };'),
      app('export const N = () => <li className="group"><button>Schools</button><div className="hidden group-hover:block group-focus-within:block"><a href="/a">A</a></div></li>;'),
      app('export const N = () => <li className="group"><p>Hello</p><span className="opacity-0 group-hover:opacity-100">*</span></li>;'),
    ],
    flawed: [
      { 'index.html': page('<div class="drop"><button>Schools</button><div class="menu"><a href="a.html">A</a></div></div>', '<link rel="stylesheet" href="style.css">'), 'a.html': page('<p>A</p>', '', 'A'), 'style.css': line('.menu { display: none; }', '.drop:hover .menu { display: block; }') },
      app("import { useState } from 'react';", 'export const N = () => { const [open, setOpen] = useState(false); return <li onMouseEnter={() => setOpen(true)} onMouseLeave={() => setOpen(false)}><button>Schools</button>{open && <a href="/a">A</a>}</li>; };'),
      app('export const N = () => <li className="group"><button>Schools</button><div className="hidden group-hover:block"><a href="/a">A</a></div></li>;'),
    ],
  },
]);
