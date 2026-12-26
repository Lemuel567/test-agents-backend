// Values that a replacement makes safe, in the languages other than JavaScript, and values that it does not.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CODE_CHECKS } from '../src/checks/index.js';
import { makeProject } from './helpers.js';

const WATCHED = /^(?:sql-injection|sql-string-building|xss-from-input|command-injection|command-string-building|path-traversal|open-redirect|ssrf|log-forging|html-from-variable)$/;
async function found(path, code) {
  const project = makeProject({ [path]: code }, { pkg: null });
  const hits = [];
  for (const { check } of CODE_CHECKS) if (check.applies(project)) await check.run({ project, report: (h) => hits.push(h), note() {}, cannot() {}, progress: async () => {}, fact() {} });
  return hits.filter((h) => WATCHED.test(h.rule)).map((h) => `${h.rule} ${h.line}`);
}

const java = (line) => `import org.springframework.web.bind.annotation.*;\n@RestController\nclass Names {\n  @GetMapping("/names")\n  String show(@RequestParam String name) {\n    String part = ${line};\n    return jdbc.queryForObject("SELECT town FROM people WHERE name = '" + part + "'", String.class);\n  }\n}\n`;
const kotlin = (line) => `import org.springframework.web.bind.annotation.*\n@RestController\nclass Names {\n  @GetMapping("/names")\n  fun show(@RequestParam name: String): String {\n    val part = ${line}\n    return jdbc.queryForObject("SELECT town FROM people WHERE name = '" + part + "'", String::class.java)\n  }\n}\n`;
const csharp = (line) => `public class NamesController : Controller {\n  public IActionResult Show(string name) {\n    var part = ${line};\n    var command = new SqlCommand("SELECT town FROM people WHERE name = '" + part + "'", connection);\n    return Ok(command.ExecuteScalar());\n  }\n}\n`;
const go = (line) => `package main\n\nimport (\n\t"net/http"\n\t"regexp"\n\t"strings"\n)\n\nfunc show(w http.ResponseWriter, r *http.Request) {\n\tname := r.FormValue("name")\n\tpart := ${line}\n\trows, err := db.Query("SELECT town FROM people WHERE name = '" + part + "'")\n}\n`;
const ruby = (line) => `class NamesController < ApplicationController\n  def show\n    part = ${line}\n    @people = Person.where("name = '#{part}'")\n  end\nend\n`;
const python = (line) => `import os\nimport re\nfrom flask import Flask, request\napp = Flask(__name__)\n\n@app.route("/names")\ndef show():\n    name = request.args["name"]\n    part = ${line}\n    return open(os.path.join("names", part)).read()\n`;
const php = (line, use = "echo '<p>' . $name . '</p>';") => `<?php\n$name = ${line};\n${use}\n`;

// language, file, safe, not safe
const CASES = [
  ['Java', 'src/main/java/Names.java', java('name.replaceAll("[^A-Za-z0-9]", "")'), java('name.replaceAll("[<>]", "")'), ['sql-injection 7']],
  ['PHP, one sign after the other', 'name.php', php("str_replace('\"', '', str_replace(\"'\", '', str_replace('<', '', $_GET['name'])))"), php("str_replace(';', '', str_replace('-', '', $_GET['name']))"), ['xss-from-input 3']],
  ['Kotlin', 'src/main/kotlin/Names.kt', kotlin('name.replace(Regex("[^A-Za-z0-9]"), "")'), kotlin('name.replace(Regex("[<>]"), "")'), ['sql-injection 7']],
  ['C#', 'Controllers/NamesController.cs', csharp('Regex.Replace(name, "[^a-zA-Z0-9]", "")'), csharp('Regex.Replace(name, "[<>]", string.Empty)'), ['sql-injection 4']],
  ['Go', 'main.go', go('regexp.MustCompile("[^a-z0-9]").ReplaceAllString(name, "")'), go('strings.ReplaceAll(name, "<", "")'), ['sql-injection 12']],
  ['Ruby', 'app/controllers/names_controller.rb', ruby("params[:name].gsub(/[^a-z0-9]/i, '')"), ruby("params[:name].gsub(/[<>]/, '')"), ['sql-injection 4']],
  ['Ruby, delete', 'app/controllers/names_controller.rb', ruby("params[:name].delete('^A-Za-z0-9')"), ruby("params[:name].delete('<>')"), ['sql-injection 4']],
  ['Python', 'app.py', python('re.sub(r"[^\\w.-]|\\.\\.", "", name)'), python('re.sub(r"[^\\w./-]", "", name)'), ['path-traversal 10']],
  ['PHP, a page', 'name.php', php("preg_replace('/[^a-z0-9 ]/i', '', $_GET['name'])"), php("preg_replace('/[0-9]/', '', $_GET['name'])"), ['xss-from-input 3']],
  ['PHP, several signs', 'name.php', php("str_replace(['<', '>', '\"', \"'\"], '', $_GET['name'])"), php("str_replace(['a', 'b'], '', $_GET['name'])"), ['xss-from-input 3']],
  ['PHP, a query', 'name.php', php("preg_replace('/\\W/', '', $_GET['name'])", "$rows = mysqli_query($db, \"SELECT * FROM people WHERE name = '$name'\");"), php("preg_replace('/[<>]/', '', $_GET['name'])", "$rows = mysqli_query($db, \"SELECT * FROM people WHERE name = '$name'\");"), ['sql-injection 3']],
  ['PHP, a file', 'name.php', php("preg_replace('/[^a-z0-9]/', '', $_GET['name'])", "$text = file_get_contents('pages/' . $name);"), php("preg_replace('/\\s+/', '', $_GET['name'])", "$text = file_get_contents('pages/' . $name);"), ['path-traversal 3']],
];

for (const [name, path, safe, unsafe, expected] of CASES) test(`a replacement that is enough, and one that is not: ${name}`, async () => {
  assert.deepEqual(await found(path, safe), []);
  assert.deepEqual(await found(path, unsafe), expected);
});
