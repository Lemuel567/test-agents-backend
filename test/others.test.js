import assert from 'node:assert/strict';
import { test } from 'node:test';
import check from '../src/checks/text/others.js';
import { makeProject, rulesOf, runCheck } from './helpers.js';

const CASES = [
  ['Java', 'sql-injection', 'A.java', 'class A { void a(HttpServletRequest request) { String id = request.getParameter("id"); st.executeQuery("SELECT * FROM users WHERE id = \'" + id + "\'"); } }', 'class A { void a(HttpServletRequest request) { String id = request.getParameter("id"); PreparedStatement p = c.prepareStatement("SELECT * FROM users WHERE id = ?"); p.setString(1, id); } }'],
  ['Java', 'broken-logic', 'A.java', 'class A { boolean a(String s) { return s == "admin"; } }', 'class A { boolean a(String s) { return s != null && s.equals("admin"); } }'],
  ['Java', 'xxe', 'A.java', 'class A { void a() { var f = DocumentBuilderFactory.newInstance(); } }', 'class A { void a() { var f = DocumentBuilderFactory.newInstance(); f.setFeature("http://apache.org/xml/features/disallow-doctype-decl", true); } }'],
  ['Java', 'swallowed-error', 'A.java', 'class A { void a() { try { b(); } catch (Exception e) { } } }', 'class A { void a() { try { b(); } catch (Exception e) { log.error("b failed", e); } } }'],
  ['Java', 'command-injection', 'A.java', 'class A { void a(@RequestParam String host) { Runtime.getRuntime().exec("ping " + host); } }', 'class A { void a(@RequestParam String host) { new ProcessBuilder("ping", host).start(); } }'],
  ['C#', 'sql-injection', 'A.cs', 'class A { void B([FromQuery] string name) { db.Database.ExecuteSqlRaw($"SELECT * FROM Users WHERE Name = \'{name}\'"); } }', 'class A { void B([FromQuery] string name) { db.Users.FromSqlInterpolated($"SELECT * FROM Users WHERE Name = {name}"); } }'],
  ['C#', 'cors-any-site', 'P.cs', 'app.UseCors(p => p.AllowAnyOrigin().AllowAnyHeader());', 'app.UseCors(p => p.WithOrigins("https://a.example"));'],
  ['Go', 'sql-injection', 'a.go', 'func a(w http.ResponseWriter, r *http.Request) {\n name := r.URL.Query().Get("name")\n db.Query(fmt.Sprintf("SELECT * FROM users WHERE name = \'%s\'", name))\n}', 'func a(w http.ResponseWriter, r *http.Request) {\n name := r.URL.Query().Get("name")\n db.Query("SELECT * FROM users WHERE name = $1", name)\n}'],
  ['Go', 'html-from-variable', 'a.go', 'import (\n "net/http"\n "text/template"\n)\nvar page = template.Must(template.ParseFiles("order.html"))\nfunc show(w http.ResponseWriter, r *http.Request) { page.Execute(w, load(r)) }', 'import (\n "net/http"\n "html/template"\n)\nvar page = template.Must(template.ParseFiles("order.html"))\nfunc show(w http.ResponseWriter, r *http.Request) { page.Execute(w, load(r)) }'],
  ['Go: plain text', 'html-from-variable', 'a.go', 'import (\n "net/http"\n "text/template"\n)\nfunc show(c *gin.Context) { page.ExecuteTemplate(c.Writer, "order", load(c)) }', 'import (\n "net/http"\n "text/template"\n)\nfunc show(w http.ResponseWriter, r *http.Request) { w.Header().Set("Content-Type", "text/plain"); page.Execute(w, load(r)) }'],
  ['Go', 'tls-check-off', 'a.go', 'var t = &tls.Config{InsecureSkipVerify: true}', 'var t = &tls.Config{MinVersion: tls.VersionTLS12}'],
  ['Ruby', 'sql-injection', 'a.rb', 'def index\n  @u = User.where("name = \'#{params[:name]}\'")\nend', 'def index\n  @u = User.where("name = ?", params[:name])\nend'],
  ['Ruby', 'mass-assignment', 'a.rb', 'User.create(params[:user])', 'User.create(params.require(:user).permit(:name))'],
  ['Kotlin', 'sql-injection', 'a.kt', 'fun a(@RequestParam name: String) { db.query("SELECT * FROM t WHERE name = \'$name\'") }', 'fun a(@RequestParam name: String) { db.query("SELECT * FROM t WHERE name = ?", name) }'],
];

for (const [lang, rule, path, flawed, clean] of CASES) {
  test(`${lang}: ${rule}`, async () => {
    const bad = await runCheck(check, makeProject({ [path]: flawed }, { pkg: null }));
    assert.ok(rulesOf(bad).includes(rule), `missed in flawed code. Found: ${rulesOf(bad)}`);
    const good = await runCheck(check, makeProject({ [path]: clean }, { pkg: null }));
    assert.ok(!rulesOf(good).includes(rule), `false alarm in clean code: ${JSON.stringify(good.filter((h) => h.rule === rule))}`);
  });
}

test('comments are not judged', async () => {
  const hits = await runCheck(check, makeProject({ 'A.java': '// s == "admin"\n/* catch (Exception e) { } */\nclass A { String u = "http://www.w3.org/2000/svg"; }' }, { pkg: null }));
  assert.deepEqual(rulesOf(hits), []);
});
