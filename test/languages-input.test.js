// What visitors send, followed through Java, Kotlin, C#, Go and Ruby.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import check from '../src/checks/text/others.js';
import { makeProject, rulesOf, runCheck } from './helpers.js';
import { APPS } from './small-apps.js';

// rule → [language, flawed code, clean code]
const CASES = {
  'sql-injection': [
    ['Java', `return db.queryForList("SELECT * FROM items WHERE name = '" + q + "'");`, 'return db.queryForList("SELECT * FROM items WHERE name = ?", q);'],
    ['Java', `String sql = String.format("SELECT * FROM items WHERE name = '%s'", q);\nreturn db.queryForList(sql);`, 'return db.queryForList("SELECT * FROM items WHERE id = " + n);'],
    ['Java', `StringBuilder sql = new StringBuilder("SELECT * FROM items WHERE name = '");\nsql.append(q).append("'");\nreturn db.queryForList(sql.toString());`, 'StringBuilder sql = new StringBuilder("SELECT * FROM items WHERE 1 = 1");\nif (q != null) sql.append(" AND name = ?");\nreturn db.queryForList(sql.toString(), q);'],
    ['Java', `String name = request.getHeader("X-Name");\nreturn em.createQuery("SELECT i FROM Item i WHERE i.name = '" + name.trim() + "'").getResultList();`, `return em.createQuery("SELECT i FROM Item i WHERE i.name = :name").setParameter("name", request.getHeader("X-Name")).getResultList();`],
    ['Kotlin', `return db.queryForList("SELECT * FROM items WHERE name = '$q'")`, 'return db.queryForList("SELECT * FROM items WHERE name = ?", q)'],
    ['Kotlin', `val sql = """SELECT * FROM items\n  WHERE name = '\${q.trim()}'"""\nreturn db.queryForList(sql)`, 'return db.queryForList("SELECT * FROM items WHERE id = $n")'],
    ['C#', `var found = _context.Items.FromSqlRaw($"SELECT * FROM Items WHERE Name = '{q}'");\nreturn Json(found);`, `var found = _context.Items.FromSqlInterpolated($"SELECT * FROM Items WHERE Name = {q}");\nreturn Json(found);`],
    ['C#', `var command = new SqlCommand("SELECT * FROM Items WHERE Name = '" + q + "'", connection);\nreturn Json(command.ExecuteScalar());`, `var command = new SqlCommand("SELECT * FROM Items WHERE Name = @name", connection);\ncommand.Parameters.AddWithValue("@name", q);\nreturn Json(command.ExecuteScalar());`],
    ['Go', `rows, err := db.Query("SELECT * FROM items WHERE name = '" + q + "'")\nshow(w, rows, err)`, 'rows, err := db.Query("SELECT * FROM items WHERE name = $1", q)\nshow(w, rows, err)'],
    ['Go', `sql := fmt.Sprintf("SELECT * FROM items WHERE name = '%s'", q)\nrows, err := db.Query(sql)\nshow(w, rows, err)`, 'sql := fmt.Sprintf("SELECT * FROM items WHERE id = %d", n)\nrows, err := db.Query(sql)\nshow(w, rows, err)'],
    ['Ruby', `@items = Item.where("name = '#{q}'")`, '@items = Item.where("name = ?", q)'],
    ['Ruby', '@items = Item.order("#{params[:sort]} asc")', '@items = Item.where(name: q).order(:name)'],
  ],
  'command-injection': [
    ['Java', 'Runtime.getRuntime().exec("convert " + q);\nreturn "ok";', 'new ProcessBuilder("convert", q).start();\nreturn "ok";'],
    ['Java', 'new ProcessBuilder("sh", "-c", "convert " + q).start();\nreturn "ok";', 'new ProcessBuilder("sh", "-c", "convert all").start();\nreturn "ok";'],
    ['Kotlin', 'ProcessBuilder("sh", "-c", "convert $q").start()\nreturn "ok"', 'ProcessBuilder("convert", q).start()\nreturn "ok"'],
    ['C#', 'Process.Start("cmd.exe", "/c convert " + q);\nreturn Ok();', 'Process.Start("convert.exe", "all");\nreturn Ok();'],
    ['Go', 'out, err := exec.Command("sh", "-c", "convert "+q).Output()\nshow(w, out, err)', 'out, err := exec.Command("convert", q).Output()\nshow(w, out, err)'],
    ['Ruby', 'system("convert #{q}")\nhead :ok', 'system("convert", q)\nhead :ok'],
    ['Ruby', '@out = `convert #{q}`', '@out = `convert #{Shellwords.escape(q)}`'],
  ],
  'path-traversal': [
    ['Java', 'return Files.readString(Path.of("files/" + q));', 'Path file = base.resolve(q).normalize();\nif (!file.startsWith(base)) throw new ResponseStatusException(HttpStatus.NOT_FOUND);\nreturn Files.readString(file);'],
    ['Kotlin', 'return File("files/$q").readText()', 'return File("files/$n.txt").readText()'],
    ['C#', 'return PhysicalFile("files/" + q, "application/pdf");', 'return PhysicalFile("files/" + Path.GetFileName(q), "application/pdf");'],
    ['Go', 'http.ServeFile(w, r, "files/"+q)', 'http.ServeFile(w, r, "files/"+filepath.Base(q))'],
    ['Ruby', 'send_file "files/#{q}"', 'send_file "files/#{File.basename(q)}"'],
  ],
  'open-redirect': [
    ['Java', 'response.sendRedirect(q);\nreturn null;', 'response.sendRedirect("/items?q=" + q);\nreturn null;'],
    ['Java', 'return "redirect:" + q;', 'return "redirect:/items";'],
    ['Kotlin', 'response.sendRedirect(q)\nreturn "ok"', 'response.sendRedirect("/items")\nreturn "ok"'],
    ['C#', 'return Redirect(q);', 'return LocalRedirect(q);'],
    ['C#', 'return Redirect(Request.Query["next"]);', 'if (!Url.IsLocalUrl(q)) return RedirectToAction("List");\nreturn Redirect(q);'],
    ['Go', 'http.Redirect(w, r, q, http.StatusFound)', 'http.Redirect(w, r, "/items", http.StatusFound)'],
    ['Ruby', 'redirect_to q', 'redirect_to items_path'],
  ],
  ssrf: [
    ['Java', 'return new RestTemplate().getForObject(q, String.class);', 'return new RestTemplate().getForObject("https://api.example.com/items/{id}", String.class, n);'],
    ['Java', 'URL url = new URL(q);\nreturn new String(url.openStream().readAllBytes());', 'URL url = new URL(q);\nif (!ALLOWED.contains(url.getHost())) throw new IllegalArgumentException("Not allowed");\nreturn new String(url.openStream().readAllBytes());'],
    ['Kotlin', 'return URL(q).readText()', 'return URL("https://api.example.com/items/$n").readText()'],
    ['C#', 'return Content(await _client.GetStringAsync(q));', 'return Content(await _client.GetStringAsync("https://api.example.com/items/" + n));'],
    ['Go', 'res, err := http.Get(q)\nshow(w, res, err)', 'res, err := client.Get(fmt.Sprintf("https://api.example.com/items/%d", n))\nshow(w, res, err)'],
    ['Ruby', '@page = Net::HTTP.get(URI(q))', '@page = Net::HTTP.get(URI("https://api.example.com/items/#{n}"))'],
  ],
  'xss-from-input': [
    ['Java', 'response.setContentType("text/html");\nresponse.getWriter().println("<p>" + q + "</p>");\nreturn null;', 'response.setContentType("text/html");\nresponse.getWriter().println("<p>" + HtmlUtils.htmlEscape(q) + "</p>");\nreturn null;'],
    ['C#', 'return Content("<p>" + q + "</p>", "text/html");', 'return Content("<p>" + HtmlEncoder.Default.Encode(q) + "</p>", "text/html");'],
    ['Go', 'fmt.Fprintf(w, "<p>%s</p>", q)', 'fmt.Fprintf(w, "<p>%s</p>", html.EscapeString(q))'],
    ['Ruby', 'render html: "<p>#{q}</p>".html_safe', 'render html: helpers.tag.p(q)'],
  ],
  'code-from-input': [
    ['Java', 'return new ScriptEngineManager().getEngineByName("js").eval(q);', 'return new ScriptEngineManager().getEngineByName("js").eval("1 + 1");'],
    ['Java', 'return new SpelExpressionParser().parseExpression(q).getValue();', 'return new SpelExpressionParser().parseExpression("name.length()").getValue();'],
    ['C#', 'return Json(await CSharpScript.EvaluateAsync(q));', 'return Json(await CSharpScript.EvaluateAsync("1 + 1"));'],
    ['Ruby', '@total = eval(q)', '@total = n + 1'],
    ['Ruby', '@item = q.constantize.new', '@item = { "book" => Book, "film" => Film }.fetch(q).new'],
  ],
  'template-injection': [
    ['Go', 't, err := template.New("page").Parse("<p>" + q + "</p>")\nshow(w, t, err)', 't, err := template.New("page").Parse("<p>{{.}}</p>")\nshow(w, t, err)'],
    ['Ruby', 'render inline: "<p>#{q}</p>"', 'render inline: "<p><%= @name %></p>"'],
  ],
  'unsafe-deserialization': [
    ['Java', 'return new ObjectInputStream(request.getInputStream()).readObject();', 'return new ObjectMapper().readValue(request.getInputStream(), Item.class);'],
    ['C#', 'return Json(new BinaryFormatter().Deserialize(Request.Body));', 'return Json(await JsonSerializer.DeserializeAsync<Item>(Request.Body));'],
    ['Ruby', '@cart = Marshal.load(Base64.decode64(q))', '@cart = JSON.parse(q)'],
    ['Ruby', '@cart = YAML.load(q)', '@cart = YAML.safe_load(q)'],
  ],
  'nosql-injection': [
    ['Go', 'var filter bson.M\nif err := json.NewDecoder(r.Body).Decode(&filter); err != nil {\n    return\n}\nusers.FindOne(r.Context(), filter)', 'users.FindOne(r.Context(), bson.M{"name": q})'],
  ],
};

test('input is followed into a C# method with a type in its name', async () => {
  const app = (value) => makeProject({
    'Data/Store.cs': 'public class Store {\n  private readonly IDbConnection _db;\n  public IEnumerable<T> Find<T>(string name) {\n    return _db.Query<T>("SELECT * FROM Items WHERE Name = \'" + name + "\'");\n  }\n}',
    'Controllers/ItemsController.cs': `[ApiController]\n[Route("items")]\npublic class ItemsController : ControllerBase {\n  private readonly Store _store;\n  [HttpGet]\n  public IActionResult Search(string q) {\n    return Ok(_store.Find<Item>(${value}));\n  }\n}`,
  }, { pkg: null });
  const hit = (await runCheck(check, app('q'))).find((h) => h.rule === 'sql-injection');
  assert.equal(hit?.file, 'Data/Store.cs');
  assert.ok(!rulesOf(await runCheck(check, app('"books"'))).includes('sql-injection'));
});

for (const [rule, list] of Object.entries(CASES)) {
  list.forEach(([lang, flawed, clean], i) => {
    test(`${rule} in ${lang} (${i + 1})`, async () => {
      const bad = await runCheck(check, makeProject(APPS[lang](flawed), { pkg: null }));
      const hit = bad.find((h) => h.rule === rule);
      assert.ok(hit, `missed in flawed code. Found: ${rulesOf(bad)}`);
      assert.notEqual(hit.certainty, 'potential', `only a guess: ${JSON.stringify(hit)}`);
      const good = await runCheck(check, makeProject(APPS[lang](clean), { pkg: null }));
      assert.ok(!rulesOf(good).includes(rule), `false alarm in clean code: ${JSON.stringify(good.filter((h) => h.rule === rule))}`);
    });
  });
}
