// A value that is used before the line has run that makes it, in JavaScript and TypeScript.
import { cases, line } from './pairs.js';

const react = (...lines) => ({ 'src/App.jsx': line("import { useCallback, useEffect, useMemo, useState } from 'react';", ...lines) });

cases([
  {
    rule: 'will-crash', about: 'JavaScript, a value is used before the line that makes it', pkg: { react: '19.0.0' }, sure: true,
    fine: [
      { 'app.js': line("const button = document.querySelector('#add');", 'start();', '', 'function start() {', "  button.addEventListener('click', () => show(count));", '}', 'function show(n) { button.textContent = n; }', 'let count = 0;') },
      // It only runs later.
      { 'app.js': line("document.addEventListener('DOMContentLoaded', start);", 'setTimeout(() => console.log(total), 10);', 'const total = 5;', 'const names = [];', 'function start() { names.push(total); }') },
      { 'app.js': line('async function start() {', '  await wait();', '  console.log(total);', '}', 'start();', 'const wait = null;'.replace('const wait = null;', 'function wait() { return new Promise((done) => setTimeout(done, 5)); }'), 'const total = 5;') },
      // The caller decides whether it gets there.
      { 'app.js': line('function log(text, isLoud) {', '  if (isLoud) text = shout(text);', '  console.log(text);', '}', "log('Hello', false);", 'const shout = (t) => t.toUpperCase();', "log('Hello', true);") },
      // Every "new" fills the fields, and the first one comes later.
      { 'store.js': line('class Store {', '  items = [...START];', '  add(x) { this.items.push(x); }', '}', "const START = ['tea'];", 'export const store = new Store();') },
      { 'app.js': line('export { total };', 'const total = 5;') },
      { 'src/pick.component.ts': line("import { Component } from '@angular/core';", "import { NG_VALUE_ACCESSOR } from '@angular/forms';", '', '@Component({', "  selector: 'app-pick', template: '<p>Pick</p>',", '  providers: [{ provide: NG_VALUE_ACCESSOR, useExisting: PickComponent, multi: true }],', '})', 'export class PickComponent {}') },
      { 'app.js': line('for (const x of [1, 2]) console.log(x);', 'const x = 5;', 'console.log(x);') },
      // var gives "undefined" here, and that is asked for.
      { 'app.js': line('function start() { if (!cache) cache = {}; return cache; }', 'start();', 'var cache;') },
      react('export default function App() {', '  const [items, setItems] = useState([]);', '  useEffect(() => { load(); }, []);', "  const load = async () => setItems(await (await fetch('/api')).json());", '  return <ul>{items.map((i) => <Row key={i.id} item={i} />)}</ul>;', '}', 'const Row = ({ item }) => <li>{item.name}</li>;'),
    ],
    flawed: [
      { 'app.js': line('start();', "const button = document.querySelector('#add');", '', 'function start() {', "  button.addEventListener('click', () => alert('Hello'));", '}') },
      { 'app.js': line('console.log(total);', 'const total = 5;') },
      { 'shop.js': line('class Dog extends Animal {', '  speak() { return "Woof"; }', '}', 'class Animal {', '  walk() { return 1; }', '}', 'export { Dog };') },
      { 'shop.js': line('class Shop {', '  constructor() { this.items = [...START]; }', '}', 'export const shop = new Shop();', "const START = ['tea'];") },
      { 'app.js': line('render();', 'let items = [];', '', 'function render() { draw(); }', 'function draw() { document.body.textContent = items.length; }') },
      { 'app.js': line('start();', 'var names = [];', '', "function start() { names.push('Ama'); }") },
      { 'app.js': line('start();', "var start = function () { document.title = 'Hello'; };") },
      { 'src/main.jsx': line("import { createRoot } from 'react-dom/client';", "createRoot(document.getElementById('root')).render(<App />);", 'const App = () => <main>Hello</main>;') },
      { 'src/App.jsx': line('export default App;', 'const App = () => <main>Hello</main>;') },
      // The list behind the function is read right away.
      react('export default function App() {', '  const [items, setItems] = useState([]);', '  useEffect(() => { load(); }, [load]);', "  const load = useCallback(async () => setItems(await (await fetch('/api')).json()), []);", '  return <p>{items.length}</p>;', '}'),
    ],
  },
]);
