// Pages that mix HTML with code, and values that one file sends and another shows.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import others from '../src/checks/text/others.js';
import php from '../src/checks/text/php.js';
import python from '../src/checks/text/python.js';
import js from '../src/checks/js/index.js';
import pages from '../src/checks/web/pages.js';
import { codeOfPage } from '../src/checks/code/server-pages.js';
import { makeProject, runCheck } from './helpers.js';

// Runs the code checks first, as the product does, and then the pages.
async function shown(files, code = others, rule = 'xss-from-input') {
  const project = makeProject(files, { pkg: null });
  const hits = code.applies(project) ? await runCheck(code, project) : [];
  if (pages.applies(project)) hits.push(...await runCheck(pages, project));
  return [...new Set(hits.filter((h) => h.rule === rule).map((h) => `${h.file.split('/').at(-1)}:${h.line} ${h.certainty}`))].sort();
}

test('JSP: what a visitor sends is shown in the page', async () => {
  assert.deepEqual(await shown({ 'src/main/webapp/search.jsp': '<%@ page contentType="text/html" %>\n<h1><%= request.getParameter("q") %></h1>\n<p>${param.q}</p>\n<p><c:out value="${param.q}"/></p>\n<p><c:out value="${param.q}" escapeXml="false"/></p>\n<p>${fn:escapeXml(param.q)}</p>\n' }), ['search.jsp:2 likely', 'search.jsp:3 likely', 'search.jsp:5 likely']);
});

test('JSP: code between the tags is read in one piece', async () => {
  const page = '<%\n  String id = request.getParameter("id");\n  if (id != null) {\n%>\n  <p>found</p>\n<%\n    st.executeQuery("SELECT * FROM items WHERE id = \'" + id + "\'");\n  }\n%>\n<%! String name() { return "x"; } %>\n';
  assert.deepEqual(await shown({ 'web/item.jsp': page }, others, 'sql-injection'), ['item.jsp:7 likely']);
  const safe = page.replace('"SELECT * FROM items WHERE id = \'" + id + "\'"', '"SELECT 1"');
  assert.deepEqual(await shown({ 'web/item.jsp': safe }, others, 'sql-injection'), []);
});

test('Spring sends a value to a JSP page', async () => {
  const files = (page) => ({
    'src/main/java/shop/FindController.java': '@Controller\npublic class FindController {\n  @GetMapping("/find")\n  public String find(@RequestParam String q, Model model) {\n    model.addAttribute("q", q);\n    model.addAttribute("title", "Find");\n    return "find";\n  }\n}\n',
    'src/main/webapp/WEB-INF/views/find.jsp': page,
  });
  assert.deepEqual(await shown(files('<html>\n<h1><%= request.getAttribute("q") %></h1>\n<h2><%= request.getAttribute("title") %></h2>\n</html>')), ['find.jsp:2 likely']);
  assert.deepEqual(await shown(files('<h1><%= HtmlUtils.htmlEscape((String) request.getAttribute("q")) %></h1>')), []);
});

test('ASPX: Request in the page, and a label that shows it', async () => {
  assert.deepEqual(await shown({ 'Search.aspx': '<%@ Page Language="C#" %>\n<h1><%= Request["q"] %></h1>\n<h2><%: Request["q"] %></h2>\n<script runat="server">\n  void Page_Load(object sender, EventArgs e) {\n    lblTitle.Text = Request.QueryString["q"];\n    lblSafe.Text = Server.HtmlEncode(Request.QueryString["q"]);\n  }\n</script>\n<asp:Label ID="lblTitle" runat="server" />\n<asp:Label ID="lblSafe" runat="server" />\n' }), ['Search.aspx:2 likely', 'Search.aspx:6 likely']);
});

test('Visual Basic pages are not read as C#', () => {
  const project = makeProject({ 'a.aspx': '<%@ Page Language="VB" %>\n<%= Request("q") %>' }, { pkg: null });
  assert.equal(codeOfPage(project.files[0], project), null);
});

test('ERB: Rails cleans <%= %>, Sinatra does not', async () => {
  assert.deepEqual(await shown({ 'app/views/items/index.html.erb': '<h1><%= params[:q] %></h1>\n<h2><%= raw params[:q] %></h2>\n<h3><%== params[:q] %></h3>\n' }), ['index.html.erb:2 likely', 'index.html.erb:3 likely']);
  assert.deepEqual(await shown({ 'views/index.erb': '<h1><%= params[:q] %></h1>\n', 'app.rb': "require 'sinatra'\nget '/' do\n  erb :index\nend\n" }), ['index.erb:1 likely']);
});

test('the lines of a page stay where they are', () => {
  const text = '<p>\n<% if (a) {\n   b(); // done %>\n</p>\n<%= c %>\n<% } %>\n';
  const project = makeProject({ 'a.jsp': text }, { pkg: null });
  const page = codeOfPage(project.files[0], project);
  assert.equal(page.text.split('\n').length, text.split('\n').length);
  assert.match(page.text.split('\n')[4], /^out\.print\( c\);/);
});

// name, check, the code that fills the page, the page, and its safe version
const HANDED = [
  ['Express and EJS', js, { 'package.json': '{"dependencies":{"express":"^5.0.0","ejs":"^3.1.10"}}', 'app.js': "const express = require('express');\nconst app = express();\napp.get('/search', (req, res) => {\n  const q = req.query.q;\n  res.render('search', { q, title: 'Search' });\n});\napp.listen(process.env.PORT);\n" }, 'views/search.ejs', '<h1><%- q %></h1>', '<h1><%= q %></h1><%- title %>'],
  ['Flask and Jinja', python, { 'app.py': "from flask import Flask, render_template, request\napp = Flask(__name__)\n\n@app.route('/search')\ndef search():\n    q = request.args.get('q', '')\n    return render_template('search.html', q=q, title='Search')\n" }, 'templates/search.html', '<h1>{{ q|safe }}</h1>', '<h1>{{ q }}</h1>{{ title|safe }}'],
  ['Django', python, { 'shop/views.py': "from django.shortcuts import render\n\ndef search(request):\n    context = {'q': request.GET.get('q'), 'title': 'Search'}\n    return render(request, 'shop/search.html', context)\n" }, 'shop/templates/shop/search.html', '<h1>{{ q|safe }}</h1>', '<h1>{{ q }}</h1>{{ title|safe }}'],
  ['Laravel and Blade', php, { 'app/Http/Controllers/SearchController.php': "<?php\nclass SearchController extends Controller {\n  public function index(Request $request) {\n    $q = $request->input('q');\n    return view('shop.search', ['q' => $q, 'title' => 'Search']);\n  }\n}\n" }, 'resources/views/shop/search.blade.php', '<h1>{!! $q !!}</h1>', '<h1>{{ $q }}</h1>{!! $title !!}'],
  ['Spring and Thymeleaf', others, { 'src/main/java/shop/FindController.java': '@Controller\npublic class FindController {\n  @GetMapping("/search")\n  public String find(@RequestParam String q, Model model) {\n    model.addAttribute("q", q);\n    return "search";\n  }\n}\n' }, 'src/main/resources/templates/search.html', '<h1 th:utext="${q}">x</h1>', '<h1 th:text="${q}">x</h1>'],
  ['ASP.NET and Razor', others, { 'Controllers/ShopController.cs': 'public class ShopController : Controller {\n  [HttpGet("/search")]\n  public IActionResult Search(string q) {\n    ViewBag.Q = q;\n    return View();\n  }\n}\n' }, 'Views/Shop/Search.cshtml', '<h1>@Html.Raw(ViewBag.Q)</h1>', '<h1>@ViewBag.Q</h1>'],
];
for (const [name, check, code, path, flawed, clean] of HANDED) {
  test(`a value goes from the server code to the page: ${name}`, async () => {
    assert.deepEqual(await shown({ ...code, [path]: flawed }, check), [`${path.split('/').at(-1)}:1 likely`]);
    assert.deepEqual(await shown({ ...code, [path]: clean }, check), []);
  });
}

test('two apps with a page of the same name are kept apart', async () => {
  const app = (value) => `from flask import Flask, render_template, request\napp = Flask(__name__)\n\n@app.route('/')\ndef home():\n    return render_template('home.html', q=${value})\n`;
  assert.deepEqual(await shown({ 'one/app.py': app("request.args.get('q')"), 'one/templates/home.html': '{{ q|safe }}', 'two/app.py': app("'fixed'"), 'two/templates/home.html': '\n{{ q|safe }}' }, python), ['home.html:1 likely']);
});
