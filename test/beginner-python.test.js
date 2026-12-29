// Typical bugs of first apps in Python: Flask, Django, FastAPI and small scripts. Each one has a version that works and one that does not.
import { cases, line } from './pairs.js';

const html = (body, title = 'Notes') => `<!doctype html>\n<html lang="en">\n<head><meta charset="utf-8"><title>${title}</title></head>\n<body><h1>${title}</h1>\n${body}\n</body>\n</html>\n`;
const top = ['import os', 'from flask import Flask, abort, flash, jsonify, redirect, render_template, request, session, url_for', 'from flask_sqlalchemy import SQLAlchemy', 'from werkzeug.security import check_password_hash, generate_password_hash',
  'app = Flask(__name__)', 'app.config["SECRET_KEY"] = os.environ["SECRET_KEY"]', 'app.config["SQLALCHEMY_DATABASE_URI"] = os.environ["DATABASE_URL"]', 'db = SQLAlchemy(app)',
  'class User(db.Model):', '    id = db.Column(db.Integer, primary_key=True)', '    email = db.Column(db.String(120), unique=True)', '    password = db.Column(db.String(255))',
  'class Note(db.Model):', '    id = db.Column(db.Integer, primary_key=True)', '    title = db.Column(db.String(100))', '    done = db.Column(db.Boolean, default=False)'];
const needs = { 'requirements.txt': 'flask==3.1.0\nflask-sqlalchemy==3.1.1\n' };
const flask = (rows, more = {}) => ({ ...needs, 'app.py': line(...top, ...rows), 'templates/notes.html': html('<p>All of my notes</p>'), ...more });
const small = (rows, more = {}) => ({ 'requirements.txt': 'flask==3.1.0\n', 'app.py': line('import sqlite3', 'from flask import Flask, redirect, render_template, request', 'app = Flask(__name__)', ...rows), 'templates/notes.html': html('<p>All of my notes</p>'), ...more });
const models = line('from django.db import models', 'class Note(models.Model):', '    title = models.CharField(max_length=100)', '    done = models.BooleanField(default=False)');
const forms = line('from django import forms', 'from .models import Note', 'class NoteForm(forms.ModelForm):', '    class Meta:', '        model = Note', '        fields = ["title"]');
const django = (views, more = {}) => ({
  'requirements.txt': 'Django==5.2\n', 'manage.py': 'import django\n', 'notes/models.py': models, 'notes/forms.py': forms,
  'notes/urls.py': line('from django.urls import path', 'from . import views', 'urlpatterns = [', '    path("", views.home, name="home"),', '    path("add/", views.add, name="add"),', ']'),
  'notes/views.py': line('from django.http import HttpResponse, JsonResponse', 'from django.shortcuts import get_object_or_404, redirect, render', 'from .forms import NoteForm', 'from .models import Note', 'def home(request):', '    return render(request, "home.html", {"notes": Note.objects.all()[:50]})', ...views),
  'notes/templates/home.html': html('{% for note in notes %}<p>{{ note.title }}</p>{% endfor %}'), 'notes/templates/add.html': html('<form method="post">{% csrf_token %}{{ form.as_p }}<button>Save</button></form>', 'Add'), ...more,
});
const djangoAdd = ['def add(request):', '    form = NoteForm(request.POST or None)', '    if form.is_valid():', '        form.save()', '        return redirect("home")', '    return render(request, "add.html", {"form": form})'];
const api = (rows, more = {}) => ({ 'requirements.txt': 'fastapi==0.120.0\nsqlalchemy==2.0.40\n', 'main.py': line('from fastapi import Depends, FastAPI, HTTPException', 'from pydantic import BaseModel', 'from sqlalchemy.orm import Session', 'from db import Note, get_db', 'app = FastAPI()', 'class NoteIn(BaseModel):', '    title: str', ...rows),
  'db.py': line('import os', 'from sqlalchemy import Column, Integer, String, create_engine', 'from sqlalchemy.orm import declarative_base, sessionmaker', 'Base = declarative_base()', 'engine = create_engine(os.environ["DATABASE_URL"])', 'SessionLocal = sessionmaker(bind=engine)', 'class Note(Base):', '    __tablename__ = "notes"', '    id = Column(Integer, primary_key=True)', '    title = Column(String(100))', 'def get_db():', '    db = SessionLocal()', '    try:', '        yield db', '    finally:', '        db.close()'), ...more });

cases([
  {
    rule: 'method-not-allowed', about: 'a Flask address that does not take what its form sends',
    fine: [
      flask(['@app.route("/notes", methods=["GET", "POST"])', 'def notes():', '    if request.method == "POST":', '        return redirect("/notes")', '    return render_template("notes.html")']),
      flask(['@app.get("/notes")', '@app.post("/notes")', 'def notes():', '    if request.method == "POST":', '        return redirect("/notes")', '    return render_template("notes.html")']),
      flask(['@app.route("/notes")', 'def notes():', '    word = request.args.get("word", "")', '    return render_template("notes.html", word=word)']),
      flask(['BOTH = ["GET", "POST"]', '@app.route("/notes", methods=BOTH)', 'def notes():', '    if request.method == "POST":', '        return redirect("/notes")', '    return render_template("notes.html")']),
      flask(['def notes():', '    if request.method == "POST":', '        return redirect("/notes")', '    return render_template("notes.html")', 'app.add_url_rule("/notes", view_func=notes, methods=["GET", "POST"])']),
      flask(['@app.route("/notes")', 'def notes():', '    return render_template("notes.html")', '@app.route("/notes", methods=["POST"])', 'def add():', '    return redirect("/notes")'], { 'templates/notes.html': html('<form method="post" action="/notes"><label>Title <input name="title"></label><button>Add</button></form>') }),
    ],
    flawed: [
      flask(['@app.route("/notes")', 'def notes():', '    if request.method == "POST":', '        return redirect("/notes")', '    return render_template("notes.html")']),
      flask(['@app.route("/notes")', 'def notes():', '    form = NoteForm()', '    if form.validate_on_submit():', '        return redirect("/notes")', '    return render_template("notes.html", form=form)']),
      flask(['@app.route("/add")', 'def add():', '    title = request.form["title"]', '    db.session.add(Note(title=title))', '    db.session.commit()', '    return redirect("/notes")', '@app.route("/notes")', 'def notes():', '    return render_template("notes.html")']),
      flask(['@app.route("/notes")', 'def notes():', '    return render_template("notes.html")'], { 'templates/notes.html': html('<form method="post" action="/notes"><label>Title <input name="title"></label><button>Add</button></form>') }),
      flask(['@app.route("/notes", methods=["GET"])', 'def notes():', '    return render_template("notes.html")'], { 'templates/notes.html': html('<form method="post" action="{{ url_for(\'notes\') }}"><label>Title <input name="title"></label><button>Add</button></form>') }),
    ],
  },
  {
    rule: 'never-saved', about: 'a change without commit()',
    fine: [
      flask(['@app.post("/notes")', 'def add():', '    db.session.add(Note(title=request.form["title"]))', '    db.session.commit()', '    return redirect("/notes")']),
      flask(['def save(entry):', '    db.session.add(entry)', '    db.session.commit()', '@app.post("/notes")', 'def add():', '    save(Note(title=request.form["title"]))', '    return redirect("/notes")']),
      flask(['@app.teardown_request', 'def finish(error):', '    if error is None:', '        db.session.commit()', '@app.post("/notes")', 'def add():', '    db.session.add(Note(title=request.form["title"]))', '    return redirect("/notes")']),
      small(['@app.post("/notes")', 'def add():', '    conn = sqlite3.connect("/data/notes.db")', '    conn.execute("INSERT INTO notes (title) VALUES (?)", (request.form["title"],))', '    conn.commit()', '    conn.close()', '    return redirect("/notes")']),
      small(['@app.post("/notes")', 'def add():', '    with sqlite3.connect("/data/notes.db") as conn:', '        conn.execute("INSERT INTO notes (title) VALUES (?)", (request.form["title"],))', '    return redirect("/notes")']),
      small(['def connect():', '    return sqlite3.connect("/data/notes.db", isolation_level=None)', '@app.post("/notes")', 'def add():', '    connect().execute("INSERT INTO notes (title) VALUES (?)", (request.form["title"],))', '    return redirect("/notes")']),
      small(['@app.get("/notes")', 'def notes():', '    conn = sqlite3.connect("/data/notes.db")', '    rows = conn.execute("SELECT title FROM notes LIMIT 50").fetchall()', '    conn.close()', '    return render_template("notes.html", rows=rows)']),
      api(['@app.post("/notes")', 'def add(note: NoteIn, db: Session = Depends(get_db)):', '    entry = Note(title=note.title)', '    db.add(entry)', '    db.commit()', '    return {"id": entry.id}']),
    ],
    flawed: [
      flask(['@app.post("/notes")', 'def add():', '    db.session.add(Note(title=request.form["title"]))', '    return redirect("/notes")']),
      flask(['@app.post("/notes/<int:note_id>/delete")', 'def remove(note_id):', '    note = db.get_or_404(Note, note_id)', '    db.session.delete(note)', '    return redirect("/notes")']),
      small(['@app.post("/notes")', 'def add():', '    conn = sqlite3.connect("/data/notes.db")', '    conn.execute("INSERT INTO notes (title) VALUES (?)", (request.form["title"],))', '    conn.close()', '    return redirect("/notes")']),
      small(['@app.post("/notes")', 'def add():', '    conn = sqlite3.connect("/data/notes.db")', '    cur = conn.cursor()', '    cur.execute("""', '        UPDATE notes SET title = ? WHERE id = 1', '    """, (request.form["title"],))', '    return redirect("/notes")']),
      api(['@app.post("/notes")', 'def add(note: NoteIn, db: Session = Depends(get_db)):', '    entry = Note(title=note.title)', '    db.add(entry)', '    return {"title": entry.title}']),
    ],
  },
  {
    rule: 'page-not-there', about: 'a template that does not exist',
    fine: [
      flask(['@app.route("/notes")', 'def notes():', '    return render_template("notes.html")']),
      flask(['@app.route("/admin")', 'def admin():', '    return render_template("admin/start.html")'], { 'admin/templates/admin/start.html': html('<p>For the owner</p>') }),
      flask(['PAGES = {"about": "about.html"}', '@app.route("/<name>")', 'def show(name):', '    return render_template(PAGES.get(name, "notes.html"))']),
      flask(['@app.route("/notes")', 'def notes():', '    return render_template("notes.html")'], { 'templates/base.html': html('{% block main %}{% endblock %}'), 'templates/notes.html': '{% extends "base.html" %}\n{% block main %}<p>All of my notes</p>{% endblock %}\n' }),
      django(djangoAdd, { 'notes/templates/admin/base_site.html': '{% extends "admin/base.html" %}\n{% block title %}Notes{% endblock %}\n' }),
    ],
    flawed: [
      flask(['@app.route("/about")', 'def about():', '    return render_template("about.html")']),
      flask(['@app.route("/notes")', 'def notes():', '    return render_template("notes.html")'], { 'templates/notes.html': '{% extends "base.html" %}\n{% block main %}<p>All of my notes</p>{% endblock %}\n' }),
      django(['def add(request):', '    return render(request, "notes/new.html")']),
      { 'package.json': '{ "name": "a", "dependencies": { "express": "^5.1.0", "ejs": "^3.1.10" } }', 'server.js': line("const express = require('express');", 'const app = express();', "app.set('view engine', 'ejs');", "app.get('/', (req, res) => res.render('home'));", "app.get('/about', (req, res) => res.render('about'));", 'app.listen(process.env.PORT);'), 'views/home.ejs': html('<p>All of my notes</p>') },
    ],
  },
  {
    rule: 'unknown-page-name', about: 'a link to a name that no address has',
    fine: [
      flask(['@app.route("/notes")', 'def notes():', '    return render_template("notes.html")', '@app.route("/")', 'def home():', '    return redirect(url_for("notes"))'], { 'templates/notes.html': html('<a href="{{ url_for(\'home\') }}">Home</a><link rel="stylesheet" href="{{ url_for(\'static\', filename=\'a.css\') }}">'), 'static/a.css': 'p { color: black; }\n' }),
      flask(['from admin import bp', 'app.register_blueprint(bp)', '@app.route("/")', 'def home():', '    return redirect(url_for("admin.start"))'], { 'admin.py': line('from flask import Blueprint, render_template, url_for', 'bp = Blueprint("admin", __name__)', '@bp.route("/admin")', 'def start():', '    return render_template("notes.html", next=url_for(".start"))') }),
      flask(['@app.route("/all", endpoint="note_list")', 'def notes():', '    return render_template("notes.html")', '@app.route("/")', 'def home():', '    return redirect(url_for("note_list"))']),
      django(djangoAdd, { 'notes/templates/home.html': html('<a href="{% url \'add\' %}">Add</a><a href="{% url \'admin:index\' %}">Admin</a>') }),
      django(djangoAdd, { 'site/urls.py': line('from django.urls import include, path', 'urlpatterns = [path("", include("notes.urls")), path("accounts/", include("django.contrib.auth.urls"))]'), 'notes/templates/home.html': html('<a href="{% url \'login\' %}">Log in</a>') }),
    ],
    flawed: [
      flask(['@app.route("/notes")', 'def notes():', '    return render_template("notes.html")', '@app.route("/")', 'def home():', '    return redirect(url_for("note_list"))']),
      flask(['@app.route("/notes")', 'def notes():', '    return render_template("notes.html")'], { 'templates/notes.html': html('<a href="{{ url_for(\'about\') }}">About</a>') }),
      django(djangoAdd, { 'notes/templates/home.html': html('<a href="{% url \'delete_note\' %}">Delete</a>') }),
      django(['def add(request):', '    return redirect("note_list")']),
    ],
  },
  {
    rule: 'no-answer', about: 'a function that forgets to answer',
    fine: [
      flask(['@app.route("/notes", methods=["GET", "POST"])', 'def notes():', '    if request.method == "POST":', '        db.session.add(Note(title=request.form["title"]))', '        db.session.commit()', '        return redirect("/notes")', '    return render_template("notes.html")']),
      flask(['@app.route("/notes/<int:note_id>")', 'def show(note_id):', '    note = db.session.get(Note, note_id)', '    if note:', '        return render_template("notes.html", note=note)', '    else:', '        abort(404)']),
      flask(['@app.route("/notes")', 'def notes():', '    try:', '        return render_template("notes.html", notes=Note.query.limit(50).all())', '    except ValueError:', '        app.logger.exception("notes")', '        return "Sorry", 500']),
      flask(['@app.route("/notes")', 'def notes():', '    with app.open_resource("notes.txt") as f:', '        return f.read()']),
      flask(['@app.before_request', 'def look():', '    if "id" not in session and request.endpoint == "notes":', '        return redirect("/")', '@app.route("/notes")', 'def notes():', '    return render_template("notes.html")']),
      django(djangoAdd),
      api(['@app.delete("/notes/{note_id}", status_code=204)', 'def remove(note_id: int, db: Session = Depends(get_db)):', '    note = db.get(Note, note_id)', '    if not note:', '        raise HTTPException(404)', '    db.delete(note)', '    db.commit()']),
    ],
    flawed: [
      flask(['@app.post("/notes")', 'def add():', '    db.session.add(Note(title=request.form["title"]))', '    db.session.commit()']),
      flask(['@app.route("/notes", methods=["GET", "POST"])', 'def notes():', '    if request.method == "POST":', '        db.session.add(Note(title=request.form["title"]))', '        db.session.commit()', '        return redirect("/notes")']),
      flask(['@app.route("/notes")', 'def notes():', '    render_template("notes.html")']),
      django(['def add(request):', '    if request.method == "POST":', '        Note.objects.create(title=request.POST["title"])', '        return redirect("home")']),
      django(['def add(request):', '    form = NoteForm(request.POST or None)', '    if request.method == "POST":', '        if form.is_valid():', '            form.save()', '            return redirect("home")', '    else:', '        return render(request, "add.html", {"form": form})']),
    ],
  },
  {
    rule: 'handler-replaced', about: 'two functions with one name',
    fine: [
      flask(['@app.get("/notes")', 'def notes():', '    return render_template("notes.html")', '@app.post("/notes")', 'def add():', '    return redirect("/notes")']),
      { 'shape.py': line('class Shape:', '    @property', '    def size(self):', '        return self._size', '    @size.setter', '    def size(self, value):', '        self._size = value') },
      { 'shape.py': line('import sys', 'if sys.platform == "win32":', '    def clear():', '        return "cls"', 'else:', '    def clear():', '        return "clear"') },
      { 'shape.py': line('from typing import overload', '@overload', 'def size(x: int) -> int: ...', '@overload', 'def size(x: str) -> str: ...', 'def size(x):', '    return x') },
      { 'shape.py': line('class A:', '    def size(self):', '        return 1', 'class B:', '    def size(self):', '        return 2') },
    ],
    flawed: [
      flask(['@app.route("/notes")', 'def notes():', '    return render_template("notes.html")', '@app.route("/other")', 'def notes():', '    return render_template("notes.html")']),
      { 'price.py': line('def price(pens):', '    return pens * 2', 'def total(pens):', '    return price(pens) + 1', 'def price(pens, paper):', '    return pens * 2 + paper') },
      { 'cart.py': line('class Cart:', '    def add(self, pen):', '        self.pens.append(pen)', '    def total(self):', '        return len(self.pens) * 2', '    def add(self, pen, count):', '        self.pens.extend([pen] * count)') },
    ],
  },
  {
    rule: 'route-never-reached', about: 'an address that is made too late',
    fine: [
      flask(['@app.route("/notes")', 'def notes():', '    return render_template("notes.html")', 'if __name__ == "__main__":', '    app.run()']),
      api(['@app.get("/notes/mine")', 'def mine():', '    return []', '@app.get("/notes/{name}")', 'def one(name: str):', '    return {"name": name}']),
      api(['@app.get("/notes/{name}")', 'def one(name: str):', '    return {"name": name}', '@app.post("/notes/mine")', 'def mine():', '    return []']),
    ],
    flawed: [
      flask(['if __name__ == "__main__":', '    app.run()', '@app.route("/notes")', 'def notes():', '    return render_template("notes.html")']),
      flask(['app.run()', '@app.route("/notes")', 'def notes():', '    return render_template("notes.html")']),
      api(['@app.get("/notes/{name}")', 'def one(name: str):', '    return {"name": name}', '@app.get("/notes/mine")', 'def mine():', '    return []']),
      django(['def add(request):', '    return HttpResponse("Added")', 'def show(request, name):', '    return HttpResponse("One")'], { 'notes/urls.py': line('from django.urls import path', 'from . import views', 'urlpatterns = [path("", views.home, name="home"), path("<str:name>/", views.show, name="show"), path("add/", views.add, name="add")]') }),
    ],
  },
  {
    rule: 'crash-on-input', about: 'input that ends in an error page',
    fine: [
      flask(['@app.get("/notes")', 'def notes():', '    page = request.args.get("page", 1, type=int)', '    return render_template("notes.html", page=page)']),
      flask(['@app.get("/notes")', 'def notes():', '    try:', '        page = int(request.args.get("page"))', '    except (TypeError, ValueError):', '        page = 1', '    return render_template("notes.html", page=page)']),
      flask(['@app.post("/api/notes")', 'def add():', '    data = request.get_json()', '    if not data or "title" not in data:', '        return jsonify(error="A title is missing"), 400', '    db.session.add(Note(title=data["title"]))', '    db.session.commit()', '    return jsonify(ok=True)']),
      flask(['@app.post("/api/notes")', 'def add():', '    data = request.get_json()', '    title = data.get("title")', '    db.session.add(Note(title=title))', '    db.session.commit()', '    return jsonify(ok=True)']),
      flask(['@app.get("/notes")', 'def notes():', '    page = request.args.get("page", "")', '    page = int(page) if page.isdigit() else 1', '    return render_template("notes.html", page=page)']),
      django(djangoAdd),
    ],
    flawed: [
      flask(['@app.get("/notes")', 'def notes():', '    page = int(request.args.get("page"))', '    return render_template("notes.html", page=page)']),
      flask(['@app.post("/api/notes")', 'def add():', '    data = request.get_json()', '    db.session.add(Note(title=data["title"]))', '    db.session.commit()', '    return jsonify(ok=True)']),
      django(['def add(request):', '    form = NoteForm(request.POST)', '    form.save()', '    return redirect("home")']),
      django(['def add(request):', '    count = int(request.GET.get("count"))', '    return HttpResponse(str(count))']),
    ],
  },
]);

const logIn = (...rows) => flask(['@app.post("/login")', 'def login():', ...rows]);
const start = ['        session.clear()', '        session["user_id"] = user.id', '        return redirect("/")', '    return "Wrong email or password", 401'];
cases([
  {
    rule: 'login-without-password', about: 'a sign-in in Python that lets everybody in',
    fine: [
      logIn('    user = User.query.filter_by(email=request.form["email"]).first()', '    if user and check_password_hash(user.password, request.form["password"]):', ...start),
      logIn('    user = db.session.execute(db.select(User).filter_by(email=request.form["email"])).scalar_one_or_none()', '    if not user or not check_password_hash(user.password, request.form["password"]):', '        return "Wrong email or password", 401', '    session.clear()', '    session["user_id"] = user.id', '    return redirect("/")'),
    ],
    flawed: [
      logIn('    user = User.query.filter_by(email=request.form["email"])', '    if user:', '        session["user_id"] = 1', '        return redirect("/")', '    return "Wrong", 401'),
      logIn('    user = User.query.filter_by(email=request.form["email"]).first()', '    if user:', ...start),
      logIn('    user = User.query.filter_by(email=request.form["email"]).first()', '    if check_password_hash:', ...start),
      logIn('    user = User.query.filter_by(email=request.form["email"], password=request.form["password"])', '    if user:', '        session["email"] = request.form["email"]', '        return redirect("/")', '    return "Wrong", 401'),
    ],
  },
  {
    rule: 'login-never-works', about: 'a sign-in in Python that refuses the right password',
    fine: [
      logIn('    user = User.query.filter_by(email=request.form["email"]).first()', '    if user and check_password_hash(user.password, request.form["password"]):', ...start),
      logIn('    typed = request.form["password"]', '    user = User.query.filter_by(email=request.form["email"]).first()', '    if user and check_password_hash(user.password, typed):', ...start),
      { 'requirements.txt': 'bcrypt==4.3.0\n', 'accounts.py': line('import bcrypt', 'def fits(typed, stored):', '    return bcrypt.checkpw(typed.encode(), stored)', 'def store(password):', '    return bcrypt.hashpw(password.encode(), bcrypt.gensalt())') },
      django(['def add(request):', '    User.objects.create_user(username=request.POST["name"], password=request.POST["password"])', '    return redirect("home")']),
      django(['def add(request):', '    user = User(username=request.POST["name"])', '    user.set_password(request.POST["password"])', '    user.save()', '    return redirect("home")']),
    ],
    flawed: [
      logIn('    user = User.query.filter_by(email=request.form["email"]).first()', '    if user and check_password_hash(request.form["password"], user.password):', ...start),
      logIn('    user = User.query.filter_by(email=request.form["email"]).first()', '    if user and user.password == generate_password_hash(request.form["password"]):', ...start),
      logIn('    hashed = generate_password_hash(request.form["password"])', '    user = User.query.filter_by(email=request.form["email"], password=hashed).first()', '    if user:', ...start),
      { 'requirements.txt': 'bcrypt==4.3.0\n', 'accounts.py': line('import bcrypt', 'def fits(typed, stored):', '    return bcrypt.hashpw(typed.encode(), bcrypt.gensalt()) == stored', 'def store(password):', '    return bcrypt.hashpw(password.encode(), bcrypt.gensalt())') },
      django(['from django.contrib.auth import authenticate, login', 'from django.contrib.auth.models import User', 'def add(request):', '    User.objects.create(username=request.POST["name"], password=request.POST["password"])', '    return redirect("home")', 'def enter(request):', '    user = authenticate(request, username=request.POST["name"], password=request.POST["password"])', '    if user:', '        login(request, user)', '    return redirect("home")']),
    ],
  },
  {
    rule: 'dead-form', about: 'a Django form without its protection code',
    fine: [
      django(djangoAdd),
      django(djangoAdd, { 'notes/templates/add.html': html('<form method="get"><label>Word <input name="word"></label><button>Search</button></form>', 'Search') }),
      django(djangoAdd, { 'notes/templates/add.html': html('<form method="post" action="https://forms.example.com/notes"><label>Title <input name="title"></label><button>Send</button></form>', 'Add') }),
      django(['from django.views.decorators.csrf import csrf_exempt', '@csrf_exempt', ...djangoAdd], { 'notes/templates/add.html': html('<form method="post">{{ form.as_p }}<button>Save</button></form>', 'Add') }),
    ],
    flawed: django(djangoAdd, { 'notes/templates/add.html': html('<form method="post">{{ form.as_p }}<button>Save</button></form>', 'Add') }),
  },
  {
    rule: 'list-changed-in-loop', about: 'a list that changes while the loop reads it',
    fine: [
      { 'clean.py': line('def clean(items):', '    for item in list(items):', '        if not item:', '            items.remove(item)', '    return items') },
      { 'clean.py': line('def clean(items):', '    for item in items[:]:', '        if not item:', '            items.remove(item)', '    return items') },
      { 'clean.py': line('def first(items, name):', '    for item in items:', '        if item == name:', '            items.remove(item)', '            break', '    return items') },
      { 'clean.py': line('def clean(items, old):', '    for item in items:', '        if item in old:', '            old.remove(item)', '    return items') },
      { 'clean.js': line('export function clean(items) {', '  for (let i = items.length - 1; i >= 0; i--) {', '    if (!items[i]) items.splice(i, 1);', '  }', '  return items;', '}') },
      { 'clean.js': line('export function drop(items, name) {', '  items.forEach((item, i) => { if (item.name === name) item.done = true; });', '  return items.filter((item) => !item.done);', '}') },
    ],
    flawed: [
      { 'clean.py': line('def clean(items):', '    for item in items:', '        if not item:', '            items.remove(item)', '    return items') },
      { 'clean.py': line('def clean(prices):', '    for name in prices:', '        if prices[name] == 0:', '            del prices[name]', '    return prices') },
      { 'clean.js': line('export function clean(items) {', '  items.forEach((item, i) => {', '    if (!item) items.splice(i, 1);', '  });', '  return items;', '}') },
      { 'clean.js': line('export function clean(items) {', '  for (let i = 0; i < items.length; i++) {', '    if (!items[i]) items.splice(i, 1);', '  }', '  return items;', '}') },
    ],
  },
  {
    rule: 'will-crash', about: 'Python code that stops with an error',
    fine: [
      { 'requirements.txt': 'flask==3.1.0\n', 'app.py': line('import os', 'from flask import Flask, redirect, session', 'app = Flask(__name__)', 'app.secret_key = os.environ["SECRET_KEY"]', '@app.post("/theme")', 'def theme():', '    session["theme"] = "dark"', '    return redirect("/")') },
      { 'requirements.txt': 'flask==3.1.0\n', 'app.py': line('from flask import Flask, redirect, session', 'app = Flask(__name__)', 'app.config.from_object("settings")', '@app.post("/theme")', 'def theme():', '    session["theme"] = "dark"', '    return redirect("/")'), 'settings.py': line('import os', 'SECRET_KEY = os.environ["SECRET_KEY"]') },
      flask(['@app.post("/notes")', 'def add():', '    db.session.add(Note(title=request.form["title"], done=False))', '    db.session.commit()', '    return redirect("/notes")']),
      django(['def add(request):', '    Note.objects.create(title=request.POST["title"], done=True)', '    found = Note.objects.filter(title__icontains="pen", done=False).order_by("title")', '    return HttpResponse(str(found.count()))']),
      django(['def add(request):', '    pen = Note.objects.get(pk=1) if Note.objects.filter(id=1).exists() else None', '    return HttpResponse(str(pen))']),
    ],
    flawed: [
      { 'requirements.txt': 'flask==3.1.0\n', 'app.py': line('from flask import Flask, redirect, session', 'app = Flask(__name__)', '@app.post("/theme")', 'def theme():', '    session["theme"] = "dark"', '    return redirect("/")') },
      flask(['@app.post("/notes")', 'def add():', '    db.session.add(Note(titel=request.form["title"]))', '    db.session.commit()', '    return redirect("/notes")']),
      flask(['@app.get("/notes")', 'def notes():', '    found = Note.query.filter_by(finished=False).limit(50).all()', '    return render_template("notes.html", notes=found)']),
      django(['def add(request):', '    Note.objects.create(name=request.POST["title"])', '    return redirect("home")']),
    ],
  },
  {
    rule: 'number-or-text', about: 'text that people typed is used like a number',
    fine: [
      { 'age.py': line('def ask():', '    age = int(input("How old are you? "))', '    if age > 18:', '        print("Welcome")', '    print("Next year: " + str(age + 1))') },
      { 'age.py': line('def ask():', '    name = input("Who are you? ")', '    if name > "m":', '        print("Late in the list")', '    print("Hello " + name)') },
      flask(['@app.post("/age")', 'def age():', '    years = int(request.form["years"]) if request.form["years"].isdigit() else 0', '    if years > 17:', '        return redirect("/")', '    return "Too young", 403']),
    ],
    flawed: [
      { 'age.py': line('def ask():', '    age = input("How old are you? ")', '    if age > 18:', '        print("Welcome")') },
      { 'age.py': line('def ask():', '    age = int(input("How old are you? "))', '    print("Next year: " + (age + 1))') },
      flask(['@app.post("/age")', 'def age():', '    years = request.form["years"]', '    if years > 17:', '        return redirect("/")', '    return "Too young", 403']),
      flask(['@app.post("/age")', 'def age():', '    if request.form.get("years") == 18:', '        return redirect("/")', '    return "Too young", 403']),
    ],
  },
  {
    rule: 'wrong-param', about: 'a function in Python without the value from its address',
    fine: [
      flask(['@app.route("/notes/<int:note_id>")', 'def show(note_id):', '    return render_template("notes.html", id=note_id)']),
      flask(['@app.route("/notes")', '@app.route("/notes/<int:page>")', 'def notes(page=1):', '    return render_template("notes.html", page=page)']),
      flask(['@app.route("/notes/<int:note_id>")', 'def show(**values):', '    return render_template("notes.html", **values)']),
      django(['def show(request, note_id):', '    return HttpResponse(str(note_id))', ...djangoAdd], { 'notes/urls.py': line('from django.urls import path', 'from . import views', 'urlpatterns = [path("", views.home, name="home"), path("add/", views.add, name="add"), path("<int:note_id>/", views.show, name="show")]') }),
    ],
    flawed: [
      flask(['@app.route("/notes/<int:note_id>")', 'def show(id):', '    return render_template("notes.html", id=id)']),
      flask(['@app.route("/notes/<int:note_id>")', 'def show():', '    return render_template("notes.html")']),
      flask(['@app.route("/notes")', 'def show(note_id):', '    return render_template("notes.html", id=note_id)']),
      django(['def show(request, note_id):', '    return HttpResponse(str(note_id))', ...djangoAdd], { 'notes/urls.py': line('from django.urls import path', 'from . import views', 'urlpatterns = [path("", views.home, name="home"), path("add/", views.add, name="add"), path("<int:pk>/", views.show, name="show")]') }),
    ],
  },
  {
    rule: 'always-true', about: 'a condition that is always true',
    fine: [
      flask(['@app.route("/admin")', 'def admin():', '    if session.get("role") == "admin" or session.get("role") == "editor":', '        return render_template("notes.html")', '    abort(403)']),
      flask(['@app.route("/admin")', 'def admin():', '    if session.get("role") in ("admin", "editor"):', '        return render_template("notes.html")', '    abort(403)']),
      { 'name.py': line('def name(given):', '    shown = given or "Guest"', '    return shown') },
      { 'name.js': line("export const name = (given) => given === 'x' ? 'Guest' : given || 'Guest';") },
    ],
    flawed: [
      flask(['@app.route("/admin")', 'def admin():', '    if session.get("role") == "admin" or "editor":', '        return render_template("notes.html")', '    abort(403)']),
      { 'role.py': line('def may_edit(user):', '    return user.role == "admin" or "editor"') },
      { 'role.js': line("export function mayEdit(user) {", "  if (user.role === 'admin' || 'editor') return true;", '  return false;', '}') },
      { 'role.php': line('<?php', 'function mayEdit($user) {', "    if ($user['role'] == 'admin' || 'editor') {", '        return true;', '    }', '    return false;', '}') },
    ],
  },
  {
    rule: 'missing-await', about: 'an async function in Python that nobody waits for',
    fine: [
      { 'send.py': line('import asyncio', 'async def send(text):', '    await asyncio.sleep(1)', '    return text', 'async def main():', '    await send("Hello")', '    task = asyncio.create_task(send("Later"))', '    await asyncio.gather(send("One"), send("Two"), task)', 'asyncio.run(main())') },
    ],
    flawed: [
      { 'send.py': line('import asyncio', 'async def send(text):', '    await asyncio.sleep(1)', '    return text', 'async def main():', '    send("Hello")', 'asyncio.run(main())') },
      { 'send.py': line('import asyncio', 'async def main():', '    asyncio.sleep(1)', '    print("Done")', 'asyncio.run(main())') },
    ],
  },
  {
    rule: 'literal-placeholder', about: 'a text in Python whose f was forgotten',
    fine: [
      flask(['@app.post("/hello")', 'def hello():', '    name = request.form["name"]', '    flash(f"Welcome {name}")', '    return redirect("/")']),
      { 'hello.py': line('def hello(name):', '    return "Welcome {name}".format(name=name)') },
      { 'hello.py': line('TEXT = "Welcome {name}"', 'def hello(name):', '    return TEXT.format(name=name)') },
      { 'hello.py': line('def hello(name):', '    text = "Welcome {name}"', '    return text.replace("{name}", name)') },
    ],
    flawed: [
      flask(['@app.post("/hello")', 'def hello():', '    name = request.form["name"]', '    flash("Welcome {name}")', '    return redirect("/")']),
      { 'hello.py': line('def hello(name):', '    print("Welcome {name}, how are you?")') },
    ],
  },
  {
    rule: 'syntax-error', about: 'a file that Python cannot read',
    fine: [
      { 'a.py': line('def add(a, b):', '    if a: return b', '    x = [1, 2,', '         3]', '    total = a if b else 0', '    for i in x: total += i', '    try:', '        return total', '    except ValueError: pass', '    else:', '        pass') },
      { 'a.py': line('match = 3', 'match += 1', 'type = "pen"', 'print("if this is true")', 'lookup = {"for": 1, "if": 2}', 'f = lambda x: x', 'with_tax = 3', 'try_again = True') },
    ],
    flawed: [
      { 'a.py': line('def add(a, b)', '    return a + b') },
      { 'a.py': line('def show(a):', '    if a == 1', '        print("One")') },
      { 'a.py': line('def show(a):', '    if a == 1:', '        print("One")', '    else if a == 2:', '        print("Two")') },
      { 'a.py': line('def show(a):', 'print("One")') },
      { 'a.py': line('def show(a):', '    if a = 1:', '        print("One")') },
      { 'requirements.txt': 'flask==3.1.0\n', 'a.py': line('def show(a):', '    print "One"') },
    ],
  },
]);
