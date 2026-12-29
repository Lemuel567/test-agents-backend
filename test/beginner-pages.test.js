// Typical bugs of first web pages with plain JavaScript. Each one has a version that works and one that does not.
import { cases, line } from './pairs.js';

const page = (body, end = '', head = '') => `<!doctype html>\n<html lang="en">\n<head>\n<meta charset="utf-8">\n<meta name="viewport" content="width=device-width, initial-scale=1">\n<title>Pens and paper</title>\n<meta name="description" content="A small shop for pens and paper in the centre of town.">\n${head}\n</head>\n<body>\n<h1>Pens and paper</h1>\n${body}\n${end}\n</body>\n</html>\n`;
const js = (...code) => `<script>\n${line(...code)}</script>`;
const add = '<button id="add">Add a pen</button><p id="note"></p>';
const load = '<script src="app.js"></script>';
const click = "document.getElementById('add').addEventListener('click', () => { document.title = 'Added'; });";
const names = '<form id="names"><label>Name <input id="name" name="name"></label><button>Add</button></form><ul id="list"></ul>';
const append = ["  const li = document.createElement('li');", "  li.textContent = document.getElementById('name').value;", "  document.getElementById('list').append(li);"];

cases([
  {
    rule: 'will-crash', about: 'a script that runs before its button exists',
    fine: [
      { 'index.html': page(add, load), 'app.js': line(click) },
      { 'index.html': page(add, '', '<script src="app.js" defer></script>'), 'app.js': line(click) },
      { 'index.html': page(add, '', '<script type="module" src="app.js"></script>'), 'app.js': line(click) },
      { 'index.html': page(add, '', load), 'app.js': line("document.addEventListener('DOMContentLoaded', () => {", `  ${click}`, '});') },
      { 'index.html': page(add, '', load), 'app.js': line('window.onload = function () {', `  ${click}`, '};') },
      { 'index.html': page(add, '', load), 'app.js': line("const button = document.getElementById('add');", "if (button) button.addEventListener('click', () => { document.title = 'Added'; });", "document.getElementById('note')?.remove();") },
      { 'index.html': page(add, '', load), 'app.js': line('function start() {', `  ${click}`, '}', "window.addEventListener('load', start);") },
      { 'index.html': page('<button onclick="show()">Show</button><p id="note"></p>', '', load), 'app.js': line('function show() {', "  document.getElementById('note').textContent = 'Hello';", '}') },
    ],
    flawed: [
      { 'index.html': page(add, '', load), 'app.js': line(click) },
      { 'index.html': page(add, '', js(click)) },
      { 'index.html': page(add, '', load), 'app.js': line("const button = document.querySelector('#add');", "button.onclick = () => { document.title = 'Added'; };") },
      { 'index.html': page(add, '', load), 'app.js': line('function start() {', `  ${click}`, '}', 'start();') },
    ],
  },
  {
    rule: 'will-crash', about: 'a script that looks for something the page does not have',
    fine: [
      { 'index.html': page(add, load), 'about.html': page('<p>About us and our pens</p>'), 'app.js': line(click) },
      { 'index.html': page(add, load), 'about.html': page('<p>About us and our pens</p>', load), 'app.js': line("const button = document.getElementById('add');", "if (button) {", "  button.addEventListener('click', () => { document.title = 'Added'; });", '}') },
      { 'index.html': page('<div id="shop"></div>', load), 'app.js': line("document.getElementById('shop').innerHTML = '<button id=\"add\">Add</button>';", click) },
      { 'index.html': page('<div id="shop"></div>', load), 'app.js': line("const button = document.createElement('button');", "button.id = 'add';", "button.textContent = 'Add';", "document.getElementById('shop').append(button);", click) },
      { 'index.html': page(add, load), 'about.html': page('<p>About us and our pens</p>', load), 'app.js': line("if (document.body.contains(document.getElementById('add'))) {", `  ${click}`, '}') },
      { 'index.html': page('<button id="{{ name }}">Add</button>', load), 'app.js': line(click) },
      // A function of their own makes the element.
      { 'index.html': page('<div id="shop"></div>', load), 'app.js': line('function make(tag, name) {', '  const el = document.createElement(tag);', '  el.className = name;', '  return el;', '}', "document.getElementById('shop').append(make('div', 'grid'));", "document.querySelector('.grid').style.opacity = 0.5;") },
      { 'index.html': page('<div id="shop"></div>', load), 'app.js': line('function make(tag, id) {', '  const el = document.createElement(tag);', '  el.id = id;', "  document.getElementById('shop').append(el);", '}', "make('p', 'total');", "document.getElementById('total').textContent = '0';") },
    ],
    flawed: [
      { 'index.html': page(add, load), 'about.html': page('<p>About us and our pens</p>', load), 'app.js': line(click) },
      { 'index.html': page(add, load), 'app.js': line(click, "document.getElementById('total').textContent = '0';") },
      { 'index.html': page(add, load), 'app.js': line(click, "document.querySelector('.total').textContent = '0';") },
      { 'index.html': page(add, load), 'app.js': line("const box = document.getElementById('#note');", "document.getElementById('add').addEventListener('click', () => {", "  box.textContent = 'Added';", '});') },
    ],
  },
  {
    rule: 'will-crash', about: 'a list of elements that is used like one element',
    fine: [
      { 'index.html': page('<button class="add">Add</button><p class="note">Note</p>', load), 'app.js': line("document.getElementsByClassName('add')[0].addEventListener('click', () => { document.title = 'Added'; });", "document.querySelectorAll('.note').forEach((n) => { n.style.display = 'none'; });", "const notes = document.querySelectorAll('.note');", 'document.title = String(notes.length);', "for (const n of notes) n.classList.add('old');") },
      { 'index.html': page('<button class="add">Add</button>', `<script src="https://code.jquery.com/jquery-3.7.1.min.js"></script>${load}`), 'app.js': line("$('.add').on('click', () => { document.title = 'Added'; });") },
    ],
    flawed: [
      { 'index.html': page('<button class="add">Add</button>', load), 'app.js': line("document.getElementsByClassName('add').addEventListener('click', () => { document.title = 'Added'; });") },
      { 'index.html': page('<button class="add">Add</button>', load), 'app.js': line("const buttons = document.querySelectorAll('.add');", "buttons.addEventListener('click', () => { document.title = 'Added'; });") },
      { 'index.html': page('<p class="note">Note</p><button id="hide">Hide</button>', load), 'app.js': line("document.getElementById('hide').addEventListener('click', () => { document.querySelectorAll('.note').style.display = 'none'; });") },
      { 'index.html': page('<p class="note">Note</p><button id="hide">Hide</button>', load), 'app.js': line("const notes = document.getElementsByClassName('note');", "document.getElementById('hide').addEventListener('click', () => { notes.classList.add('gone'); });") },
    ],
  },
  {
    rule: 'page-reloads', about: 'a form whose script lets the page load again',
    fine: [
      { 'index.html': page(names, js("document.getElementById('names').addEventListener('submit', (event) => {", '  event.preventDefault();', ...append, '});')) },
      { 'index.html': page(names.replace('<form id="names">', '<form id="names" onsubmit="add(); return false">'), js('function add() {', ...append, '}')) },
      { 'index.html': page(names.replace('<form id="names">', '<form id="names" onsubmit="return add()">'), js('function add() {', ...append, '  return false;', '}')) },
      { 'index.html': page(names.replace('<form id="names">', '<form id="names" onsubmit="add(event)">'), js('function add(event) {', '  event.preventDefault();', ...append, '}')) },
      { 'index.html': page(names.replace('<button>', '<button type="button" id="more">'), js("document.getElementById('more').addEventListener('click', () => {", ...append, '});')) },
      { 'index.html': page(names.replace('<form id="names">', '<form id="names" action="https://forms.example.com/names" method="post">'), js("document.getElementById('names').addEventListener('submit', () => { document.title = 'Sending'; });")) },
      { 'index.html': page(names.replace('<button>', '<button id="more">'), js("document.getElementById('more').addEventListener('click', (e) => {", '  e.preventDefault();', ...append, '});')) },
      { 'index.html': page(names, js("const all = JSON.parse(localStorage.getItem('names') ?? '[]');", "for (const n of all) { const li = document.createElement('li'); li.textContent = n; document.getElementById('list').append(li); }", "document.getElementById('names').addEventListener('submit', () => {", "  all.push(document.getElementById('name').value);", "  localStorage.setItem('names', JSON.stringify(all));", '});')) },
      { 'index.html': page(names, js("document.getElementById('names').onsubmit = () => {", ...append, '  return false;', '};')) },
      { 'index.html': page(names, `<script src="https://code.jquery.com/jquery-3.7.1.min.js"></script>${js("$('#names').submit(function () {", "  $('#list').append($('<li>').text($('#name').val()));", '  return false;', '});')}`) },
    ],
    flawed: [
      { 'index.html': page(names, js("document.getElementById('names').addEventListener('submit', () => {", ...append, '});')) },
      { 'index.html': page(names.replace('<form id="names">', '<form id="names" onsubmit="add()">'), js('function add() {', ...append, '}')) },
      { 'index.html': page(names.replace('<button>', '<button id="more">'), js("document.getElementById('more').addEventListener('click', () => {", ...append, '});')) },
      { 'index.html': page(names.replace('<button>', '<button onclick="add()">'), js('function add() {', ...append, '}')) },
      { 'index.html': page(names, js("document.getElementById('names').addEventListener('submit', () => {", ...append, '  return false;', '});')) },
      { 'index.html': page(names, `<script src="https://code.jquery.com/jquery-3.7.1.min.js"></script>${js("$('#names').submit(function () {", "  $('#list').append($('<li>').text($('#name').val()));", '});')}`) },
      { 'index.html': page('<form id="enter"><label>Your town <input id="town" name="town"></label><button onclick="go()">Next</button></form>', js('function go() {', "  if (document.getElementById('town').value) window.location.href = 'offers.html';", '}')), 'offers.html': page('<p>All of the offers in your town</p>') },
    ],
  },
  {
    rule: 'stored-as-text', about: 'a list that is saved as "[object Object]"',
    fine: [
      { 'index.html': page(add, js('const cart = [];', "document.getElementById('add').addEventListener('click', () => {", "  cart.push({ name: 'pen' });", "  localStorage.setItem('cart', JSON.stringify(cart));", "  localStorage.setItem('count', cart.length);", "  localStorage.setItem('last', cart[0].name);", '});')) },
      { 'index.html': page(add, js("let theme = 'dark';", "document.getElementById('add').addEventListener('click', () => { localStorage.setItem('theme', theme); });")) },
      { 'index.html': page(add, js('let cart = [];', "document.getElementById('add').addEventListener('click', () => {", '  cart = JSON.stringify([...cart, 1]);', "  localStorage.setItem('cart', cart);", '});')) },
    ],
    flawed: [
      { 'index.html': page(add, js('const cart = [];', "document.getElementById('add').addEventListener('click', () => {", "  cart.push({ name: 'pen' });", "  localStorage.setItem('cart', cart);", '});')) },
      { 'index.html': page(add, js("document.getElementById('add').addEventListener('click', () => {", "  const user = { name: 'Ama', town: 'Kumasi' };", "  sessionStorage.setItem('user', user);", '});')) },
      { 'index.html': page(add, js("document.getElementById('add').addEventListener('click', () => {", "  localStorage.setItem('user', { name: 'Ama' });", '});')) },
    ],
  },
  {
    rule: 'dead-button', about: 'a button that calls a function inside of a module',
    fine: [
      { 'index.html': page('<button onclick="addPen()">Add</button>', load), 'app.js': line("function addPen() { document.title = 'Added'; }") },
      { 'index.html': page('<button onclick="addPen()">Add</button>', '<script type="module" src="app.js"></script>'), 'app.js': line("function addPen() { document.title = 'Added'; }", 'window.addPen = addPen;') },
      { 'index.html': page('<button onclick="addPen()">Add</button>', '<script type="module" src="app.js"></script>'), 'app.js': line("Object.assign(window, { addPen });", "function addPen() { document.title = 'Added'; }") },
    ],
    flawed: [
      { 'index.html': page('<button onclick="addPen()">Add</button>', '<script type="module" src="app.js"></script>'), 'app.js': line("function addPen() { document.title = 'Added'; }") },
      { 'index.html': page('<button onclick="addPen()">Add</button>', '<script type="module">\nfunction addPen() { document.title = "Added"; }\n</script>') },
      { 'index.html': page('<button id="add">Add</button>', load), 'app.js': line("document.getElementById('add').addEventListener('onclick', () => { document.title = 'Added'; });") },
      { 'index.html': page('<button id="add">Add</button>', load), 'app.js': line("document.getElementById('add').onClick = () => { document.title = 'Added'; };") },
    ],
  },
  {
    rule: 'not-for-browsers', about: 'code that only works with Node',
    fine: [
      // Vite is used, although it is missing on the list of packages.
      { 'package.json': JSON.stringify({ name: 'pens', private: true, scripts: { dev: 'vite', build: 'vite build' }, dependencies: { react: '^19.2.0', 'react-dom': '^19.2.0' } }), 'index.html': page('<div id="root"></div>', '<script type="module" src="/src/main.jsx"></script>'), 'src/main.jsx': line("import { createRoot } from 'react-dom/client';", "createRoot(document.getElementById('root')).render(<h1>Pens</h1>);") },
      { 'web/vite.config.js': line("import { defineConfig } from 'vite';", 'export default defineConfig({});'), 'web/index.html': page('<div id="root"></div>', '<script type="module" src="/src/main.js"></script>'), 'web/src/main.js': line("import { format } from 'date-fns';", "document.getElementById('root').textContent = format(new Date(), 'yyyy');") },
      { 'index.html': page(add, '<script type="module" src="app.js"></script>'), 'app.js': line("import { hello } from './hello.js';", "document.getElementById('note').textContent = hello();"), 'hello.js': line("export const hello = () => 'Hello';") },
      { 'index.html': page(add, load), 'app.js': line(click, "if (typeof module !== 'undefined') module.exports = { click: true };") },
      { 'package.json': '{ "name": "a", "scripts": { "dev": "vite" }, "devDependencies": { "vite": "^7.0.0" }, "dependencies": { "axios": "^1.12.0" } }', 'index.html': page(add, '<script type="module" src="app.js"></script>'), 'app.js': line("import axios from 'axios';", "axios.get('/items.json').then((r) => { document.title = r.data.length; }).catch(() => { document.title = 'Error'; });") },
      { 'package.json': '{ "name": "a", "scripts": { "build": "browserify app.js -o bundle.js" }, "devDependencies": { "browserify": "^17.0.0" }, "dependencies": { "axios": "^1.12.0" } }', 'index.html': page(add, '<script src="bundle.js"></script>'), 'app.js': line("const axios = require('axios');", "axios.get('/items.json').then((r) => { document.title = r.data.length; }).catch(() => { document.title = 'Error'; });") },
      { 'index.html': page(add, `<script type="importmap">{ "imports": { "axios": "https://cdn.example.com/axios.js" } }</script><script type="module" src="app.js"></script>`), 'app.js': line("import axios from 'axios';", "axios.get('/items.json').then((r) => { document.title = r.data.length; }).catch(() => { document.title = 'Error'; });") },
    ],
    flawed: [
      { 'index.html': page(add, load), 'app.js': line("const axios = require('axios');", "axios.get('/items.json').then((r) => { document.title = r.data.length; }).catch(() => { document.title = 'Error'; });") },
      { 'index.html': page(add, load), 'app.js': line("import { hello } from './hello.js';", "document.getElementById('note').textContent = hello();"), 'hello.js': line("export const hello = () => 'Hello';") },
      { 'index.html': page(add, '<script type="module" src="app.js"></script>'), 'app.js': line("import axios from 'axios';", "axios.get('/items.json').then((r) => { document.title = r.data.length; }).catch(() => { document.title = 'Error'; });") },
      { 'index.html': page(add, load), 'app.js': line('const key = process.env.API_KEY;', "fetch(`/items?key=${key}`).then((r) => { document.title = r.status; }).catch(() => { document.title = 'Error'; });") },
    ],
  },
  {
    rule: 'own-disk', about: 'an address that only exists on the own computer',
    fine: { 'index.html': page('<img src="images/pen.jpg" alt="A pen" width="200" height="100"><a href="about.html">About</a>'), 'images/pen.jpg': 'x', 'about.html': page('<p>About us and our pens</p>') },
    flawed: [
      { 'index.html': page('<img src="C:\\Users\\Ama\\Pictures\\pen.jpg" alt="A pen" width="200" height="100">') },
      { 'index.html': page('<a href="file:///C:/Users/Ama/shop/about.html">About</a>') },
      { 'index.html': page('<p>Pens</p>', '', '<link rel="stylesheet" href="/Users/ama/Desktop/shop/style.css">') },
      { 'index.html': page('<p class="top">Pens</p>', '', '<link rel="stylesheet" href="style.css">'), 'style.css': ".top { background: url('D:/pictures/paper.png'); }\n" },
    ],
  },
  {
    rule: 'hardcoded-login', about: 'a password that stands in the script of a page',
    fine: [
      { 'index.html': page('<form id="enter"><label>Password <input id="password" type="password"></label><button>Log in</button></form>', js("document.getElementById('enter').addEventListener('submit', async (e) => {", '  e.preventDefault();', "  const r = await fetch('/api/login', { method: 'POST', body: new FormData(e.target) });", "  if (r.ok) location.href = 'admin.html';", "  else document.title = 'Wrong password';", '});')), 'admin.html': page('<p>Everything for the owner of the shop</p>') },
    ],
    flawed: [
      { 'index.html': page('<form id="enter"><label>Password <input id="password" type="password"></label><button>Log in</button></form>', js("document.getElementById('enter').addEventListener('submit', (e) => {", '  e.preventDefault();', "  if (document.getElementById('password').value === 'hunting4trees') location.href = 'admin.html';", '});')), 'admin.html': page('<p>Everything for the owner of the shop</p>') },
      { 'index.html': page('<label>User <input id="user"></label><label>Password <input id="pass" type="password"></label><button onclick="logIn()">Log in</button>', load), 'app.js': line('function logIn() {', "  const user = document.getElementById('user').value;", "  const pass = document.getElementById('pass').value;", "  if (user == 'admin' && pass == 'hunting4trees') {", "    window.location = 'admin.html';", '  } else {', "    alert('Wrong password');", '  }', '}'), 'admin.html': page('<p>Everything for the owner of the shop</p>') },
      { 'index.html': page('<label>User <input id="u"></label><label>Password <input id="p" type="password"></label><button onclick="logIn()">Log in</button>', load), 'app.js': line('function logIn() {', "  if (document.getElementById('u').value === 'ama' && document.getElementById('p').value === 'hunting4trees') {", "    location.href = 'admin.html';", '  } else {', "    alert('Wrong password');", '  }', '}'), 'admin.html': page('<p>Everything for the owner of the shop</p>') },
      { 'index.html': page('<label>Password <input id="password-input" type="password"></label><button id="go">Log in</button>', js("const box = document.getElementById('password-input');", "document.getElementById('go').addEventListener('click', () => {", "  if (box.value === 'hunting4trees') location.href = 'admin.html';", "  else alert('Wrong password');", '});')), 'admin.html': page('<p>Everything for the owner of the shop</p>') },
    ],
  },
  {
    rule: 'open-sign-in', about: 'a sign-in that compares the password is not open to everybody',
    fine: { 'index.html': page('<form id="enter"><label>Password <input id="password" type="password"></label><button>Log in</button></form>', js("document.getElementById('enter').addEventListener('submit', (e) => {", '  e.preventDefault();', "  if (document.getElementById('password').value === 'hunting4trees') location.href = 'admin.html';", '});')), 'admin.html': page('<p>Everything for the owner of the shop</p>') },
    flawed: { 'index.html': page('<form id="enter"><label>Password <input id="password" type="password"></label><button>Log in</button></form>', js("document.getElementById('enter').addEventListener('submit', (e) => {", '  e.preventDefault();', "  location.href = 'admin.html';", '});')), 'admin.html': page('<p>Everything for the owner of the shop</p>') },
  },
  {
    rule: 'old-value-used', about: 'a field that is read before anybody typed something',
    fine: [
      { 'index.html': page('<label>Name <input id="name"></label><button id="add">Add</button>', js("const field = document.getElementById('name');", "document.getElementById('add').addEventListener('click', () => { document.title = field.value; });")) },
      { 'index.html': page('<label>Name <input id="name" value="Ama"></label><button id="reset">Reset</button>', js("const field = document.getElementById('name');", 'const first = field.value;', "document.getElementById('reset').addEventListener('click', () => { field.value = first; });")) },
      { 'index.html': page('<label>Name <input id="name"></label><button id="add">Add</button>', js("let name = document.getElementById('name').value;", "document.getElementById('add').addEventListener('click', () => {", "  name = document.getElementById('name').value;", '  document.title = name;', '});')) },
    ],
    flawed: [
      { 'index.html': page('<label>Name <input id="name"></label><button id="add">Add</button>', js("const name = document.getElementById('name').value;", "document.getElementById('add').addEventListener('click', () => { document.title = name; });")) },
      { 'index.html': page('<label>Name <input id="name"></label><button onclick="add()">Add</button>', load), 'app.js': line("var who = document.querySelector('#name').value;", 'function add() {', '  document.title = who;', '}') },
    ],
  },
  {
    rule: 'timer-twice', about: 'a timer that runs twice after two clicks',
    fine: [
      { 'index.html': page('<button id="start">Start</button><p id="time">0</p>', js('let timer;', 'let time = 0;', "document.getElementById('start').addEventListener('click', () => {", '  clearInterval(timer);', "  timer = setInterval(() => { document.getElementById('time').textContent = ++time; }, 1000);", '});')) },
      { 'index.html': page('<button id="start">Start</button><p id="time">0</p>', js('let timer = null;', 'let time = 0;', "document.getElementById('start').addEventListener('click', () => {", '  if (timer) return;', "  timer = setInterval(() => { document.getElementById('time').textContent = ++time; }, 1000);", '});')) },
      { 'index.html': page('<button id="start">Start</button><p id="time">0</p>', js('let time = 0;', "const start = document.getElementById('start');", "start.addEventListener('click', () => {", '  start.disabled = true;', "  setInterval(() => { document.getElementById('time').textContent = ++time; }, 1000);", '});')) },
      { 'index.html': page('<p id="time">0</p>', js('let time = 0;', "setInterval(() => { document.getElementById('time').textContent = ++time; }, 1000);")) },
      { 'index.html': page('<button id="start">Start</button><p id="time">0</p>', js('let time = 0;', 'let isOn = false;', "document.getElementById('start').addEventListener('click', () => {", '  if (!isOn) {', '    isOn = true;', "    setInterval(() => { document.getElementById('time').textContent = ++time; }, 1000);", '  }', '});')) },
    ],
    flawed: [
      { 'index.html': page('<button id="start">Start</button><p id="time">0</p>', js('let timer;', 'let time = 0;', "document.getElementById('start').addEventListener('click', () => {", "  timer = setInterval(() => { document.getElementById('time').textContent = ++time; }, 1000);", '});')) },
      { 'index.html': page('<button onclick="start()">Start</button><button onclick="stop()">Stop</button><p id="time">0</p>', load), 'app.js': line('let timer;', 'let time = 0;', 'function start() {', '  timer = setInterval(tick, 1000);', '}', 'function stop() {', '  clearInterval(timer);', '}', 'function tick() {', '  time += 1;', "  document.getElementById('time').textContent = time;", '}') },
    ],
  },
  {
    rule: 'handler-replaced', about: 'two handlers in one place, so that only the last one counts',
    fine: [
      { 'index.html': page(add, js("window.addEventListener('load', () => { document.title = 'One'; });", "window.addEventListener('load', () => { document.getElementById('note').textContent = 'Two'; });")) },
      { 'index.html': page(add, '<script src="one.js"></script>'), 'about.html': page('<p id="note">About</p>', '<script src="two.js"></script>'), 'one.js': line("window.onload = () => { document.title = 'One'; };"), 'two.js': line("window.onload = () => { document.title = 'Two'; };") },
      { 'index.html': page(add, js("const button = document.getElementById('add');", "button.onclick = () => {", "  document.title = 'Added';", "  button.onclick = () => { document.title = 'Again'; };", '};')) },
      { 'index.html': page(add, js("const button = document.getElementById('add');", "if (document.title === 'Shop') button.onclick = () => { document.title = 'One'; };", "else button.onclick = () => { document.title = 'Two'; };")) },
    ],
    flawed: [
      { 'index.html': page(add, js("window.onload = () => { document.title = 'One'; };", "window.onload = () => { document.getElementById('note').textContent = 'Two'; };")) },
      { 'index.html': page(add, '<script src="one.js"></script><script src="two.js"></script>'), 'one.js': line("window.onload = () => { document.title = 'One'; };"), 'two.js': line("window.onload = () => { document.getElementById('note').textContent = 'Two'; };") },
      { 'index.html': page(add, js("const button = document.getElementById('add');", "button.onclick = () => { document.title = 'One'; };", "button.onclick = () => { document.getElementById('note').textContent = 'Two'; };")) },
    ],
  },
  {
    rule: 'will-crash', about: 'two scripts of one page that use the same name',
    fine: [
      { 'index.html': page(add, '<script src="one.js"></script>'), 'about.html': page('<p id="note">About</p>', '<script src="two.js"></script>'), 'one.js': line("const title = 'One';", 'document.title = title;'), 'two.js': line("const title = 'Two';", 'document.title = title;') },
      { 'index.html': page(add, '<script type="module" src="one.js"></script><script type="module" src="two.js"></script>'), 'one.js': line("const title = 'One';", 'document.title = title;'), 'two.js': line("const title = 'Two';", 'document.title = title;') },
      { 'index.html': page(add, '<script src="one.js"></script><script src="two.js"></script>'), 'one.js': line("var title = 'One';", 'document.title = title;'), 'two.js': line("var title = 'Two';", 'document.title = title;') },
      { 'index.html': page(add, '<script src="one.js"></script><script src="two.js"></script>'), 'one.js': line('(function () {', "  const title = 'One';", '  document.title = title;', '})();'), 'two.js': line("const title = 'Two';", 'document.title = title;') },
    ],
    flawed: [
      { 'index.html': page(add, '<script src="one.js"></script><script src="two.js"></script>'), 'one.js': line("const title = 'One';", 'document.title = title;'), 'two.js': line("const title = 'Two';", 'document.title = title;') },
      { 'index.html': page(add, `<script src="one.js"></script>${js("let note = document.getElementById('note');", "note.textContent = 'Two';")}`), 'one.js': line("const note = document.getElementById('note');", "note.textContent = 'One';") },
      { 'index.html': page(add, '<script src="one.js"></script><script src="one.js"></script>'), 'one.js': line("const title = 'One';", 'document.title = title;') },
    ],
  },
  {
    rule: 'will-crash', about: 'colours for charts that are set before the library is there',
    fine: { 'index.html': page('<canvas id="sales"></canvas>', '<script src="https://cdn.jsdelivr.net/npm/chart.js@4.5.1/dist/chart.umd.min.js"></script><script src="colours.js"></script>'), 'colours.js': line("Chart.defaults.color = '#333';", 'Chart.defaults.font.size = 14;') },
    flawed: { 'index.html': page('<canvas id="sales"></canvas>', '<script src="colours.js"></script><script src="https://cdn.jsdelivr.net/npm/chart.js@4.5.1/dist/chart.umd.min.js"></script>'), 'colours.js': line("Chart.defaults.color = '#333';", 'Chart.defaults.font.size = 14;') },
  },
  {
    rule: 'dead-button', about: 'a page with a packed script, whose buttons nobody can follow',
    fine: { 'index.html': page('<div id="root"><button class="x1">Show all</button><button class="x2">Copy</button></div>', `<script>!function(e){for(var t=0,n=[];t<e.length;t++)n[t]=e[t];${'n.push(function(e){return e<4?e:4});'.repeat(80)}}([1,2]);</script>`) },
    flawed: { 'index.html': page('<div id="root"><button class="x1">Show all</button><button class="x2">Copy</button></div>', js("document.title = 'Pens';")) },
  },
  {
    rule: 'will-crash', about: 'jQuery that is loaded too late or not at all',
    fine: [
      { 'index.html': page(add, `<script src="https://code.jquery.com/jquery-3.7.1.min.js"></script>${load}`), 'app.js': line("$('#add').on('click', () => { document.title = 'Added'; });") },
      { 'index.html': page(add, load), 'app.js': line('const $ = (id) => document.getElementById(id);', "$('add').addEventListener('click', () => { document.title = 'Added'; });") },
      { 'index.html': page(add, `<script src="js/vendor.js"></script>${load}`), 'js/vendor.js': '/*! jQuery v3.7.1 */ window.jQuery = window.$ = function () {};', 'app.js': line("$('#add').on('click', () => { document.title = 'Added'; });") },
      { 'index.html': page(add, '<script src="https://code.jquery.com/jquery-3.7.1.min.js"></script>', '<script src="app.js" defer></script>'), 'app.js': line("$('#add').on('click', () => { document.title = 'Added'; });") },
    ],
    flawed: [
      { 'index.html': page(add, load), 'app.js': line("$('#add').on('click', () => { document.title = 'Added'; });") },
      { 'index.html': page(add, `${load}<script src="https://code.jquery.com/jquery-3.7.1.min.js"></script>`), 'app.js': line("$('#add').on('click', () => { document.title = 'Added'; });") },
      { 'index.html': page(add, `${load}<script src="https://code.jquery.com/jquery-3.7.1.min.js"></script>`), 'app.js': line('$(document).ready(function () {', "  $('#add').on('click', () => { document.title = 'Added'; });", '});') },
    ],
  },
  {
    rule: 'wrong-attribute', about: 'a word in a tag that is misspelled',
    fine: { 'index.html': page('<img src="pen.jpg" alt="A pen" width="20" height="10" data-scr="1"><a href="about.html" class="top" data-herf="x">About</a>'), 'pen.jpg': 'x', 'about.html': page('<p>About us and our pens</p>') },
    flawed: [
      { 'index.html': page('<img scr="pen.jpg" alt="A pen" width="20" height="10">'), 'pen.jpg': 'x' },
      { 'index.html': page('<a herf="about.html">About</a>'), 'about.html': page('<p>About us and our pens</p>') },
      { 'index.html': page('<p calss="top">Pens</p>') },
      { 'index.html': page('<p className="top">Pens</p>') },
      { 'index.html': page('<p class="top">Pens</p>', '', '<link href="style.css">'), 'style.css': '.top { color: #222; }\n' },
    ],
  },
  {
    rule: 'broken-link', about: 'a script that leads to a page that does not exist',
    fine: [
      { 'index.html': page(add, js("document.getElementById('add').addEventListener('click', () => { window.location.href = 'cart.html'; });")), 'cart.html': page('<p>Your cart with all of the pens</p>') },
      { 'index.html': page(add, js("document.getElementById('add').addEventListener('click', () => { window.location.href = 'cart.html?new=1#top'; });")), 'cart.html': page('<p>Your cart with all of the pens</p>') },
    ],
    flawed: [
      { 'index.html': page(add, js("document.getElementById('add').addEventListener('click', () => { window.location.href = 'card.html'; });")), 'cart.html': page('<p>Your cart with all of the pens</p>') },
      { 'index.html': page('<button onclick="location.href=\'card.html\'">Cart</button>'), 'cart.html': page('<p>Your cart with all of the pens</p>') },
    ],
  },
]);
