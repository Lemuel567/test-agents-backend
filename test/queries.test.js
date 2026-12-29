// Names in SQL queries that the database does not have, in all languages. Each flaw stands next to code that is fine.
import { cases, line } from './pairs.js';

const SQL = line('CREATE TABLE users (', '  id INT AUTO_INCREMENT PRIMARY KEY,', '  name VARCHAR(80) NOT NULL,', '  email VARCHAR(120) NOT NULL UNIQUE,', '  password VARCHAR(255) NOT NULL', ');', '', 'CREATE TABLE notes (', '  id INT AUTO_INCREMENT PRIMARY KEY,', '  user_id INT NOT NULL,', '  title VARCHAR(100) NOT NULL,', '  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,', '  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE', ');');
const node = (...rows) => ({ 'schema.sql': SQL, 'server.js': line("import express from 'express';", "import mysql from 'mysql2/promise';", 'const db = mysql.createPool({ host: process.env.DB_HOST, user: process.env.DB_USER, password: process.env.DB_PASS });', 'const app = express();', ...rows, 'app.listen(3000);') });
const get = (sql) => node("app.get('/notes', async (req, res) => {", `  const [rows] = await db.query(${sql});`, '  res.json(rows);', '});');
const python = (...rows) => ({ 'app.py': line('import sqlite3', '', "db = sqlite3.connect('tasks.db')", "db.execute('CREATE TABLE IF NOT EXISTS tasks (id INTEGER PRIMARY KEY, title TEXT NOT NULL, done INTEGER DEFAULT 0)')", '', ...rows) });
const java = (sql, more = SQL) => ({ 'src/main/resources/schema.sql': more, 'src/main/java/shop/Users.java': line('package shop;', 'import java.sql.*;', 'public class Users {', '  private final Connection db;', '  public Users(Connection db) { this.db = db; }', '  public String nameOf(String email) throws SQLException {', `    try (PreparedStatement q = db.prepareStatement(${sql})) {`, '      q.setString(1, email);', '      try (ResultSet rows = q.executeQuery()) { return rows.next() ? rows.getString(1) : null; }', '    }', '  }', '}') });
const csharp = (sql) => ({ 'database.sql': SQL, 'Users.cs': line('using Microsoft.Data.SqlClient;', 'public class Users {', '  public string? NameOf(SqlConnection db, string email) {', `    using var q = new SqlCommand(${sql}, db);`, '    q.Parameters.AddWithValue("@email", email);', '    return q.ExecuteScalar() as string;', '  }', '}') });
const go = (sql) => ({ 'schema.sql': SQL, 'users.go': line('package main', '', 'import "database/sql"', '', 'func nameOf(db *sql.DB, email string) (string, error) {', '\tvar name string', `\terr := db.QueryRow(${sql}, email).Scan(&name)`, '\treturn name, err', '}') });
const ruby = (sql) => ({ 'schema.sql': SQL, 'app.rb': line("require 'sqlite3'", "db = SQLite3::Database.new('notes.db')", `rows = db.execute(${sql}, [ARGV[0]])`, 'rows.each { |row| puts row[0] }') });
const kotlin = (...rows) => ({ 'app/src/main/java/notes/Notes.kt': line('package notes', 'import android.content.Context', 'import android.database.sqlite.*', 'class Notes(context: Context) : SQLiteOpenHelper(context, "notes.db", null, 1) {', '  override fun onCreate(db: SQLiteDatabase) {', '    db.execSQL("CREATE TABLE notes (id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT NOT NULL)")', '  }', '  override fun onUpgrade(db: SQLiteDatabase, from: Int, to: Int) {}', ...rows, '}') });

cases([
  {
    rule: 'wrong-table-name', about: 'JavaScript', pkg: { express: '5', mysql2: '3' },
    fine: [
      get('`SELECT n.id, n.title, u.name AS author FROM notes n JOIN users u ON u.id = n.user_id WHERE n.title LIKE ? ORDER BY author, n.created_at DESC LIMIT ${20}`, [`%${req.query.word}%`]'),
      // Parts of the query that are put together while the app runs
      get("'SELECT id, title FROM notes WHERE ' + where.join(' AND ') + ' ORDER BY ' + order"),
      get("`SELECT ${columns} FROM ${table} WHERE id = ?`, [req.query.id]"),
      get("'SELECT id, title, (SELECT COUNT(*) FROM users) AS people FROM notes LIMIT 20'"),
      get("'SELECT COUNT(*) AS number, MAX(created_at) AS newest FROM notes GROUP BY user_id HAVING number > 5 ORDER BY newest'"),
      get("'SHOW TABLES'"),
      get("'SELECT t.number FROM (SELECT COUNT(*) AS number FROM notes) t'"),
      // Text for people that begins like a query
      node("app.get('/', (req, res) => res.send('Select a colour from the list, where it says new'));"),
      // The database came later: a column was added, a table was renamed.
      { ...get("'SELECT id, title, colour FROM notes LIMIT 20'"), 'migrations/002.sql': line('ALTER TABLE notes ADD COLUMN colour VARCHAR(20) NULL;') },
      { ...get("'SELECT id, title FROM memos LIMIT 20'"), 'migrations/002.sql': line('ALTER TABLE notes RENAME TO memos;') },
      { ...get("'SELECT title, author FROM shown_notes LIMIT 20'"), 'views.sql': line('CREATE VIEW shown_notes AS SELECT n.title, u.name AS author FROM notes n JOIN users u ON u.id = n.user_id;') },
      // Only a part of the tables is known here.
      node("app.get('/a', async (req, res) => res.json(await db.query('SELECT id FROM orders LIMIT 5')));", "app.get('/b', async (req, res) => res.json(await db.query('SELECT id FROM products LIMIT 5')));", "app.get('/c', async (req, res) => res.json(await db.query('SELECT id FROM notes LIMIT 5')));"),
      { 'server.js': get("'SELECT id, title FROM customers LIMIT 20'")['server.js'] },
    ],
    flawed: [
      get('`SELECT n.id, n.titel, u.name AS author FROM notes n JOIN users u ON u.id = n.user_id LIMIT 20`'),
      get("'SELECT id, title FROM note LIMIT 20'"),
      get("'SELECT id, title FROM notes WHERE userId = ? ORDER BY id LIMIT 20', [req.query.user]"),
      get("'SELECT id, title FROM notes ' + 'WHERE owner = ? LIMIT 20', [req.query.user]"),
      get("'SELECT id, title FROM notes ORDER BY changed_at DESC LIMIT 20'"),
      get("'SELECT x.id, n.title FROM notes n LIMIT 20'"),
      node("app.post('/notes', async (req, res) => {", "  await db.execute('INSERT INTO notes (title, text, user_id) VALUES (?, ?, ?)', [req.body.title, req.body.text, 1]);", '  res.sendStatus(201);', '});'),
      // It works on Windows, and fails on the server.
      get("'SELECT id, title FROM Notes LIMIT 20'"),
    ],
  },
  {
    rule: 'will-crash', about: 'JavaScript, a query with another number of values than columns', pkg: { express: '5', mysql2: '3' },
    fine: [
      node("app.post('/notes', async (req, res) => {", "  await db.execute('INSERT INTO notes (title, user_id) VALUES (?, ?)', [req.body.title, 1]);", "  await db.query('INSERT INTO notes (title, user_id) VALUES ?', [req.body.rows]);", "  await db.query('INSERT INTO notes (title, user_id) VALUES (?)', [[req.body.title, 1]]);", "  await db.execute(\"INSERT INTO notes VALUES (NULL, ?, CONCAT('New: ', ?), NOW())\", [1, req.body.title]);", "  await db.query('INSERT INTO notes (title, user_id) SELECT title, 2 FROM notes WHERE user_id = 1');", '  res.sendStatus(201);', '});'),
      node("app.post('/notes', async (req, res) => {", "  await db.query(`INSERT INTO notes (${names.join(', ')}) VALUES (${names.map(() => '?').join(', ')})`, values);", '  res.sendStatus(201);', '});'),
    ],
    flawed: [
      node("app.post('/notes', async (req, res) => {", "  await db.execute('INSERT INTO notes (title, user_id) VALUES (?, ?, ?)', [req.body.title, 1, 2]);", '  res.sendStatus(201);', '});'),
      node("app.post('/notes', async (req, res) => {", "  await db.execute('INSERT INTO notes VALUES (?, ?)', [1, req.body.title]);", '  res.sendStatus(201);', '});'),
    ],
  },
  {
    rule: 'wrong-table-name', about: 'Python',
    fine: [
      python("db.execute('INSERT INTO tasks (title, done) VALUES (?, ?)', ('Tea', 0))", "for row in db.execute(f'SELECT rowid, title FROM tasks WHERE done = {0} ORDER BY title LIMIT 50'):", '    print(row)'),
      python('rows = db.execute("""', '    SELECT title, CASE WHEN done = 1 THEN \'yes\' ELSE \'no\' END AS state', '    FROM tasks', '    WHERE title LIKE ? AND done IS NOT NULL', '    ORDER BY state', '""", ("%a%",)).fetchall()', 'print(rows)'),
      { ...python("print(db.execute('SELECT name FROM people').fetchall())"), 'models.py': line('from sqlalchemy import create_engine', 'from base import Base', "engine = create_engine('sqlite:///tasks.db')", 'Base.metadata.create_all(engine)') },
    ],
    flawed: [
      python("db.execute('INSERT INTO task (title) VALUES (?)', ('Tea',))", 'db.commit()'),
      python("db.execute('UPDATE tasks SET finished = 1 WHERE id = ?', (5,))", 'db.commit()'),
      python('rows = db.execute("""', '    SELECT title, priority', '    FROM tasks', '""").fetchall()', 'print(rows)'),
    ],
  },
  {
    rule: 'wrong-table-name', about: 'Java, C#, Go, Ruby and Kotlin',
    fine: [
      java('"SELECT name FROM users WHERE email = ?"'), java('"SELECT name " +\n        "FROM users " +\n        "WHERE email = ?"'), java('"""\n        SELECT name\n        FROM users\n        WHERE email = ?\n        """'),
      csharp('"SELECT [name] FROM dbo.[users] WHERE [email] = @email"'), csharp('$"SELECT TOP 1 name FROM users WHERE email = @email AND id > {least}"'), csharp('@"SELECT name\n      FROM users\n      WHERE email = @email"'),
      go('"SELECT name FROM users WHERE email = $1"'), go('`SELECT name\n\t\tFROM users\n\t\tWHERE email = $1`'),
      ruby('"SELECT name FROM users WHERE email = ? AND id <> #{own}"'),
      kotlin('  fun all() = readableDatabase.rawQuery("SELECT id, title FROM notes ORDER BY title", null)'),
      // The text that makes the table is joined from parts, once with the names of the columns in constants.
      { 'Notes.java': line('class Notes extends SQLiteOpenHelper {', '  public void onCreate(SQLiteDatabase db) {', '    db.execSQL("CREATE TABLE notes (" +', '        "id INTEGER PRIMARY KEY, " +', '        "title TEXT NOT NULL)");', '    db.execSQL("CREATE TABLE tags (" + COL_ID + " INTEGER PRIMARY KEY, " + COL_NAME + " TEXT)");', '  }', '  Cursor all() { return getReadableDatabase().rawQuery("SELECT id, title FROM notes", null); }', '  Cursor tags() { return getReadableDatabase().rawQuery("SELECT id, name FROM tags", null); }', '}') },
      java('"SELECT name FROM shop.users WHERE email = ?"'),
      // The names are kept in constants.
      { 'Notes.kt': line('class Notes : SQLiteOpenHelper(c, "n", null, 1) {', '  override fun onCreate(db: SQLiteDatabase) { db.execSQL("CREATE TABLE $TABLE (id INTEGER PRIMARY KEY)"); db.execSQL("CREATE TABLE tags (id INTEGER PRIMARY KEY)") }', '  fun all() = readableDatabase.rawQuery("SELECT id FROM notes", null)', '}') },
    ],
    flawed: [
      java('"SELECT fullname FROM users WHERE email = ?"'), java('"SELECT name " +\n        "FROM user " +\n        "WHERE email = ?"'),
      csharp('"SELECT name FROM users WHERE mail = @email"'), csharp('@"SELECT name\n      FROM customers\n      WHERE email = @email"'),
      go('"SELECT nmae FROM users WHERE email = $1"'), go('`SELECT name\n\t\tFROM user\n\t\tWHERE email = $1`'),
      ruby('"SELECT name FROM users WHERE e_mail = ?"'),
      kotlin('  fun all() = readableDatabase.rawQuery("SELECT id, name FROM notes ORDER BY id", null)'),
      { 'Notes.java': line('class Notes extends SQLiteOpenHelper {', '  public void onCreate(SQLiteDatabase db) {', '    db.execSQL("CREATE TABLE notes (" +', '        "id INTEGER PRIMARY KEY, " +', '        "title TEXT NOT NULL)");', '  }', '  Cursor all() { return getReadableDatabase().rawQuery("SELECT id, text FROM notes", null); }', '}') },
    ],
  },
  {
    rule: 'login-never-works', about: 'a column that is too short for the hash of a password',
    fine: [
      { 'models.py': line('from flask_sqlalchemy import SQLAlchemy', 'db = SQLAlchemy()', 'class User(db.Model):', '    id = db.Column(db.Integer, primary_key=True)', '    email = db.Column(db.String(120), unique=True)', '    password = db.Column(db.String(200))'), 'app.py': line('from werkzeug.security import generate_password_hash', "URL = 'mysql+pymysql://localhost/shop'", "User(email=form['email'], password=generate_password_hash(form['password']))") },
      // SQLite does not count the letters.
      { 'models.py': line('from flask_sqlalchemy import SQLAlchemy', 'db = SQLAlchemy()', 'class User(db.Model):', '    id = db.Column(db.Integer, primary_key=True)', '    email = db.Column(db.String(120), unique=True)', '    password = db.Column(db.String(80))'), 'app.py': line('from werkzeug.security import generate_password_hash', "URL = 'sqlite:///shop.db'", "User(email=form['email'], password=generate_password_hash(form['password']))") },
      { 'User.java': line('import jakarta.persistence.*;', '@Entity', 'public class User {', '  @Id @GeneratedValue private Long id;', '  @Column(unique = true) private String email;', '  @Size(min = 8, max = 50) private String password;', '}'), 'Sign.java': line('class Sign { String hash(String p) { return new BCryptPasswordEncoder().encode(p); } }') },
      { 'user.js': line("import { DataTypes } from 'sequelize';", "export const User = db.define('User', {", '  email: { type: DataTypes.STRING, unique: true },', '  password: { type: DataTypes.STRING(60) },', '});'), 'sign.js': line("import bcrypt from 'bcrypt';", 'export const hash = (p) => bcrypt.hash(p, 10);') },
    ],
    flawed: [
      { 'models.py': line('from flask_sqlalchemy import SQLAlchemy', 'db = SQLAlchemy()', 'class User(db.Model):', '    id = db.Column(db.Integer, primary_key=True)', '    email = db.Column(db.String(120), unique=True)', '    password = db.Column(db.String(80))'), 'app.py': line('from werkzeug.security import generate_password_hash', "URL = 'mysql+pymysql://localhost/shop'", "User(email=form['email'], password=generate_password_hash(form['password']))") },
      { 'models.py': line('from django.db import models', 'class Customer(models.Model):', '    email = models.EmailField(unique=True)', '    password = models.CharField(max_length=50)'), 'views.py': line('from django.contrib.auth.hashers import make_password', "Customer(email='a', password=make_password('b')).save()"), 'settings.py': line("DATABASES = {'default': {'ENGINE': 'django.db.backends.postgresql'}}") },
      { 'User.java': line('import jakarta.persistence.*;', '@Entity', 'public class User {', '  @Id @GeneratedValue private Long id;', '  @Column(unique = true) private String email;', '  @Column(nullable = false, length = 40) private String password;', '}'), 'Sign.java': line('class Sign { String hash(String p) { return new BCryptPasswordEncoder().encode(p); } }') },
      { 'user.js': line("import { DataTypes } from 'sequelize';", "export const User = db.define('User', {", '  email: { type: DataTypes.STRING, unique: true },', '  password: { type: DataTypes.STRING(32) },', '});'), 'sign.js': line("import bcrypt from 'bcrypt';", 'export const hash = (p) => bcrypt.hash(p, 10);') },
      { 'schema.prisma': line('model User {', '  id       Int    @id @default(autoincrement())', '  email    String @unique', '  password String @db.VarChar(50)', '}'), 'sign.js': line("import bcrypt from 'bcryptjs';", 'export const hash = (p) => bcrypt.hash(p, 10);') },
    ],
  },
]);
