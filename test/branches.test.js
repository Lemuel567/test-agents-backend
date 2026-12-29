// What a value can be after "if", "switch", loops and "try": input that only one branch lets through must be found, and a value that is fixed in every branch must stay quiet.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import check from '../src/checks/text/others.js';
import { makeProject, rulesOf, runCheck } from './helpers.js';
import { APPS } from './small-apps.js';

const JAVA = `return db.queryForList("SELECT * FROM items WHERE name = '" + name + "'");`;
const KOTLIN = `return db.queryForList("SELECT * FROM items WHERE name = '$name'")`;
const CSHARP = `return Json(_context.Items.FromSqlRaw("SELECT * FROM Items WHERE Name = '" + name + "'"));`;
const GO = `rows, err := db.Query("SELECT * FROM items WHERE name = '" + name + "'")\nshow(w, rows, err)`;
const RUBY = `@items = Item.where("name = '#{name}'")`;

// [language, what it is about, code that lets input through, code that does not, more code for both]
const CASES = [
  ['Java', 'a fixed text in the other branch', `String name;\nif (n > 3) {\n  name = q;\n} else {\n  name = "all";\n}\n${JAVA}`, `String name = q;\nif (n > 3) {\n  name = "some";\n} else {\n  name = "all";\n}\n${JAVA}`],
  ['Java', 'branches without brackets', `String name;\nif (n > 3) name = q;\nelse name = "all";\n${JAVA}`, `String name = q;\nif (n > 3) name = "some";\nelse name = "all";\n${JAVA}`],
  ['Java', 'more than two branches', `String name;\nif (n == 1) name = "one";\nelse if (n == 2) name = q;\nelse name = "all";\n${JAVA}`, `String name;\nif (n == 1) name = "one";\nelse if (n == 2) name = "two";\nelse name = "all";\n${JAVA}`],
  ['Java', 'a value that may be missing', `String[] names = request.getParameterValues("name");\nString name = "";\nif (names != null && names.length > 0) name = names[0];\nelse name = "all";\n${JAVA}`, `String[] names = request.getParameterValues("name");\nString name = "";\nif (names != null && names.length > 0) name = "some";\nelse name = "all";\n${JAVA}`],
  ['Java', 'a switch', `String name;\nswitch (n) {\n  case 1:\n    name = q;\n    break;\n  default:\n    name = "all";\n    break;\n}\n${JAVA}`, `String name = q;\nswitch (n) {\n  case 1:\n    name = "some";\n    break;\n  default:\n    name = "all";\n    break;\n}\n${JAVA}`],
  ['Java', 'a switch where one case runs into the next', `String name = "";\nswitch (n) {\n  case 1:\n    name = q;\n  case 2:\n    n++;\n    break;\n  default:\n    name = "all";\n}\n${JAVA}`, `String name = "";\nswitch (n) {\n  case 1:\n    name = q;\n  case 2:\n    name = "two";\n    break;\n  default:\n    name = "all";\n}\n${JAVA}`],
  ['Java', 'a switch with arrows', `String name;\nswitch (n) {\n  case 1 -> name = q;\n  default -> name = "all";\n}\n${JAVA}`, `String name;\nswitch (n) {\n  case 1 -> name = "some";\n  default -> name = "all";\n}\n${JAVA}`],
  ['Java', 'a loop that stops at the first match', `String name = "none";\nfor (Cookie cookie : request.getCookies()) {\n  if (cookie.getName().equals("name")) {\n    name = URLDecoder.decode(cookie.getValue(), "UTF-8");\n    break;\n  }\n}\n${JAVA}`, `String name = "none";\nfor (Cookie cookie : request.getCookies()) {\n  if (cookie.getName().equals("name")) {\n    name = "some";\n    break;\n  }\n}\n${JAVA}`],
  ['Java', 'an error that is caught', `String name;\ntry {\n  name = URLDecoder.decode(q, "UTF-8");\n} catch (Exception e) {\n  name = "all";\n}\n${JAVA}`, `String name;\ntry {\n  name = settings.read("name");\n  name = "some";\n} catch (Exception e) {\n  name = "all";\n}\n${JAVA}`],
  ['Java', 'a branch that ends the function', `String name = q;\nif (n > 3) {\n  name = "all";\n  return name;\n}\n${JAVA}`, `String name = "all";\nif (n > 3) {\n  name = q;\n  return name.length();\n}\n${JAVA}`],
  ['Java', 'a value compared with a fixed text', `String name = q;\nif (name.equals("")) name = "asc";\nreturn db.queryForList("SELECT * FROM items ORDER BY price " + name);`, `String name = q;\nif (!name.equals("asc")) name = "desc";\nreturn db.queryForList("SELECT * FROM items ORDER BY price " + name);`],
  ['Java', 'a value compared with two fixed texts', `String name = q;\nif (!"asc".equals(name) || !"desc".equals(name)) n++;\nreturn db.queryForList("SELECT * FROM items ORDER BY price " + name);`, `String name = q;\nif (!"asc".equals(name) && !"desc".equals(name)) name = "asc";\nreturn db.queryForList("SELECT * FROM items ORDER BY price " + name);`],
  ['Java', 'the place in a list', `List<String> parts = new ArrayList<>();\nparts.add("all");\nparts.add(q);\nparts.add("none");\nparts.remove(0);\nString name = parts.get(0);\n${JAVA}`, `List<String> parts = new ArrayList<>();\nparts.add("all");\nparts.add(q);\nparts.add("none");\nparts.remove(0);\nString name = parts.get(1);\n${JAVA}`],
  ['Java', 'the entry of a map', `Map<String, String> parts = new HashMap<>();\nparts.put("first", "all");\nparts.put("second", q);\nString name = parts.get("second");\n${JAVA}`, `Map<String, String> parts = new HashMap<>();\nparts.put("first", "all");\nparts.put("second", q);\nString name = parts.get("first");\n${JAVA}`],
  ['Java', 'a condition that never changes', `int size = 10;\nString name;\nif (size * 2 > 15) name = q;\nelse name = "all";\n${JAVA}`, `int size = 10;\nString name;\nif (size * 2 > 30) name = q;\nelse name = "all";\n${JAVA}`],
  ['Java', 'a class inside the class', `String name = new Names().prepare(q);\n${JAVA}`, `String name = new Names().other(q);\n${JAVA}`, '  private class Names {\n    String prepare(String text) {\n      String out = text;\n      return out;\n    }\n    String other(String text) {\n      return "all";\n    }\n  }'],
  ['Java', 'names that are left out, and names that are allowed', `if (HIDDEN.contains(q)) return "no";\nString name = q;\n${JAVA}`, `if (!KNOWN.contains(q)) return "no";\nString name = q;\n${JAVA}`],
  ['Kotlin', 'a fixed text in the other branch', `var name = "none"\nif (n > 3) {\n  name = q\n} else {\n  name = "all"\n}\n${KOTLIN}`, `var name = q\nif (n > 3) {\n  name = "some"\n} else {\n  name = "all"\n}\n${KOTLIN}`],
  ['Kotlin', 'an "if" that is a value', `val name = if (n > 3) q else "all"\n${KOTLIN}`, `val name = if (n > 3) "some" else "all"\n${KOTLIN}`],
  ['Kotlin', 'an "if" with brackets that is a value', `val name = if (n > 3) {\n  q.trim()\n} else {\n  "all"\n}\n${KOTLIN}`, `val name = if (n > 3) {\n  log(q)\n  "some"\n} else {\n  "all"\n}\n${KOTLIN}`],
  ['Kotlin', 'a "when"', `val name = when (n) {\n  1 -> q\n  else -> "all"\n}\n${KOTLIN}`, `val name = when (n) {\n  1 -> "some"\n  else -> "all"\n}\n${KOTLIN}`],
  ['C#', 'a fixed text in the other branch', `string name;\nif (n > 3)\n{\n  name = q;\n}\nelse\n{\n  name = "all";\n}\n${CSHARP}`, `string name = q;\nif (n > 3)\n{\n  name = "some";\n}\nelse\n{\n  name = "all";\n}\n${CSHARP}`],
  ['C#', 'a switch', `string name;\nswitch (n)\n{\n  case 1:\n    name = q;\n    break;\n  default:\n    name = "all";\n    break;\n}\n${CSHARP}`, `string name = q;\nswitch (n)\n{\n  case 1:\n    name = "some";\n    break;\n  default:\n    name = "all";\n    break;\n}\n${CSHARP}`],
  ['C#', 'a switch that is a value', `var name = n switch\n{\n  1 => q,\n  _ => "all"\n};\n${CSHARP}`, `var name = n switch\n{\n  1 => "some",\n  _ => "all"\n};\n${CSHARP}`],
  ['C#', 'a value compared with a fixed text', `var name = q;\nif (name == "") name = "asc";\nreturn Json(_context.Items.FromSqlRaw("SELECT * FROM Items ORDER BY Price " + name));`, `var name = q;\nif (name != "asc") name = "desc";\nreturn Json(_context.Items.FromSqlRaw("SELECT * FROM Items ORDER BY Price " + name));`],
  ['Go', 'a fixed text in the other branch', `name := "none"\nif n > 3 {\n    name = q\n} else {\n    name = "all"\n}\n${GO}`, `name := q\nif n > 3 {\n    name = "some"\n} else {\n    name = "all"\n}\n${GO}`],
  ['Go', 'a switch', `var name string\nswitch n {\ncase 1:\n    name = q\ndefault:\n    name = "all"\n}\n${GO}`, `name := q\nswitch n {\ncase 1:\n    name = "some"\ndefault:\n    name = "all"\n}\n${GO}`],
  ['Go', 'a value that is made in the condition', `name := "none"\nif given := r.FormValue("name"); given != "" {\n    name = given\n} else {\n    name = "all"\n}\n${GO}`, `name := "none"\nif given := r.FormValue("name"); given != "" {\n    name = "some"\n} else {\n    name = "all"\n}\n${GO}`],
  ['Go', 'an answer that ends the function', `name := q\nif n > 3 {\n    name = "all"\n    return\n}\n${GO}`, `name := "all"\nif n > 3 {\n    name = q\n    log.Println(name)\n    return\n}\n${GO}`],
  ['Ruby', 'a fixed text in the other branch', `if n > 3\n  name = q\nelse\n  name = "all"\nend\n${RUBY}`, `name = q\nif n > 3\n  name = "some"\nelse\n  name = "all"\nend\n${RUBY}`],
  ['Ruby', 'an "if" that is a value', `name = if n > 3\n  q.strip\nelse\n  "all"\nend\n${RUBY}`, `name = if n > 3\n  "some"\nelse\n  "all"\nend\n${RUBY}`],
  ['Ruby', 'a "case"', `case n\nwhen 1\n  name = q\nelse\n  name = "all"\nend\n${RUBY}`, `name = q\ncase n\nwhen 1\n  name = "some"\nelse\n  name = "all"\nend\n${RUBY}`],
  ['Ruby', 'a condition behind the value', `name = q\nname = "all" if n > 3\n${RUBY}`, `name = q\nname = "all" unless %w[some all].include?(name)\n${RUBY}`],
  ['Ruby', 'a "begin" that is a value', `name = begin\n  n = 1 if n > 3\n  q.strip\nend\n${RUBY}`, `name = begin\n  n = q if n > 3\n  "some"\nend\n${RUBY}`],
  ['Ruby', 'an error that is caught', `begin\n  name = q.strip\nrescue StandardError\n  name = "all"\nend\n${RUBY}`, `begin\n  name = "some"\nrescue StandardError\n  name = "all"\nend\n${RUBY}`],
];

for (const [language, about, flawed, clean, more] of CASES) {
  test(`${language}: ${about}`, async () => {
    const bad = await runCheck(check, makeProject(APPS[language](flawed, more), { pkg: null }));
    const hit = bad.find((h) => h.rule === 'sql-injection');
    assert.ok(hit, `missed in flawed code. Found: ${rulesOf(bad)}`);
    assert.notEqual(hit.certainty, 'potential', `only a guess: ${JSON.stringify(hit)}`);
    const good = await runCheck(check, makeProject(APPS[language](clean, more), { pkg: null }));
    assert.deepEqual(good.filter((h) => /^sql/.test(h.rule)).map((h) => `${h.rule}: ${h.note}`), []);
  });
}

test('a list of words for a command is judged by what it holds', async () => {
  const run = async (body) => rulesOf(await runCheck(check, makeProject(APPS.Java(body), { pkg: null }))).filter((r) => /^command/.test(r));
  assert.deepEqual(await run('List<String> command = new ArrayList<>();\ncommand.add("convert");\ncommand.add(q);\nnew ProcessBuilder(command).start();\nreturn "ok";'), []);
  assert.deepEqual(await run('List<String> command = new ArrayList<>();\ncommand.add("sh");\ncommand.add("-c");\ncommand.add("convert " + q);\nnew ProcessBuilder(command).start();\nreturn "ok";'), ['command-injection']);
  assert.deepEqual(await run('String[] command = { "convert", q };\nRuntime.getRuntime().exec(command);\nreturn "ok";'), []);
  assert.deepEqual(await run('String[] command = { "sh", "-c", "convert " + q };\nRuntime.getRuntime().exec(command);\nreturn "ok";'), ['command-injection']);
});
