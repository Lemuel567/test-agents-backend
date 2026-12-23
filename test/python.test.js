import assert from 'node:assert/strict';
import { test } from 'node:test';
import check from '../src/checks/text/python.js';
import { makeProject, rulesOf, runCheck } from './helpers.js';

const flask = (body, head = '') => `from flask import Flask, request, redirect, render_template_string, send_file, jsonify\nimport os, subprocess, hashlib, random, requests, pickle, yaml, jwt\n${head}\napp = Flask(__name__)\n\n@app.route('/x', methods=['GET', 'POST'])\ndef view():\n${body.split('\n').map((l) => `    ${l}`).join('\n')}\n`;

const CASES = [
  ['shared-between-visitors', 'global', flask("global current_user\ncurrent_user = find(request.form['name'])\nreturn 'ok'"), flask("current_user = find(request.form['name'])\nreturn 'ok'")],
  ['shared-between-visitors', 'global with a new dictionary', flask("global current_user\ncurrent_user = {'name': request.form['name']}\nreturn 'ok'"), flask("global current_user\ncurrent_user = {}\nreturn 'ok'")],
  ['missing-record', 'first()', flask("item = Item.query.filter_by(name=request.args['name']).first()\nreturn item.title"), flask("item = Item.query.filter_by(name=request.args['name']).first()\nif item is None:\n    return 'Not found', 404\nreturn item.title")],
  ['missing-record', 'Django get()', "def show(request, pk):\n    item = Item.objects.get(pk=pk)\n    return render(request, 'item.html', {'item': item})\n", "def show(request, pk):\n    item = get_object_or_404(Item, pk=pk)\n    return render(request, 'item.html', {'item': item})\n"],
  ['sql-injection', 'f-string', flask("name = request.args.get('name')\ncursor.execute(f\"SELECT * FROM users WHERE name = '{name}'\")\nreturn 'ok'"), flask("name = request.args.get('name')\ncursor.execute('SELECT * FROM users WHERE name = %s', (name,))\nreturn 'ok'")],
  ['sql-injection', 'percent', flask("cursor.execute(\"SELECT * FROM users WHERE id = %s\" % request.form['id'])\nreturn 'ok'"), flask("uid = int(request.form['id'])\ncursor.execute(\"SELECT * FROM users WHERE id = %s\" % uid)\nreturn 'ok'")],
  ['sql-injection', 'added with +', flask("q = \"SELECT * FROM users WHERE email = '\" + request.form['email'] + \"'\"\ndb.execute(q)\nreturn 'ok'"), flask("q = \"SELECT * FROM users WHERE email = ?\"\ndb.execute(q, [request.form['email']])\nreturn 'ok'")],
  ['sql-injection', 'format', flask("db.execute(\"SELECT * FROM t WHERE a = '{}'\".format(request.args['a']))\nreturn 'ok'"), flask("order = request.args['a']\nif order not in ('a', 'b'):\n    return 'no'\ndb.execute('SELECT * FROM t ORDER BY {}'.format(order))\nreturn 'ok'")],
  ['sql-string-building', 'helper', "def find(name):\n    return db.execute(f\"SELECT * FROM users WHERE name = '{name}'\")\n", "def find(name):\n    return db.execute('SELECT * FROM users WHERE name = ?', (name,))\n"],
  ['command-injection', 'os.system', flask("host = request.form['host']\nos.system('ping -c 1 ' + host)\nreturn 'ok'"), flask("host = request.form['host']\nsubprocess.run(['ping', '-c', '1', host])\nreturn 'ok'")],
  ['command-injection', 'subprocess with a shell', flask("subprocess.check_output(f\"nslookup {request.args.get('d')}\", shell=True)\nreturn 'ok'"), flask("subprocess.check_output('uptime', shell=True)\nreturn 'ok'")],
  ['code-from-input', 'eval', flask("return str(eval(request.args['sum']))"), flask("model.eval()\nreturn str(int(request.args['sum']))")],
  ['template-injection', 'render_template_string', flask("return render_template_string('<h1>' + request.args['n'] + '</h1>')"), flask("return render_template_string('<h1>{{ n }}</h1>', n=request.args['n'])")],
  ['path-traversal', 'open', flask("f = open('files/' + request.args['name'])\nreturn f.read()"), flask("name = secure_filename(request.args['name'])\nf = open('files/' + name)\nreturn f.read()")],
  ['ssrf', 'requests', flask("r = requests.get(request.args['url'], timeout=5)\nreturn r.text"), flask("r = requests.get('https://api.example.com/items/' + request.args['id'], timeout=5)\nreturn r.text")],
  ['open-redirect', 'redirect', flask("return redirect(request.args.get('next'))"), flask("return redirect('/home')")],
  ['xss-from-input', 'returned HTML', flask("name = request.args.get('name')\nreturn f'<h1>Hello {name}</h1>'"), flask("name = escape(request.args.get('name'))\nreturn f'<h1>Hello {name}</h1>'")],
  ['unsafe-deserialization', 'pickle', flask("d = pickle.loads(request.data)\nreturn 'ok'"), flask("d = yaml.safe_load(request.data)\nreturn 'ok'")],
  ['unsafe-deserialization', 'yaml.load', flask("d = yaml.load(request.data)\nreturn 'ok'"), flask("d = yaml.load(request.data, Loader=yaml.SafeLoader)\nreturn 'ok'")],
  ['whole-folder-served', 'static folder', "app = Flask(__name__, static_folder='.')\n", "app = Flask(__name__, static_folder='static')\n"],
  ['debug-mode-on', 'app.run', "app.run(host='0.0.0.0', debug=True)\n", "app.run(host='0.0.0.0')\n"],
  ['hardcoded-secret', 'secret key', "app.config['SECRET_KEY'] = 'mysecretkey'\n", "app.config['SECRET_KEY'] = os.environ['SECRET_KEY']\n"],
  ['default-secret', 'fallback', "KEY = os.environ.get('JWT_SECRET', 'dev-key')\n", "KEY = os.environ['JWT_SECRET']\nPORT = os.environ.get('PORT', '5000')\n"],
  ['cors-any-site-login', 'FastAPI', "app.add_middleware(CORSMiddleware, allow_origins=['*'], allow_credentials=True)\n", "app.add_middleware(CORSMiddleware, allow_origins=['https://a.example'], allow_credentials=True)\n"],
  ['tls-check-off', 'verify', "r = requests.get('https://x.example', verify=False, timeout=5)\n", "r = requests.get('https://x.example', timeout=5)\n"],
  ['fast-password-hash', 'md5', "def save(password):\n    return hashlib.md5(password.encode()).hexdigest()\n", "def save(password):\n    return generate_password_hash(password)\n"],
  ['plain-text-password', 'comparison', "def login(user, password):\n    if user.password == password:\n        return True\n", "def login(user, password):\n    if check_password_hash(user.password, password):\n        return True\n"],
  ['predictable-token', 'otp', "otp = random.randint(100000, 999999)\n", "otp = secrets.randbelow(900000) + 100000\nnumber = random.randint(1, 6)\n"],
  ['jwt-not-verified', 'options', "data = jwt.decode(token, options={'verify_signature': False})\n", "data = jwt.decode(token, KEY, algorithms=['HS256'])\n"],
  ['swallowed-error', 'pass', "try:\n    work()\nexcept Exception:\n    pass\n", "try:\n    work()\nexcept Exception as err:\n    log.error(err)\n"],
  ['mutable-default', 'list', "def add(item, items=[]):\n    items.append(item)\n", "def add(item, items=None):\n    items = items or []\n"],
  ['request-no-timeout', 'requests', "r = requests.get('https://x.example')\n", "r = requests.get('https://x.example', timeout=10)\n"],
  ['wildcard-import', 'star', 'from os.path import *\n', 'from os.path import join\njoin("a")\n'],
  ['unused-code', 'import', 'import json\nimport os\nos.getcwd()\n', 'import json\njson.dumps({})\n'],
  ['broken-logic', 'is with text', "if name is 'admin':\n    go()\n", "if name is None or name == 'admin':\n    go()\n"],
  ['personal-data-in-logs', 'print', "def login(password):\n    print('trying', password)\n", "def login(password):\n    print('Checking the password')\n"],
  ['query-in-loop', 'Django', "def view(request):\n    for i in ids:\n        out.append(Item.objects.get(id=i))\n", "def view(request):\n    out = Item.objects.filter(id__in=ids)\n"],
  ['ssrf', 'a fixed address over two lines', flask("url = 'https://api.example.com' + request.args['path']\nr = requests.get(request.args['base'] + '/x', timeout=5)\nreturn r.text"), flask("r = requests.get('https://api.example.com'\n                 '/translate?text={}'.format(request.args['text']), timeout=5)\nreturn r.text")],
  ['mass-assignment', 'every sent field', flask("user = User(**request.get_json())\ndb.session.add(user)\nreturn 'ok'"), flask("data = request.get_json()\nuser = User(name=data['name'])\ndb.session.add(user)\nreturn 'ok'")],
  ['mass-assignment', 'setattr', flask("for key, value in request.json.items():\n    setattr(user, key, value)\nreturn 'ok'"), flask("for key, value in request.json.items():\n    if key in ('name', 'bio'):\n        setattr(user, key, value)\nreturn 'ok'")],
  ['mass-assignment', 'FastAPI with a schema', "from fastapi import FastAPI, Request\napp = FastAPI()\n\n@app.post('/u')\nasync def add(request: Request):\n    data = await request.json()\n    db.add(User(**data))\n", "from fastapi import FastAPI\napp = FastAPI()\n\n@app.post('/u')\ndef add(user: UserIn):\n    db.add(User(**user.model_dump()))\n"],
  ['error-details-leak', 'text of the error', flask("try:\n    work()\nexcept Exception as e:\n    return jsonify({'error': str(e)}), 500\nreturn 'ok'"), flask("try:\n    work()\nexcept ValueError as e:\n    return jsonify({'error': str(e)}), 400\nexcept Exception as e:\n    app.logger.exception(e)\n    return jsonify({'error': 'Something went wrong'}), 500\nreturn 'ok'")],
  ['error-details-leak', 'full report', flask("try:\n    work()\nexcept Exception:\n    return traceback.format_exc()\nreturn 'ok'"), flask("try:\n    work()\nexcept Exception:\n    log.error(traceback.format_exc())\nreturn 'ok'")],
  ['whole-user-sent', 'password in the answer', "class User(db.Model):\n    def to_dict(self):\n        return {'name': self.name, 'password': self.password}\n", "class User(db.Model):\n    def to_dict(self):\n        return {'name': self.name, 'has_password': bool(self.password)}\n"],
  ['upload-unrestricted', 'any file', flask("f = request.files['photo']\nf.save(os.path.join('uploads', secure_filename(f.filename)))\nreturn 'ok'"), flask("f = request.files['photo']\nif not allowed_file(f.filename):\n    return 'no', 400\nf.save(os.path.join('uploads', secure_filename(f.filename)))\nreturn 'ok'", "MAX_CONTENT_LENGTH = 5 * 1024 * 1024\n")],
  ['blocking-call', 'inside async', "import time\n\nasync def slow():\n    time.sleep(3)\n", "import asyncio, time\n\nasync def slow():\n    await asyncio.sleep(3)\n    await asyncio.to_thread(time.sleep, 3)\n\ndef plain():\n    time.sleep(3)\n"],
  ['unreachable-code', 'after a return', "def a():\n    return 1\n    print('never')\n", "def a(x):\n    if x:\n        return 1\n    else:\n        return 2\n\ndef b():\n    return\n    yield\n"],
  ['plain-text-password', 'saved with SQL', "def add(name, password):\n    db.execute('INSERT INTO users (name, password) VALUES (?, ?)', (name, password))\n", "def add(name, password):\n    db.execute('INSERT INTO users (name, password) VALUES (?, ?)', (name, generate_password_hash(password)))\n"],
  ['csrf-off', 'exempt', "@csrf_exempt\ndef pay(request):\n    return None\n", "def pay(request):\n    return None\n"],
];

for (const [rule, name, flawed, clean] of CASES) {
  test(`${rule}: ${name}`, async () => {
    const bad = await runCheck(check, makeProject({ 'app/views.py': flawed }, { pkg: null }));
    assert.ok(rulesOf(bad).includes(rule), `missed in flawed code. Found: ${rulesOf(bad)}`);
    const good = await runCheck(check, makeProject({ 'app/views.py': clean }, { pkg: null }));
    assert.ok(!rulesOf(good).includes(rule), `false alarm in clean code: ${JSON.stringify(good.filter((h) => h.rule === rule))}`);
  });
}

test('running a file of the app as code is only worth a look', async () => {
  const hits = await runCheck(check, makeProject({ 'a.py': "def load(path, text):\n    exec(compile(open(path).read(), path, 'exec'))\n    exec(text)\n" }, { pkg: null }));
  assert.deepEqual(hits.filter((h) => h.rule === 'code-from-text').map((h) => `${h.line} ${h.certainty}`), ['2 potential', '3 likely']);
});

test('line numbers survive brackets, triple quotes and comments', async () => {
  const code = '"""Docs\nmore docs"""\n# comment = eval(x)\nvalues = [\n    1,  # one\n    2,\n]\n\ndef run(text):\n    return eval(text)\n';
  const hits = await runCheck(check, makeProject({ 'a.py': code }, { pkg: null }));
  assert.deepEqual(hits.map((h) => [h.rule, h.line]), [['code-from-text', 10]]);
});

test('FastAPI values in the address are followed, numbers are not', async () => {
  const code = "from fastapi import FastAPI\napp = FastAPI()\n\n@app.get('/a/{name}')\ndef a(name: str, n: int):\n    db.execute(f\"SELECT * FROM t WHERE name = '{name}'\")\n\n@app.get('/b/{n}')\ndef b(n: int):\n    db.execute(f\"SELECT * FROM t WHERE n = {n}\")\n";
  const hits = (await runCheck(check, makeProject({ 'a.py': code }, { pkg: null }))).filter((h) => h.rule === 'sql-injection');
  assert.deepEqual(hits.map((h) => h.line), [6]);
});
