// Python is followed branch by branch: what if/else, match, loops, lists and dictionaries really let through.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import check from '../src/checks/text/python.js';
import { makeProject, rulesOf, runCheck } from './helpers.js';

const indented = (text) => text.split('\n').map((l) => (l ? `    ${l}` : l)).join('\n');
const HEAD = `import base64, codecs, configparser, hashlib, html, io, os, pathlib, pickle, random, secrets, shlex, shutil, sqlite3, subprocess, yaml, zipfile
import flask
from flask import Flask, make_response, redirect, request, session
`;
const view = (body, more = '') => `${HEAD}${more}
app = Flask(__name__)

@app.route('/shop', methods=['GET', 'POST'])
def shop():
    q = request.args.get('q', '')
${indented(body)}
`;
const QUERY = "db.execute(f\"SELECT * FROM items WHERE name = '{name}'\")\nreturn 'ok'";

// rule, what it is about, flawed code, clean code, and what stands above both
const CASES = [
  // --- Which branch runs ---
  ['sql-injection', 'a branch that is always taken', `name = 'all'\nif 'item' in 'every item':\n    name = q\n${QUERY}`, `name = 'all'\nif 'item' not in 'every item':\n    name = q\n${QUERY}`],
  ['sql-injection', 'sums that decide', `count = 40\nname = q if 3 * 20 - count > 10 else 'all'\n${QUERY}`, `count = 40\nname = 'all' if 3 * 20 - count > 10 else q\n${QUERY}`],
  ['sql-injection', 'if, elif and else', `if q == 'a':\n    name = 'first'\nelif q == 'b':\n    name = q\nelse:\n    name = q\n${QUERY}`, `if q == 'a':\n    name = 'first'\nelif q == 'b':\n    name = q\nelse:\n    name = 'other'\n${QUERY}`],
  ['sql-injection', 'match', `kind = 'ABC'[1]\nmatch kind:\n    case 'A':\n        name = 'first'\n    case 'B' | 'C':\n        name = q\n    case _:\n        name = 'other'\n${QUERY}`, `kind = 'ABC'[0]\nmatch kind:\n    case 'A':\n        name = 'first'\n    case 'B' | 'C':\n        name = q\n    case _:\n        name = 'other'\n${QUERY}`],
  ['sql-injection', 'a loop', `name = 'all'\nfor part in q.split(','):\n    name = part\n${QUERY}`, `name = 'all'\nfor part in ['a', 'b']:\n    name = part\n${QUERY}`],
  ['sql-injection', 'try, except and else', `try:\n    name = load()\nexcept KeyError as error:\n    name = q\nelse:\n    log(name)\n${QUERY}`, `name = q\ntry:\n    load()\nfinally:\n    name = 'all'\n${QUERY}`],
  ['sql-injection', 'a value that is replaced when it is empty', `name = q\nif not name:\n    name = 'all'\n${QUERY}`, `name = q\nif name:\n    name = 'all'\n${QUERY}`],
  ['sql-injection', 'a branch that leaves', `name = q\nif len(name) > 40:\n    return 'too long'\n${QUERY}`, `name = q\nif name not in ('asc', 'desc'):\n    return 'no', 400\n${QUERY}`],
  ['sql-injection', 'one line for all', `name = 'all'\nif q: name = q\n${QUERY}`, `name = q\nif name: name = 'all'\n${QUERY}`],
  ['sql-injection', 'with', `with open('names.txt') as file:\n    name = q\n${QUERY}`, `with open('names.txt') as file:\n    name = file.readline()\n${QUERY}`],

  // --- Lists and dictionaries ---
  ['sql-injection', 'a dictionary', `data = {}\ndata['a'] = 'all'\ndata['b'] = q\nname = data['b']\n${QUERY}`, `data = {}\ndata['a'] = 'all'\ndata['b'] = q\nname = data['a']\n${QUERY}`],
  ['sql-injection', 'a dictionary that is written out', `data = {'a': 'all', 'b': q}\nname = data.get('b')\n${QUERY}`, `data = {'a': 'all', 'b': q}\nname = data.get('a')\n${QUERY}`],
  ['sql-injection', 'a list that loses its first item', `parts = ['one', 'two', q]\nparts.pop(0)\nname = parts[1]\n${QUERY}`, `parts = ['one', 'two', q]\nparts.pop(0)\nname = parts[0]\n${QUERY}`],
  ['sql-injection', 'the last item of a list', `parts = []\nparts.append('one')\nparts.append(q)\nname = parts[-1]\n${QUERY}`, `parts = []\nparts.append(q)\nparts.append('one')\nname = parts[-1]\n${QUERY}`],
  ['sql-injection', 'settings that are kept in memory', `conf = configparser.ConfigParser()\nconf.add_section('shop')\nconf.set('shop', 'a', 'all')\nconf.set('shop', 'b', q)\nname = conf.get('shop', 'b')\n${QUERY}`, `conf = configparser.ConfigParser()\nconf.add_section('shop')\nconf.set('shop', 'a', 'all')\nconf.set('shop', 'b', q)\nname = conf.get('shop', 'a')\n${QUERY}`],
  ['sql-injection', 'a list made from another list', `names = [x.strip() for x in q.split(',') if x]\nname = ', '.join(names)\n${QUERY}`, `names = [int(x) for x in q.split(',') if x]\nname = names[0]\n${QUERY}`],
  ['sql-injection', 'two names at once', `size, name = 10, q\n${QUERY}`, `other, name = q, 10\n${QUERY}`],

  // --- Text that is put together ---
  ['command-injection', 'text put together with %', `command = 'ping -c %d %s' % (1, q)\nos.system(command)\nreturn 'ok'`, `command = 'ping -c %d localhost' % (int(q),)\nos.system(command)\nreturn 'ok'`],
  ['command-injection', 'text put together with format()', `command = 'ping {host}'.format(host=q)\nos.system(command)\nreturn 'ok'`, `command = 'ping {host}'.format(host=shlex.quote(q))\nos.system(command)\nreturn 'ok'`],
  ['command-injection', 'text in two parts', `command = ('ping '\n           '-c 1 ')\ncommand += q\nos.system(command)\nreturn 'ok'`, `command = ('ping '\n           '-c 1 ')\ncommand += 'localhost'\nos.system(command)\nreturn 'ok'`],
  ['sql-injection', 'pieces that are joined', `db.execute(''.join(["SELECT * FROM items WHERE name = '", q, "'"]))\nreturn 'ok'`, `db.execute(' '.join(['SELECT * FROM items', 'WHERE name = ?']), (q,))\nreturn 'ok'`],
  ['sql-injection', 'pieces that are joined first and asked later', `query = ' '.join(('SELECT * FROM items WHERE name =', "'" + q + "'"))\ndb.execute(query)\nreturn 'ok'`, `query = ' '.join(('SELECT * FROM items WHERE name =', "'" + str(int(q)) + "'"))\ndb.execute(query)\nreturn 'ok'`],
  ['command-injection', 'encoded and decoded again', `packed = base64.b64encode(q.encode('utf-8'))\nhost = base64.b64decode(packed).decode('utf-8')\nos.system('ping ' + host)\nreturn 'ok'`, `packed = base64.b64encode(q.encode('utf-8')).decode('utf-8')\nos.system('store ' + packed)\nreturn 'ok'`],
  ['sql-injection', 'made safe for a page, not for a query', `name = html.escape(q, quote=False)\n${QUERY}`, `name = int(q)\n${QUERY}`],
  ['code-from-input', 'eval of a value from the page', 'total = eval(q)\nreturn str(total)', "rule = q\nrule = '1 + 1'\ntotal = eval(rule)\nreturn str(total)"],

  // --- The app's own functions ---
  ['sql-injection', 'through a function', `name = clean(q)\n${QUERY}`, `name = clean('fixed')\n${QUERY}`, 'def clean(text):\n    kept = text.strip()\n    return kept\n'],
  ['sql-injection', 'a function that hands back something else', `name = clean(q)\n${QUERY}`, `name = fixed(q)\n${QUERY}`, "def clean(text):\n    return text.strip()\n\ndef fixed(text):\n    other = 'all'\n    return other\n"],
  ['sql-injection', 'an object that reads the request', `box = Box(request)\nname = box.field('name')\n${QUERY}`, `box = Box(request)\nname = box.kind('name')\n${QUERY}`, "class Box:\n    def __init__(self, request):\n        self.request = request\n\n    def field(self, name):\n        return self.request.form.get(name)\n\n    def kind(self, name):\n        return 'box'\n"],

  ['sql-injection', 'one of two classes, made by a function', `store = make_store()\nname = store.tidied(q)\n${QUERY}`, `store = make_store()\nname = store.labelled(q)\n${QUERY}`, 'class Near:\n    def tidied(self, text):\n        return text.strip()\n\n    def labelled(self, text):\n        return "near"\n\nclass Far:\n    def tidied(self, text):\n        return text.lower()\n\n    def labelled(self, text):\n        return "far"\n\ndef make_store():\n    if os.environ.get("FAR"):\n        return Far()\n    return Near()\n'],
  ['sql-injection', 'two classes that can stand in for each other', `store = make_store()\nname = store.tidied(q)\n${QUERY}`, `store = make_store()\nname = store.labelled(q)\n${QUERY}`, 'class Near:\n    def tidied(self, text):\n        return text.strip()\n\n    def labelled(self, text):\n        return "near"\n\nclass Far:\n    def tidied(self, text):\n        return text.lower()\n\n    def labelled(self, text):\n        return "far"\n\ndef make_store():\n    kind = globals()[os.environ["STORE"]]\n    store = kind()\n    return store\n'],

  // --- Where it does harm ---
  ['xss-from-input', 'text that grows and is sent', "page = ''\npage += f'<p>{q}</p>'\nreturn page", "page = ''\npage += f'<p>{html.escape(q)}</p>'\nreturn page"],
  ['xss-from-input', 'a value that is sent as it is', 'return q', "return {'name': q}"],
  ['xss-from-input', 'an answer that is no page', "answer = f'Hello {q}'\nreturn answer", "answer = f'Hello {q}'\nreturn answer, 200, {'Content-Type': 'text/plain'}"],
  ['path-traversal', 'codecs.open', "with codecs.open(f'files/{q}', 'r', 'utf-8') as file:\n    text = file.read()\nreturn 'ok'", "with codecs.open(f'files/{int(q)}', 'r', 'utf-8') as file:\n    text = file.read()\nreturn 'ok'"],
  ['path-traversal', 'pathlib', "text = pathlib.Path('files', q).read_text()\nreturn 'ok'", "text = pathlib.Path('files', 'news.txt').read_text()\nreturn 'ok'"],
  ['path-traversal', 'a path with a slash', "text = (pathlib.Path('files') / q).read_text()\nreturn 'ok'", "text = (pathlib.Path('files') / 'news.txt').read_text()\nreturn 'ok'"],
  ['path-traversal', 'an absolute path that nobody compares', "path = os.path.abspath(os.path.join('files', q))\nreturn open(path).read(), 200, {'Content-Type': 'text/plain'}", "path = os.path.abspath(os.path.join('files', q))\nif not path.startswith(os.path.abspath('files') + os.sep):\n    return 'no', 404\nreturn open(path).read(), 200, {'Content-Type': 'text/plain'}"],
  ['path-traversal', 'pathlib with a check', "path = (pathlib.Path('files') / q).resolve()\ntext = path.read_text()\nreturn 'ok'", "home = pathlib.Path('files').resolve()\npath = (home / q).resolve()\nif not str(path).startswith(str(home)):\n    return 'no', 404\ntext = path.read_text()\nreturn 'ok'"],
  ['path-traversal', 'asking whether a file is there', "return 'yes' if os.path.exists(f'files/{q}') else 'no'", "return 'yes' if os.path.exists(f'files/{int(q)}') else 'no'"],
  ['path-traversal', 'asking a path whether it is there', "path = pathlib.Path('files') / q\nreturn 'yes' if path.is_file() else 'no'", "path = pathlib.Path('files') / 'news.txt'\nreturn 'yes' if path.is_file() else 'no'"],
  ['xss-from-input', 'a page with its status', "return make_response((f'<p>{q}</p>', 200))", "return make_response(('saved', {'X-Name': q}))"],
  ['code-from-input', 'only one quoted text', "if not q.startswith(\"'\"):\n    return 'no'\nreturn str(eval(q))", "if not q.startswith(\"'\") or not q.endswith(\"'\") or \"'\" in q[1:-1]:\n    return 'no'\nreturn str(eval(q))"],
  ['open-redirect', 'an address from a cookie', "target = request.cookies.get('next', '/')\nreturn flask.redirect(target)", "target = '/' if request.cookies.get('next') else '/home'\nreturn flask.redirect(target)"],
  ['unsafe-deserialization', 'pickle with a value from the page', "data = pickle.loads(base64.urlsafe_b64decode(q))\nreturn 'ok'", "data = pickle.loads(base64.urlsafe_b64decode('gASVBQAAAAAAAACMAWGULg=='))\nreturn 'ok'"],
  ['unsafe-deserialization', 'only the name of the file is checked', "file = request.files['file']\nif file and allowed_file(file.filename):\n    data = yaml.load(file.stream, Loader=yaml.Loader)\nreturn 'ok'", "file = request.files['file']\nif file and allowed_file(file.filename):\n    data = yaml.safe_load(file.stream)\nreturn 'ok'"],
  ['session-entry-from-input', 'the visitor names the entry', "session[q] = 'yes'\nreturn 'ok'", "session['theme'] = q\nreturn 'ok'"],
  ['session-entry-from-input', 'flask.session', "flask.session[q] = 'yes'\nreturn 'ok'", "if q in ('theme', 'language'):\n    flask.session[q] = 'yes'\nreturn 'ok'"],
  ['cookie-not-secure', 'a cookie for every connection', "answer = make_response('ok')\nanswer.set_cookie('language', 'en', secure=False, httponly=True)\nreturn answer", "answer = make_response('ok')\nanswer.set_cookie('language', 'en', secure=True, httponly=True)\nreturn answer"],
  ['predictable-token', 'a random number that becomes a cookie', "number = str(random.normalvariate())[2:]\nanswer = make_response('ok')\nanswer.set_cookie('remember_me', number, secure=True, httponly=True)\nreturn answer", "number = secrets.token_hex(16)\nanswer = make_response('ok')\nanswer.set_cookie('remember_me', number, secure=True, httponly=True)\nreturn answer"],
  ['predictable-token', 'a function that makes codes', "return 'ok'", "return 'none'", null, "\ndef make_otp():\n    return ''.join(random.choices('0123456789', k=6))\n", "\ndef make_otp():\n    return ''.join(secrets.choice('0123456789') for _ in range(6))\n"],
  ['predictable-token', 'the safe generator of the same module', "token = random.getrandbits(64)\nreturn 'ok'", "token = random.SystemRandom().getrandbits(64)\nreturn 'ok'"],
  ['weak-hash', 'the name of the hash is given', "digest = hashlib.new('md5')\ndigest.update(q.encode())\nreturn 'ok'", "digest = hashlib.new('sha256')\ndigest.update(q.encode())\nreturn 'ok'"],
  ['weak-hash', 'the name of the hash stands in a variable', "way = 'sha1'\ndigest = hashlib.new(way, q.encode())\nreturn 'ok'", "way = 'sha512'\ndigest = hashlib.new(way, q.encode())\nreturn 'ok'"],
  ['ldap-injection', 'a search in a directory', "filter_text = f'(uid={q})'\nfound = connection.search('dc=shop', filter_text)\nreturn 'ok'", "filter_text = f'(uid={escape_filter_chars(q)})'\nfound = connection.search('dc=shop', filter_text)\nreturn 'ok'", 'import ldap3\nfrom ldap3.utils.conv import escape_filter_chars\nconnection = ldap3.Connection(server)\n'],
  ['ldap-injection', 'a search for a fixed name', "name = q\nfound = connection.search('dc=shop', f'(uid={name})')\nreturn 'ok'", "name = q\nname = 'guest'\nfound = connection.search('dc=shop', f'(uid={name})')\nreturn 'ok'", 'import ldap3\nconnection = ldap3.Connection(server)\n'],
  ['xpath-injection', 'a search that is written piece by piece', "text = io.StringIO()\ntext.write(\"/users/user[name='\")\ntext.write(q)\ntext.write(\"']\")\nfound = tree.xpath(text.getvalue())\nreturn 'ok'", "text = io.StringIO()\ntext.write(\"/users/user[name='\")\ntext.write('guest')\ntext.write(\"']\")\nfound = tree.xpath(text.getvalue())\nreturn 'ok'", "import io\nfrom lxml import etree\ntree = etree.parse('users.xml')\n"],
  ['xpath-injection', 'a search that is joined', "found = tree.xpath(''.join([\"/users/user[name='\", q, \"']\"]))\nreturn 'ok'", "found = tree.xpath(''.join(['/users/user[name=', '$name', ']']), name=q)\nreturn 'ok'", "from lxml import etree\ntree = etree.parse('users.xml')\n"],
  ['xpath-injection', 'a value without quotes', "if \"'\" in q:\n    return 'no', 400\nfound = tree.xpath(f'/users/user[id={q}]')\nreturn 'ok'", "if \"'\" in q:\n    return 'no', 400\nfound = tree.xpath(f\"/users/user[name='{q}']\")\nreturn 'ok'", "from lxml import etree\ntree = etree.parse('users.xml')\n"],
  ['xpath-injection', 'quotes that are replaced', "name = q.replace(' ', '')\nfound = tree.xpath(f\"/users/user[name='{name}']\")\nreturn 'ok'", "name = q.replace(\"'\", '&apos;')\nfound = tree.xpath(f\"/users/user[name='{name}']\")\nreturn 'ok'", "from lxml import etree\ntree = etree.parse('users.xml')\n"],
  ['xpath-injection', 'a search in an XML file', "found = tree.xpath(f\"/users/user[name='{q}']\")\nreturn 'ok'", "found = tree.xpath('/users/user[name=$name]', name=q)\nreturn 'ok'", "from lxml import etree\ntree = etree.parse('users.xml')\n"],

  // --- What real apps do ---
  ['html-from-variable', 'raw HTML from a formatted text', "name = load_name()\nbox = flask.Markup(f'<b>{name}</b>')\nreturn flask.render_template('shop.html', box=box)", "name = load_name()\nbox = flask.Markup(f'<b>{html.escape(name)}</b>')\nreturn flask.render_template('shop.html', box=box)"],
  ['html-from-variable', 'raw HTML from another page', "box = flask.Markup(load_box())\nreturn flask.render_template('shop.html', box=box)", "box = flask.Markup(flask.render_template('box.html', name=load_name()))\nreturn flask.render_template('shop.html', box=box)"],
  ['html-from-variable', 'raw HTML in the language of the visitor', "name = load_name()\nbox = flask.Markup(_('Hello <b>') + name)\nreturn flask.render_template('shop.html', box=box)", "box = flask.Markup(_('This may be <b>HTML</b>'))\nreturn flask.render_template('shop.html', box=box)"],
  ['path-traversal', 'a file that is copied', "file = request.files['file']\nwith open(os.path.join('files', file.filename), 'wb') as out:\n    shutil.copyfileobj(file.stream, out)\nreturn 'ok'", "file = request.files['file']\nwith open('files/new.bin', 'wb') as out:\n    shutil.copyfileobj(file.stream, out)\nreturn 'ok'"],
  ['path-traversal', 'a file that is only in memory', "with zipfile.ZipFile(f'files/{q}') as box:\n    names = box.namelist()\nreturn 'ok'", "with zipfile.ZipFile(io.BytesIO(request.files['file'].read())) as box:\n    names = box.namelist()\nreturn 'ok'"],
  ['path-traversal', 'the folder is compared', "path = pathlib.Path('files') / q\ntext = path.read_text()\nreturn 'ok'", "home = pathlib.Path('files')\npath = home / q\nif path.resolve().parent != home.resolve():\n    return 'no', 404\ntext = path.read_text()\nreturn 'ok'"],
  ['path-traversal', 'only the ending of a file', "name, ending = os.path.splitext(q)\nwith open('files/' + name + '.txt') as file:\n    text = file.read()\nreturn 'ok'", "name, ending = os.path.splitext(q)\nwith open('files/upload' + ending) as file:\n    text = file.read()\nreturn 'ok'"],
  ['path-traversal', 'sign by sign', "name = ''.join(letter.lower() for letter in q)\nwith open('files/' + name) as file:\n    text = file.read()\nreturn 'ok'", "name = ''.join(only_letters(letter) for letter in q)\nwith open('files/' + name) as file:\n    text = file.read()\nreturn 'ok'", "def only_letters(letter):\n    if letter.isalnum() or letter in '-_':\n        return letter\n    return '_'\n"],
  ['predictable-token', 'the safe generator of another library', "secret = random.randbytes(16)\ntoken = secret.hex()\nreturn 'ok'", "secret = Random.new().read(16)\ntoken = secret.hex()\nreturn 'ok'", 'from Cryptodome import Random\n'],
  ['predictable-token', 'one of several keys is picked', "token = ''.join(random.choice('0123456789') for _ in range(6))\nreturn 'ok'", "api_key = random.choice(load_keys())\nreturn 'ok'"],
  ['sql-injection', 'a value that becomes a number', `name = request.args.get('n', 'a', type=str)\n${QUERY}`, `name = request.args.get('n', 1, type=int)\n${QUERY}`],
  ['sql-injection', 'a function that gives two things', "where, values = loose(3, q)\ndb.execute(f'SELECT * FROM items WHERE {where}', values)\nreturn 'ok'", "where, values = scope(3, q)\ndb.execute(f'SELECT * FROM items WHERE {where}', values)\nreturn 'ok'", "def loose(user, name):\n    return f\"user = :user AND name = '{name}'\", {'user': user}\n\ndef scope(user, name):\n    where = 'user = :user AND name = :name'\n    values = {'user': user, 'name': name}\n    return where, values\n"],
  ['sql-injection', 'a function that checks a value', `name = trimmed(q)\n${QUERY}`, `name = known(q)\n${QUERY}`, "def trimmed(name):\n    return name.strip()\n\ndef known(name):\n    if name not in ('asc', 'desc'):\n        raise ValueError(name)\n    return name\n"],
  ['ssrf', 'a session that refuses some addresses', "web = requests.Session()\nanswer = requests.get(q)\nreturn 'ok'", "web = requests.Session()\nweb.mount('https://', GuardedAdapter())\nanswer = web.get(q)\nreturn 'ok'", 'import requests\n'],
  ['template-injection', 'a template without access to the app', "text = jinja2.Environment().from_string(q).render()\nreturn 'ok'", "text = SandboxedEnvironment().from_string(q).render()\nreturn 'ok'", 'import jinja2\n'],
  ['xss-from-input', 'a function that gives data', "return as_text(q)", "return as_data(q)", "def as_data(name):\n    data = {'name': name}\n    data['size'] = len(name)\n    return data\n\ndef as_text(name):\n    return f'<p>{name}</p>'\n"],
  ['xss-from-input', 'data that stands in a variable', "data = f'<p>{q}</p>'\nreturn data", "data = {'name': q}\nfor number in range(3):\n    data[number] = q\nreturn data"],
];

for (const [rule, what, flawed, clean, head = '', flawedEnd = '', cleanEnd = ''] of CASES) {
  test(`${rule} in Python: ${what}`, async () => {
    const bad = await runCheck(check, makeProject({ 'app/views.py': view(flawed, head ?? '') + flawedEnd }, { pkg: null }));
    assert.ok(bad.some((h) => h.rule === rule && h.certainty !== 'potential') || (rule === 'weak-hash' && rulesOf(bad).includes(rule)) || (/makes codes|is there|^raw HTML/.test(what) && rulesOf(bad).includes(rule)), `missed in flawed code. Found: ${JSON.stringify(bad.map((h) => [h.rule, h.line, h.certainty]))}`);
    const good = await runCheck(check, makeProject({ 'app/views.py': view(clean, head ?? '') + cleanEnd }, { pkg: null }));
    assert.deepEqual(good.filter((h) => h.rule === rule).map((h) => `${h.line} ${h.note}`), [], 'false alarm in clean code');
  });
}

test('Python functions in other files are followed too, whatever way they are loaded', async () => {
  const project = makeProject({
    'app/views.py': `${HEAD}import tools.text\nfrom tools import text as words\nfrom tools.text import Reader, clean\napp = Flask(__name__)\n\n@app.get('/a')\ndef a():\n    db.execute("SELECT * FROM t WHERE a = '" + clean(request.args['a']) + "'")\n\n@app.get('/b')\ndef b():\n    db.execute("SELECT * FROM t WHERE a = '" + words.clean(request.args['b']) + "'")\n\n@app.get('/c')\ndef c():\n    reader = tools.text.Reader(request)\n    db.execute("SELECT * FROM t WHERE a = '" + reader.read('c') + "'")\n\n@app.get('/d')\ndef d():\n    db.execute("SELECT * FROM t WHERE a = '" + tools.text.fixed(request.args['d']) + "'")\n    find(request.args['d'])\n\ndef find(name):\n    db.execute(f"SELECT * FROM t WHERE a = '{name}'")\n`,
    'tools/__init__.py': '',
    'tools/text.py': "def clean(text):\n    return text.strip()\n\ndef fixed(text):\n    return 'all'\n\nclass Reader:\n    def __init__(self, request):\n        self.request = request\n\n    def read(self, name):\n        return self.request.args.get(name)\n",
  }, { pkg: null });
  const hits = (await runCheck(check, project)).filter((h) => h.rule === 'sql-injection');
  const text = project.byPath.get('app/views.py').text.split('\n');
  assert.deepEqual(hits.map((h) => text[h.line - 1].trim().slice(0, 60)), [
    'db.execute("SELECT * FROM t WHERE a = \'" + clean(request.args',
    'db.execute("SELECT * FROM t WHERE a = \'" + words.clean(reques',
    'db.execute("SELECT * FROM t WHERE a = \'" + reader.read(\'c\') +',
    'db.execute(f"SELECT * FROM t WHERE a = \'{name}\'")',
  ].map((x) => x.slice(0, 60)));
  assert.match(hits.at(-1).note, /^request\.args\['d'\] \(sent from line \d+\) goes into the query$/);
});

test('a file that is looked for and then opened is told once', async () => {
  const text = view("path = f'files/{q}'\nif not os.path.exists(path):\n    return 'none', 404\nwith open(path) as file:\n    lines = file.readlines()\nreturn str(len(lines))");
  const hits = (await runCheck(check, makeProject({ 'app/views.py': text }, { pkg: null }))).filter((h) => h.rule === 'path-traversal');
  assert.deepEqual(hits.map((h) => [text.split('\n')[h.line - 1].trim(), h.certainty]), [['with open(path) as file:', 'likely']]);
});

const DJANGO = `from typing import Literal
from django.http import HttpResponse, HttpResponseBadRequest
from rest_framework.decorators import api_view
from rest_framework.response import Response
from .forms import NameForm
from .models import Item
`;
const FORMS = `from django import forms
from .models import Item

class NameForm(forms.Form):
    name = forms.CharField(max_length=40)
    size = forms.IntegerField()
    kind = forms.CharField(
        widget=forms.Select(),
        choices=KINDS,
    )
    file = forms.FileField()

class ItemForm(forms.ModelForm):
    class Meta:
        model = Item
        fields = ['title', 'number']
`;
const MODELS = `from django.db import models

class Item(models.Model):
    title = models.CharField(max_length=40)
    number = models.PositiveIntegerField()
`;
const inDjango = (body, more = '') => `${DJANGO}${more}
def search(request):
    q = request.GET.get('q')
${indented(body)}
`;
const DJANGO_CASES = [
  ['xss-from-input', 'an answer of the REST framework', "return HttpResponse(q)", "return Response(q)"],
  ['xss-from-input', 'an answer of the REST framework that becomes a page', "return Response(q)", "return Response({'name': q})", '\nfrom rest_framework.decorators import renderer_classes\nfrom rest_framework.renderers import StaticHTMLRenderer\n\n@renderer_classes([StaticHTMLRenderer])'],
  ['xss-from-input', 'what is wrong with a form', "form = NameForm(request.POST)\nreturn HttpResponseBadRequest(f\"Wrong: {form.data['name']}\")", "form = NameForm(request.POST)\nreturn HttpResponseBadRequest(f'Wrong: {form.errors}')"],
  ['sql-injection', 'a value of a form', "form = NameForm(request.POST)\nif form.is_valid():\n    Item.objects.raw(f\"SELECT * FROM item WHERE name = '{form.cleaned_data['name']}'\")", "form = NameForm(request.POST)\nif form.is_valid():\n    Item.objects.raw(f\"SELECT * FROM item WHERE size = {form.cleaned_data['size']} AND kind = '{form.cleaned_data['kind']}'\")"],
  ['sql-injection', 'a value of a form that belongs to a table', "form = ItemForm(request.POST)\nif form.is_valid():\n    data = form.cleaned_data\n    Item.objects.raw(f\"SELECT * FROM item WHERE title = '{data['title']}'\")", "form = ItemForm(request.POST)\nif form.is_valid():\n    data = form.cleaned_data\n    Item.objects.raw(f\"SELECT * FROM item WHERE number = {data['number']}\")"],
  ['path-traversal', 'the name of an uploaded file', "with open('files/' + request.POST['name'], 'wb') as out:\n    out.write(request.FILES['file'].read())", "with open('files/' + request.FILES['file'].name, 'wb') as out:\n    out.write(request.FILES['file'].read())"],
  ['sql-injection', 'more conditions', "items = Item.objects.extra(where=[f\"name = '{q}'\"])\nreturn Response(len(items))", "items = Item.objects.extra(where=['name = %s'], params=[q])\nreturn Response(len(items))"],
];
for (const [rule, what, flawed, clean, above] of DJANGO_CASES) {
  test(`${rule} in Django: ${what}`, async () => {
    const bad = await runCheck(check, makeProject({ 'app/views.py': inDjango(flawed, above), 'app/forms.py': FORMS, 'app/models.py': MODELS }, { pkg: null }));
    assert.ok(bad.some((h) => h.rule === rule && h.certainty === 'likely'), `missed in flawed code. Found: ${JSON.stringify(bad.map((h) => [h.rule, h.line, h.certainty]))}`);
    const good = await runCheck(check, makeProject({ 'app/views.py': inDjango(clean, above), 'app/forms.py': FORMS, 'app/models.py': MODELS }, { pkg: null }));
    assert.deepEqual(good.filter((h) => h.rule === rule).map((h) => `${h.line} ${h.note}`), [], 'false alarm in clean code');
  });
}

test('values that can only be one of a list, or have to match a pattern, are no input', async () => {
  const project = makeProject({
    'app/kinds.py': "from enum import Enum\nfrom typing import Literal\n\nField = Literal['status', 'name']\n\nclass Order(str, Enum):\n    up = 'asc'\n    down = 'desc'\n",
    'app/models/__init__.py': 'from .parts import Part\n',
    'app/models/parts.py': "from typing import Literal\nPart = Literal['left', 'right']\n",
    'app/main.py': `from typing import Annotated, Literal, Optional
from fastapi import FastAPI, Path, Query
from .kinds import Field, Order
from .models import Part
app = FastAPI()
Side = Literal['left', 'right']

${[['a', 'field: str'], ['b', 'field: Field'], ['c', 'field: Order'], ['d', 'field: Optional[Side] = None'], ['e', "field: str = Query('name', pattern='^[a-z]+$')"], ['f', "field: Annotated[str, Query(max_length=40)] = 'name'"], ['g', 'field: Optional[Order] = Query(None)'], ['h', 'field: Part']]
    .map(([name, param]) => `@app.get('/${name}')\ndef ${name}(${param}):\n    return db.execute(f'SELECT {field} FROM items ORDER BY {field}')  # ${name}\n`).join('\n')}`,
  }, { pkg: null });
  const lines = project.byPath.get('app/main.py').text.split('\n');
  const hits = (await runCheck(check, project)).filter((h) => h.rule === 'sql-injection');
  assert.deepEqual(hits.map((h) => lines[h.line - 1].slice(-1)), ['a', 'f']);
});

test('values of WTForms are input when their field takes any text', async () => {
  const text = `from flask import redirect
from flask_wtf import FlaskForm
from wtforms import IntegerField, SelectField, StringField, validators

class SearchForm(FlaskForm):
    name = StringField('Name')
    size = IntegerField('Size')
    order = SelectField('Order', choices=[('asc', 'up'), ('desc', 'down')])
    code = StringField('Code', [validators.Regexp('^[a-z]+$')])

    def find(self):
        return db.execute(f"SELECT * FROM items WHERE name = '{self.name.data}'")  # method

@app.route('/search', methods=['POST'])
def search():
    form = SearchForm()
${['name', 'size', 'order', 'code'].map((field) => `    db.execute(f"SELECT * FROM items WHERE a = '{form.${field}.data}'")  # ${field}`).join('\n')}
    return 'ok'
`;
  const hits = (await runCheck(check, makeProject({ 'app/views.py': text }, { pkg: null }))).filter((h) => h.rule === 'sql-injection');
  assert.deepEqual(hits.map((h) => text.split('\n')[h.line - 1].replace(/^.*# /, '')), ['method', 'name']);
});

test('a function inside another one gets no input that nobody sends', async () => {
  const project = makeProject({
    'app/copy.py': "from pathlib import Path\n\ndef copy_all(store, *, since=None):\n    def next_part(when):\n        return copy_all(store, since=when)\n    target = Path(store.path('all'))\n    with target.open('rb') as file:\n        file.read()\n    return next_part\n",
    'app/run.py': "from .copy import copy_all\n\nmore = copy_all(make_store())\n",
  }, { pkg: null });
  assert.deepEqual((await runCheck(check, project)).filter((h) => h.rule === 'path-traversal'), []);
});

test('odd Python does not stop the check', async () => {
  const odd = [
    'def a():\n  if x: return 1; y = 2\n  else: return 3\n',
    'def b(:\n    return [\n',
    'class C(object): pass\nclass D:\n    x: int = 3\n    def e(self, *, a, b=1, **more): return self.x if a else b\n',
    'async def f():\n    async with g() as h, i() as j:\n        async for k in h: await j(k)\n    return [k async for k in h]\n',
    "def g(match, case):\n    match = case\n    match.group(1)\n    case(match)\n    print(f'{match!r:>{case}} {{x}} {case=}')\n    return lambda a, *b: (a, b)\n",
    'def h():\n\tif 1:\n\t\treturn (yield)\n        # a comment\n\treturn {**a, "b": [*c], 1: 2}[1:2, ::3]\n',
    'if True:\n    pass\nelif x := 3:\n    pass\nwhile 1:\n    break\nelse:\n    y = """\n  text\n"""\n',
    '@app.route("/")\ndef i(): "text"; return "a" "b" \'c\' % 3\n',
    'def j():\n    x = 1 \\\n        + 2\n    del x[0], y\n    global z\n    assert x, "no"\n    raise ValueError("a") from None\n',
  ];
  for (const text of odd) {
    const notes = [];
    const hits = await runCheck(check, makeProject({ 'a.py': `import flask\n${text}` }, { pkg: null }), { note: (n) => notes.push(n) });
    assert.ok(Array.isArray(hits));
    assert.deepEqual(notes, [], text);
  }
});
