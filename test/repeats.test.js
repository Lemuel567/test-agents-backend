// Points that can be collected again and again.
import { cases, line } from './pairs.js';

const express = { express: '5.0.0', mongoose: '8.0.0', jsonwebtoken: '9.0.0' };
const auth = line("const jwt = require('jsonwebtoken');", 'module.exports = (req, res, next) => {', '  try {', "    req.user = jwt.verify(req.headers.authorization.slice(7), process.env.JWT_SECRET, { algorithms: ['HS256'] });", '    next();', '  } catch {', '    res.status(401).end();', '  }', '};');
const models = (more = '') => line("const mongoose = require('mongoose');", 'const { Schema } = mongoose;', 'const resultSchema = new Schema({ user: { type: Schema.Types.ObjectId, ref: "User" }, quiz: { type: Schema.Types.ObjectId, ref: "Quiz" }, score: Number });', more,
  'const quizSchema = new Schema({ title: String, questions: [{ question: String, options: [String], correctAnswer: String }] });', 'const userSchema = new Schema({ name: String, points: { type: Number, default: 0 }, done: [String] });',
  "module.exports = { Quiz: mongoose.model('Quiz', quizSchema), Result: mongoose.model('Result', resultSchema), User: mongoose.model('User', userSchema) };");
const node = (rows, more) => ({ 'models.js': models(more), 'auth.js': auth, 'server.js': line("const express = require('express');", "const { Quiz, Result, User } = require('./models');", "const auth = require('./auth');", 'const app = express();', 'app.use(express.json());', ...rows, 'app.listen(3000);') });
const count = ['  const quiz = await Quiz.findById(req.params.id);', '  if (!quiz) return res.status(404).end();', '  const score = quiz.questions.filter((q, i) => q.correctAnswer === req.body.answers?.[i]).length;'];
const handIn = ["app.post('/api/quizzes/:id/submit', auth, async (req, res) => {", ...count, '  await Result.create({ user: req.user.id, quiz: quiz.id, score });', '  res.json({ score });', '});'];
const ranking = (sum = "$sum: '$score'") => ["app.get('/api/ranking', async (req, res) => {", `  res.json(await Result.aggregate([{ $group: { _id: '$user', total: { ${sum} } } }, { $sort: { total: -1 } }, { $limit: 50 }]));`, '});'];
const sql = (more = '') => `CREATE TABLE users (\n  id INTEGER PRIMARY KEY,\n  name TEXT\n);\nCREATE TABLE results (\n  id INTEGER PRIMARY KEY,\n  user_id INTEGER,\n  quiz_id INTEGER,\n  score INTEGER${more}\n);\n`;
const flask = (rows, tables = sql()) => ({ 'requirements.txt': 'flask==3.1.0\n', 'schema.sql': tables, 'app.py': line('from flask import Flask, request, session, render_template, jsonify', 'from marks import count_right', 'from db import db', '', 'app = Flask(__name__)', '', ...rows), 'marks.py': line('def count_right(quiz_id, answers):', '    return len(answers)'), 'db.py': line('import sqlite3', "db = sqlite3.connect('quiz.db')") });
const flaskHandIn = ['@app.route("/quiz/<int:quiz_id>/submit", methods=["POST"])', 'def submit(quiz_id):', '    score = count_right(quiz_id, request.form)', '    db.execute("INSERT INTO results (user_id, quiz_id, score) VALUES (?, ?, ?)", (session["user_id"], quiz_id, score))', '    db.commit()', '    return render_template("result.html", score=score)', ''];
const flaskRanking = (sum = 'SUM(r.score)') => ['@app.route("/leaderboard")', 'def leaderboard():', `    rows = db.execute("SELECT u.name, ${sum} AS total FROM results r JOIN users u ON u.id = r.user_id GROUP BY u.id ORDER BY total DESC LIMIT 20").fetchall()`, '    return render_template("leaderboard.html", rows=rows)'];
const php = (...rows) => line('<?php', 'session_start();', "require 'db.php';", "if (!isset($_SESSION['user_id'])) { header('Location: login.php'); exit; }", ...rows);

cases([
  {
    rule: 'repeats-count-again', about: 'a quiz that counts again with every hand-in', pkg: express, sure: true,
    fine: [
      // Only the best result counts, or nothing is added up.
      node([...handIn, ...ranking("$max: '$score'")]),
      node(handIn),
      // The database allows one for each person.
      node([...handIn, ...ranking()], 'resultSchema.index({ user: 1, quiz: 1 }, { unique: true });'),
      node(["app.post('/api/quizzes/:id/submit', auth, async (req, res) => {", ...count, "  if (await Result.exists({ user: req.user.id, quiz: quiz.id })) return res.status(409).json({ message: 'You have done this one' });", '  await Result.create({ user: req.user.id, quiz: quiz.id, score });', '  res.json({ score });', '});', ...ranking()]),
      node(["app.post('/api/lessons/:id/complete', auth, async (req, res) => {", '  const user = await User.findById(req.user.id);', '  if (!user.done.includes(req.params.id)) {', '    user.done.push(req.params.id);', '    user.points += 10;', '    await user.save();', '  }', '  res.json({ points: user.points });', '});']),
      // Every order brings points, and every order costs money.
      node(["app.post('/api/orders', auth, async (req, res) => {", '  const user = await User.findById(req.user.id);', '  user.points += 5;', '  await user.save();', '  res.json({ points: user.points });', '});']),
      flask([...flaskHandIn, ...flaskRanking('MAX(r.score)')]),
      flask([...flaskHandIn, ...flaskRanking()], sql(',\n  UNIQUE (user_id, quiz_id)')),
    ],
    flawed: [
      node([...handIn, ...ranking()]),
      node(["app.post('/api/lessons/:id/complete', auth, async (req, res) => {", '  const user = await User.findById(req.user.id);', '  user.points += 10;', '  await user.save();', '  res.json({ points: user.points });', '});']),
      node(["app.post('/api/quiz/:id/finish', auth, async (req, res) => {", ...count, '  await User.findByIdAndUpdate(req.user.id, { $inc: { points: score } });', '  res.json({ score });', '});']),
      flask([...flaskHandIn, ...flaskRanking()]),
      { 'schema.sql': sql(), 'submit_quiz.php': php("$score = count_right($pdo, (int) $_POST['quiz_id'], $_POST['answers']);", "$stmt = $pdo->prepare('INSERT INTO results (user_id, quiz_id, score) VALUES (?, ?, ?)');", "$stmt->execute([$_SESSION['user_id'], (int) $_POST['quiz_id'], $score]);", "header('Location: ranking.php');", 'exit;'), 'ranking.php': php("$rows = $pdo->query('SELECT u.name, SUM(r.score) AS total FROM results r JOIN users u ON u.id = r.user_id GROUP BY r.user_id ORDER BY total DESC')->fetchAll();", 'foreach ($rows as $row) { echo htmlspecialchars($row["name"]), " ", (int) $row["total"], "<br>"; }'), 'db.php': line('<?php', "$pdo = new PDO('mysql:host=localhost;dbname=quiz', getenv('DB_USER'), getenv('DB_PASS'));", 'function count_right($pdo, $quiz, $answers) { return count($answers); }') },
      { 'requirements.txt': 'django==5.2\n', 'manage.py': 'import os\n', 'quiz/models.py': line('from django.contrib.auth.models import User', 'from django.db import models', '', 'class Quiz(models.Model):', '    title = models.CharField(max_length=80)', '', 'class Result(models.Model):', '    user = models.ForeignKey(User, on_delete=models.CASCADE)', '    quiz = models.ForeignKey(Quiz, on_delete=models.CASCADE)', '    score = models.IntegerField()'),
        'quiz/urls.py': line('from django.urls import path', 'from . import views', '', "urlpatterns = [path('quiz/<int:quiz_id>/submit/', views.submit_quiz, name='submit'), path('ranking/', views.ranking, name='ranking')]"),
        'quiz/views.py': line('from django.contrib.auth.decorators import login_required', 'from django.contrib.auth.models import User', 'from django.db.models import Sum', 'from django.shortcuts import get_object_or_404, redirect, render', 'from .models import Quiz, Result', '', '@login_required', 'def submit_quiz(request, quiz_id):', '    quiz = get_object_or_404(Quiz, pk=quiz_id)', '    if request.method == "POST":', '        score = len([k for k in request.POST if k.startswith("q")])', '        Result.objects.create(user=request.user, quiz=quiz, score=score)', '        return redirect("ranking")', '    return render(request, "quiz.html", {"quiz": quiz})', '', 'def ranking(request):', '    users = User.objects.annotate(total=Sum("result__score")).order_by("-total")[:20]', '    return render(request, "ranking.html", {"users": users})') },
    ],
  },
]);
