// Things in real apps that look like a flaw and are none: names, notes, tools and settings for developers.
import { cases, line } from './pairs.js';

const LARAVEL = { 'composer.json': '{"require":{"laravel/framework":"^12.0"}}', artisan: '#!/usr/bin/env php\n' };
const page = (script, title = 'Shop') => line('<!doctype html>', `<html lang="en"><head><title>${title}</title></head><body>`, '<script>', script, '</script>', '</body></html>');

// ---------- Mistakes in the code that are none ----------

cases([
  { rule: 'syntax-error', about: 'placeholders of templates in the scripts of a page',
    fine: [
      { ...LARAVEL, 'resources/views/shop.blade.php': page('  const all = @json($names);\n  const html = {!! $html !!};\n  start(all, html);') },
      { ...LARAVEL, 'resources/views/shop.blade.php': page("  @if ($big)\n  const size = 'big';\n  @else\n  const size = 'small';\n  @endif\n  start(size);") },
      { 'index.html': page('  window.shop = [{[ .Json ]}];\n  start(window.shop);') },
      { 'pom.xml': '<project/>', 'src/main/resources/templates/login.html': page('  var home = [[@{/}]];\n  start(home);') },
    ],
    flawed: [
      { ...LARAVEL, 'resources/views/shop.blade.php': page('  const all = ;\n  start(all);') },
      { 'index.html': page('  window.shop = [{ json: 1 ];\n  start(window.shop);') },
    ] },
  { rule: 'syntax-error', about: 'PHP, a script in a note or in a text',
    fine: [
      { 'config/pdf.php': line('<?php', 'return [', '    /**', '     * Runs code within <script type="text/javascript"> ... </script> tags.', '     */', "    'scripts' => false,", '];') },
      { 'tests/CleanerTest.php': line('<?php', 'class CleanerTest extends TestCase {', '    public function samples() {', '        return ["<p>Some <script><div>alert(1)</script></div></p>"];', '    }', '}') },
    ],
    flawed: { 'index.php': line('<?php $title = "Shop"; ?>', page('  const all = ;\n  start(all);')) } },
  { rule: 'focused-test', about: 'every test of the file has it, and other files are not touched', pkg: { jest: '^30.0.0' },
    fine: { 'src/sum.js': 'export const sum = (a, b) => a + b;\n', 'src/sum.spec.js': line("import { sum } from './sum.js';", "describe('sum', () => {", "  it.only('adds', () => { expect(sum(1, 2)).toBe(3); });", "  it.only('adds more', () => { expect(sum(2, 2)).toBe(4); });", '});') },
    flawed: { 'src/sum.js': 'export const sum = (a, b) => a + b;\n', 'src/sum.spec.js': line("import { sum } from './sum.js';", "describe('sum', () => {", "  it.only('adds', () => { expect(sum(1, 2)).toBe(3); });", "  it('adds more', () => { expect(sum(2, 2)).toBe(4); });", '});') } },
  { rule: 'focused-test', about: 'Playwright leaves out the tests of all other files', pkg: { '@playwright/test': '^1.60.0' },
    fine: { 'e2e/shop.spec.ts': line("import { expect, test } from '@playwright/test';", "test('opens', async ({ page }) => { await page.goto('/'); await expect(page).toHaveTitle('Shop'); });") },
    flawed: { 'e2e/shop.spec.ts': line("import { expect, test } from '@playwright/test';", "test.only('opens', async ({ page }) => { await page.goto('/'); await expect(page).toHaveTitle('Shop'); });") } },
  { rule: 'aria-misuse', about: 'a file field that is not shown at all', pkg: { '@angular/core': '^20.0.0' },
    fine: [{ 'src/app/photo.component.html': '<input type="file" class="d-none" aria-hidden="true">\n' }, { 'src/app/photo.component.html': '<input type="file" class="hidden" aria-hidden="true">\n' }],
    flawed: { 'src/app/photo.component.html': '<input type="file" class="wide" aria-hidden="true">\n' } },
]);

// ---------- Values that are no secret ----------

cases([
  { rule: 'hardcoded-secret', about: 'the name of a text for every language, and the name of a template',
    fine: [
      { 'src/messages.ts': line('export const labels = {', "  password: 'label.password',", "  changePassword: 'label.change-password',", "  incorrectUsernamePassword: 'message.incorrect-username-password',", '};') },
      { 'internal/mail.go': line('package mail', '', 'const (', '\ttmplResetPassword  = "auth/reset_password"', '\ttmplWelcome = "auth/welcome"', ')') },
      { 'internal/mail.go': line('package mail', '', 'const tmplAuthResetPassword  = "auth/reset_passwd"') },
      { 'docker/nsswitch.conf': line('passwd:         files', 'group:          files') },
      { 'phpunit.xml': line('<phpunit><php>', '  <server name="GITHUB_APP_SECRET" value="aaaazzz123qq"/>', '</php></phpunit>') },
      { 'dev/api/requests/users-update.json': line('{', '  "name": "Dan",', '  "password": "hunting4trees"', '}') },
      { 'src/coins.json': line('{', '  "PASL": "Pascal Lite",', '  "PASS": "Blockpass",', '  "PAT": "Patron",', '  "PAY": "TenX"', '}') },
    ],
    flawed: [
      { 'src/settings.ts': line('export const mail = {', "  user: 'shop',", "  password: 'grün.7Baum-tief',", '};') },
      { 'internal/mail.go': line('package mail', '', 'const smtpPassword = "hunting4trees"') },
      { 'config/mail.json': line('{', '  "user": "shop",', '  "password": "hunting4trees"', '}') },
    ] },
  { rule: 'env-file-included', about: 'a longer example of all settings',
    fine: { '.env.example.complete': line('APP_NAME=Shop', 'APP_KEY=SomeRandomString', 'MAIL_PASSWORD=hunting4trees7') },
    flawed: { '.env': line('APP_NAME=Shop', 'MAIL_PASSWORD=hunting4trees7') } },
  { rule: 'secret-in-public-setting', about: 'PUBLIC_ only means something to some tools',
    fine: { ...LARAVEL, '.env.docker': line('PUBLIC_AWS_SECRET_ACCESS_KEY=hunting4trees7green') },
    flawed: [{ 'package.json': '{"name":"shop","dependencies":{"astro":"^6.0.0"}}', '.env.docker': line('PUBLIC_AWS_SECRET_ACCESS_KEY=hunting4trees7green') }, { 'package.json': '{"name":"shop","dependencies":{"vite":"^8.0.0"}}', '.env.docker': line('VITE_AWS_SECRET_ACCESS_KEY=hunting4trees7green') }] },
  { rule: 'leaked-webhook', about: 'made-up addresses are much shorter than real ones',
    fine: { ...LARAVEL, 'tests/Feature/HookTest.php': line('<?php', 'class HookTest extends TestCase {', "    public function test_it() { $this->post('/hook', ['url' => 'https://hooks.slack.com/services/T0/B0/abc123']); $this->assertTrue(true); }", '}') },
    flawed: { ...LARAVEL, 'app/Hook.php': line('<?php', 'class Hook {', `    public $url = 'https://hooks.slack.com/services/${'T024BE7LD'}/${'B024BE7LH'}/${'gT5vQ8wK2mN9xR4cJ7bL3pZ6'}';`, '}') } },
  { rule: 'easy-first-account', about: 'the words of a page in other languages',
    fine: { 'src/assets/langs/en.json': line('{', '  "admin": {', '    "username": "admin",', '    "password": "admin"', '  }', '}') },
    flawed: { 'src/data/people.json': line('{', '  "admin": {', '    "username": "admin",', '    "password": "admin"', '  }', '}') } },
  { rule: 'fast-password-hash', about: 'Go, long random keys and signs for one login',
    fine: [
      { 'go.mod': 'module shop\n\ngo 1.25\n', 'auth/auth.go': line('package auth', '', 'import "crypto/sha256"', '', 'func signOf(u *User) [32]byte {', '\treturn sha256.Sum256([]byte("session:" + u.Salt + ":" + u.Password))', '}') },
      { 'go.mod': 'module shop\n\ngo 1.25\n', 'auth/auth.go': line('package auth', '', 'import "crypto/sha1"', '', 'func AuthenticateByToken(store Store, token string) (*User, error) {', '\treturn store.Find(sha1.Sum([]byte(token)))', '}', '', 'func login(store Store, name, password string) (*User, error) {', '\treturn AuthenticateByToken(store, password)', '}') },
    ],
    flawed: { 'go.mod': 'module shop\n\ngo 1.25\n', 'auth/auth.go': line('package auth', '', 'import "crypto/sha256"', '', 'func save(store Store, name, password string) error {', '\treturn store.Add(name, sha256.Sum256([]byte(password)))', '}') } },
]);

// ---------- Whole forms, signed data, and pages for a few people ----------

const FORM = (model, code, more = {}) => ({
  ...LARAVEL,
  'app/Models/Item.php': line('<?php', 'namespace App\\Models;', 'use Illuminate\\Database\\Eloquent\\Model;', 'class Item extends Model', '{', ...model, '}'),
  'app/Http/Controllers/ItemController.php': line('<?php', 'namespace App\\Http\\Controllers;', 'use App\\Models\\Item;', 'use Illuminate\\Http\\Request;', 'class ItemController extends Controller', '{', '    public function store(Request $request)', '    {', ...code, '        return $item;', '    }', '}'),
  ...more,
});
const FIELDS = ['    protected $fillable = [', "        'name',", "        'price',", '    ];'];
const PYTHON = (files) => ({ 'requirements.txt': 'flask==3.1.2\njinja2==3.1.6\n', ...files });
const TEMPLATE = (environment) => PYTHON({
  'shop/environment.py': environment,
  'shop/views.py': line('from flask import request', 'from shop.environment import _environment', '', '@app.post("/preview")', '@login_required', 'def preview():', '    text = request.form["text"]', '    template = _environment.from_string(text)', '    return {"result": template.render()}'),
});
const ADMIN_ROUTE = (check) => ({
  'src/index.js': line("const express = require('express');", "const jwt = require('jsonwebtoken');", 'const app = express();', "app.post('/admin/people', async (req, res) => {", "  const { sub } = jwt.verify(req.cookies.token, process.env.JWT_SECRET, { algorithms: ['HS256'] });", '  const user = await User.findById(sub);', `  ${check}`, '  await Person.create({ name: req.body.name });', '  res.sendStatus(201);', '});', 'app.listen(3000);'),
});
const ORIGIN = (condition) => ({
  'pom.xml': '<project/>',
  'src/main/java/shop/CorsFilter.java': line('package shop;', 'public class CorsFilter implements Filter {', '  public void doFilter(ServletRequest req, ServletResponse res, FilterChain chain) throws IOException, ServletException {', '    HttpServletRequest request = (HttpServletRequest) req;', '    HttpServletResponse response = (HttpServletResponse) res;', `    if (${condition}) {`, '      response.addHeader("Access-Control-Allow-Origin", request.getHeader("origin"));', '      response.addHeader("Access-Control-Allow-Credentials", "true");', '    }', '    chain.doFilter(req, res);', '  }', '}'),
});
const READER = (from) => ({ 'pom.xml': '<project/>', 'src/main/java/shop/Domains.java': line('package shop;', 'import javax.xml.parsers.*;', 'public class Domains {', '  public Document read(InputStream input) throws Exception {', ...from, '  }', '}') });
const INVITE = (check) => ({
  'Shop.csproj': '<Project Sdk="Microsoft.NET.Sdk.Web"></Project>',
  'Controllers/PeopleController.cs': line('using Microsoft.AspNetCore.Authorization;', 'using Microsoft.AspNetCore.Mvc;', 'namespace Shop.Controllers;', '[ApiController]', '[Route("api/people")]', 'public class PeopleController(ShopContext db) : ControllerBase', '{', check, '  [HttpGet("invite-url")]', '  public async Task<ActionResult<string>> GetInviteUrl(int userId)', '  {', '    var user = await db.Users.FindAsync(userId);', '    if (user == null) return NotFound();', '    return Ok(user.ConfirmationToken);', '  }', '}'),
});
const COPY = line('function fill(source, target) {', '  const result = {};', '  Object.keys(source).forEach((key) => {', "    if (typeof source[key] === 'object') {", '      result[key] = target[key] ?? {};', '      result[key] = fill(source[key], result[key]);', '    } else {', '      result[key] = target[key] ?? source[key];', '    }', '  });', '  return result;', '}');

cases([
  { rule: 'mass-assignment', about: 'Laravel, the model says which fields can be filled in',
    fine: [
      FORM(FIELDS, ['        $item = new Item;', '        $item->fill($request->all());', '        $item->save();']),
      FORM(FIELDS, ['        $item = Item::create($request->all());']),
      FORM(FIELDS, ['        $item = $this->items->update(1, $request->all());']),
      FORM([], ['        $item = Item::create($request->all());']),
      FORM(FIELDS, ['        $item = $this->itemRepo->update($request->item, $request->all());'], { 'app/Models/Watch.php': line('<?php', 'namespace App\\Models;', 'use Illuminate\\Database\\Eloquent\\Model;', 'class Watch extends Model', '{', "    protected $guarded = ['*'];", '}') }),
      FORM(["    protected $fillable = ['name', 'permissions'];"], ['        $item = Item::create($request->all());']),
    ],
    flawed: [
      FORM(['    protected $guarded = [];'], ['        $item = Item::create($request->all());']),
      FORM(["    protected $guarded = ['id'];"], ['        $item = Item::create($request->all());']),
      FORM(["    protected $fillable = ['name', 'is_admin'];"], ['        $item = Item::create($request->all());']),
      FORM(FIELDS, ['        $item = new Item;', '        $item->forceFill($request->all())->save();']),
    ] },
  { rule: 'template-injection', about: 'Python, the templates run in a sandbox that another file sets up',
    fine: TEMPLATE(line('from jinja2.sandbox import SandboxedEnvironment', '', 'class OwnEnvironment(SandboxedEnvironment):', '    pass', '', '_environment = OwnEnvironment(autoescape=True)')),
    flawed: TEMPLATE(line('from jinja2 import Environment', '', '_environment = Environment(autoescape=True)')) },
  { rule: 'unsafe-deserialization', about: 'Python, only data that the app signed itself is read',
    fine: [
      PYTHON({ 'shop/store.py': line('import hmac', 'import pickle', '', 'def verify_signed(payload):', '    if not hmac.compare_digest(payload[:32], sign(payload[32:])):', '        raise ValueError("wrong")', '    return payload[32:]', '', 'def load(payload):', '    return pickle.loads(verify_signed(payload))') }),
      PYTHON({ 'shop/store.py': line('import hmac', 'import pickle', '', 'def verify_signed(payload):', '    if not hmac.compare_digest(payload[:32], sign(payload[32:])):', '        raise ValueError("wrong")', '    return payload[32:]', '', 'def load(payload):', '    data = verify_signed(payload)', '    return pickle.loads(data)') }),
    ],
    flawed: [
      PYTHON({ 'shop/store.py': line('import pickle', '', 'def load(payload):', '    return pickle.loads(payload)') }),
      PYTHON({ 'shop/store.py': line('import pickle', '', 'def unpack(payload):', '    return payload[32:]', '', 'def load(payload):', '    data = unpack(payload)', '    return pickle.loads(data)') }),
    ] },
  { rule: 'admin-no-role-check', about: 'JavaScript, the function looks at user.admin itself', pkg: { express: '^5.1.0', jsonwebtoken: '^9.0.0' },
    fine: ADMIN_ROUTE('if (!user || !user.admin) return res.sendStatus(403);'), flawed: ADMIN_ROUTE('if (!user) return res.sendStatus(403);') },
  { rule: 'cors-any-site-login', about: 'Java, only while the app is being developed',
    fine: [ORIGIN('EnvironmentUtil.isDevMode() && request.getHeader("origin") != null'), ORIGIN('config.isDevelopment()')],
    flawed: [ORIGIN('request.getHeader("origin") != null'), ORIGIN('config.isEnabled()')] },
  { rule: 'xxe', about: 'Java, a file that belongs to the app',
    fine: READER(['    ClassPathResource resource = new ClassPathResource("domains.xml");', '    DocumentBuilderFactory factory = DocumentBuilderFactory.newInstance();', '    return factory.newDocumentBuilder().parse(resource.getInputStream());']),
    flawed: READER(['    DocumentBuilderFactory factory = DocumentBuilderFactory.newInstance();', '    return factory.newDocumentBuilder().parse(input);']) },
  { rule: 'code-in-answer', about: 'C#, only admins see the link of an invitation',
    fine: [INVITE('  [Authorize(Policy = PolicyGroups.AdminPolicy)]'), INVITE('  [Authorize(Roles = "Admin")]')], flawed: [INVITE('  [Authorize]'), INVITE('  [AllowAnonymous]')] },
  { rule: 'prototype-pollution', about: 'a script for developers that reads files of the app', pkg: { express: '^5.1.0' },
    fine: [
      { 'scripts/texts.js': `const fs = require('fs');\nconst path = require('path');\n${COPY}\nfs.writeFileSync('de.json', JSON.stringify(fill(JSON.parse(fs.readFileSync('en.json', 'utf8')), JSON.parse(fs.readFileSync('de.json', 'utf8')))));\n` },
      { 'web/sync-texts.js': `const fs = require('fs');\nconst path = require('path');\n${COPY}\nfs.writeFileSync('de.json', JSON.stringify(fill(JSON.parse(fs.readFileSync('en.json', 'utf8')), JSON.parse(fs.readFileSync('de.json', 'utf8')))));\n` },
    ],
    flawed: { 'src/fill.js': `${COPY}\nmodule.exports = { fill };\n`, 'src/index.js': line("const express = require('express');", "const { fill } = require('./fill');", 'const app = express();', "app.post('/settings', (req, res) => { res.json(fill(req.body, {})); });", 'app.listen(3000);') } },
  { rule: 'inside-page-open', about: 'Laravel, a page that only the app itself can show', sure: true,
    fine: { ...LARAVEL, 'resources/views/settings/server.blade.php': "@extends('layouts.app')\n@php\nphpinfo();\n@endphp\n" }, flawed: { 'info.php': '<?php\nphpinfo();\n' } },
]);
