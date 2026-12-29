// Bugs that people often write in their first React apps. The code runs, and a part of the page never works.
import { cases, line } from './pairs.js';

const pkg = { react: '^19.0.0', 'react-dom': '^19.0.0' };
const app = (...rows) => ({ 'src/App.jsx': line(...rows) });
const counter = (button, more = '') => app("import { useState } from 'react';", 'export default function App() {', '  const [n, setN] = useState(0);', '  const add = () => setN(n + 1);', '  const makeAdd = (by) => () => setN(n + by);', more, `  return <button ${button}>Add {n}</button>;`, '}');
const list = (add, start = '[]') => app("import { useState } from 'react';", 'export default function App() {', `  const [items, setItems] = useState(${start});`, `  const add = () => { ${add} };`, '  return <><button onClick={add}>Add</button><p>{items.length}</p></>;', '}');
const effect = (code, start = 'const [items, setItems] = useState([]);') => app("import { useEffect, useState } from 'react';", 'export default function App() {', `  ${start}`, `  ${code}`, '  return <ul>{items.map((i) => <li key={i.id}>{i.name}</li>)}</ul>;', '}');
const LOAD = "fetch('/api/items').then((r) => { if (!r.ok) throw new Error('Try again'); return r.json(); })";
const form = (save, attrs = 'onSubmit={save}') => app("import { useState } from 'react';", 'export default function App({ onSave, handleSubmit }) {', "  const [name, setName] = useState('');", `  ${save}`, `  return <form ${attrs}><label>Name <input value={name} onChange={(e) => setName(e.target.value)} /></label><button>Save</button></form>;`, '}');
const person = (change, start = "{ name: '', email: '' }") => app("import { useState } from 'react';", 'export default function App({ onSave }) {', `  const [form, setForm] = useState(${start});`, `  const change = (e) => ${change};`, '  return <form action={() => onSave(form)}><label>Name <input name="name" value={form.name} onChange={change} /></label><label>Email <input name="email" value={form.email} onChange={change} /></label><button>Save</button></form>;', '}');
const field = (attrs) => app("import { useState } from 'react';", 'export default function App({ value, ...rest }) {', "  const [name, setName] = useState('');", `  return <><button onClick={() => setName('')}>Clear</button><label>Name <input ${attrs} /></label></>;`, '}');
const show = (expression, state = 'const [count] = useState(0);') => app("import { useState } from 'react';", 'export default function App({ items, isOpen }) {', `  ${state}`, `  return <div>{${expression}}</div>;`, '}');

cases([
  {
    rule: 'runs-too-early', about: 'a click handler that is called while the page is drawn', pkg,
    fine: [counter('onClick={add}'), counter('onClick={() => add()}'), counter('onClick={makeAdd(2)}'), counter('onClick={later(add)}', '  const later = (fn) => { const run = () => fn(); return run; };')],
    flawed: [counter('onClick={add()}'), counter('onClick={setN(n + 1)}'), counter("onClick={alert('Hello')}"), counter('onClick={save()}', "  const save = async () => { await fetch('/api/save', { method: 'POST' }); };")],
  },
  {
    rule: 'runs-too-early', about: 'a listener or a timer that gets a result instead of a function',
    fine: [
      { 'app.js': line("const button = document.querySelector('#add');", "function add() { button.textContent = 'Added'; }", "button.addEventListener('click', add);", "button.addEventListener('focus', () => add());", 'setTimeout(add, 1000);', 'setInterval(() => add(), 1000);') },
      { 'app.js': line("const button = document.querySelector('#add');", 'function once(fn) { let done = false; return () => { if (!done) fn(); done = true; }; }', "button.addEventListener('click', once(() => { button.textContent = 'Added'; }));") },
    ],
    flawed: [
      { 'app.js': line("const button = document.querySelector('#add');", "function add() { button.textContent = 'Added'; }", "button.addEventListener('click', add());") },
      { 'app.js': line("function tick() { document.title = 'Tick'; }", 'setInterval(tick(), 1000);') },
      { 'app.js': line("const button = document.querySelector('#add');", "const add = () => { button.textContent = 'Added'; };", 'button.onclick = add();') },
    ],
  },
  {
    rule: 'change-not-shown', about: 'a list in the state that is changed in place', pkg,
    fine: [list("setItems([...items, 'new']);"), list("const next = [...items]; next.push('new'); setItems(next);"), list("const next = items.slice(); next.sort(); setItems(next);"), list("setItems(items.filter((i) => i).sort());"), list('setItems([...items].reverse());')],
    flawed: [list("items.push('new'); setItems(items);"), list("const next = items; next.push('new'); setItems(next);"), list('setItems(items.sort());'), list('items.splice(0, 1); setItems(items);'), list("items.name = 'Ama'; setItems(items);", "{ name: '' }"), list("items[0] = 'new'; setItems(items);")],
  },
  {
    rule: 'old-value-used', about: 'a timer that always sees the first value', pkg,
    fine: [
      effect('useEffect(() => { const t = setInterval(() => setS((s) => s + 1), 1000); return () => clearInterval(t); }, []);', 'const items = []; const [s, setS] = useState(0); console.log(s);'),
      effect('useEffect(() => { const t = setInterval(() => setS(s + 1), 1000); return () => clearInterval(t); }, [s]);', 'const items = []; const [s, setS] = useState(0);'),
    ],
    flawed: effect('useEffect(() => { const t = setInterval(() => setS(s + 1), 1000); return () => clearInterval(t); }, []);', 'const items = []; const [s, setS] = useState(0);'),
  },
  {
    rule: 'old-value-used', about: 'a value that is used right after it was set', pkg,
    fine: [
      list("const next = [...items, 'new']; setItems(next); localStorage.setItem('items', JSON.stringify(next));"),
      list("localStorage.setItem('before', JSON.stringify(items)); setItems([...items, 'new']);"),
      list("setItems([...items, 'new']); console.log(items);"),
      list("setItems([...items, 'new']); fetch('/api/items', { method: 'POST', body: JSON.stringify([...items, 'new']) }).catch(console.error);"),
    ],
    flawed: [
      list("setItems([...items, 'new']); localStorage.setItem('items', JSON.stringify(items));"),
      app("import { useState } from 'react';", 'export default function App({ search }) {', "  const [word, setWord] = useState('');", '  const change = (e) => { setWord(e.target.value); search(word); };', '  return <label>Word <input value={word} onChange={change} /></label>;', '}'),
    ],
  },
  {
    rule: 'endless-loading', about: 'an effect that starts itself again', pkg,
    fine: [
      effect(`useEffect(() => { ${LOAD}.then(setItems).catch(console.error); }, []);`),
      effect('useEffect(() => { document.title = `${items.length} items`; });'),
      effect(`useEffect(() => { if (items.length) return; ${LOAD}.then(setItems).catch(console.error); }, [items]);`),
      effect(`useEffect(() => { ${LOAD}.then((all) => setItems(all.slice(0, page))).catch(console.error); }, [page]);`, 'const [items, setItems] = useState([]); const [page, setPage] = useState(1); console.log(setPage);'),
    ],
    flawed: [
      effect(`useEffect(() => { ${LOAD}.then(setItems).catch(console.error); });`),
      effect(`useEffect(() => { ${LOAD}.then(setItems).catch(console.error); }, [items]);`),
      effect(`const load = async () => { const r = await fetch('/api/items'); if (r.ok) setItems(await r.json()); }; useEffect(() => { load(); });`),
      effect('useEffect(() => { setItems([...items, 1]); }, [items]);'),
    ],
  },
  {
    rule: 'endless-loading', about: 'a state that is set while the page is drawn', pkg,
    fine: [
      app("import { useState } from 'react';", 'export default function App({ items }) {', '  const [before, setBefore] = useState(items);', '  if (before !== items) setBefore(items);', '  return <p>{before.length}</p>;', '}'),
      app("import { useState } from 'react';", 'export default function App({ items }) {', '  const [count, setCount] = useState(0);', '  const again = () => { setCount(items.length); };', '  return <button onClick={again}>{count}</button>;', '}'),
    ],
    flawed: app("import { useState } from 'react';", 'export default function App({ items }) {', '  const [count, setCount] = useState(0);', '  setCount(items.length);', '  return <p>{count}</p>;', '}'),
  },
  {
    rule: 'fields-lost', about: 'a form whose fields empty each other', pkg,
    fine: [person('setForm({ ...form, [e.target.name]: e.target.value })'), person('setForm((old) => ({ ...old, [e.target.name]: e.target.value }))'), person('setForm({ [e.target.name]: e.target.value })', "{ name: '' }"), person('setForm({ name: e.target.value, email: form.email })')],
    flawed: [person('setForm({ [e.target.name]: e.target.value })'), person('setForm({ name: e.target.value })'), person('setForm(() => ({ [e.target.name]: e.target.value }))')],
  },
  {
    rule: 'field-frozen', about: 'a field with a value that nobody can change', pkg,
    fine: [field('value={name} onChange={(e) => setName(e.target.value)}'), field('value={name} readOnly'), field('defaultValue={name}'), field('value={name} {...rest}'), field('type="submit" value={name}'), field('type="radio" value="a" name="b"'), field('value={name} disabled')],
    flawed: [field('value={name}'), field('value=""'), field('type="checkbox" checked={Boolean(name)}')],
  },
  {
    rule: 'shows-zero', about: 'a 0 that appears on the page', pkg,
    fine: [show('items.length > 0 && <p>There are some</p>'), show('isOpen && <p>Open</p>'), show('Boolean(items.length) && <p>There are some</p>'), show('items.length ? <p>There are some</p> : null')],
    flawed: [show('items.length && <p>There are some</p>'), show('count && <p>There are some</p>')],
  },
  {
    rule: 'page-reloads', about: 'a form that loads the page again', pkg,
    fine: [
      form('const save = (e) => { e.preventDefault(); onSave(name); };'), form('const save = (event) => { event.preventDefault(); onSave(name); };'), form('const save = (e) => onSave(e, name);'),
      form('', 'onSubmit={handleSubmit(onSave)}'), form('', 'onSubmit={handleSubmit}'), form('const save = () => onSave(name);', 'action="/save" method="post" onSubmit={save}'), form('', 'onSubmit={(e) => { e.preventDefault(); onSave(name); }}'), form('', 'action={() => onSave(name)}'),
    ],
    flawed: [form('const save = () => { onSave(name); };'), form("const save = async () => { await fetch('/api/names', { method: 'POST', body: new URLSearchParams({ name }) }); };"), form('', 'onSubmit={() => onSave(name)}'), form('function save(e) { onSave(name); return false; }')],
  },
  {
    rule: 'random-key', about: 'keys that change each time', pkg,
    fine: [show('items.map((i) => <p key={i.id}>{i.name}</p>)'), show('items.map((i) => <p key={`${i.id}-${i.name}`}>{i.name}</p>)'), show('items.map((i) => <p key={i.id || Math.random()}>{i.name}</p>)')],
    flawed: [show('items.map((i) => <p key={Math.random()}>{i.name}</p>)'), show('items.map((i) => <p key={crypto.randomUUID()}>{i.name}</p>)'), show('items.map((i) => <p key={`${i.id}${Date.now()}`}>{i.name}</p>)')],
  },
  {
    rule: 'wrong-attribute', about: 'names from HTML that React does not know', pkg,
    fine: [app('export default function App({ save }) {', '  return <label className="box" htmlFor="name" onClick={save}>Name</label>;', '}'), { ...app("import '@material/web/button/filled-button.js';", 'export default function App() {', '  return <md-filled-button class="box">Go</md-filled-button>;', '}') }],
    flawed: [app('export default function App() {', '  return <div class="box"><h1>Hello</h1></div>;', '}'), app('export default function App() {', '  return <label for="name">Name</label>;', '}'), app('export default function App({ save }) {', '  return <button onclick={save}>Save</button>;', '}')],
  },
  {
    rule: 'broken-logic', about: 'a component whose name begins with a small letter', pkg,
    fine: app('function Card() { return <p>Card</p>; }', 'const parts = { card: Card };', 'export default function App() {', '  return <div><Card /><parts.card /></div>;', '}'),
    flawed: app('function card() { return <p>Card</p>; }', 'export default function App() {', '  return <div><card /></div>;', '}'),
  },
]);

// What stops the page with an error.
cases([
  {
    rule: 'will-crash', about: 'a list that is not there yet when the page is drawn for the first time', pkg,
    fine: [
      effect(`useEffect(() => { ${LOAD}.then(setItems).catch(console.error); }, []);`),
      effect(`useEffect(() => { ${LOAD}.then(setItems).catch(console.error); }, []); if (!items) return <p>Loading…</p>;`, 'const [items, setItems] = useState();'),
      { 'src/App.jsx': line("import { useEffect, useState } from 'react';", 'export default function App() {', '  const [items, setItems] = useState(null);', `  useEffect(() => { ${LOAD}.then(setItems).catch(console.error); }, []);`, '  return <ul>{items && items.map((i) => <li key={i.id}>{i.name}</li>)}{items?.length}</ul>;', '}') },
      { 'src/App.jsx': line("import { useEffect, useState } from 'react';", 'export default function App() {', '  const [items, setItems] = useState();', '  const [isLoading, setLoading] = useState(true);', `  useEffect(() => { ${LOAD}.then((all) => { setItems(all); setLoading(false); }).catch(console.error); }, []);`, '  return isLoading ? <p>Loading…</p> : <ul>{items.map((i) => <li key={i.id}>{i.name}</li>)}</ul>;', '}') },
    ],
    flawed: [
      effect(`useEffect(() => { ${LOAD}.then(setItems).catch(console.error); }, []);`, 'const [items, setItems] = useState();'),
      effect(`useEffect(() => { ${LOAD}.then(setItems).catch(console.error); }, []);`, 'const [items, setItems] = useState(null);'),
      effect(`useEffect(() => { ${LOAD}.then(setItems).catch(console.error); }, []);`, 'const [items, setItems] = useState({});'),
    ],
  },
  {
    rule: 'will-crash', about: 'the browser store is empty on the first visit', pkg,
    fine: [
      app('const read = () => { try { return JSON.parse(localStorage.getItem("cart")) ?? []; } catch { return []; } };', 'export default function App() {', '  const cart = read();', '  return <ul>{cart.map((i) => <li key={i.id}>{i.name}</li>)}</ul>;', '}'),
      app('export default function App() {', "  const cart = JSON.parse(localStorage.getItem('cart')) || [];", '  return <ul>{cart.map((i) => <li key={i.id}>{i.name}</li>)}</ul>;', '}'),
      app('export default function App() {', "  const cart = JSON.parse(localStorage.getItem('cart') || '[]');", '  return <ul>{cart.map((i) => <li key={i.id}>{i.name}</li>)}</ul>;', '}'),
      app('export default function App() {', "  const cart = JSON.parse(localStorage.getItem('cart'));", '  return <ul>{cart?.map((i) => <li key={i.id}>{i.name}</li>)}</ul>;', '}'),
      app('export default function App() {', "  const cart = JSON.parse(localStorage.getItem('cart'));", '  if (!cart) return <p>Your cart is empty.</p>;', '  return <ul>{cart.map((i) => <li key={i.id}>{i.name}</li>)}</ul>;', '}'),
    ],
    flawed: [
      app("import { useState } from 'react';", 'export default function App() {', "  const [cart] = useState(JSON.parse(localStorage.getItem('cart')));", '  return <ul>{cart.map((i) => <li key={i.id}>{i.name}</li>)}</ul>;', '}'),
      app('export default function App() {', "  const cart = JSON.parse(localStorage.getItem('cart'));", '  return <ul>{cart.map((i) => <li key={i.id}>{i.name}</li>)}</ul>;', '}'),
      { 'cart.js': line("const cart = JSON.parse(localStorage.getItem('cart'));", "document.querySelector('#add').addEventListener('click', () => { cart.push('pen'); localStorage.setItem('cart', JSON.stringify(cart)); });") },
    ],
  },
  {
    rule: 'will-crash', about: 'a style that is written as a text', pkg,
    fine: app('export default function App() {', "  return <p style={{ color: 'red' }}>Hello</p>;", '}'),
    flawed: app('export default function App() {', '  return <p style="color: red">Hello</p>;', '}'),
  },
  {
    rule: 'missing-await', about: 'an answer that is read before it has arrived', pkg: { ...pkg, axios: '^1.7.0' },
    fine: [
      effect("useEffect(() => { axios.get('/api/items').then((res) => setItems(res.data)).catch(console.error); }, []);"),
      { 'src/load.js': line("import axios from 'axios';", 'export async function load() {', "  const res = await axios.get('/api/items');", '  return res.data;', '}', 'export async function both() {', "  const first = axios.get('/api/a');", "  const second = axios.get('/api/b');", '  return Promise.all([first, second]);', '}', "export const start = () => { const all = load(); return all.then((list) => list.length); };") },
    ],
    flawed: [
      { 'src/load.js': line("import axios from 'axios';", 'export function load(show) {', "  const res = axios.get('/api/items');", '  show(res.data);', '}') },
      app("async function load() { const r = await fetch('/api/items'); if (!r.ok) return []; return r.json(); }", 'export default function App() {', '  const items = load();', '  return <ul>{items.map((i) => <li key={i.id}>{i.name}</li>)}</ul>;', '}'),
    ],
  },
  {
    rule: 'broken-link', about: 'a link to a page that no route shows', pkg: { ...pkg, 'react-router-dom': '^7.0.0' },
    fine: app("import { BrowserRouter, Link, Route, Routes } from 'react-router-dom';", 'export default function App() {', '  return <BrowserRouter><Link to="/about">About</Link><Routes><Route path="/" element={<h1>Home</h1>} /><Route path="/about" element={<h1>About</h1>} /><Route path="*" element={<p>This page does not exist.</p>} /></Routes></BrowserRouter>;', '}'),
    flawed: app("import { BrowserRouter, Link, Route, Routes } from 'react-router-dom';", 'export default function App() {', '  return <BrowserRouter><Link to="/abuot">About</Link><Routes><Route path="/" element={<h1>Home</h1>} /><Route path="/about" element={<h1>About</h1>} /><Route path="*" element={<p>This page does not exist.</p>} /></Routes></BrowserRouter>;', '}'),
  },
]);

// What a form hands over.
cases([
  {
    rule: 'body-not-read', about: 'a request whose content the server cannot read', pkg,
    fine: [
      form("const save = async (e) => { e.preventDefault(); await fetch('/api/names', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name }) }); };"),
      form("const save = async (e) => { e.preventDefault(); const data = new FormData(e.target); await fetch('/api/names', { method: 'POST', body: data }); };"),
    ],
    flawed: [
      form("const save = async (e) => { e.preventDefault(); const data = { name }; await fetch('/api/names', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: data }); };"),
      form("const save = async (e) => { e.preventDefault(); await fetch('/api/names', { method: 'POST', body: { name } }); };"),
      { ...form("const save = async (e) => { e.preventDefault(); await fetch('/api/names', { method: 'POST', body: JSON.stringify({ name }) }); };"), 'server.js': line("import express from 'express';", 'const app = express();', 'app.use(express.json());', "app.post('/api/names', (req, res) => res.json({ saved: req.body.name }));", 'app.listen(process.env.PORT);') },
    ],
  },
  {
    rule: 'text-joined', about: 'a number that is joined with what somebody typed', pkg,
    fine: [
      app("import { useState } from 'react';", 'export default function App() {', '  const [total, setTotal] = useState(0);', '  return <label>Amount <input type="number" onChange={(e) => setTotal(total + Number(e.target.value))} /> {total}</label>;', '}'),
      app("import { useState } from 'react';", 'export default function App() {', "  const [text, setText] = useState('');", '  return <label>Text <input onChange={(e) => setText(text + e.target.value)} /> {text}</label>;', '}'),
    ],
    flawed: app("import { useState } from 'react';", 'export default function App() {', '  const [total, setTotal] = useState(0);', '  return <label>Amount <input type="number" onChange={(e) => setTotal(total + e.target.value)} /> {total}</label>;', '}'),
  },
  {
    rule: 'broken-logic', about: 'a handler that keeps the event instead of the text', pkg,
    fine: [form('const save = (e) => { e.preventDefault(); onSave(name); };'), app("import { useState } from 'react';", "import Select from './Select.jsx';", 'export default function App() {', "  const [name, setName] = useState('');", '  return <Select value={name} onChange={setName} />;', '}')],
    flawed: [
      app("import { useState } from 'react';", 'export default function App() {', "  const [name, setName] = useState('');", '  return <label>Name <input value={name} onChange={setName} /></label>;', '}'),
      app("import { useState } from 'react';", 'export default function App() {', "  const [name, setName] = useState('');", '  return <label>Name <input value={name} onChange={(e) => setName(e.value)} /></label>;', '}'),
    ],
  },
]);
