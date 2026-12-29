// Slips that the author never sees: they show on another computer, in another part of the world, or when somebody makes a mistake.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import lists from '../src/checks/packages/lists.js';
import { makeProject, runCheck } from './helpers.js';
import { cases, line, look } from './pairs.js';

const page = (script, body = '<div class="message">Saved</div><form id="orders"><input name="amount" aria-label="Amount"><button>Send</button></form>') => ({
  'index.html': `<!doctype html><html lang="en"><head><title>Orders of the shop</title></head><body><h1>Orders</h1>${body}<script src="https://code.jquery.com/jquery-3.7.1.min.js"></script><script src="orders.js"></script></body></html>`,
  'orders.js': line(...script),
});
const onSubmit = (...rows) => page(["$('#orders').submit(function (e) {", '  e.preventDefault();', ...rows, '});']);
const send = "  $.ajax({ url: '/orders', method: 'POST', data: $(this).serialize() });";

cases([
  {
    rule: 'loop-check-ignored', about: 'return false in each() does not stop the sending', sure: true,
    flawed: [
      onSubmit("  $('.row').each(function () {", "    if (!$(this).find('input').val()) {", "      alert('Please fill in every row');", '      return false;', '    }', '  });', send),
      { 'src/cart.js': line("import axios from 'axios';", 'export function order(items) {', '  items.forEach((item) => {', '    if (item.count < 1) {', "      toast.error('Choose at least one');", '      return;', '    }', '  });', "  return axios.post('/api/orders', { items });", '}') },
    ],
    fine: [
      onSubmit('  let isComplete = true;', "  $('.row').each(function () {", "    if (!$(this).find('input').val()) {", "      alert('Please fill in every row');", '      isComplete = false;', '      return false;', '    }', '  });', '  if (!isComplete) return;', send),
      onSubmit("  for (const row of document.querySelectorAll('.row')) {", "    if (!row.querySelector('input').value) {", "      alert('Please fill in every row');", '      return;', '    }', '  }', send),
      // The message is only about this one entry, and the others are shown.
      { 'src/files.js': line('export function show(files) {', '  files.forEach((file) => {', '    if (file.size > 1e6) {', "      toast.error('This one is too large');", '      return;', '    }', '    add(file);', '  });', '  redraw();', '}', 'function add() {}', 'function redraw() {}') },
    ],
  },
  {
    rule: 'will-crash', about: 'the dot in front of the class is missing',
    flawed: [page(["$('body').find('message').remove();"]), page(["document.querySelector('message')?.remove();"]), page(["$('orders').on('submit', () => alert('Thank you'));"])],
    fine: [
      page(["$('body').find('.message').remove();", "$('form').find('button').hide();", "$('#orders').on('submit', () => alert('Thank you'));"]),
      page(["document.querySelector('message-box')?.remove();"], '<message-box class="message-box">Saved</message-box>'),
      page(["const $ = (id) => document.getElementById(id);", "$('orders').addEventListener('submit', () => alert('Thank you'));"]),
      page(["const found = ['message', 'order'].find((m) => m === 'message');", 'console.log(found);']),
    ],
  },
  {
    rule: 'today-in-world-time', about: 'the date of today', sure: true,
    flawed: [
      page(["document.querySelector('[name=amount]').value = new Date().toISOString().split('T')[0];"]),
      page(['const now = new Date();', "document.querySelector('[name=amount]').min = now.toISOString().slice(0, 10);"]),
      page(["document.querySelector('[name=amount]').valueAsDate = new Date();"]),
    ],
    fine: [
      page(["document.querySelector('[name=amount]').value = new Date().toLocaleDateString('en-CA');"]),
      page(["const link = document.createElement('a');", "link.download = `orders-${new Date().toISOString().slice(0, 10)}.csv`;", 'link.click();']),
      page(["const born = new Date('2001-05-04');", "document.querySelector('[name=amount]').value = born.toISOString().split('T')[0];"]),
      { 'server.js': line("import express from 'express';", 'const app = express();', "app.get('/today', (req, res) => res.json({ day: new Date().toISOString().slice(0, 10) }));", 'app.listen(3000);') },
    ],
  },
]);

const react = { react: '19.0.0', 'react-dom': '19.0.0' };
const quiz = (...rows) => ({ 'src/Quiz.jsx': line("import { useEffect, useMemo, useState } from 'react';", 'const shuffle = (list) => [...list].sort(() => Math.random() - 0.5);', 'export default function Quiz({ question, questions }) {', '  const [points, setPoints] = useState(0);', ...rows, '}') });
const choices = (from) => `  return <ul onClick={() => setPoints(points + 1)}>{${from}.map((c) => <li key={c}>{c}</li>)}</ul>;`;
cases([
  {
    rule: 'order-jumps', about: 'choices that are shuffled while the page is drawn', pkg: react, sure: true,
    flawed: [
      quiz(choices('[...question.wrong, question.right].sort(() => Math.random() - 0.5)')),
      quiz('  const list = shuffle([...question.wrong, question.right]);', choices('list')),
      quiz('  return <div onClick={() => setPoints(points + 1)}>{questions.map((q) => <ul key={q.id}>{shuffle(q.choices).map((c) => <li key={c}>{c}</li>)}</ul>)}</div>;'),
    ],
    fine: [
      quiz('  const list = useMemo(() => shuffle([...question.wrong, question.right]), [question]);', choices('list')),
      quiz('  const [list, setList] = useState([]);', '  useEffect(() => { setList(shuffle(question.choices)); }, [question]);', choices('list')),
      quiz('  const [list] = useState(shuffle(question.choices));', choices('list')),
      quiz('  const again = () => { const list = shuffle(question.choices); console.log(list); };', '  return <button onClick={again}>{points}</button>;'),
      // Nothing on it ever changes.
      { 'src/Quotes.jsx': line('export default function Quotes({ quotes }) {', '  return <ul>{quotes.sort(() => Math.random() - 0.5).map((q) => <li key={q}>{q}</li>)}</ul>;', '}') },
    ],
  },
  {
    rule: 'signs-not-decoded', about: 'questions from the Open Trivia Database', pkg: react,
    flawed: [
      { 'src/Quiz.jsx': line("import { useEffect, useState } from 'react';", 'export default function Quiz() {', '  const [list, setList] = useState([]);', '  useEffect(() => {', "    fetch('https://opentdb.com/api.php?amount=10').then((r) => r.json()).then((d) => setList(d.results));", '  }, []);', '  return <ol>{list.map((q) => <li key={q.question}>{q.question}</li>)}</ol>;', '}') },
      { 'src/api.js': line("import axios from 'axios';", "export default axios.create({ baseURL: 'https://opentdb.com/' });") },
    ],
    fine: [
      { 'src/api.js': line("import he from 'he';", "export const load = () => fetch('https://opentdb.com/api.php?amount=10').then((r) => r.json()).then((d) => d.results.map((q) => ({ ...q, question: he.decode(q.question) })));") },
      { 'src/api.js': line("export const load = () => fetch('https://opentdb.com/api.php?amount=10&encode=url3986').then((r) => r.json());") },
      { 'src/api.js': line("export const kinds = () => fetch('https://opentdb.com/api_category.php').then((r) => r.json());") },
    ],
  },
]);

const flask = (...rows) => ({ 'requirements.txt': 'Flask==3.1.0\nFlask-SQLAlchemy==3.1.1\n', 'app.py': line('from flask import Flask', 'from flask_sqlalchemy import SQLAlchemy', '', 'app = Flask(__name__)', 'db = SQLAlchemy(app)', '', 'class Order(db.Model):', '    id = db.Column(db.Integer, primary_key=True)', '', ...rows) });
const atHome = ["if __name__ == '__main__':", '    with app.app_context():', '        db.create_all()', '    app.run()'];
const sqlite = (...rows) => ({ 'requirements.txt': 'Flask==3.1.0\n', 'database.py': line('import sqlite3', '', 'def init_db():', "    conn = sqlite3.connect('shop.db')", "    conn.execute('CREATE TABLE IF NOT EXISTS orders (id INTEGER PRIMARY KEY)')", '    conn.close()'), 'app.py': line('from flask import Flask', 'from database import init_db', '', 'app = Flask(__name__)', '', ...rows) });
cases([
  {
    rule: 'no-database-setup', about: 'the tables are only made by "python app.py"',
    flawed: [flask(...atHome), sqlite("if __name__ == '__main__':", '    init_db()', '    app.run()')],
    fine: [
      flask('with app.app_context():', '    db.create_all()', '', "if __name__ == '__main__':", '    app.run()'),
      sqlite('init_db()', '', "if __name__ == '__main__':", '    app.run()'),
      flask('@app.cli.command("init-db")', 'def init_db():', '    db.create_all()', '', ...atHome),
      { ...flask(...atHome), 'migrations/env.py': 'from alembic import context\n' },
      { ...flask(...atHome), Dockerfile: 'FROM python:3.13-slim\nCOPY . .\nUSER app\nCMD ["python", "app.py"]\n', Procfile: 'web: python app.py\n' },
      // A program of its own that only makes the tables
      { 'requirements.txt': 'SQLAlchemy==2.0.36\n', 'make_tables.py': line('from models import Base, engine', '', "if __name__ == '__main__':", '    Base.metadata.create_all(engine)'), 'models.py': line('from sqlalchemy import create_engine', 'from sqlalchemy.orm import declarative_base', '', "engine = create_engine('sqlite:///shop.db')", 'Base = declarative_base()') },
    ],
  },
]);

const app = (own, packages, more = {}) => ({
  'package.json': JSON.stringify({ name: 'shop', dependencies: own, ...more }, null, 2),
  'package-lock.json': JSON.stringify({ name: 'shop', lockfileVersion: 3, packages: { '': { name: 'shop', dependencies: own }, ...packages } }, null, 2),
});
const old = { 'node_modules/react': { version: '18.3.1' }, 'node_modules/react-select': { version: '3.2.0', peerDependencies: { react: '^16.8.0 || ^17.0.0' } } };
const own = { react: '^18.2.0', 'react-select': '^3.2.0' };
const conflicts = async (files) => (await runCheck(lists, makeProject(files, { pkg: null }))).filter((h) => h.rule === 'packages-do-not-fit');

test('packages that need another version of a package than the app has', async () => {
  const [hit, ...more] = await conflicts(app(own, old));
  assert.deepEqual(more, []);
  assert.equal(hit.note, 'react-select 3.2.0 needs react ^16.8.0 || ^17.0.0, and the app has 18.3.1');
  assert.equal(hit.file, 'package.json');
  assert.equal(hit.severity, undefined);
  // It fits, or somebody told npm what to do.
  assert.deepEqual(await conflicts(app({ ...own, react: '^17.0.2' }, { ...old, 'node_modules/react': { version: '17.0.2' } })), []);
  assert.deepEqual(await conflicts({ ...app(own, old), '.npmrc': 'legacy-peer-deps=true\n' }), []);
  assert.deepEqual(await conflicts(app(own, old, { overrides: { 'react-select': { react: '^18.2.0' } } })), []);
  // Only a warning when it is not the app itself that asks for both
  assert.deepEqual(await conflicts(app({ react: '^18.2.0' }, old)), []);
  // Yarn goes on.
  const { 'package.json': list } = app(own, old);
  assert.deepEqual(await conflicts({ 'package.json': list, 'yarn.lock': '# yarn lockfile v1\n\nreact@^18.2.0:\n  version "18.3.1"\n' }), []);
});

test('a guide that names the switch makes it a small flaw', async () => {
  const [hit] = await conflicts({ ...app(own, old), 'README.md': 'Run `npm install --legacy-peer-deps`.\n' });
  assert.equal(hit.severity, 'low');
});

test('one finding for each script about the day of today', async () => {
  const { hits } = await look(page(['const a = new Date().toISOString().slice(0, 10);', 'const b = new Date().toISOString().slice(0, 10);', "document.querySelector('[name=amount]').value = a > b ? a : b;"]));
  assert.equal(hits.filter((h) => h.rule === 'today-in-world-time').length, 1);
});
