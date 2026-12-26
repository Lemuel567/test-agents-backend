// Values that change their shape on the way: encoded and decoded texts, helpers behind an interface, random numbers that become login codes.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import check from '../src/checks/text/others.js';
import { makeProject, runCheck } from './helpers.js';
import { APPS } from './small-apps.js';

const SQL = `return db.queryForList("SELECT * FROM items WHERE name = '" + name + "'");`;
const HELPERS = `  interface Helper { String prepare(String text); }
  static class Plain implements Helper {
    public String prepare(String text) {
      if (text == null) return "";
      String out = new StringBuilder(text).toString();
      return out;
    }
  }
  static class Other implements Helper {
    public String prepare(String text) { return text == null ? "" : text; }
  }
  private final Helper helper = new Plain();`;
const LDAP = 'DirContext ctx = new InitialDirContext();\n';
const SEARCH = `return ctx.search("ou=people", "(&(objectClass=person)(uid=" + name + "))", new SearchControls());`;
const XPATH = `XPath xpath = XPathFactory.newInstance().newXPath();\nreturn xpath.evaluate("/users/user[@name='" + name + "']", document);`;

// [rule, language, what it is about, flawed code, clean code, more code for both]
const CASES = [
  ['sql-injection', 'Java', 'text that is encoded and decoded again', `String name = new String(org.apache.commons.codec.binary.Base64.decodeBase64(org.apache.commons.codec.binary.Base64.encodeBase64(q.getBytes())));\n${SQL}`, `String name = Base64.getEncoder().encodeToString(q.getBytes());\n${SQL}`],
  ['sql-injection', 'C#', 'text that is encoded and decoded again', `var name = Encoding.UTF8.GetString(Convert.FromBase64String(Convert.ToBase64String(Encoding.UTF8.GetBytes(q))));\nreturn Json(_context.Items.FromSqlRaw("SELECT * FROM Items WHERE Name = '" + name + "'"));`, `var name = Convert.ToBase64String(Encoding.UTF8.GetBytes(q));\nreturn Json(_context.Items.FromSqlRaw("SELECT * FROM Items WHERE Name = '" + name + "'"));`],
  ['sql-injection', 'Java', 'a helper behind an interface', `String name = helper.prepare(q);\n${SQL}`, `String name = helper.prepare("all");\n${SQL}`, HELPERS],
  ['sql-injection', 'Java', 'a text that is put together piece by piece', `StringBuilder text = new StringBuilder("x");\ntext.append(q);\nString name = text.toString().substring(0, 3);\n${SQL}`, `StringBuilder text = new StringBuilder("x");\ntext.append("y");\nString name = text.toString().substring(0, 2);\n${SQL}`],
  ['sql-injection', 'Java', 'a case that only looks at the type', `Object name = q;\nswitch (name) {\n  case String text -> { return db.queryForList("SELECT * FROM items WHERE name = '" + text + "'"); }\n  default -> { return "no"; }\n}`, `Object name = "all";\nswitch (name) {\n  case String text -> { return db.queryForList("SELECT * FROM items WHERE name = '" + text + "'"); }\n  default -> { return "no"; }\n}`],
  ['sql-injection', 'Kotlin', 'a case that only looks at the type', `val name: Any = q\nwhen (name) {\n  is String -> return db.queryForList("SELECT * FROM items WHERE name = '$name'")\n  else -> return "no"\n}`, `val name = q\nwhen (name) {\n  "asc", "desc" -> return db.queryForList("SELECT * FROM items WHERE name = '$name'")\n  else -> return "no"\n}`],
  ['command-injection', 'Java', 'the settings of a command', `String[] command = { "convert" };\nString[] settings = { q };\nRuntime.getRuntime().exec(command, settings);\nreturn "ok";`, `String[] command = { "convert" };\nString[] settings = { "LANG=en" };\nRuntime.getRuntime().exec(command, settings, new File("/tmp"));\nreturn "ok";`],
  ['xss-from-input', 'Java', 'a list of values for a page', `Object[] parts = { q, "b" };\nresponse.setContentType("text/html");\nresponse.getWriter().printf("<p>%s and %s</p>", parts);\nreturn null;`, `Object[] parts = { "a", "b" };\nresponse.setContentType("text/html");\nresponse.getWriter().printf("<p>%s and %s</p>", parts);\nreturn null;`],
  ['ldap-injection', 'Java', 'a search in a directory', `String name = q;\n${LDAP}${SEARCH}`, `String name = q;\nif (n > 3) name = "some";\nelse name = "all";\n${LDAP}${SEARCH}`],
  ['ldap-injection', 'Java', 'a search with a value that is cleaned', `String name = q.trim();\n${LDAP}${SEARCH}`, `String name = ESAPI.encoder().encodeForLDAP(q);\n${LDAP}${SEARCH}`],
  ['ldap-injection', 'C#', 'a search in a directory', `var searcher = new DirectorySearcher();\nsearcher.Filter = $"(&(objectClass=user)(sAMAccountName={q}))";\nreturn Json(searcher.FindOne());`, `var searcher = new DirectorySearcher();\nsearcher.Filter = $"(&(objectClass=user)(sAMAccountName={Encoder.LdapFilterEncode(q)}))";\nreturn Json(searcher.FindOne());`],
  ['ldap-injection', 'Go', 'a search in a directory', `req := ldap.NewSearchRequest("ou=people", 2, 0, 0, 0, false, fmt.Sprintf("(uid=%s)", q), nil, nil)\nshow(w, req)`, `req := ldap.NewSearchRequest("ou=people", 2, 0, 0, 0, false, fmt.Sprintf("(uid=%s)", ldap.EscapeFilter(q)), nil, nil)\nshow(w, req)`],
  ['xpath-injection', 'Java', 'a search in an XML file', `String name = n > 3 ? q : "all";\n${XPATH}`, `String name = n > 3 ? "some" : "all";\n${XPATH}`],
  ['xpath-injection', 'Java', 'quotes that are written twice', `String name = q.replace("'", "''");\n${XPATH}`, `String name = q.replace("'", "");\n${XPATH}`],
  ['xpath-injection', 'Java', 'a value with quotes is turned away', `String name = q;\nif (name.contains(" ")) return null;\n${XPATH}`, `String name = q;\nif (name.contains("'")) return null;\n${XPATH}`],
  ['xpath-injection', 'C#', 'a search in an XML file', `var name = q;\nvar node = document.SelectSingleNode("//user[name='" + name + "']");\nreturn Json(node);`, `var name = "all";\nvar node = document.SelectSingleNode("//user[name='" + name + "']");\nreturn Json(node);`],
  ['session-entry-from-input', 'Java', 'the name of a session entry', 'session.setAttribute(q, "1");\nreturn "ok";', 'session.setAttribute("lang", q);\nreturn "ok";'],
  ['session-entry-from-input', 'Java', 'the name of a session entry, the old way', 'String key = q;\nrequest.getSession().putValue(key, "1");\nreturn "ok";', 'String key = q;\nif (!LANGS.contains(key)) return "no";\nrequest.getSession().putValue(key, "1");\nreturn "ok";', '  private static final List<String> LANGS = List.of("en", "de");'],
  ['session-entry-from-input', 'C#', 'the name of a session entry', 'HttpContext.Session.SetString(q, "1");\nreturn Ok();', 'HttpContext.Session.SetString("lang", q);\nreturn Ok();'],
  ['session-entry-from-input', 'Ruby', 'the name of a session entry', 'session[q] = "1"\nhead :ok', 'session[:lang] = q\nhead :ok'],
  ['cookie-not-secure', 'Java', 'a cookie for every connection', 'Cookie cookie = new Cookie("lang", "en");\ncookie.setSecure(false);\ncookie.setHttpOnly(true);\nresponse.addCookie(cookie);\nreturn "ok";', 'Cookie cookie = new Cookie("lang", "en");\ncookie.setSecure(true);\ncookie.setHttpOnly(true);\nresponse.addCookie(cookie);\nreturn "ok";'],
  ['cookie-not-secure', 'C#', 'a cookie for every connection', 'Response.Cookies.Append("lang", "en", new CookieOptions { Secure = false, HttpOnly = true });\nreturn Ok();', 'Response.Cookies.Append("lang", "en", new CookieOptions { Secure = true, HttpOnly = true });\nreturn Ok();'],
  ['cookie-not-secure', 'Go', 'a cookie for every connection', 'http.SetCookie(w, &http.Cookie{Name: "lang", Value: "en", Secure: false, HttpOnly: true})', 'http.SetCookie(w, &http.Cookie{Name: "lang", Value: "en", Secure: true, HttpOnly: true})'],
  ['weak-encryption', 'Java', 'a constant that names the cipher', 'Cipher cipher = Cipher.getInstance(WAY);\nreturn cipher.doFinal(q.getBytes());', 'String way = "AES/GCM/NoPadding";\nCipher cipher = Cipher.getInstance(way);\nreturn cipher.doFinal(q.getBytes());', '  private static final String WAY = "DES/CBC/PKCS5Padding";'],
  ['weak-encryption', 'Kotlin', 'a setting that names the cipher', 'val way = settings.getProperty("way", "AES/ECB/PKCS5Padding")\nreturn Cipher.getInstance(way).doFinal(q.toByteArray())', 'val way = settings.getProperty("way", "AES/GCM/NoPadding")\nreturn Cipher.getInstance(way).doFinal(q.toByteArray())'],
  ['weak-encryption', 'Java', 'a key for an old cipher', 'SecretKey key = KeyGenerator.getInstance("DES").generateKey();\nreturn key;', 'SecretKey key = KeyGenerator.getInstance("AES").generateKey();\nreturn key;'],
  ['predictable-token', 'Java', 'a random number that becomes a cookie', 'float number = new java.util.Random().nextFloat();\nString text = Float.toString(number).substring(2);\nString cookieName = "rememberMe" + n;\nCookie cookie = new Cookie(cookieName, text);\ncookie.setSecure(true);\ncookie.setHttpOnly(true);\nresponse.addCookie(cookie);\nreturn "ok";', 'float number = java.security.SecureRandom.getInstance("SHA1PRNG").nextFloat();\nString text = Float.toString(number).substring(2);\nString cookieName = "rememberMe" + n;\nCookie cookie = new Cookie(cookieName, text);\ncookie.setSecure(true);\ncookie.setHttpOnly(true);\nresponse.addCookie(cookie);\nreturn "ok";'],
  ['predictable-token', 'Java', 'random bytes', 'byte[] bytes = new byte[16];\nnew Random().nextBytes(bytes);\nString rememberMeKey = Base64.getEncoder().encodeToString(bytes);\nsession.setAttribute("rememberMe", rememberMeKey);\nreturn "ok";', 'byte[] bytes = new byte[16];\nnew SecureRandom().nextBytes(bytes);\nString rememberMeKey = Base64.getEncoder().encodeToString(bytes);\nsession.setAttribute("rememberMe", rememberMeKey);\nreturn "ok";'],
  ['predictable-token', 'Java', 'a function that makes codes', 'users.save(n, newPin());\nreturn "ok";', 'users.save(n, newColor());\nreturn "ok";', '  private static final Random RANDOM = new Random();\n  String newPin() {\n    int number = 1000 + PLACE.nextInt(9000);\n    return String.valueOf(number);\n  }\n  String newColor() {\n    int number = 1000 + RANDOM.nextInt(9000);\n    return String.valueOf(number);\n  }'],
  ['predictable-token', 'Kotlin', 'a function that makes codes', 'users.save(n, makeOtp())\nreturn "ok"', 'users.save(n, makeColor())\nreturn "ok"', '  fun makeOtp(): String = PLACE(100000, 999999).toString()\n  fun makeColor(): String = (0..9).random().toString()'],
  ['predictable-token', 'C#', 'a random number that goes through another variable', 'var number = new Random().Next(100000, 999999);\nvar text = number.ToString();\n_context.Users.Find(n).ResetCode = text;\nreturn Ok();', 'var number = RandomNumberGenerator.GetInt32(100000, 999999);\nvar text = number.ToString();\n_context.Users.Find(n).ResetCode = text;\nreturn Ok();'],
  ['predictable-token', 'Go', 'a function that makes codes', 'show(w, newOTP())', 'show(w, newColor())', 'func newOTP() string {\n\tnumber := PLACE(900000) + 100000\n\treturn strconv.Itoa(number)\n}\n\nfunc newColor() string {\n\treturn "blue"\n}'],
  ['predictable-token', 'Ruby', 'a function that makes codes', 'render plain: new_pin', 'render plain: new_color', '  def new_pin\n    PLACE\n  end\n\n  def new_color\n    rand(1000..9999).to_s\n  end'],
];

// What makes codes that can be guessed, and what does not.
const RANDOM = { Java: ['RANDOM', 'new SecureRandom()'], Kotlin: ['Random.nextInt', 'SecureRandom().nextInt'], Go: ['rand.Intn', 'secureNumber'], Ruby: ['rand(1000..9999).to_s', 'SecureRandom.random_number(9999).to_s'] };

for (const [rule, language, about, flawed, clean, more = ''] of CASES) {
  test(`${rule} in ${language}: ${about}`, async () => {
    const run = (body, k) => runCheck(check, makeProject(APPS[language](body, more.replace('PLACE', RANDOM[language]?.[k] ?? '')), { pkg: null }));
    const bad = await run(flawed, 0);
    const hit = bad.find((h) => h.rule === rule);
    assert.ok(hit, `missed in flawed code. Found: ${JSON.stringify(bad.map((h) => `${h.rule}: ${h.note}`))}`);
    assert.notEqual(hit.certainty, 'potential', `only a guess: ${JSON.stringify(hit)}`);
    const good = await run(clean, 1);
    assert.deepEqual(good.filter((h) => h.rule === rule || (rule === 'sql-injection' && /^sql/.test(h.rule))).map((h) => `${h.rule}: ${h.note}`), []);
  });
}

test('a query is only half safe when quotes are taken out or written twice', async () => {
  const found = async (line) => (await runCheck(check, makeProject(APPS.Java(`${line}\n${SQL}`), { pkg: null }))).filter((h) => /^sql/.test(h.rule)).map((h) => `${h.rule} ${h.certainty}`);
  assert.deepEqual(await found(`String name = q.replaceAll("'", "''");`), ['sql-string-building likely']);
  assert.deepEqual(await found(`String name = q.replace("'", "");`), ['sql-string-building likely']);
  assert.deepEqual(await found(`String name = java.net.URLDecoder.decode(q, "UTF-8").replace("'", "");`), ['sql-string-building likely']);
  // A backslash can be sent by the visitor too, and decoding brings quotes back.
  assert.deepEqual(await found(`String name = q.replaceAll("'", "\\\\\\\\'");`), ['sql-injection likely']);
  assert.deepEqual(await found(`String name = java.net.URLDecoder.decode(q.replace("'", ""), "UTF-8");`), ['sql-injection likely']);
});
