import assert from 'node:assert/strict';
import { test } from 'node:test';
import check from '../src/checks/js/index.js';
import { makeProject, rulesOf, runCheck } from './helpers.js';

const pkg = { dependencies: { react: '^19.0.0', 'react-dom': '^19.0.0' } };
const component = (body, head = '') => `import { useEffect, useState } from 'react';\n${head}\nexport default function Page({ items, user }) {\n${body}\n}\n`;

const CASES = [
  ['xss-from-input', 'address into the page', "document.getElementById('q').innerHTML = 'Results for ' + new URLSearchParams(location.search).get('q');", "document.getElementById('q').textContent = new URLSearchParams(location.search).get('q');"],
  ['html-from-variable', 'list from the server', "export function draw(list) { document.querySelector('ul').innerHTML = list.map((c) => `<li>${c.text}</li>`).join(''); }", "export function draw(list) { document.querySelector('ul').innerHTML = list.map((c) => `<li>${escapeHtml(c.text)}</li>`).join(''); document.querySelector('p').innerHTML = `<b>${list.length}</b>`; document.querySelector('i').innerHTML = ''; }"],
  ['html-from-variable', 'dangerouslySetInnerHTML', component('return <div dangerouslySetInnerHTML={{ __html: items.html }} />;'), component('return <div dangerouslySetInnerHTML={{ __html: DOMPurify.sanitize(items.html) }} />;', "import DOMPurify from 'dompurify';")],
  ['html-from-variable', 'jQuery', "$('#list').append('<li>' + $('#name').val() + '</li>');", "$('#list').append($('<li>').text($('#name').val())); $('#x').html('<b>Done</b>');"],
  ['open-redirect', 'location', "const next = new URLSearchParams(window.location.search).get('next');\nwindow.location.href = next;", "const next = new URLSearchParams(window.location.search).get('tab');\nwindow.location.href = '/settings?tab=' + next;"],
  ['password-in-browser-storage', 'localStorage', "export const save = (form) => localStorage.setItem('user', JSON.stringify({ email: form.email, password: form.password }));", "export const save = (form) => localStorage.setItem('theme', form.theme);"],
  ['token-in-browser-storage', 'token', "export const keep = (r) => { localStorage.setItem('token', r.token); };", "export const keep = (r) => { localStorage.setItem('language', r.language); };"],
  ['message-any-origin', 'listener', "window.addEventListener('message', (event) => { run(event.data); });\nfunction run(x) { return x; }", "window.addEventListener('message', (event) => { if (event.origin !== 'https://a.example') return; run(event.data); });\nfunction run(x) { return x; }"],
  ['weak-login-cookie', 'document.cookie', "export const keep = (t) => { document.cookie = `token=${t}; path=/`; };", "export const keep = (t) => { document.cookie = `theme=${t}; path=/`; };"],
  ['secret-in-public-setting', 'Vite setting', 'export const key = import.meta.env.VITE_OPENAI_API_KEY;', 'export const key = import.meta.env.VITE_API_URL;'],
  ['secret-in-public-setting', 'React setting', 'export const key = process.env.REACT_APP_DB_PASSWORD;', 'export const key = process.env.REACT_APP_FIREBASE_API_KEY;'],
  ['secret-in-public-setting', "address of a database, and Firebase's plain web address", 'export const address = import.meta.env.VITE_DATABASE_URL;', 'export const settings = { databaseURL: import.meta.env.VITE_DATABASE_URL, other: process.env.REACT_APP_FIREBASE_DATABASE_URL };'],
  ['password-in-address', 'fetch', 'export const login = (u, p) => fetch(`/api/login?user=${u}&password=${p}`).then((r) => r.ok);', "export const login = (u, p) => fetch('/api/login', { method: 'POST', body: JSON.stringify({ u, p }) }).then((r) => r.ok);"],
  ['hardcoded-localhost', 'API address', "export const load = () => fetch('http://localhost:5000/api/items').then((r) => (r.ok ? r.json() : []));", "const API = import.meta.env.VITE_API_URL || 'http://localhost:5000';\nexport const load = () => fetch(`${API}/items`).then((r) => (r.ok ? r.json() : []));\nexport const isLocal = location.hostname === 'localhost';"],
  ['hardcoded-login', 'in the page', component("const login = (u, p) => { if (u === 'admin' && p.password === 'letmein99') return true; return false; };\nreturn <button onClick={login}>Go</button>;"), component("const ok = user.password === '';\nreturn <button>{ok ? 'a' : 'b'}</button>;")],
  ['effect-no-cleanup', 'interval', component('useEffect(() => { setInterval(() => user.tick(), 1000); }, [user]);\nreturn <p>Hi</p>;'), component('useEffect(() => { const t = setInterval(() => user.tick(), 1000); return () => clearInterval(t); }, [user]);\nreturn <p>Hi</p>;')],
  ['effect-deps', 'missing name', component('const [n, setN] = useState(0);\nuseEffect(() => { setN(items.length); }, []);\nreturn <p>{n}</p>;'), component('const [n, setN] = useState(0);\nuseEffect(() => { setN(items.length); }, [items]);\nreturn <p>{n}</p>;')],
  ['hook-rules', 'inside a condition', component('if (!user) return null;\nconst [n] = useState(0);\nreturn <p>{n}</p>;'), component('const [n] = useState(0);\nif (!user) return null;\nreturn <p>{n}</p>;')],
  ['missing-key', 'list', component('return <ul>{items.map((i) => <li>{i.name}</li>)}</ul>;'), component('return <ul>{items.map((i) => <li key={i.id}>{i.name}</li>)}</ul>;')],
  ['index-key', 'position as key', component('return <ul>{items.map((i, n) => <li key={n}>{i.name}</li>)}</ul>;'), component("return <ul>{['a', 'b'].map((i, n) => <li key={n}>{i}</li>)}</ul>;")],
  ['image-no-alt', 'img', component('return <img src="/a.png" />;'), component('return <img src="/a.png" alt="Our shop" />;')],
  ['input-no-label', 'placeholder only', component('return <input type="email" placeholder="Email" />;'), component('return <><label htmlFor="e">Email</label><input id="e" type="email" /><label>Name <input /></label><input aria-label="Search" /><input type="hidden" /></>;')],
  ['click-no-keyboard', 'div as button', component('return <div onClick={() => user.open()}>Open</div>;'), component('return <button type="button" onClick={() => user.open()}>Open</button>;')],
  ['control-no-name', 'icon button', component('return <button onClick={user.close}><CloseIcon /></button>;', "import { CloseIcon } from './icons';"), component('return <button onClick={user.close} aria-label="Close"><CloseIcon /></button>;', "import { CloseIcon } from './icons';")],
  ['fetch-no-status-check', 'await', "export async function load() { const res = await fetch('/api'); const data = await res.json(); return data; }", "export async function load() { const res = await fetch('/api'); if (!res.ok) throw new Error('x'); return res.json(); }"],
  ['fetch-no-status-check', 'with a space', "export async function load() { const res = await fetch ('/api'); const data = await res.json(); return data; }", "export async function load() { const res = await fetch ('/api'); if (!res.ok) throw new Error('x'); return res.json(); }"],
  ['fetch-no-status-check', 'then', "export const load = () => fetch('/api').then((res) => res.json()).catch(() => []);", "export const load = () => fetch('/api').then((res) => (res.ok ? res.json() : [])).catch(() => []);"],
  ['promise-no-catch', 'then', "export function load(show) { fetch('/api').then((r) => show(r.ok)); }", "export function load(show) { fetch('/api').then((r) => show(r.ok)).catch(() => show(false)); }"],
  ['whole-library', 'lodash', "import _ from 'lodash';\nexport const a = _.debounce(() => document.title, 10);", "import debounce from 'lodash/debounce';\nexport const a = debounce(() => document.title, 10);"],
  ['database-in-browser-code', 'mysql in React', component('return <p>{String(mysql)}</p>;', "import mysql from 'mysql2';\nimport { createRoot } from 'react-dom/client';"), component('return <p>Hi</p>;', "import { createRoot } from 'react-dom/client';")],
  ['will-crash', 'changing a constant', 'const total = 1;\nexport function add() { total = 2; return total; }', 'let total = 1;\nexport function add() { total = 2; return total; }'],
  ['undefined-name', 'typo', 'export function add(count) { return cuont + 1; }', 'export function add(count) { return count + 1; }'],
  ['undefined-name', 'missing component import', component('return <Header title="a" />;'), component('return <Header title="a" />;', "import Header from './Header';")],
  ['broken-logic', 'assignment in a condition', "export function f(a) { if (a = 5) return 1; return 2; }", "export function f(a) { if (a === 5) return 1; return 2; }"],
  ['duplicate-keys', 'object', 'export const a = { name: 1, size: 2, name: 3 };', 'export const a = { name: 1, size: 2 };'],
  ['unreachable-code', 'after return', 'export function f() { return 1; console.log(2); }', 'export function f() { console.log(2); return 1; }'],
  ['literal-placeholder', 'wrong quotes', "export const f = (name) => 'Hello ${name}';", 'export const f = (name) => `Hello ${name}`;'],
  ['loose-equality', '==', "export const f = (a) => a == '1';", "export const f = (a) => a === '1' || a == null;"],
  ['debug-leftovers', 'debugger', 'export function f() { debugger; return 1; }', 'export function f() { return 1; }'],
];

for (const [rule, name, flawed, clean] of CASES) {
  test(`${rule}: ${name}`, async () => {
    const bad = await runCheck(check, makeProject({ 'src/App.jsx': flawed }, { pkg }));
    assert.ok(rulesOf(bad).includes(rule), `missed in flawed code. Found: ${rulesOf(bad)}`);
    const good = await runCheck(check, makeProject({ 'src/App.jsx': clean }, { pkg }));
    assert.ok(!rulesOf(good).includes(rule), `false alarm in clean code: ${JSON.stringify(good.filter((h) => h.rule === rule))}`);
  });
}

test('names that start with "use" only mean something special in React', async () => {
  const hooks = async (files, dependencies) => (await runCheck(check, makeProject(files, { pkg: { dependencies } }))).filter((h) => h.rule === 'hook-rules').map((h) => `${h.certainty} ${h.file}:${h.line}`);
  const own = "import { useOf } from './tools.js';\nexport function listOf(name) {\n  return useOf(name);\n}\n";
  const cart = (first) => `${first}import { useCart } from './cart';\nexport function total(isOpen) {\n  return isOpen ? useCart().total : 0;\n}\n`;
  assert.deepEqual(await hooks({ 'src/lists.js': own }, { express: '^5.0.0' }), []);
  assert.deepEqual(await hooks({ 'src/total.js': cart(''), 'src/A.vue': `<template><p>{{ a }}</p></template>\n<script setup>\n${cart('')}const a = total(true);\n</script>\n` }, { vue: '^3.0.0' }), []);
  // One project with a React app, a Vue app and a server
  const all = { react: '^19.0.0', vue: '^3.0.0', express: '^5.0.0' };
  assert.deepEqual(await hooks({ 'web/total.js': cart("import { ref } from 'vue';\n"), 'server/lists.js': `import express from 'express';\n${own}` }, all), []);
  // In React the order counts, also in files that do not name it
  assert.deepEqual(await hooks({ 'src/total.js': cart('') }, { react: '^19.0.0', 'react-dom': '^19.0.0' }), ['likely src/total.js:3']);
  assert.deepEqual(await hooks({ 'src/Total.jsx': "import { useCart } from './cart';\nexport function Total({ isOpen }) {\n  if (!isOpen) return null;\n  return <p>{useCart().total}</p>;\n}\n" }, {}), ['confirmed src/Total.jsx:4']);
  assert.deepEqual(await hooks({ 'page.js': 'const { useState } = React;\nfunction Total({ isOpen }) {\n  if (!isOpen) return null;\n  const [n] = useState(0);\n  return n;\n}\n' }, {}), ['confirmed page.js:4']);
});

test('a broken file is reported with its line', async () => {
  const hits = await runCheck(check, makeProject({ 'src/a.js': 'const a = 1;\nfunction b( {\n  return a;\n}\n' }, { pkg }));
  assert.equal(hits[0].rule, 'syntax-error');
  assert.ok(hits[0].line >= 2);
});

test('scripts inside HTML and Vue files keep their line numbers', async () => {
  const html = '<!doctype html>\n<html lang="en">\n<body>\n<p id="q"></p>\n<script>\n  document.getElementById("q").innerHTML = location.hash;\n</script>\n</body>\n</html>';
  const vue = '<template>\n  <p>{{ n }}</p>\n</template>\n<script setup lang="ts">\nconst n: number = 1;\nlocalStorage.setItem("token", String(n));\n</script>';
  const hits = await runCheck(check, makeProject({ 'index.html': html, 'src/A.vue': vue }, { pkg }));
  assert.equal(hits.find((h) => h.rule === 'xss-from-input')?.line, 6);
  assert.equal(hits.find((h) => h.rule === 'token-in-browser-storage')?.line, 6);
});

test('plain scripts may use names from other plain scripts', async () => {
  const hits = await runCheck(check, makeProject({ 'js/a.js': 'function showCart() { return 1; }', 'js/b.js': 'document.title = String(showCart());' }, { pkg }));
  assert.deepEqual(rulesOf(hits), []);
});

test('test files are not judged like app code', async () => {
  const hits = await runCheck(check, makeProject({ 'src/a.test.js': "const jwt = require('jsonwebtoken');\nit('a', () => { jwt.sign({}, 'testsecret'); });" }));
  assert.deepEqual(rulesOf(hits), []);
});
