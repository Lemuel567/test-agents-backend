// Harmless code from real apps that the checks for beginner bugs once took for flaws, each next to a real flaw that looks almost the same.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cases, line, look } from './pairs.js';

const page = (body, title = 'Shop') => line('<!doctype html>', `<html lang="en"><head><meta charset="utf-8"><title>${title}</title></head><body><h1>${title}</h1>`, body, '</body></html>');
const urls = (...rows) => ({
  'requirements.txt': 'Django==5.2\n', 'manage.py': 'import django\n', 'shop/__init__.py': '', 'shop/views.py': line('from django.http import HttpResponse', 'def home(request):', '    return HttpResponse("Hello")', 'def join(request):', '    return HttpResponse("Join")', 'def closed(request):', '    return HttpResponse("Closed")'),
  'shop/urls.py': line(...rows),
});
const CORE = ['from django.urls import include, path', 'from . import views'];

cases([
  {
    rule: 'route-never-reached', about: 'Django, the same address in different places',
    fine: [
      urls(...CORE, 'urlpatterns = [', '    path("api/", include([', '        path("join/", views.join),', '    ])),', '    path("accounts/", include([', '        path("join/", views.closed),', '    ])),', ']'),
      urls('"""All addresses of the shop', '', 'Examples:', '    path("", views.home, name="home")', '    path("", Home.as_view(), name="home")', '"""', ...CORE, 'urlpatterns = [path("", views.home, name="home")]'),
    ],
    flawed: urls(...CORE, 'urlpatterns = [', '    path("api/", include([', '        path("join/", views.join),', '        path("join/", views.closed),', '    ])),', ']'),
  },
  {
    rule: 'wrong-param', about: 'Flask, a line that stays open gets the connection',
    fine: { 'requirements.txt': 'flask\nflask-sock\n', 'app.py': line('from flask import Flask', 'from flask_sock import Sock', 'app = Flask(__name__)', 'sock = Sock(app)', '@sock.route("/echo")', 'def echo(ws):', '    while True:', '        ws.send(ws.receive())') },
    flawed: { 'requirements.txt': 'flask\n', 'app.py': line('from flask import Flask', 'app = Flask(__name__)', '@app.route("/notes")', 'def notes(number):', '    return str(number)') },
  },
  {
    rule: 'missing-await', about: 'Python, a function of the same name somewhere else in the app',
    fine: { 'a.py': line('def pause(signal, receiver):', '    signal.disconnect_all(receiver)', '    return True'), 'b.py': line('class Chat:', '    async def disconnect_all(self, code):', '        print(code)') },
    flawed: { 'a.py': line('from b import disconnect_all', 'async def pause():', '    disconnect_all(5)', '    return True'), 'b.py': line('async def disconnect_all(code):', '    print(code)') },
  },
  {
    rule: 'always-true', about: 'JavaScript, a question for a field that gives true or a message',
    fine: [
      { 'src/form.js': line("export const rules = [(v) => v.length > 1 || 'Two steps are required', (v) => v > 0 || 'Required'];") },
      { 'src/form.js': line("export function check(name) {\n  return name.length > 2 || 'Please write your whole name';\n}") },
      { 'app.py': line('def check(name):', '    return len(name) > 2 or "Please write your whole name"') },
    ],
    flawed: [
      { 'src/roles.js': line("export const mayEdit = (user) => user.role === 'admin' || 'editor';") },
      { 'src/roles.js': line("export function show(user) {\n  if (user.role === 'admin' || 'Head of the team') return 'all';\n  return 'some';\n}") },
    ],
  },
  {
    rule: 'broken-import', about: 'Python, a library with the same name as a file next to it',
    fine: [
      { 'documents/__init__.py': '', 'documents/regex.py': line('def search(text):', '    return text'), 'documents/match.py': line('import regex', 'from regex import Match', '', 'FLAGS = regex.IGNORECASE', '', 'def find(text) -> Match:', "    return regex.compile('tea', FLAGS).search(text)") },
    ],
    flawed: [
      { 'documents/__init__.py': '', 'documents/words.py': line('def search(text):', '    return text'), 'documents/match.py': line('from .words import serch', '', 'print(serch("tea"))') },
      { 'words.py': line('def search(text):', '    return text'), 'match.py': line('import words', '', 'print(words.serch("tea"))') },
    ],
  },
  {
    rule: 'unknown-page-name', about: 'Django, names that a library for sign-ins makes for each company',
    fine: { 'shop/urls.py': line('from django.urls import include, path', 'from . import views', '', "urlpatterns = [path('', views.home, name='home'), path('accounts/', include('allauth.urls'))]"), 'shop/views.py': line('from django.shortcuts import redirect, render', '', 'def home(request):', "    return render(request, 'home.html')", '', 'def enter(request):', "    return redirect('google_login')") },
    flawed: { 'shop/urls.py': line('from django.urls import path', 'from . import views', '', "urlpatterns = [path('', views.home, name='home'), path('enter/', views.enter, name='enter')]"), 'shop/views.py': line('from django.shortcuts import redirect, render', '', 'def home(request):', "    return render(request, 'home.html')", '', 'def enter(request):', "    return redirect('google_login')") },
  },
  {
    rule: 'literal-placeholder', about: 'a place for a value that is put back into a text on purpose',
    fine: { 'src/page.js': line("export function clean(html, title) {\n  return html.replace(/<title>.*?<\\/title>/, '<title>${title}</title>') + title;\n}") },
    flawed: { 'src/page.js': line("export function show(title) {\n  return '<title>${title}</title>';\n}") },
  },
  {
    rule: 'syntax-error', about: 'scripts that Java and PHP fill in before they send the page',
    fine: [
      { 'pom.xml': '<project/>', 'src/main/webapp/setup.jsp': page('<script>\n  show("<p><fmt:message key="text.sorry" />: " + status + "</p>");\n</script>') },
      { 'profile.php': line('<?php foreach ($links as $link): ?>', '  <?php echo "<script>showIcon(\'{$link[\'Link\']}\');</script>"; ?>', '<?php endforeach; ?>') },
    ],
    flawed: [
      { 'pom.xml': '<project/>', 'src/main/webapp/setup.jsp': page('<script>\n  show("<p>Sorry: " + status + "</p>";\n</script>') },
      { 'profile.php': line('<?php echo "Hello"; ?>', '<script>showIcon(;</script>') },
    ],
  },
]);

test('a script that says "onload" and uses a chart library is read to its end', async () => {
  const { hits } = await look({ 'assets/chart.js': line('Board.part("chart", function (box, options) {', '  this.render = function () {', '    var all = options.rows;', '    c3.generate({ data: { rows: all } });', '    box.onclick = function () { Chart.show(all); };', '  };', '});') });
  assert.deepEqual(hits.filter((h) => h.rule === 'will-crash'), []);
});

test('several elements that are missing for one script are told once', async () => {
  const { hits } = await look({ 'index.html': page('<p id="clock">Now</p>\n<script>\n  document.getElementById("hours").innerText = 5;\n  document.getElementById("minutes").innerText = 10;\n  document.getElementById("seconds").innerText = 20;\n</script>') });
  assert.deepEqual(hits.filter((h) => h.rule === 'will-crash').map((h) => `${h.line} ${h.note}`), ['5 No element of the page has the id "hours". The same goes for 2 more, such as the id "minutes"']);
});

test('a gap in the bottom of every page is told once, with the number of pages', async () => {
  const told = async (foot, rule) => {
    const { hits } = await look({ 'about.html': page(foot, 'About'), 'index.html': page(foot), 'team.html': page(foot, 'Team') });
    return hits.filter((h) => h.rule === rule).map((h) => `${h.file} ${/(?:One|\d+) more pages? ha\w+ the same gap$/.exec(h.note)?.[0]}`);
  };
  assert.deepEqual(await told('<script src="js/menu.js"></script>', 'broken-import'), ['about.html 2 more pages have the same gap']);
  assert.deepEqual(await told('<form><label>Email <input name="email"></label><button>Join</button></form>', 'dead-form'), ['about.html 2 more pages have the same gap']);
});
