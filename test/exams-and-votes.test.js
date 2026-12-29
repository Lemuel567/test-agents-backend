// Exams, quizzes, votes and games: what the server has to decide by itself, because people have a reason to cheat.
import { cases, line } from './pairs.js';

const express = { express: '5.0.0', mongoose: '8.0.0', jsonwebtoken: '9.0.0' };
const server = (...rows) => line("const express = require('express');", "const { Quiz, Question, Result, User, Candidate, Attempt } = require('./models');", "const auth = require('./auth');", "const requireRole = require('./require-role');", 'const app = express();', 'app.use(express.json());', ...rows, 'app.listen(3000);');
const auth = line("const jwt = require('jsonwebtoken');", 'module.exports = (req, res, next) => {', '  try {', "    req.user = jwt.verify(req.headers.authorization.slice(7), process.env.JWT_SECRET, { algorithms: ['HS256'] });", '    next();', '  } catch {', '    res.status(401).end();', '  }', '};');
const requireRole = line('module.exports = (role) => (req, res, next) => (req.user.role === role ? next() : res.status(403).end());');
const models = (...more) => line("const mongoose = require('mongoose');", 'const { Schema } = mongoose;',
  'const questionSchema = new Schema({ quiz: { type: Schema.Types.ObjectId, ref: "Quiz" }, question: String, options: [String], correctAnswer: { type: String, required: true } });',
  'const quizSchema = new Schema({ title: String, duration: { type: Number, default: 30 }, questions: [{ question: String, options: [String], correctAnswer: String }] });',
  'const resultSchema = new Schema({ user: { type: Schema.Types.ObjectId, ref: "User" }, quiz: { type: Schema.Types.ObjectId, ref: "Quiz" }, score: Number });',
  'const userSchema = new Schema({ name: String, hasVoted: { type: Boolean, default: false } });', 'const candidateSchema = new Schema({ name: String, voteCount: { type: Number, default: 0 } });', ...more,
  "module.exports = { Quiz: mongoose.model('Quiz', quizSchema), Question: mongoose.model('Question', questionSchema), Result: mongoose.model('Result', resultSchema), User: mongoose.model('User', userSchema), Candidate: mongoose.model('Candidate', candidateSchema), Attempt: mongoose.model('Attempt', new Schema({ user: String, startedAt: Date, endsAt: Date })) };");
const node = (rows, ...more) => ({ 'models.js': models(...more), 'auth.js': auth, 'require-role.js': requireRole, 'server.js': server(...rows) });
const flask = (...rows) => line('from flask import Flask, request, redirect, url_for, session, render_template, jsonify, flash', 'app = Flask(__name__)', ...rows);
const tables = 'CREATE TABLE questions (\n  id INTEGER PRIMARY KEY,\n  exam_id INTEGER,\n  text TEXT,\n  option_a TEXT,\n  option_b TEXT,\n  correct_option TEXT\n);\nCREATE TABLE exams (\n  id INTEGER PRIMARY KEY,\n  title TEXT,\n  duration_minutes INTEGER\n);\n';
const results = (more = '') => `CREATE TABLE results (\n  id INTEGER PRIMARY KEY,\n  user_id INTEGER,\n  exam_id INTEGER,\n  score INTEGER,\n  submitted_at TEXT${more}\n);\n`;
const python = (rows, sql = tables + results()) => ({ 'requirements.txt': 'flask==3.1.0\n', 'schema.sql': sql, 'app.py': flask(...rows) });
const php = (...rows) => line('<?php', 'session_start();', "require 'db.php';", "if (!isset($_SESSION['user_id'])) { header('Location: login.php'); exit; }", ...rows);

cases([
  {
    rule: 'right-answers-sent', about: 'questions go to the browser together with their answers', pkg: express, sure: true,
    fine: [
      node(["app.get('/api/quizzes/:id/questions', auth, async (req, res) => {", "  res.json(await Question.find({ quiz: req.params.id }).select('-correctAnswer').limit(100));", '});']),
      node(["app.get('/api/quizzes/:id/questions', auth, async (req, res) => {", '  const questions = await Question.find({ quiz: req.params.id }).limit(100);', '  res.json(questions.map((q) => ({ id: q.id, question: q.question, options: q.options })));', '});']),
      node(["app.get('/api/quizzes/:id/questions', auth, async (req, res) => {", "  const questions = await Question.find({ quiz: req.params.id }).select('question options').limit(100);", '  res.json(questions);', '});']),
      node(["app.get('/api/manage/questions', auth, requireRole('teacher'), async (req, res) => {", '  const questions = await Question.find({ author: req.user.id }).limit(100);', '  res.json(questions);', '});']),
      node(["app.get('/api/results/:id/review', auth, async (req, res) => {", '  const result = await Result.findOne({ _id: req.params.id, user: req.user.id });', '  if (!result) return res.status(404).end();', '  const questions = await Question.find({ quiz: result.quiz }).limit(100);', '  res.json({ result, questions });', '});']),
      node(["app.post('/api/quizzes/:id/submit', auth, async (req, res) => {", '  const questions = await Question.find({ quiz: req.params.id }).limit(100);', '  const score = questions.filter((q, i) => q.correctAnswer === req.body.answers[i]).length;', '  res.json({ score });', '});']),
      { 'models.js': line("const mongoose = require('mongoose');", "module.exports = { Question: mongoose.model('Question', new mongoose.Schema({ question: String, answer: String })) };"), 'server.js': line("const express = require('express');", "const { Question } = require('./models');", 'const app = express();', "app.get('/api/faq', async (req, res) => res.json(await Question.find().limit(50)));", 'app.listen(3000);') },
      python(['@app.route("/api/exams/<int:exam_id>/questions")', 'def questions(exam_id):', '    rows = db.execute("SELECT id, text, option_a, option_b FROM questions WHERE exam_id = ?", (exam_id,)).fetchall()', '    return jsonify([dict(r) for r in rows])']),
      python(['@app.route("/exam/<int:exam_id>")', 'def exam(exam_id):', '    rows = db.execute("SELECT * FROM questions WHERE exam_id = ?", (exam_id,)).fetchall()', '    return render_template("exam.html", questions=rows)']),
    ],
    flawed: [
      node(["app.get('/api/quiz/:slug', async (req, res) => {", "  const questions = await Question.find({ quizSlug: req.params.slug }).select('question options correctAnswer').limit(100);", '  res.json(questions);', '});']),
      node(["app.get('/api/quizzes/:id', auth, async (req, res) => {", '  const quiz = await Quiz.findById(req.params.id);', '  if (!quiz) return res.status(404).end();', '  res.status(200).json({ success: true, quiz });', '});']),
      node(["app.get('/api/quizzes/:id/questions', auth, async (req, res) => res.json(await Question.find({ quiz: req.params.id }).limit(100)));"]),
      python(['@app.route("/api/exams/<int:exam_id>/questions")', 'def questions(exam_id):', '    rows = db.execute("SELECT * FROM questions WHERE exam_id = ?", (exam_id,)).fetchall()', '    return jsonify([dict(r) for r in rows])']),
      { 'schema.sql': tables, 'get_questions.php': php("$stmt = $pdo->prepare('SELECT * FROM questions WHERE exam_id = ?');", "$stmt->execute([$_GET['exam_id']]);", '$rows = $stmt->fetchAll(PDO::FETCH_ASSOC);', "header('Content-Type: application/json');", 'echo json_encode($rows);') },
    ],
  },
  {
    rule: 'used-twice-at-once', about: 'one hand-in and one vote for each person', pkg: express, sure: true,
    fine: [
      node(["app.post('/api/results', auth, async (req, res) => {", '  const before = await Result.findOne({ user: req.user.id, quiz: req.body.quiz });', "  if (before) return res.status(400).json({ message: 'You have already taken this quiz' });", '  res.json(await Result.create({ user: req.user.id, quiz: req.body.quiz, score: await scoreOf(req.body.answers) }));', '});'], 'resultSchema.index({ user: 1, quiz: 1 }, { unique: true });'),
      node(["app.post('/api/vote/:id', auth, async (req, res) => {", '  const done = await User.updateOne({ _id: req.user.id, hasVoted: false }, { hasVoted: true });', "  if (!done.modifiedCount) return res.status(400).json({ message: 'You have already voted' });", '  await Candidate.updateOne({ _id: req.params.id }, { $inc: { voteCount: 1 } });', '  res.json({ ok: true });', '});']),
      python(['@app.route("/exam/<int:exam_id>/submit", methods=["POST"])', 'def submit(exam_id):', '    before = db.execute("SELECT id FROM results WHERE user_id = ? AND exam_id = ?", (session["user_id"], exam_id)).fetchone()', '    if before:', '        flash("You have already taken this exam")', '        return redirect(url_for("home"))', '    db.execute("INSERT INTO results (user_id, exam_id, score) VALUES (?, ?, ?)", (session["user_id"], exam_id, score_of(request.form)))', '    db.commit()', '    return redirect(url_for("home"))'], tables + results(',\n  UNIQUE (user_id, exam_id)')),
      node(["app.post('/api/cart', auth, async (req, res) => {", '  const cart = await Cart.findOne({ user: req.user.id });', '  if (cart) {', '    cart.items.push({ product: req.body.product });', '    await cart.save();', '    return res.json(cart);', '  }', '  res.json(await Cart.create({ user: req.user.id, items: [{ product: req.body.product }] }));', '});']),
    ],
    flawed: [
      node(["app.post('/api/results', auth, async (req, res) => {", '  const before = await Result.findOne({ user: req.user.id, quiz: req.body.quiz });', "  if (before) return res.status(400).json({ message: 'You have already taken this quiz' });", '  const result = await Result.create({ user: req.user.id, quiz: req.body.quiz, score: await scoreOf(req.body.answers) });', '  res.json({ id: result.id });', '});']),
      node(["app.post('/api/vote/:id', auth, async (req, res) => {", '  const user = await User.findById(req.user.id);', "  if (user.hasVoted) return res.status(400).json({ message: 'You have already voted' });", '  const candidate = await Candidate.findById(req.params.id);', '  candidate.voteCount++;', '  await candidate.save();', '  user.hasVoted = true;', '  await user.save();', '  res.json({ ok: true });', '});']),
      python(['@app.route("/exam/<int:exam_id>/submit", methods=["POST"])', 'def submit(exam_id):', '    before = db.execute("SELECT id FROM results WHERE user_id = ? AND exam_id = ?", (session["user_id"], exam_id)).fetchone()', '    if before:', '        flash("You have already taken this exam")', '        return redirect(url_for("home"))', '    db.execute("INSERT INTO results (user_id, exam_id, score) VALUES (?, ?, ?)", (session["user_id"], exam_id, score_of(request.form)))', '    db.commit()', '    return redirect(url_for("home"))']),
      { 'votes.sql': 'CREATE TABLE votes (\n  id INT AUTO_INCREMENT PRIMARY KEY,\n  user_id INT NOT NULL,\n  candidate_id INT NOT NULL\n);\n', 'vote.php': php("$user = $_SESSION['user_id'];", "$stmt = $pdo->prepare('SELECT id FROM votes WHERE user_id = ?');", '$stmt->execute([$user]);', 'if ($stmt->rowCount() > 0) {', "  die('You have already voted');", '}', "$stmt = $pdo->prepare('INSERT INTO votes (user_id, candidate_id) VALUES (?, ?)');", "$stmt->execute([$user, $_POST['candidate']]);", "echo 'Thank you';") },
    ],
  },
  {
    rule: 'score-from-browser', about: 'the browser says how many points somebody has', pkg: express, sure: true,
    fine: [
      node(["app.post('/api/results', auth, async (req, res) => {", '  const { quiz: id, answers } = req.body;', '  const quiz = await Quiz.findById(id);', '  const score = quiz.questions.filter((q, i) => q.correctAnswer === answers[i]).length;', '  const result = await Result.create({ user: req.user.id, quiz: id, score });', '  res.json({ id: result.id, score });', '});']),
      node(["app.post('/api/marks', auth, requireRole('teacher'), async (req, res) => {", '  const { student, quiz, score } = req.body;', '  const result = await Result.create({ user: student, quiz, score });', '  res.json({ id: result.id });', '});']),
      node(["app.post('/api/marks', auth, async (req, res) => {", '  const { studentId, quiz, score } = req.body;', '  const result = await Result.create({ student: studentId, quiz, score, teacher: req.user.id });', '  res.json({ id: result.id });', '});']),
      node(["app.post('/api/reviews', auth, async (req, res) => {", '  const { product, points, text } = req.body;', '  const review = await Review.create({ user: req.user.id, product, points, text });', '  res.json({ id: review.id });', '});']),
    ],
    flawed: [
      node(["app.post('/api/results', auth, async (req, res) => {", '  const { quiz, score, total } = req.body;', '  const result = await Result.create({ user: req.user.id, quiz, score, total });', '  res.json({ id: result.id });', '});']),
      node(["app.post('/api/game/finish', auth, async (req, res) => {", '  const user = await User.findById(req.user.id);', '  user.highScore = req.body.score;', '  await user.save();', '  res.json({ ok: true });', '});']),
      python(['@app.route("/quiz/result", methods=["POST"])', 'def result():', '    score = request.json["score"]', '    db.execute("INSERT INTO results (user_id, exam_id, score) VALUES (?, ?, ?)", (session["user_id"], request.json["exam"], score))', '    db.commit()', '    return jsonify(ok=True)']),
      { 'save_result.php': php("$score = $_POST['score'];", "$stmt = $pdo->prepare('INSERT INTO quiz_results (user_id, quiz_id, score) VALUES (?, ?, ?)');", "$stmt->execute([$_SESSION['user_id'], $_POST['quiz_id'], $score]);") },
    ],
  },
  {
    rule: 'time-limit-in-browser', about: 'only the page counts the minutes', pkg: express, sure: true,
    fine: [
      node(["app.post('/api/quizzes/:id/start', auth, async (req, res) => {", '  const quiz = await Quiz.findById(req.params.id);', '  const attempt = await Attempt.create({ user: req.user.id, startedAt: new Date(), endsAt: new Date(Date.now() + quiz.duration * 60000) });', '  res.json({ id: attempt.id });', '});', "app.post('/api/quizzes/:id/submit', auth, async (req, res) => {", '  const attempt = await Attempt.findOne({ _id: req.body.attempt, user: req.user.id });', "  if (!attempt || Date.now() > attempt.endsAt.getTime()) return res.status(400).json({ message: 'The time is over' });", '  res.json({ score: await scoreOf(req.body.answers) });', '});']),
      { 'models.js': line("const mongoose = require('mongoose');", "module.exports = { Recipe: mongoose.model('Recipe', new mongoose.Schema({ title: String, duration: Number })) };"), 'server.js': line("const express = require('express');", "const { Recipe } = require('./models');", 'const app = express();', 'app.use(express.json());', "app.post('/api/recipes', async (req, res) => res.json(await Recipe.create({ title: req.body.title, duration: 5 })));", 'app.listen(3000);') },
      { 'models.js': line("const mongoose = require('mongoose');", "module.exports = { Quiz: mongoose.model('Quiz', new mongoose.Schema({ title: String, questions: [String] })) };"), 'server.js': line("const express = require('express');", "const { Quiz } = require('./models');", 'const app = express();', 'app.use(express.json());', "app.post('/api/quizzes/:id/submit', async (req, res) => {", '  const quiz = await Quiz.findById(req.params.id);', '  res.json({ score: scoreOf(quiz, req.body.answers) });', '});', 'app.listen(3000);') },
    ],
    flawed: [
      node(["app.post('/api/quizzes/:id/submit', auth, async (req, res) => {", '  const { answers, timeTaken } = req.body;', '  const quiz = await Quiz.findById(req.params.id);', '  const score = quiz.questions.filter((q, i) => q.correctAnswer === answers[i]).length;', '  const result = await Result.create({ user: req.user.id, quiz: quiz.id, score, timeTaken });', '  res.json({ id: result.id, score });', '});']),
      python(['from datetime import datetime', '@app.route("/exam/<int:exam_id>")', 'def exam(exam_id):', '    exam = db.execute("SELECT * FROM exams WHERE id = ?", (exam_id,)).fetchone()', '    return render_template("exam.html", exam=exam, minutes=exam["duration_minutes"])', '@app.route("/api/exam/<int:exam_id>/submit", methods=["POST"])', 'def submit_api(exam_id):', '    result = db.execute("SELECT * FROM results WHERE user_id = ? AND exam_id = ?", (session["user_id"], exam_id)).fetchone()', '    points = score_of(exam_id, request.json["answers"])', '    passed = int(points >= 50)', '    db.execute("UPDATE results SET submitted_at = ?, score = ? WHERE id = ?", (datetime.utcnow().isoformat(), points, result["id"]))', '    db.commit()', '    return jsonify(passed=passed)']),
      python(['@app.route("/exam/<int:exam_id>")', 'def exam(exam_id):', '    exam = db.execute("SELECT * FROM exams WHERE id = ?", (exam_id,)).fetchone()', '    return render_template("exam.html", exam=exam, minutes=exam["duration_minutes"])', '@app.route("/exam/<int:exam_id>/submit", methods=["POST"])', 'def submit(exam_id):', '    score = score_of(exam_id, request.form)', '    db.execute("INSERT INTO results (user_id, exam_id, score) VALUES (?, ?, ?)", (session["user_id"], exam_id, score))', '    db.commit()', '    return redirect(url_for("home"))']),
    ],
  },
]);
