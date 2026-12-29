// Addresses that give out the personal data of everybody, although nobody has to log in for them.
import { cases, line } from './pairs.js';

const express = { express: '5.0.0', mongoose: '8.0.0', jsonwebtoken: '9.0.0' };
const auth = line("const jwt = require('jsonwebtoken');", 'module.exports = (req, res, next) => {', '  try {', "    req.user = jwt.verify(req.headers.authorization.slice(7), process.env.JWT_SECRET, { algorithms: ['HS256'] });", '    next();', '  } catch {', '    res.status(401).end();', '  }', '};');
const models = line("const mongoose = require('mongoose');", 'const { Schema } = mongoose;',
  'const userSchema = new Schema({ name: String, email: { type: String, unique: true }, phone: String, password: { type: String, select: false }, avatar: String });',
  'const postSchema = new Schema({ title: String, text: String, author: { type: Schema.Types.ObjectId, ref: "User" } });',
  'const resultSchema = new Schema({ user: { type: Schema.Types.ObjectId, ref: "User" }, score: Number });',
  'const shopSchema = new Schema({ name: String, email: String, phone: String, address: String });',
  "module.exports = { User: mongoose.model('User', userSchema), Post: mongoose.model('Post', postSchema), Result: mongoose.model('Result', resultSchema), Shop: mongoose.model('Shop', shopSchema) };");
const node = (...rows) => ({ 'models.js': models, 'auth.js': auth, 'server.js': line("const express = require('express');", "const { User, Post, Result, Shop } = require('./models');", "const auth = require('./auth');", 'const app = express();', 'app.use(express.json());', "app.get('/api/me', auth, async (req, res) => res.json(await User.findById(req.user.id)));", ...rows, 'app.listen(3000);') });
const flask = (sql, ...rows) => ({ 'requirements.txt': 'flask==3.1.0\n', 'schema.sql': sql, 'app.py': line('from flask import Flask, request, session, jsonify, redirect', 'app = Flask(__name__)', '@app.route("/login", methods=["POST"])', 'def login():', '    user = find_user(request.form["email"], request.form["password"])', '    session["user_id"] = user["id"]', '    return redirect("/")', ...rows) });
const students = 'CREATE TABLE students (\n  id INTEGER PRIMARY KEY,\n  name TEXT,\n  email TEXT UNIQUE,\n  phone TEXT,\n  points INTEGER\n);\n';
const prisma = 'model User {\n  id       Int       @id @default(autoincrement())\n  name     String\n  email    String    @unique\n  password String\n  comments Comment[]\n}\n\nmodel Comment {\n  id     Int    @id @default(autoincrement())\n  text   String\n  user   User   @relation(fields: [userId], references: [id])\n  userId Int\n}\n';
const next = (...rows) => ({ 'prisma/schema.prisma': prisma, 'app/api/comments/route.ts': line("import { prisma } from '@/lib/prisma';", "import { NextResponse } from 'next/server';", ...rows) });
const laravel = (hidden, ...rows) => ({
  'composer.json': '{"require":{"laravel/framework":"^12.0"}}', 'routes/api.php': line('<?php', 'use App\\Http\\Controllers\\PostController;', "Route::get('/posts', [PostController::class, 'index']);", "Route::middleware('auth:sanctum')->get('/me', [PostController::class, 'me']);"),
  'app/Models/User.php': line('<?php', 'namespace App\\Models;', 'class User extends Authenticatable', '{', `    protected $hidden = [${hidden}];`, '}'),
  'database/migrations/2025_01_01_000000_create_users_table.php': line('<?php', 'return new class extends Migration', '{', '    public function up(): void', '    {', "        Schema::create('users', function (Blueprint $table) {", '            $table->id();', "            $table->string('name');", "            $table->string('email')->unique();", "            $table->string('phone')->nullable();", "            $table->string('password');", '        });', "        Schema::create('posts', function (Blueprint $table) {", '            $table->id();', "            $table->foreignId('user_id')->constrained();", "            $table->string('title');", '        });', '    }', '};'),
  'app/Http/Controllers/PostController.php': line('<?php', 'namespace App\\Http\\Controllers;', 'use App\\Models\\Post;', 'class PostController extends Controller', '{', '    public function index()', '    {', ...rows.map((r) => `        ${r}`), '    }', '    public function me(Request $request)', '    {', '        return $request->user();', '    }', '}'),
});

cases([
  {
    rule: 'people-data-open', about: 'lists that anyone can read', pkg: express, sure: true,
    fine: [
      node("app.get('/api/posts', async (req, res) => res.json(await Post.find().populate('author', 'name avatar').limit(20)));"),
      node("app.get('/api/posts', async (req, res) => {", "  const posts = await Post.find().populate({ path: 'author', select: 'name' }).limit(20);", '  res.json({ posts });', '});'),
      node("app.get('/api/rankings', async (req, res) => {", '  const rows = await Result.aggregate([', "    { $group: { _id: '$user', points: { $sum: '$score' } } },", "    { $lookup: { from: 'users', localField: '_id', foreignField: '_id', as: 'user' } },", "    { $project: { points: 1, name: '$user.name' } },", '  ]);', '  res.json(rows);', '});'),
      node("app.get('/api/users', auth, async (req, res) => res.json(await User.find().limit(50)));"),
      node("app.get('/api/shops', async (req, res) => res.json(await Shop.find().limit(50)));"),
      node("app.get('/api/people', async (req, res) => {", '  const users = await User.find().limit(50);', '  res.json(users.map((u) => ({ id: u.id, name: u.name, avatar: u.avatar })));', '});'),
      node("app.get('/api/count', async (req, res) => {", '  const users = await User.find();', '  res.json({ users: users.length });', '});'),
      flask(students, '@app.route("/api/ranking")', 'def ranking():', '    rows = db.execute("SELECT name, points FROM students ORDER BY points DESC LIMIT 10").fetchall()', '    return jsonify([dict(r) for r in rows])'),
      { 'requirements.txt': 'flask==3.1.0\nflask-sqlalchemy==3.1.1\n', 'app.py': line('from flask import Flask, jsonify, session, redirect, request', 'from flask_sqlalchemy import SQLAlchemy', 'app = Flask(__name__)', 'db = SQLAlchemy(app)', 'class User(db.Model):', '    id = db.Column(db.Integer, primary_key=True)', '    email = db.Column(db.String(120), unique=True)', '    phone = db.Column(db.String(20))', '@app.route("/login", methods=["POST"])', 'def login():', '    session["user_id"] = find(request.form["email"], request.form["password"]).id', '    return redirect("/")', '@app.route("/status")', 'def status():', '    user_count = 0', '    try:', '        user_count = User.query.count()', '    except Exception as e:', '        user_count = str(e)', '    return jsonify({"users": user_count, "members": User.query.filter_by(phone=None).count()})') },
      next('export async function GET() {', '  const comments = await prisma.comment.findMany({ include: { user: { select: { name: true } } }, take: 20 });', '  return NextResponse.json(comments);', '}'),
      laravel("'password', 'email', 'phone'", "return Post::with('user')->latest()->get();"),
      laravel("'password'", "return Post::with('user:id,name')->latest()->get();"),
    ],
    flawed: [
      node("app.get('/api/rankings', async (req, res) => {", '  const rows = await Result.aggregate([', "    { $group: { _id: '$user', points: { $sum: '$score' } } },", "    { $lookup: { from: 'users', localField: '_id', foreignField: '_id', as: 'user' } },", "    { $unwind: '$user' },", "    { $project: { points: 1, name: '$user.name', email: '$user.email' } },", '  ]);', '  res.json(rows);', '});'),
      node("app.get('/api/posts', async (req, res) => res.json(await Post.find().populate('author').limit(20)));"),
      node("app.get('/api/users', async (req, res) => {", '  const users = await User.find().limit(50);', '  res.status(200).json({ success: true, users });', '});'),
      flask(students, '@app.route("/api/students")', 'def students():', '    rows = db.execute("SELECT * FROM students").fetchall()', '    return jsonify([dict(r) for r in rows])'),
      flask(students, '@app.route("/api/students")', 'def students():', '    cursor.execute("SELECT id, name, phone FROM students")', '    rows = cursor.fetchall()', '    return jsonify(students=rows)'),
      { 'schema.sql': 'CREATE TABLE members (id INT PRIMARY KEY, name VARCHAR(80), email VARCHAR(80) UNIQUE, phone VARCHAR(20), password VARCHAR(255));\n', 'login.php': line('<?php', 'session_start();', "$_SESSION['user_id'] = check($_POST['email'], $_POST['password']);"), 'api/members.php': line('<?php', "require '../db.php';", "$result = mysqli_query($conn, 'SELECT name, email, phone FROM members');", '$members = [];', 'while ($row = mysqli_fetch_assoc($result)) {', '    $members[] = $row;', '}', "if (isset($_GET['callback'])) exit;", 'echo json_encode($members);') },
      next('export async function GET() {', '  const comments = await prisma.comment.findMany({ include: { user: true }, take: 20 });', '  return NextResponse.json(comments);', '}'),
      laravel("'password'", "return Post::with('user')->latest()->get();"),
    ],
  },
]);
