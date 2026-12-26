// Filters that only work halfway: they stop after the first sign, take text out once, or refuse only some of the dangerous links.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import check from '../src/checks/text/filters.js';
import { makeProject, runCheck } from './helpers.js';

const RULES = ['replaced-once', 'replaced-with-itself', 'removed-once', 'link-blocklist', 'settings-in-pages'];
const look = async (files) => runCheck(check, makeProject(files));

// [rule, what it is about, file, flawed code, clean code, certainty]
const CASES = [
  // Only the first sign
  ['replaced-once', 'a quote sign in JavaScript', 'a.js', `const quoted = "'" + name.replace("'", "\\\\'") + "'";`, `const quoted = "'" + name.replace(/'/g, "\\\\'") + "'";`, 'likely'],
  ['replaced-once', 'a pattern without g', 'a.js', `const safe = name.replace(/"/, '&quot;');`, `const safe = name.replace(/"/g, '&quot;');`, 'likely'],
  ['replaced-once', 'replace instead of replaceAll', 'a.ts', `const safe = name.replace('<', '&lt;').replace('>', '&gt;');`, `const safe = name.replaceAll('<', '&lt;').replaceAll('>', '&gt;');`, 'likely'],
  ['replaced-once', 'not every replacement cleans', 'a.js', `const safe = name.replace('&', '&amp;');`, `const title = name.replace('&', 'and').replace("'", '’').replace('"', '');`, 'likely'],
  ['replaced-once', 'a script in a page', 'index.html', `<p>x</p>\n<script>\nconst show = (name) => name.replace('<', '&lt;');\n</script>`, `<p>x</p>\n<script>\nconst show = (name) => name.replace(/</g, '&lt;');\n</script>`, 'likely'],
  ['replaced-once', 'Java', 'A.java', `String safe = name.replaceFirst("'", "''");`, `String safe = name.replace("'", "''");`, 'likely'],
  ['replaced-once', 'Python', 'a.py', `safe = name.replace("'", "''", 1)`, `safe = name.replace("'", "''")`, 'likely'],
  ['replaced-once', 'Go', 'a.go', `safe := strings.Replace(name, "'", "''", 1)`, `safe := strings.Replace(name, "'", "''", -1)`, 'likely'],
  ['replaced-once', 'Ruby', 'a.rb', `safe = name.sub("'", "''")`, `safe = name.gsub("'", "''")`, 'likely'],
  ['replaced-once', 'Dart', 'a.dart', `final safe = name.replaceFirst('<', '&lt;');`, `final safe = name.replaceAll('<', '&lt;');`, 'likely'],

  // Nothing changes
  ['replaced-with-itself', 'a pattern and the same sign', 'a.js', "const name = `[${value.replace(/\\]/g, ']')}]`;", "const name = `[${value.replace(/\\]/g, ']]')}]`;", 'confirmed'],
  ['replaced-with-itself', 'two equal texts in Python', 'a.py', `name = value.replace("'", "'")`, `name = value.replace("'", "''")`, 'confirmed'],
  ['replaced-with-itself', 'a new line and how it is written', 'a.py', `name = value.replace("a", "a")`, `name = value.replace("\\n", "\\\\n")`, 'confirmed'],
  ['replaced-with-itself', 'capital letters become small ones', 'a.js', `const name = value.replace(/x/g, 'x');`, `const name = value.replace(/x/gi, 'x');`, 'confirmed'],

  // Taken out once
  ['removed-once', 'steps to the folder above', 'files.js', `const fileOf = (name) => 'files/' + name.replace(/\\.\\.\\//g, '');`, `const fileOf = (name) => 'files/' + path.basename(name.replace(/\\.\\.\\//g, ''));`, 'likely'],
  ['removed-once', 'a pattern with a name', 'files.js', `const UP = /(\\/)?\\.\\.\\//g;\nreq.url = req.url.replace(UP, '');`, `const UP = /(\\/)?\\.\\.\\//g;\nwhile (UP.test(req.url)) req.url = req.url.replace(UP, '');`, 'likely'],
  ['removed-once', 'until nothing is left', 'files.ts', `function clean(name) {\n  return name.replaceAll('../', '');\n}`, `function clean(name) {\n  let before;\n  do {\n    before = name;\n    name = name.replaceAll('../', '');\n  } while (name !== before);\n  return name;\n}`, 'likely'],
  ['removed-once', 'script parts of a page', 'page.js', `export function sanitize(html) {\n  return html.replace(/<script[^>]*>[\\s\\S]*?<\\/script>/gi, '');\n}`, `import DOMPurify from 'dompurify';\nexport function sanitize(html) {\n  return DOMPurify.sanitize(html.replace(/<script[^>]*>[\\s\\S]*?<\\/script>/gi, ''));\n}`, 'likely'],
  ['removed-once', 'PHP', 'a.php', `<?php\n$file = 'files/' . str_replace('../', '', $_GET['file']);\nreadfile($file);`, `<?php\n$file = 'files/' . basename(str_replace('../', '', $_GET['file']));\nreadfile($file);`, 'likely'],
  ['removed-once', 'PHP with a list', 'a.php', `<?php\n$file = str_replace(array("../", "..\\\\"), "", $_GET['file']);\nreadfile($file);`, `<?php\n$file = str_replace(array("-", "_"), "", $_GET['file']);\nreadfile($file);`, 'likely'],
  ['removed-once', 'Python', 'a.py', `def file_of(name):\n    return open('files/' + name.replace('../', ''))`, `def file_of(name):\n    return open('files/' + os.path.basename(name.replace('../', '')))`, 'likely'],
  ['removed-once', 'Python with a pattern', 'a.py', `def clean(html):\n    return re.sub(r'<script.*?>.*?</script>', '', html)`, `def clean(html):\n    return nh3.clean(re.sub(r'<script.*?>.*?</script>', '', html))`, 'likely'],
  ['removed-once', 'Java', 'A.java', `File file = new File("files", name.replace("../", ""));`, `File file = new File("files", FilenameUtils.getName(name.replace("../", "")));`, 'likely'],
  ['removed-once', 'C#', 'A.cs', `var file = Path.Combine("files", name.Replace("../", ""));`, `var file = Path.Combine("files", Path.GetFileName(name.Replace("../", "")));`, 'likely'],
  ['removed-once', 'Go', 'a.go', `file := "files/" + strings.ReplaceAll(name, "../", "")`, `file := "files/" + filepath.Base(strings.ReplaceAll(name, "../", ""))`, 'likely'],
  ['removed-once', 'Ruby', 'a.rb', `file = "files/" + params[:name].gsub('../', '')`, `file = "files/" + File.basename(params[:name].gsub('../', ''))`, 'likely'],

  // Links
  ['link-blocklist', 'only one kind of link is refused', 'a.js', `function sanitizeUrl(url) {\n  if (url.trim().toLowerCase().indexOf('javascript:') === 0) return 'about:blank';\n  return url;\n}`, `function sanitizeUrl(url) {\n  const start = url.trim().toLowerCase();\n  if (['javascript:', 'data:', 'vbscript:'].some((kind) => start.startsWith(kind))) return 'about:blank';\n  return url;\n}`, 'likely'],
  ['link-blocklist', 'a list without data', 'a.js', `function validateLink(url) {\n  const BAD = ['vbscript', 'javascript', 'file'];\n  return !BAD.includes(url.trim().toLowerCase().split(':')[0]);\n}`, `function validateLink(url) {\n  const GOOD = ['http', 'https', 'mailto'];\n  return GOOD.includes(url.trim().toLowerCase().split(':')[0]);\n}`, 'likely'],
  ['link-blocklist', 'a pattern', 'a.ts', `export const isSafeLink = (href: string) => !/^\\s*javascript:/i.test(href);`, `export const isSafeLink = (href: string) => /^\\s*https?:/i.test(href);`, 'likely'],
  ['link-blocklist', 'which links to follow is no question of safety', 'a.js', `function clean(href) {\n  return href.startsWith('javascript:') ? '' : href;\n}`, `function collect(links) {\n  return links.filter((a) => !a.href.startsWith('javascript:') && !a.href.startsWith('mailto:') && !a.href.startsWith('#'));\n}`, 'likely'],
  ['link-blocklist', 'a kind of file', 'a.js', `const clean = (href) => (href.startsWith('javascript:') ? '' : href);`, `const isText = (type) => type.includes('javascript') || ['application/javascript', 'text/css'].includes(type);`, 'likely'],
  ['link-blocklist', 'a link that does nothing', 'a.js', `const open = (url) => { if (!url.startsWith('javascript:')) window.open(url); };`, `const link = '<a href="javascript:void(0)">More</a>';\nif (a.href === 'javascript:void(0)') a.remove();`, 'potential'],
  ['link-blocklist', 'Python', 'a.py', `def safe_link(url):\n    if url.lower().startswith('javascript:'):\n        return '#'\n    return url`, `def safe_link(url):\n    if not url.lower().startswith(('http://', 'https://')):\n        return '#'\n    return url`, 'likely'],
  ['link-blocklist', 'PHP', 'a.php', `<?php\nfunction clean_url($url) {\n  if (stripos($url, 'javascript:') === 0) return '';\n  return $url;\n}`, `<?php\nfunction clean_url($url) {\n  if (!preg_match('#^https?://#i', $url)) return '';\n  return $url;\n}`, 'likely'],
  ['link-blocklist', 'Go', 'a.go', `func safeLink(u string) string {\n\tif strings.HasPrefix(strings.ToLower(u), "javascript:") {\n\t\treturn "#"\n\t}\n\treturn u\n}`, `func safeLink(u string) string {\n\tif !strings.HasPrefix(u, "https://") {\n\t\treturn "#"\n\t}\n\treturn u\n}`, 'likely'],

  // Settings of the server in the pages
  ['settings-in-pages', 'webpack', 'webpack.config.js', `module.exports = { plugins: [new webpack.DefinePlugin({ 'process.env': JSON.stringify(process.env) })] };`, `module.exports = { plugins: [new webpack.DefinePlugin({ 'process.env.API_URL': JSON.stringify(process.env.API_URL) })] };`, 'likely'],
  ['settings-in-pages', 'Vite', 'vite.config.js', `export default defineConfig({ define: { 'process.env': process.env } });`, `export default defineConfig({ define: { 'process.env': {} } });`, 'likely'],
  ['settings-in-pages', 'Vite with loadEnv', 'vite.config.ts', `export default defineConfig(({ mode }) => {\n  const env = loadEnv(mode, process.cwd(), '');\n  return { define: { 'process.env': env } };\n});`, `export default defineConfig(({ mode }) => {\n  const env = loadEnv(mode, process.cwd(), '');\n  return { define: { 'process.env.VITE_API': JSON.stringify(env.VITE_API) } };\n});`, 'likely'],
  ['settings-in-pages', 'only settings that are made for pages', 'vite.config.ts', `export default defineConfig(({ mode }) => {\n  const env = { ...process.env, ...loadEnv(mode, process.cwd()) };\n  return { define: { 'process.env': JSON.stringify(env) } };\n});`, `export default defineConfig(({ mode }) => {\n  const env = loadEnv(mode, process.cwd());\n  return { define: { 'process.env': env } };\n});`, 'likely'],
];

for (const [rule, about, path, flawed, clean, certainty] of CASES) {
  test(`${rule}: ${about}`, async () => {
    const hits = (await look({ [path]: flawed })).filter((h) => h.rule === rule);
    assert.equal(hits.length, 1, 'missed, or more than one finding for one place');
    assert.equal(hits[0].certainty, certainty);
    assert.deepEqual((await look({ [path]: clean })).filter((h) => RULES.includes(h.rule)).map((h) => h.rule), [], 'false alarm');
  });
}

test('filters in comments and tests are left alone', async () => {
  const code = `const safe = name.replace('<', '&lt;');`;
  assert.deepEqual(await look({ 'a.js': `// ${code}\n/* ${code} */\nconst a = 1;\n`, 'a.test.js': code }), []);
});

test('one finding for a function with several filters of one kind', async () => {
  const hits = await look({ 'a.js': `export function escape(text) {\n  text = text.replace('&', '&amp;');\n  text = text.replace('<', '&lt;');\n  text = text.replace('>', '&gt;');\n  return text;\n}\n` });
  assert.deepEqual(hits.map((h) => [h.rule, h.line]), [['replaced-once', 2]]);
});
