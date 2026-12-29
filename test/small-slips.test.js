// Small slips that every tool lets through: nothing complains, but a part of the app never works.
import { cases, line } from './pairs.js';

const react = { react: '19.0.0', axios: '1.7.0' };
const form = (head, ...rows) => ({ 'src/Login.jsx': line("import { useState } from 'react';", "import axios from 'axios';", ...head, 'export default function Login() {', '  const [loading, setLoading] = useState(false);', "  const [error, setError] = useState('');", "  const [data, setData] = useState({ email: '', password: '' });", '  const submit = async (e) => {', '    e.preventDefault();', ...rows.map((r) => `    ${r}`), '  };', '  return (', '    <form onSubmit={submit}>', '      <input aria-label="Email" value={data.email} onChange={(e) => setData({ ...data, email: e.target.value })} />', '      <p>{error}</p>', "      <button disabled={loading}>{loading ? 'One moment…' : 'Log in'}</button>", '    </form>', '  );', '}') });
const mongoose = { mongoose: '8.0.0', express: '5.0.0', jsonwebtoken: '9.0.0' };
const model = (...fields) => ({ 'models/User.js': line("const mongoose = require('mongoose');", "const { v4: uuid } = require('uuid');", 'const userSchema = new mongoose.Schema({', ...fields.map((f) => `  ${f},`), '}, { timestamps: true });', "module.exports = mongoose.model('User', userSchema);") });
const server = (payload, set, ...rows) => ({
  'jwt.js': line("const jwt = require('jsonwebtoken');", 'exports.auth = (req, res, next) => {', "  const token = req.headers.authorization?.split(' ')[1];", '  try {', "    const decoded = jwt.verify(token, process.env.JWT_SECRET, { algorithms: ['HS256'] });", `    ${set};`, '    next();', '  } catch {', "    res.status(401).json({ error: 'Log in first' });", '  }', '};', `exports.make = (user) => jwt.sign(${payload}, process.env.JWT_SECRET, { expiresIn: '1h' });`),
  ...model('name: { type: String, required: true }'),
  'routes.js': line("const express = require('express');", "const User = require('./models/User');", "const { auth } = require('./jwt');", 'const router = express.Router();', "router.get('/profile', auth, async (req, res) => {", ...rows.map((r) => `  ${r}`), '});', 'module.exports = router;'),
});

cases([
  {
    rule: 'stuck-loading', about: 'a button that stays blocked after an error', pkg: react,
    fine: [
      form([], 'setLoading(true);', 'try {', "  await axios.post('/api/login', data);", '} catch (err) {', '  setError(err.message);', '} finally {', '  setLoading(false);', '}'),
      form([], 'setLoading(true);', 'try {', "  await axios.post('/api/login', data);", '  setLoading(false);', '} catch (err) {', '  setLoading(false);', '  setError(err.message);', '}'),
      form([], 'setLoading(true);', 'try {', "  await axios.post('/api/login', data);", '} catch (err) {', '  setError(err.message);', '}', 'setLoading(false);'),
      form([], 'setLoading(true);', 'try {', "  await axios.post('/api/login', data);", '  onClose({ sent: true });', '} catch {', '  onClose({ sent: false });', '}'),
      form([], 'const stop = (text) => {', '  setLoading(false);', '  setError(text);', '};', 'setLoading(true);', 'try {', "  await axios.post('/api/login', data);", '} catch (err) {', '  stop(err.message);', '}'),
      { 'src/List.jsx': line("import { useEffect, useState } from 'react';", "import axios from 'axios';", 'export default function List() {', '  const [loading, setLoading] = useState(true);', '  const [items, setItems] = useState([]);', '  useEffect(() => {', '    setLoading(true);', "    axios.get('/api/items').then((res) => setItems(res.data)).catch(console.error).finally(() => setLoading(false));", '  }, []);', '  if (loading) return <p>One moment…</p>;', '  return <ul>{items.map((i) => <li key={i.id}>{i.name}</li>)}</ul>;', '}') },
    ],
    flawed: [
      form([], 'setLoading(true);', 'try {', "  await axios.post('/api/login', data);", "  window.location.href = '/home';", '} catch (err) {', '  setError(err.message);', '}'),
      form([], 'try {', '  setLoading(true);', "  await axios.post('/api/login', data);", '  setLoading(false);', '} catch (err) {', '  setError(err.message);', '  return;', '}'),
      { 'src/List.jsx': line("import { useEffect, useState } from 'react';", "import axios from 'axios';", 'export default function List() {', '  const [isLoading, setIsLoading] = useState(false);', '  const [items, setItems] = useState([]);', "  const [error, setError] = useState('');", '  useEffect(() => {', '    setIsLoading(true);', "    axios.get('/api/items').then((res) => {", '      setItems(res.data);', '      setIsLoading(false);', '    }).catch((err) => setError(err.message));', '  }, []);', '  if (isLoading) return <p>One moment…</p>;', '  return <ul>{error}{items.map((i) => <li key={i.id}>{i.name}</li>)}</ul>;', '}') },
      { 'app.js': line("document.querySelector('#form').addEventListener('submit', async (e) => {", '  e.preventDefault();', "  const button = document.querySelector('#send');", '  button.disabled = true;', '  try {', "    const res = await fetch('/api/contact', { method: 'POST', body: new FormData(e.target) });", "    if (!res.ok) throw new Error('No');", '    e.target.reset();', '    button.disabled = false;', '  } catch {', "    document.querySelector('#error').textContent = 'That did not work.';", '  }', '});'), 'index.html': '<!doctype html><html lang="en"><head><title>Contact</title></head><body><form id="form"><input name="text" aria-label="Text"><button id="send">Send</button></form><p id="error"></p><script src="app.js"></script></body></html>' },
    ],
  },
  {
    rule: 'answer-read-wrong', about: 'axios and fetch answer in different ways', pkg: react,
    fine: [
      form([], "const res = await axios.post('/api/login', data);", 'if (res.status === 200) setError(res.data.message);'),
      form([], "const res = await fetch('/api/login', { method: 'POST', body: JSON.stringify(data) });", 'const answer = await res.json();', 'if (res.ok) setError(answer.data);'),
      { ...form(["import api from './api';"], "const res = await api.post('/login', data);", 'if (res.ok) setError(res.message);'), 'src/api.js': line("import axios from 'axios';", "const api = axios.create({ baseURL: '/api' });", 'api.interceptors.response.use((r) => r.data);', 'export default api;') },
    ],
    flawed: [
      form([], "const response = await axios.post('/api/login', data);", "if (response.ok) window.location.href = '/home';", "else setError('That did not work');"),
      form([], "const res = await axios.get('/api/me');", 'const me = await res.json();', 'setError(me.name);'),
      form([], "const res = await fetch('/api/me');", 'setError(res.data.name);'),
      { ...form(["import api from './api';"], "const res = await api.post('/login', data);", "if (!res.ok) return setError('No');", "window.location.href = '/home';"), 'src/api.js': line("import axios from 'axios';", "const api = axios.create({ baseURL: '/api' });", 'export default api;') },
      { ...form(["import api from './api';"], "const res = await api.post('/login', data);", "if (!res.ok) return setError('No');", "window.location.href = '/home';"), 'src/api.js': line("import axios from 'axios';", "const api = axios.create({ baseURL: '/api' });", 'api.interceptors.response.use(', '  (response) => response,', '  (error) => {', "    if (error.response?.status === 401) window.location.href = '/login';", '    return Promise.reject(error);', '  },', ');', 'export default api;') },
      form([], "axios.post('/api/login', data).then((res) => {", "  if (res.ok) window.location.href = '/home';", '}).catch((err) => setError(err.message));'),
    ],
  },
  {
    rule: 'setting-misspelled', about: 'fields of a Mongoose or Sequelize model', pkg: mongoose,
    fine: [
      model('name: { type: String, required: true, trim: true, maxlength: 80 }', "role: { type: String, enum: ['user', 'admin'], default: 'user' }", 'address: { street: { type: String }, require: { type: Boolean } }'),
      model('name: { type: String, required: true, label: "Name" }'),
    ],
    flawed: [
      model('name: { type: String, require: true }'),
      model('email: { type: String, requierd: true, uniqe: true }'),
      { 'models/team.js': line("const mongoose = require('mongoose');", 'const team = mongoose.Schema({', '  name: {', '    type: String,', '    require: true,', '  },', '});', "module.exports = mongoose.model('Team', team);") },
      model('tags: [{ type: String, lowercased: true }]'),
      { 'models/user.js': line("const { DataTypes } = require('sequelize');", "module.exports = (db) => db.define('User', {", '  name: { type: DataTypes.STRING, allownull: false },', '});') },
    ],
  },
  {
    rule: 'value-set-at-start', about: 'defaults that are worked out only once', pkg: mongoose,
    fine: [
      model('createdAt: { type: Date, default: Date.now }', 'code: { type: String, default: () => uuid() }', 'size: { type: Number, default: Number(process.env.SIZE) }'),
      { 'shop/models.py': line('from django.db import models', 'from django.utils import timezone', 'import uuid', 'class Order(models.Model):', '    key = models.UUIDField(default=uuid.uuid4)', '    made = models.DateTimeField(default=timezone.now)', '    size = models.IntegerField(default=int("4"))'), 'requirements.txt': 'django==5.2\n' },
    ],
    flawed: [
      model('createdAt: { type: Date, default: Date.now() }'),
      model('joined: { type: Date, default: new Date() }'),
      model('code: { type: String, default: uuid() }'),
      { 'shop/models.py': line('from django.db import models', 'from django.utils import timezone', 'class Order(models.Model):', '    made = models.DateTimeField(default=timezone.now())'), 'requirements.txt': 'django==5.2\n' },
      { 'app.py': line('from datetime import datetime', 'from flask_sqlalchemy import SQLAlchemy', 'db = SQLAlchemy()', 'class Post(db.Model):', '    id = db.Column(db.Integer, primary_key=True)', '    created_at = db.Column(db.DateTime, default=datetime.utcnow())'), 'requirements.txt': 'flask-sqlalchemy==3.1.1\n' },
      { 'log.py': line('from datetime import datetime', 'def log(text, when=datetime.now()):', '    print(when, text)') },
      { 'composer.json': '{"require":{"laravel/framework":"^12.0"}}', 'database/migrations/2025_01_01_000000_create_posts_table.php': line('<?php', 'return new class extends Migration', '{', '    public function up(): void', '    {', "        Schema::create('posts', function (Blueprint $table) {", '            $table->id();', "            $table->timestamp('published_at')->default(now());", '        });', '    }', '};') },
    ],
  },
  {
    rule: 'login-read-wrong', about: 'what the login check puts on the request', pkg: mongoose, sure: true,
    fine: [
      server('{ id: user.id }', 'req.user = decoded', 'res.json(await User.findById(req.user.id));'),
      server('{ id: user.id }', 'req.user = decoded.id', 'res.json(await User.findById(req.user));'),
      server('{ _id: user._id }', 'req.user = decoded', 'res.json(await User.findById(req.user));'),
      server('{ id: user.id }', 'req.userId = decoded.id', 'res.json(await User.findById(req.userId));'),
      server('user.id', 'req.user = decoded', 'res.json(await User.findById(req.user));'),
    ],
    flawed: [
      server('{ id: user.id }', 'req.user = decoded', 'const userId = req.user;', 'const user = await User.findById(userId);', 'res.json(user);'),
      server('{ id: user.id }', 'req.user = decoded', 'res.json(await User.findById(req.user));'),
      server('{ id: user.id }', 'req.userId = decoded.id', 'res.json(await User.findById(req.user.id));'),
    ],
  },
]);
