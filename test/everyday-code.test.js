// Mistakes in the code of first apps that testers find when they use the app: nothing happens, nothing is said, or the wrong thing shows.
import { cases, line } from './pairs.js';

const react = { react: '19.0.0', 'react-dom': '19.0.0' };
const vite = { ...react, vite: '6.0.0', '@vitejs/plugin-react': '4.0.0' };
const cra = { ...react, 'react-scripts': '5.0.1' };
const next = { ...react, next: '16.0.0' };
const node = { express: '5.1.0', mongoose: '9.0.0' };
const start = { 'index.html': '<!doctype html><html lang="en"><head><title>Shop</title></head><body><div id="root"></div><script type="module" src="/src/main.jsx"></script></body></html>\n', 'src/main.jsx': "import { createRoot } from 'react-dom/client';\nimport App from './App';\ncreateRoot(document.getElementById('root')).render(<App />);\n" };
const app = (...rows) => ({ ...start, 'src/App.jsx': line(...rows) });
const list = (body, before = '', imports = "import { useEffect, useState } from 'react';") => app(imports, 'export default function App() {', '  const [posts, setPosts] = useState([]);', before, "  useEffect(() => { fetch('/api/posts').then((r) => { if (!r.ok) throw new Error('no'); return r.json(); }).then(setPosts).catch(console.error); }, []);", `  return <main>${body}<ul>{posts.map((p) => <li key={p.id}>{p.title}</li>)}</ul></main>;`, '}');
const form = (body, before = '') => app("import { useState } from 'react';", "import axios from 'axios';", 'export default function App() {', "  const [name, setName] = useState('');", '  const [error, setError] = useState(null);', before, '  const save = async (e) => {', '    e.preventDefault();', body, '  };', '  return <form onSubmit={save}><label>Name <input value={name} onChange={(e) => setName(e.target.value)} /></label><button>Save</button><p>{error}</p></form>;', '}');
const models = {
  'models/Exam.js': line("const mongoose = require('mongoose');", "module.exports = mongoose.model('Exam', new mongoose.Schema({ title: String }));"),
  'models/Question.js': line("const mongoose = require('mongoose');", "module.exports = mongoose.model('Question', new mongoose.Schema({ text: String, exam: { type: mongoose.Schema.Types.ObjectId, ref: 'Exam', required: true } }));"),
};
const exams = (...rows) => ({ ...models, 'routes/exams.js': line("const router = require('express').Router();", "const { admin } = require('../middleware/auth');", "const Exam = require('../models/Exam');", "const Question = require('../models/Question');", "router.get('/:id/questions', admin, async (req, res) => { res.json(await Question.find({ exam: req.params.id })); });", ...rows, 'module.exports = router;'), 'middleware/auth.js': 'exports.admin = (req, res, next) => (req.session.user?.isAdmin ? next() : res.sendStatus(403));\n' });
const rules = (...rows) => ({ 'firestore.rules': line("rules_version = '2';", 'service cloud.firestore {', '  match /databases/{database}/documents {', ...rows, '  }', '}') });
const php = (more) => ({ 'config.php': "<?php\n$db = new mysqli('localhost', 'root', getenv('DB_PASS'), 'school');\n", 'index.php': '<?php require "config.php"; ?><h1>School</h1><a href="login.php">Log in</a>\n', ...more });
const login = "<?php\nsession_start();\nrequire 'config.php';\nif ($_SERVER['REQUEST_METHOD'] === 'POST') {\n  $s = $db->prepare('SELECT id, password FROM admins WHERE username = ?');\n  $s->bind_param('s', $_POST['username']);\n  $s->execute();\n  $row = $s->get_result()->fetch_assoc();\n  if ($row && password_verify($_POST['password'], $row['password'])) { $_SESSION['id'] = $row['id']; header('Location: index.php'); exit; }\n}\n?>\n<form method=\"post\"><label>Name <input name=\"username\"></label><label>Password <input type=\"password\" name=\"password\"></label><button>Log in</button></form>\n";
const table = 'CREATE TABLE admins (\n  id INT AUTO_INCREMENT PRIMARY KEY,\n  username VARCHAR(50) NOT NULL UNIQUE,\n  password VARCHAR(255) NOT NULL\n);\n';

cases([
  {
    rule: 'setting-not-in-browser', about: 'settings that a browser never gets', pkg: vite,
    fine: [
      app('export default () => <a href={import.meta.env.VITE_API_URL}>Hello</a>;'),
      { ...app('export default () => <p>Hello</p>;'), 'vite.config.js': "import { defineConfig } from 'vite';\nexport default defineConfig({ define: { 'process.env.API_URL': JSON.stringify(process.env.API_URL) } });\n", 'src/api.js': 'export const url = process.env.API_URL;\n' },
      { ...app('export default () => <p>Hello</p>;'), 'server/index.js': "const app = require('express')();\napp.listen(process.env.PORT);\n" },
      app("export default () => <p>{import.meta.env.MODE}{import.meta.env.DEV ? 'x' : 'y'}{import.meta.env.BASE_URL}</p>;"),
      { ...app('export default () => <p>Hello</p>;'), 'vite.config.js': "export default { envPrefix: ['VITE_', 'APP_'] };\n", 'src/api.js': 'export const url = import.meta.env.APP_URL;\n' },
    ],
    flawed: [
      app('export default () => <a href={process.env.API_URL}>Hello</a>;'),
      app('export default () => <a href={process.env.REACT_APP_API_URL}>Hello</a>;'),
      app('export default () => <a href={import.meta.env.API_URL}>Hello</a>;'),
    ],
  },
  {
    rule: 'setting-not-in-browser', about: 'settings in Create React App', pkg: cra,
    fine: [app('export default () => <a href={process.env.REACT_APP_API_URL}>{process.env.NODE_ENV}{process.env.PUBLIC_URL}</a>;')],
    flawed: [app('export default () => <a href={process.env.API_URL}>Hello</a>;')],
  },
  {
    rule: 'setting-not-in-browser', about: 'settings in Next.js', pkg: next,
    fine: [
      { 'app/page.jsx': 'export default function Page() { return <a href={process.env.API_URL}>Hello</a>; }\n' },
      { 'app/page.jsx': "'use client';\nexport default function Page() { return <a href={process.env.NEXT_PUBLIC_API_URL}>Hello</a>; }\n" },
    ],
    flawed: [{ 'app/page.jsx': "'use client';\nexport default function Page() { return <a href={process.env.API_URL}>Hello</a>; }\n" }],
  },
  {
    rule: 'setting-not-in-browser', about: 'an app in Next.js that packs one script with Vite', pkg: { ...next, vite: '6.0.0' },
    fine: [
      { 'app/page.jsx': 'export default function Page() { return <a href={process.env.API_URL}>Hello</a>; }\n', 'src/app/Menu.jsx': 'export const Menu = () => <a href={process.env.API_URL}>Hello</a>;\n' },
      { 'app/page.jsx': "'use client';\nexport default function Page() { return <a href={process.env.API_URL}>Hello</a>; }\n", 'next.config.mjs': "const API_URL = process.env.API_URL;\nexport default { env: { API_URL } };\n" },
    ],
    flawed: [{ 'app/page.jsx': "'use client';\nexport default function Page() { return <a href={process.env.API_URL}>Hello</a>; }\n" }],
  },
  {
    rule: 'failure-not-shown', about: 'nobody hears that saving failed', pkg: { ...vite, axios: '1.7.0' },
    fine: [
      form("    try { await axios.post('/api/names', { name }); setName(''); } catch { setError('It could not be saved.'); }"),
      form("    await axios.post('/api/names', { name }).catch(() => setError('It could not be saved.'));"),
      { ...form("    await axios.post('/api/names', { name });\n    setName('');"), 'src/api.js': "import axios from 'axios';\naxios.interceptors.response.use((r) => r, (error) => { alert(error.message); return Promise.reject(error); });\n" },
      { ...form("    await saveName(name);\n    setName('');", "  const saveName = (n) => window.store.set('name', n);") },
      form("    try {\n      await axios.post('/api/names', { name });\n      try { await axios.post('/api/index', { name }); } catch (e) { console.error(e); }\n      setName('');\n    } catch { setError('It could not be saved.'); }"),
    ],
    flawed: [
      form("    await axios.post('/api/names', { name });\n    setName('');"),
      form("    try { await axios.post('/api/names', { name }); setName(''); } catch (e) { console.log(e); }"),
    ],
  },
  {
    rule: 'empty-before-loaded', about: 'nothing found, although it is still loading', pkg: vite,
    fine: [
      list('{loading ? <p>Loading…</p> : posts.length === 0 && <p>No posts yet</p>}', '  const [loading] = useState(true);'),
      list(''),
      app("import { useState } from 'react';", 'export default function App() {', '  const [posts, setPosts] = useState([]);', "  return <main>{posts.length === 0 && <p>No posts yet</p>}<button onClick={() => setPosts([...posts, { id: 1 }])}>Add</button></main>;", '}'),
      list('{posts === null ? <p>Loading…</p> : !posts.length && <p>No posts yet</p>}'),
    ],
    flawed: [
      list('{posts.length === 0 && <p>No posts yet</p>}'),
      list('{!posts.length ? <p>Nothing was found.</p> : null}'),
    ],
  },
  {
    rule: 'orphaned-data', about: 'what belongs to a deleted record stays', pkg: node,
    fine: [
      exams("router.delete('/:id', admin, async (req, res) => { await Question.deleteMany({ exam: req.params.id }); await Exam.findByIdAndDelete(req.params.id); res.sendStatus(204); });"),
      { ...exams("router.delete('/:id', admin, async (req, res) => { await Exam.findByIdAndDelete(req.params.id); res.sendStatus(204); });"), 'models/Exam.js': line("const mongoose = require('mongoose');", 'const schema = new mongoose.Schema({ title: String });', "schema.pre('findOneAndDelete', async function () { await mongoose.model('Question').deleteMany({ exam: this.getQuery()._id }); });", "module.exports = mongoose.model('Exam', schema);") },
      exams("router.delete('/:id', admin, async (req, res) => { if (await Question.exists({ exam: req.params.id })) return res.status(409).json({ error: 'There are questions in it' }); await Exam.findByIdAndDelete(req.params.id); res.sendStatus(204); });"),
      exams("router.delete('/:id', admin, async (req, res) => { const exam = await Exam.findOneAndDelete({ _id: req.params.id, questions: 0 }); res.sendStatus(exam ? 204 : 409); });"),
      exams("router.delete('/questions/:id', admin, async (req, res) => { await Question.findByIdAndDelete(req.params.id); res.sendStatus(204); });"),
    ],
    flawed: [exams("router.delete('/:id', admin, async (req, res) => { await Exam.findByIdAndDelete(req.params.id); res.sendStatus(204); });")],
  },
  {
    rule: 'open-upload-preset', about: 'uploads that anybody may send', pkg: vite,
    fine: [app("export default () => <button type=\"button\" onClick={async () => { const { signature } = await (await fetch('/api/sign')).json(); const d = new FormData(); d.append('signature', signature); d.append('upload_preset', 'photos'); await fetch('https://api.cloudinary.com/v1_1/shop/image/upload', { method: 'POST', body: d }); }}>Go</button>;")],
    flawed: [app("export default () => <button type=\"button\" onClick={async () => { const d = new FormData(); d.append('upload_preset', 'photos'); await fetch('https://api.cloudinary.com/v1_1/shop/image/upload', { method: 'POST', body: d }); }}>Go</button>;")],
  },
  {
    rule: 'firebase-open-rules', about: 'everybody who is signed in may do everything',
    fine: [
      rules('    match /users/{userId} {', '      allow read, write: if request.auth != null && request.auth.uid == userId;', '    }'),
      rules('    match /posts/{postId} {', '      allow read: if request.auth != null;', '      allow create: if request.auth.uid == request.resource.data.author;', '      allow update, delete: if request.auth.uid == resource.data.author;', '    }'),
      rules('    match /users/{userId} {', '      allow read: if request.auth != null;', "      allow create: if request.auth.uid == userId && request.resource.data.keys().hasOnly(['uid', 'name', 'photo']);", '    }'),
      rules('    function isOwner(id) { return request.auth != null && request.auth.uid == id; }', '    match /users/{userId} {', '      allow read, write: if isOwner(userId);', '    }'),
    ],
    flawed: [
      rules('    match /{document=**} {', '      allow read, write: if request.auth != null;', '    }'),
      rules('    match /users/{userId} {', '      allow read, write: if request.auth != null;', '    }'),
      { ...rules('    match /users/{userId} {', '      allow read: if request.auth != null;', '      allow write: if request.auth.uid == userId;', '    }'), 'src/signup.js': "import { doc, setDoc } from 'firebase/firestore';\nexport const save = (db, user, name) => setDoc(doc(db, 'users', user.uid), { name, email: user.email });\n" },
      rules('    function signedIn() { return request.auth != null; }', '    match /posts/{postId} {', '      allow read, create, update, delete: if signedIn();', '    }'),
    ],
  },
  {
    rule: 'no-package-list', about: 'packages of Python that nobody lists',
    fine: [
      { 'app.py': 'from flask import Flask\napp = Flask(__name__)\n', 'requirements.txt': 'flask==3.1.0\n' },
      { 'app.py': 'import json\nimport os\nprint(json.dumps(dict(os.environ)))\n' },
      { 'app.py': 'from flask import Flask\napp = Flask(__name__)\n', 'pyproject.toml': '[project]\nname = "shop"\ndependencies = ["flask>=3"]\n' },
      { 'app.py': 'from helpers import greet\ngreet()\n', 'helpers.py': 'def greet():\n    print("Hello")\n' },
      { 'app.py': 'from flask import Flask\napp = Flask(__name__)\n', 'README.md': '# Shop\n\n    pip install flask==3.1.0\n    python app.py\n' },
      { 'app.py': 'from flask import Flask\napp = Flask(__name__)\n', Dockerfile: 'FROM python:3.13\nRUN pip install flask\nCOPY . .\nCMD ["python", "app.py"]\n' },
      // A small helper of an app in another language
      { 'package.json': '{ "name": "shop", "dependencies": { "react": "19.0.0" } }\n', 'src/App.jsx': 'export default () => <p>Hello</p>;\n', 'src/Menu.jsx': 'export const Menu = () => <p>Menu</p>;\n', 'src/Cart.jsx': 'export const Cart = () => <p>Cart</p>;\n', 'assets/fonts/convert.py': 'from fontTools.ttLib import TTFont\nTTFont("a.ttf").save("a.woff2")\n' },
    ],
    flawed: [{ 'app.py': 'from flask import Flask\napp = Flask(__name__)\n' }, { 'manage.py': 'import django\n', 'shop/settings.py': 'DEBUG = False\n' }, { 'app.py': 'from flask import Flask\napp = Flask(__name__)\n', 'README.md': '# Shop\n\n    pip install flask\n    python app.py\n' }],
  },
  {
    rule: 'works-only-in-folder', about: 'addresses that begin with the folder on one computer',
    fine: [
      php({ 'login.php': '<?php header("Location: /index.php"); exit;\n' }),
      php({ 'admin/index.php': '<?php header("Location: /admin/list.php"); exit;\n', 'admin/list.php': '<h1>List</h1>\n' }),
      php({ 'login.php': '<a href="/shop/index.php">Shop</a>\n', '.htaccess': 'RewriteEngine On\nRewriteBase /shop/\n' }),
    ],
    flawed: [php({ 'login.php': '<?php header("Location: /my-school/index.php"); exit;\n' }), php({ 'login.php': '<a href="/student management/index.php">Home</a>\n' })],
  },
  {
    rule: 'nobody-can-log-in', about: 'a login for accounts that nobody can have', sure: true,
    fine: [
      php({ 'login.php': login, 'database.sql': `${table}INSERT INTO admins (username, password) VALUES ('head', '$2y$12$abcdefghijklmnopqrstuuJ8z0Qe5rQm8b5y7VQk4mT9l1cJbUe2');\n` }),
      php({ 'login.php': login, 'database.sql': table, 'register.php': "<?php\nrequire 'config.php';\n$s = $db->prepare('INSERT INTO admins (username, password) VALUES (?, ?)');\n$h = password_hash($_POST['password'], PASSWORD_DEFAULT);\n$s->bind_param('ss', $_POST['username'], $h);\n$s->execute();\n" }),
      php({ 'login.php': login, 'database.sql': table, 'README.md': '# School\n\nRun `INSERT INTO admins (username, password) VALUES (…)` with your own password.\n' }),
    ],
    flawed: [php({ 'login.php': login, 'database.sql': table })],
  },
  {
    rule: 'no-database-setup', about: 'the tables are only on one computer',
    fine: [
      php({ 'login.php': login, 'database.sql': table }),
      php({ 'login.php': login, 'install.php': `<?php require 'config.php'; $db->query("${table.replace(/\n/g, ' ')}");\n` }),
      { 'index.php': '<h1>Hello</h1>\n' },
    ],
    flawed: [php({ 'login.php': login })],
  },
  {
    rule: 'wrong-param', about: 'the name of the folder in Next.js', pkg: next,
    fine: [{ 'app/blog/[slug]/page.jsx': 'export default async function Page({ params }) { const { slug } = await params; return <h1>{slug}</h1>; }\n' }, { 'app/blog/[...slug]/page.jsx': 'export default async function Page({ params }) { const { slug } = await params; return <h1>{slug[0]}</h1>; }\n' }],
    flawed: [
      { 'app/blog/[id]/page.jsx': 'export default async function Page({ params }) { const { slug } = await params; return <h1>{slug}</h1>; }\n' },
      { 'app/school/[school]/page.jsx': 'export default function Page({ params }) { return <h1>{params.slug}</h1>; }\n' },
      { 'app/school/[school]/page.jsx': "'use client';\nimport { useParams } from 'next/navigation';\nexport default function Page() { const { slug } = useParams(); return <h1>{slug}</h1>; }\n" },
    ],
  },
  {
    rule: 'missing-image', about: 'pictures in the settings of Next.js', pkg: next,
    fine: [{ 'app/layout.jsx': "export const metadata = { title: 'Shop', icons: { apple: '/apple.png' }, openGraph: { images: ['/og.png'] } };\nexport default ({ children }) => <html lang=\"en\"><body>{children}</body></html>;\n", 'public/apple.png': 'x', 'public/og.png': 'x' }],
    flawed: [{ 'app/layout.jsx': "export const metadata = { title: 'Shop', icons: { apple: '/apple-touch-icon.png' } };\nexport default ({ children }) => <html lang=\"en\"><body>{children}</body></html>;\n", 'public/og.png': 'x' }, { 'app/layout.jsx': "export const metadata = { title: 'Shop', openGraph: { images: [{ url: '/og-image.png', width: 1200 }] } };\nexport default ({ children }) => <html lang=\"en\"><body>{children}</body></html>;\n", 'public/a.png': 'x' }],
  },
  {
    rule: 'same-canonical', about: 'every page says that it is a copy of the start page', pkg: next,
    fine: [
      { 'app/layout.jsx': "export const metadata = { title: 'Shop' };\nexport default ({ children }) => <html lang=\"en\"><body>{children}</body></html>;\n", 'app/page.jsx': "export const metadata = { alternates: { canonical: '/' } };\nexport default () => <h1>Shop</h1>;\n", 'app/about/page.jsx': 'export default () => <h1>About</h1>;\n' },
      { 'app/layout.jsx': "export const metadata = { title: 'Shop', alternates: { canonical: './' } };\nexport default ({ children }) => <html lang=\"en\"><body>{children}</body></html>;\n", 'app/page.jsx': 'export default () => <h1>Shop</h1>;\n', 'app/about/page.jsx': 'export default () => <h1>About</h1>;\n' },
    ],
    flawed: [{ 'app/layout.jsx': "export const metadata = { title: 'Shop', alternates: { canonical: 'https://shop.example.net' } };\nexport default ({ children }) => <html lang=\"en\"><body>{children}</body></html>;\n", 'app/page.jsx': 'export default () => <h1>Shop</h1>;\n', 'app/about/page.jsx': 'export default () => <h1>About</h1>;\n' }],
  },
  {
    rule: 'development-server', about: 'the server for developers goes online', pkg: node,
    fine: [
      { Dockerfile: 'FROM node:24\nWORKDIR /app\nCOPY . .\nRUN npm ci\nUSER node\nCMD ["npm", "start"]\n' },
      { 'Dockerfile.dev': 'FROM node:24\nWORKDIR /app\nCOPY . .\nCMD ["npm", "run", "dev"]\n' },
      { Dockerfile: 'FROM node:24 AS dev\nCMD ["npm", "run", "dev"]\nFROM node:24\nCOPY . .\nCMD ["node", "server.js"]\n' },
    ],
    flawed: [
      { Dockerfile: 'FROM node:24\nWORKDIR /app\nCOPY . .\nRUN npm ci\nCMD ["npm", "run", "dev"]\n' },
      { Dockerfile: 'FROM python:3.13\nWORKDIR /app\nCOPY . .\nCMD python manage.py runserver 0.0.0.0:8000\n' },
      { Procfile: 'web: flask run --host=0.0.0.0\n', 'app.py': 'from flask import Flask\napp = Flask(__name__)\n', 'requirements.txt': 'flask==3.1.0\n' },
    ],
  },
  {
    rule: 'answer-not-in-options', about: 'questions that nobody can answer', pkg: react,
    fine: [
      { 'src/questions.js': "export const questions = [{ question: 'Which one?', options: ['A pen', 'A cup'], answer: 'A cup' }, { question: 'And now?', options: ['One', 'Two'], answer: 1 }, { question: 'And here?', options: ['One', 'Two'], answer: 'B' }];\n" },
      { 'src/questions.json': '[{"question":"Which one?","options":["A pen","A cup"],"answer":"A pen"}]\n' },
    ],
    flawed: [
      { 'src/questions.js': "export const questions = [{ question: 'Which one?', options: ['A pen', 'A cup'], answer: 'A cap' }, { question: 'Next?', options: ['One', 'Two'], answer: 'Two' }];\n" },
      { 'src/questions.json': '[{"question":"Which one?","options":["A pen","A cup"],"correctAnswer":"A pencil"},{"question":"Next?","options":["One","Two"],"correctAnswer":"Two"}]\n' },
      { 'src/questions.js': "export const questions = [{ question: 'Which one?', options: ['A pen', 'A cup'], correctAnswer: 2 }, { question: 'Next?', options: ['One', 'Two'], correctAnswer: 0 }];\n" },
    ],
  },
  {
    rule: 'broken-logic', about: 'one step too far, and numbers sorted as text', pkg: node,
    fine: [
      { 'a.js': 'exports.f = (list) => { for (let i = 0; i < list.length; i++) console.info(list[i]); for (let i = 1; i <= list.length; i++) console.info(i, list[i - 1]); };\n' },
      { 'a.js': 'exports.f = (list) => { for (let i = 0; i <= list.length; i++) console.info(list.slice(0, i)); };\n' },
      { 'a.js': "exports.f = () => [[10, 9, 1].sort((a, b) => a - b), ['b', 'a'].sort(), [1, 2, 3].sort()];\n" },
    ],
    flawed: [
      { 'a.js': 'exports.f = (list) => { for (let i = 0; i <= list.length; i++) console.info(list[i].name); };\n' },
      { 'a.js': 'exports.f = () => [10, 9, 1].sort();\n' },
      { 'a.js': 'exports.f = (marks) => { const numbers = marks.map(Number); return numbers.sort(); };\n' },
    ],
  },
  {
    rule: 'will-crash', about: 'a text instead of a function', pkg: vite,
    fine: [app("export default function App() { const go = () => console.info(1); return <button type=\"button\" onClick={go}>Go</button>; }")],
    flawed: [app('export default () => <button type="button" onClick="go()">Go</button>;')],
  },
]);
