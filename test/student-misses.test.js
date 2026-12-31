// Flaws in unseen student apps that a check should have found, because it already knew the same flaw in another form.
import { cases, line } from './pairs.js';

const react = { react: '19.0.0', 'react-dom': '19.0.0' };
const app = (...rows) => ({ 'src/App.jsx': line(...rows) });
const page = (body, head = '') => `<!doctype html>\n<html lang="en"><head><meta charset="utf-8"><title>Shop</title>${head}</head><body><h1>Shop</h1>\n${body}\n</body></html>\n`;

const loginForm = (inside) => app("import { useState } from 'react';", 'export default function Login() {', "  const [email, setEmail] = useState('');", "  const [password, setPassword] = useState('');", '  const submit = async (e) => {', '    e.preventDefault();', `    ${inside}`, "    await fetch('/api/login', { method: 'POST', body: JSON.stringify({ email, password }) });", '  };', '  return <form onSubmit={submit}><label>Email <input value={email} onChange={(e) => setEmail(e.target.value)} /></label><label>Password <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} /></label><button>Go</button></form>;', '}');
const wholeForm = (inside) => app("import { useState } from 'react';", 'export default function Login() {', "  const [form, setForm] = useState({ email: '', password: '' });", "  const [filter, setFilter] = useState({ word: '' });", '  const submit = async (e) => {', '    e.preventDefault();', `    ${inside}`, "    await fetch('/api/login', { method: 'POST', body: JSON.stringify(form) });", '  };', "  return <form onSubmit={submit}><button onClick={() => setFilter({ word: 'a' })}>{filter.word}</button><button onClick={() => setForm({ ...form, email: 'a' })}>Go</button></form>;", '}');
const button = (inside, attributes = '') => app("import { useState } from 'react';", "import { Menu, X } from 'lucide-react';", 'export default function Nav() {', '  const [open, setOpen] = useState(false);', `  return <button onClick={() => setOpen(!open)}${attributes}>${inside}</button>;`, '}');

const php = (...rows) => `<?php\n${rows.join('\n')}\n`;
const login = (unknown, wrong) => php('session_start();', "require 'db.php';", "$message = '';", "if ($_SERVER['REQUEST_METHOD'] === 'POST') {", '    $stmt = $conn->prepare("SELECT id, password FROM admins WHERE username = ?");', "    $stmt->bind_param('s', $_POST['username']);", '    $stmt->execute();', '    $admin = $stmt->get_result()->fetch_assoc();', '    if ($admin) {', "        if (password_verify($_POST['password'], $admin['password'])) {", '            session_regenerate_id(true);', "            $_SESSION['admin_id'] = $admin['id'];", "            header('Location: dashboard.php');", '            exit;', '        } else {', `            $message = "${wrong}";`, '        }', '    } else {', `        $message = "${unknown}";`, '    }', '}', '?>', '<p><?= htmlspecialchars($message) ?></p>');
const db = php("$conn = new mysqli(getenv('DB_HOST'), getenv('DB_USER'), getenv('DB_PASSWORD'), 'school');");

const flask = (...rows) => line('import os', 'from datetime import datetime, timedelta', 'from flask import Flask, abort, redirect, render_template, request, session, url_for', '', 'app = Flask(__name__)', "app.config['SECRET_KEY'] = os.environ['SECRET_KEY']", '', ...rows);
const examPage = ["@app.route('/exam')", 'def exam():', "    attempt = db().execute('SELECT * FROM exam_attempts WHERE id = ?', (session['attempt_id'],)).fetchone()", "    end_time = datetime.fromisoformat(attempt['started_at']) + timedelta(minutes=20)", '    remaining_seconds = max(0, int((end_time - datetime.now()).total_seconds()))', "    return render_template('exam.html', remaining_seconds=remaining_seconds)", ''];
const handIn = (...check) => ["@app.route('/submit_exam', methods=['POST'])", 'def submit_exam():', "    attempt = db().execute('SELECT * FROM exam_attempts WHERE id = ?', (session['attempt_id'],)).fetchone()", ...check, "    score = sum(1 for q in questions(attempt) if request.form.get(str(q['id'])) == q['correct_answer'])", "    db().execute('UPDATE exam_attempts SET score = ?, submitted_at = ? WHERE id = ?', (score, datetime.now().isoformat(), attempt['id']))", "    return redirect(url_for('result'))", ''];
const start = (method) => [`@app.route('/start_exam/<subject>'${method})`, 'def start_exam(subject):', "    db().execute('INSERT INTO exam_attempts (student_id, subject, started_at) VALUES (?, ?, ?)', (session['student_id'], subject, datetime.now().isoformat()))", '    db().commit()', "    return redirect(url_for('exam'))", ''];

const fire = { ...react, firebase: '11.0.0' };
const signUp = (...more) => ({
  'src/Register.jsx': line("import { createUserWithEmailAndPassword, deleteUser } from 'firebase/auth';", "import { doc, setDoc } from 'firebase/firestore';", "import { auth, db } from './firebase';", 'export async function register(email, password) {', '  const cred = await createUserWithEmailAndPassword(auth, email, password);', '  try {', "    await setDoc(doc(db, 'users', cred.user.uid), { email });", '  } catch (err) {', '    await deleteUser(cred.user);', '    throw err;', '  }', '}'),
  ...Object.assign({}, ...more),
});

const django = (more) => ({
  'manage.py': line('import os', 'import sys', "os.environ.setdefault('DJANGO_SETTINGS_MODULE', 'shop.settings')", 'from django.core.management import execute_from_command_line', 'execute_from_command_line(sys.argv)'),
  'store/views.py': line('from django.shortcuts import render', '', '', 'def cart(request):', "    return render(request, 'store/cart.html')"),
  'store/urls.py': line('from django.urls import path', 'from . import views', "urlpatterns = [path('cart/', views.cart, name='cart')]"),
  'store/templates/store/main.html': page('<nav><a href="/cart/">Cart</a></nav>\n{% block content %}{% endblock %}'),
  ...more,
});

cases([
  {
    rule: 'personal-data-in-logs', about: 'in the browser', pkg: react,
    fine: [
      loginForm("console.log('Logging in', email);"),
      loginForm("console.log('Logging in', { email, hasPassword: Boolean(password) });"),
      loginForm('console.log(password.length);'),
      wholeForm('console.log(filter);'),
      wholeForm('console.log(form.email);'),
    ],
    flawed: [
      loginForm("console.log('Logging in', { email, password });"),
      loginForm('console.log(email, password);'),
      loginForm('console.log({ user: { email, pass: password } });'),
      wholeForm('console.log(form);'),
      wholeForm("console.log('sent', { ...form });"),
      app("import { useForm } from 'react-hook-form';", 'export default function Login() {', '  const { register, handleSubmit } = useForm();', '  const onSubmit = (data) => {', '    console.log(data);', '  };', "  return <form onSubmit={handleSubmit(onSubmit)}><input aria-label=\"Password\" type=\"password\" {...register('password')} /><button>Go</button></form>;", '}'),
    ],
  },
  {
    rule: 'control-no-name', about: 'the icon changes', pkg: react,
    fine: [
      button("{open ? 'Close' : <Menu />}"),
      button('{open ? <X /> : <Menu />}', ' aria-label="Menu"'),
      button('{open ? <X /> : <Menu />} Menu'),
      button('{open && <X />}<span>Menu</span>'),
      button('{children}'),
    ],
    flawed: [
      button('{open ? <X size={28} /> : <Menu size={28} />}'),
      button('{open && <X />}'),
      button('<>{open ? <X /> : <Menu />}</>'),
      button('<motion.span animate={{ rotate: 90 }}>{open ? <X /> : <Menu />}</motion.span>'),
    ],
  },
  {
    rule: 'image-no-alt', about: 'pictures of other packages', pkg: { ...react, 'framer-motion': '12.0.0', next: '16.0.0' },
    fine: [
      app("import { motion } from 'framer-motion';", 'export const Face = ({ who }) => <motion.img src={who.photo} alt={who.name} animate={{ opacity: 1 }} />;'),
      app("import Image from 'next/image';", 'export const Face = ({ who }) => <Image src={who.photo} alt="" width={80} height={80} />;'),
      app("import { Image } from './Image';", 'export const Face = ({ who }) => <Image src={who.photo} />;'),
      app("import Image from 'next/image';", 'export const Face = (props) => <Image {...props} />;'),
    ],
    flawed: [
      app("import { motion } from 'framer-motion';", 'export const Face = ({ who }) => <motion.img src={who.photo} animate={{ opacity: 1 }} />;'),
      app("import Image from 'next/image';", 'export const Face = ({ who }) => <Image src={who.photo} width={80} height={80} />;'),
    ],
  },
  {
    rule: 'login-reveals-users', about: 'PHP',
    fine: [
      { 'login.php': login('Wrong name or password.', 'Wrong name or password.'), 'db.php': db },
      // The page for the staff looks for a member. That is no login.
      { 'find.php': php('session_start();', "require 'db.php';", "if (empty($_SESSION['admin_id'])) { header('Location: login.php'); exit; }", '$stmt = $conn->prepare("SELECT name FROM users WHERE username = ?");', "$stmt->bind_param('s', $_GET['username']);", '$stmt->execute();', "echo $stmt->get_result()->fetch_assoc()['name'] ?? 'User not found';"), 'db.php': db },
      { 'login.php': login('Wrong name or password.', 'Wrong name or password.').replace("$message = '';", "$message = '';\nerror_log('User not found');"), 'db.php': db },
    ],
    flawed: [
      { 'login.php': login('Username Not Found!', 'Incorrect Password!'), 'db.php': db },
      { 'login.php': login('No account found with that email.', 'Wrong password.').replace('$message = "No', '$errors[] = "No'), 'db.php': db },
      { 'login.php': login('x', 'y').replace('$message = "x";', 'echo "<script>alert(\'User does not exist\');</script>";'), 'db.php': db },
    ],
  },
  {
    rule: 'error-details-leak', about: 'other names for the last error of the database',
    fine: { 'save.php': php("require 'db.php';", "$stmt = mysqli_prepare($conn, 'UPDATE students SET name = ? WHERE id = ?');", "mysqli_stmt_bind_param($stmt, 'si', $_POST['name'], $_POST['id']);", 'if (!mysqli_stmt_execute($stmt)) {', '    error_log(mysqli_stmt_error($stmt));', '    echo "Something went wrong.";', '}'), 'db.php': db },
    flawed: [
      { 'save.php': php("require 'db.php';", "$stmt = mysqli_prepare($conn, 'UPDATE students SET name = ? WHERE id = ?');", "mysqli_stmt_bind_param($stmt, 'si', $_POST['name'], $_POST['id']);", 'if (!mysqli_stmt_execute($stmt)) {', '    echo "Error: " . mysqli_stmt_error($stmt);', '}'), 'db.php': db },
      { 'save.php': php("$conn = pg_connect(getenv('DB'));", "$done = pg_query($conn, 'DELETE FROM visits');", 'if (!$done) {', '    die("Error: " . pg_last_error($conn));', '}') },
    ],
  },
  {
    rule: 'header-too-late', about: 'an empty line in front of the first <?php',
    fine: [
      { 'login.php': login('a', 'a'), 'db.php': db },
      { 'about.php': `\n${php("$year = date('Y');")}?>\n${page('<p><?= $year ?></p>')}` },
      { 'login.php': `\n${login('a', 'a')}`, 'db.php': db, 'php.ini': 'output_buffering = 4096\n' },
      { 'login.php': login('a', 'a'), 'db.php': `${db}?>\n` },
      // With this, PHP keeps the page until the end.
      { 'login.php': `\n${login('a', 'a').replace('session_start();', 'ob_start();\nsession_start();')}`, 'db.php': db },
    ],
    flawed: [
      { 'login.php': `\r\n${login('a', 'a')}`, 'db.php': db },
      { 'login.php': `\n\n${login('a', 'a')}`, 'db.php': db },
      { 'login.php': `\uFEFF${login('a', 'a')}`, 'db.php': db },
      { 'login.php': login('a', 'a'), 'db.php': `${db}?>\n\n\n` },
    ],
  },
  {
    rule: 'time-limit-in-browser', about: 'the page is told how much time is left, but the hand-in never looks', sure: true,
    fine: [
      { 'app.py': flask(...examPage, ...handIn("    if datetime.now() > datetime.fromisoformat(attempt['started_at']) + timedelta(minutes=21):", '        abort(403)')) },
      { 'app.py': flask(...handIn()) }, // An exam without a time limit
    ],
    flawed: { 'app.py': flask(...examPage, ...handIn()) },
  },
  {
    rule: 'change-by-link', about: 'a link starts an exam', sure: true,
    fine: { 'app.py': flask(...start(", methods=['POST']")) },
    flawed: { 'app.py': flask(...start('')) },
  },
  {
    rule: 'no-account-deletion', about: 'an account is only deleted when the sign-up goes wrong', pkg: fire,
    fine: signUp({ 'src/Settings.jsx': line("import { deleteUser } from 'firebase/auth';", "import { auth } from './firebase';", 'export const leave = () => deleteUser(auth.currentUser);') }),
    flawed: signUp(),
  },
  {
    rule: 'empty-page', about: 'a Django page that only takes over the frame',
    fine: [
      django({ 'store/templates/store/cart.html': line("{% extends 'store/main.html' %}", '{% block content %}', '<h2>Your cart</h2><p>There is nothing in it yet.</p>', '{% endblock %}') }),
      // Another page fills this one.
      django({ 'store/templates/store/cart.html': line("{% extends 'store/main.html' %}", '{% block content %}<h2>Your cart</h2>{% block lines %}{% endblock %}{% endblock %}') }),
      // The part is left empty on purpose, and nobody opens this page by itself.
      django({ 'store/templates/store/cart.html': line("{% extends 'store/plain.html' %}", '{% block content %}<h2>Your cart</h2>{% endblock %}'), 'store/templates/store/plain.html': line("{% extends 'store/main.html' %}", '{% block content %}{% endblock %}') }),
      django({ 'store/templates/store/cart.html': line("{% extends 'store/main.html' %}", "{% block content %}{% include 'store/lines.html' %}{% endblock %}"), 'store/templates/store/lines.html': '<p>There is nothing in your cart yet.</p>\n' }),
    ],
    flawed: [
      django({ 'store/templates/store/cart.html': line("{% extends 'store/main.html' %}", '{% load static %}', '<!DOCTYPE html>', '<html><head><title>Cart</title></head><body>', '{%  block content %}', '', '', '{% endblock content %}', '</body></html>') }),
      django({ 'store/templates/store/cart.html': line("{% extends 'store/main.html' %}", '{% block content %}', '<!-- the cart comes here -->', '{% endblock %}') }),
    ],
  },
  {
    rule: 'load-everything', about: 'lists that grow for ever', pkg: { ...fire, express: '5.0.0', mongoose: '8.0.0' }, sure: true,
    fine: [
      app("import { collection, limit, onSnapshot, orderBy, query } from 'firebase/firestore';", "import { db } from './firebase';", "export const watch = (show) => onSnapshot(query(collection(db, 'posts'), orderBy('createdAt', 'desc'), limit(20)), show);"),
      app("import { collection, onSnapshot, query, where } from 'firebase/firestore';", "import { db } from './firebase';", "export const watch = (uid, show) => onSnapshot(query(collection(db, 'posts'), where('author', '==', uid)), show);"),
      app("import { collection, getDocs } from 'firebase/firestore';", "import { db } from './firebase';", "export const load = () => getDocs(collection(db, 'categories'));"),
      app("import { collection, doc, onSnapshot } from 'firebase/firestore';", "import { db } from './firebase';", "export const watch = (id, show) => onSnapshot(doc(db, 'posts', id), show);"),
    ],
    flawed: [
      app("import { collection, onSnapshot, orderBy, query } from 'firebase/firestore';", "import { db } from './firebase';", "export const watch = (show) => onSnapshot(query(collection(db, 'posts'), orderBy('createdAt', 'desc')), show);"),
      app("import { collection, getDocs } from 'firebase/firestore';", "import { db } from './firebase';", "export const load = async () => {", "  const all = await getDocs(collection(db, 'users'));", '  return all.docs.map((d) => d.data());', '};'),
      app("import { collection, onSnapshot, orderBy, query } from 'firebase/firestore';", "import { db } from './firebase';", 'export function watch(show) {', "  const q = query(collection(db, 'messages'), orderBy('createdAt'));", '  return onSnapshot(q, show);', '}'),
    ],
  },
  {
    rule: 'load-everything', about: 'Python pages with a plain query', sure: true,
    fine: [
      { 'app.py': flask("@app.route('/books')", 'def books():', '    rows = db().execute("SELECT * FROM books ORDER BY title LIMIT 50").fetchall()', "    return render_template('books.html', rows=rows)") },
      { 'app.py': flask("@app.route('/books/<int:shelf>')", 'def books(shelf):', '    rows = db().execute("SELECT * FROM books WHERE shelf = ?", (shelf,)).fetchall()', "    return render_template('books.html', rows=rows)") },
      { 'app.py': flask("@app.route('/books')", 'def books():', "    q = request.args.get('q', '')", '    if len(q) < 2:', "        return render_template('books.html', rows=[])", "    rows = db().execute('SELECT * FROM books WHERE title LIKE ?', (f'%{q}%',)).fetchall()", "    return render_template('books.html', rows=rows)") },
      { 'app.py': flask("@app.route('/numbers')", 'def numbers():', '    row = db().execute("SELECT COUNT(*) FROM books").fetchone()', "    return render_template('numbers.html', row=row)") },
    ],
    flawed: [
      { 'app.py': flask("@app.route('/books')", 'def books():', '    rows = db().execute("SELECT * FROM books ORDER BY title").fetchall()', "    return render_template('books.html', rows=rows)") },
      { 'app.py': flask("@app.route('/books')", 'def books():', '    cursor = db().cursor()', '    cursor.execute(', '        """', '        SELECT id, title', '        FROM books', '        """', '    )', "    return render_template('books.html', rows=cursor.fetchall())") },
      { 'app.py': flask("@app.route('/books')", 'def books():', "    q = request.args.get('q', '')", "    rows = db().execute('SELECT * FROM books WHERE title LIKE ? OR author LIKE ? ORDER BY title', (f'%{q}%', f'%{q}%')).fetchall()", "    return render_template('books.html', rows=rows)") },
    ],
  },
  {
    rule: 'load-everything', about: 'PHP pages with a plain query', sure: true,
    fine: [
      { 'students.php': php("require 'db.php';", '$rows = $conn->query("SELECT id, name FROM students ORDER BY name LIMIT 50");', 'while ($s = $rows->fetch_assoc()) echo htmlspecialchars($s[\'name\']);'), 'db.php': db },
      { 'students.php': php("require 'db.php';", '$rows = $conn->query("SELECT id, name FROM categories");', 'while ($s = $rows->fetch_assoc()) echo htmlspecialchars($s[\'name\']);'), 'db.php': db },
      { 'students.php': php("require 'db.php';", '$search = trim($_GET[\'search\'] ?? \'\');', '$sql = "SELECT * FROM students WHERE name LIKE ? OR email LIKE ? ORDER BY id DESC";', "if ($search === '') exit('Type a name');", '$stmt = mysqli_prepare($conn, $sql);', '$like = "%" . $search . "%";', "mysqli_stmt_bind_param($stmt, 'ss', $like, $like);", 'mysqli_stmt_execute($stmt);', '$rows = mysqli_stmt_get_result($stmt);', 'while ($s = mysqli_fetch_assoc($rows)) echo htmlspecialchars($s[\'name\']);'), 'db.php': db },
      { 'students.php': php("require 'db.php';", '$search = trim($_GET[\'search\'] ?? \'\');', '$sql = "SELECT * FROM students WHERE name LIKE ? OR email LIKE ? ORDER BY id DESC LIMIT 50";', '$stmt = mysqli_prepare($conn, $sql);', '$like = "%" . $search . "%";', "mysqli_stmt_bind_param($stmt, 'ss', $like, $like);", 'mysqli_stmt_execute($stmt);', '$rows = mysqli_stmt_get_result($stmt);', 'while ($s = mysqli_fetch_assoc($rows)) echo htmlspecialchars($s[\'name\']);'), 'db.php': db },
      { 'students.php': php("require 'db.php';", '$search = trim($_GET[\'search\'] ?? \'\');', '$sql = "SELECT * FROM students WHERE class_id = 4 AND name LIKE ? AND email LIKE ? ORDER BY id DESC";', '$stmt = mysqli_prepare($conn, $sql);', '$like = "%" . $search . "%";', "mysqli_stmt_bind_param($stmt, 'ss', $like, $like);", 'mysqli_stmt_execute($stmt);', '$rows = mysqli_stmt_get_result($stmt);', 'while ($s = mysqli_fetch_assoc($rows)) echo htmlspecialchars($s[\'name\']);'), 'db.php': db },
      { 'students.php': php("require 'db.php';", '$rows = $conn->query("SELECT COUNT(*) AS n FROM students");', "echo (int) $rows->fetch_assoc()['n'];"), 'db.php': db },
      { 'students.php': php("require 'db.php';", '$sql = "SELECT * FROM students";', '$page = max(1, (int) ($_GET[\'page\'] ?? 1));', '$sql .= " LIMIT 20 OFFSET " . ($page - 1) * 20;', '$rows = $conn->query($sql);', 'while ($s = $rows->fetch_assoc()) echo htmlspecialchars($s[\'name\']);'), 'db.php': db },
    ],
    flawed: [
      { 'students.php': php("require 'db.php';", '$rows = $conn->query("SELECT * FROM students ORDER BY id DESC");', 'while ($s = $rows->fetch_assoc()) echo htmlspecialchars($s[\'name\']);'), 'db.php': db },
      { 'students.php': php("require 'db.php';", '$search = trim($_GET[\'search\'] ?? \'\');', '$sql = "SELECT * FROM students WHERE name LIKE ? OR email LIKE ? ORDER BY id DESC";', '$stmt = mysqli_prepare($conn, $sql);', '$like = "%" . $search . "%";', "mysqli_stmt_bind_param($stmt, 'ss', $like, $like);", 'mysqli_stmt_execute($stmt);', '$rows = mysqli_stmt_get_result($stmt);', 'while ($s = mysqli_fetch_assoc($rows)) echo htmlspecialchars($s[\'name\']);'), 'db.php': db },
      { 'students.php': php("require 'db.php';", "$search = isset($_GET['search']) ? $_GET['search'] : '';", "$search = mysqli_real_escape_string($conn, $search);", '$rows = mysqli_query($conn, "SELECT * FROM students WHERE name LIKE \'%$search%\' OR email LIKE \'%$search%\'");', "while ($s = mysqli_fetch_assoc($rows)) echo htmlspecialchars($s['name']);"), 'db.php': db },
      { 'students.php': php("require 'db.php';", '$sql = "SELECT * FROM orders";', '$result = mysqli_query($conn, $sql);', 'while ($s = mysqli_fetch_assoc($result)) echo htmlspecialchars($s[\'name\']);'), 'db.php': db },
    ],
  },
]);
