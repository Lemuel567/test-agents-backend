// Libraries and finished systems that people copy into their app by hand. Others wrote them, so only their version matters.
import assert from 'node:assert/strict';
import http from 'node:http';
import { after, before, test } from 'node:test';
import { strToU8, zipSync } from 'fflate';
import { CODE_CHECKS } from '../src/checks/index.js';
import { readJarName } from '../src/checks/packages/jars.js';
import { otherPackages } from '../src/checks/packages/others.js';
import problems from '../src/checks/packages/problems.js';
import { findCopied } from '../src/engine/copied.js';
import { buildReport } from '../src/engine/report.js';
import { runChecks, scanApp } from '../src/engine/scan.js';
import { projectFromZip } from '../src/engine/source.js';
import { makeProject, runCheck } from './helpers.js';

const fromZip = (files) => projectFromZip(Buffer.from(zipSync(Object.fromEntries(Object.entries(files).map(([name, text]) => [name, strToU8(text)])))), { name: 'app' });
const OWN = "<?php\n$name = 'shop';\necho htmlspecialchars($name);\n";
// Code with a flaw that SENTINEL reports, to see whether a file was read.
const FLAWED = (kind = 'class Thing {') => `<?php\n${kind}\n  function run($db) {\n    return mysqli_query($db, "SELECT * FROM users WHERE id = " . $_GET['id']);\n  }\n}\n`;
const read = (project) => project.files.map((f) => f.path).sort();
const names = (project) => project.copied.map((c) => `${c.label} ${c.version} ${c.file}:${c.line}`);

const PHPMAILER = {
  'mail/PHPMailer/class.phpmailer.php': "<?php\nclass PHPMailer\n{\n    public $Version = '5.2.9';\n}\n", 'mail/PHPMailer/class.smtp.php': FLAWED(), 'mail/PHPMailer/PHPMailerAutoload.php': '<?php\n',
  'mail/PHPMailer/language/phpmailer.lang-de.php': '<?php\n', 'mail/PHPMailer/notes.php': FLAWED(),
};

test('a library in its own folder is left out, and its version is read', async () => {
  const project = await fromZip({ 'index.php': OWN, 'mail/send.php': OWN, ...PHPMAILER });
  assert.deepEqual(read(project), ['index.php', 'mail/send.php']);
  assert.deepEqual(names(project), ['PHPMailer 5.2.9 mail/PHPMailer/class.phpmailer.php:4']);
  assert.deepEqual(otherPackages(project).map((p) => [p.ecosystem, p.name, p.version, p.file, p.line, p.copied]), [['Packagist', 'phpmailer/phpmailer', '5.2.9', 'mail/PHPMailer/class.phpmailer.php', 4, 'mail/PHPMailer']]);
  const { hits } = await runChecks(CODE_CHECKS, project, { project, online: false });
  assert.deepEqual(hits.filter((h) => h.file?.startsWith('mail/PHPMailer')), []);
});

test('the newer PHPMailer, with its code in src', async () => {
  const project = await fromZip({ 'index.php': OWN, 'libs/phpmailer/src/PHPMailer.php': "<?php\nclass PHPMailer\n{\n    const VERSION = '6.0.5';\n}\n", 'libs/phpmailer/src/SMTP.php': FLAWED(), 'libs/phpmailer/src/Exception.php': '<?php\n' });
  assert.deepEqual(read(project), ['index.php']);
  assert.deepEqual(names(project), ['PHPMailer 6.0.5 libs/phpmailer/src/PHPMailer.php:4']);
});

test('in a folder with other files, only the files of the library are left out', async () => {
  const project = await fromZip({
    'admin/class.phpmailer.php': "<?php\nclass PHPMailer { public $Version = '5.2.1'; }\n", 'admin/class.smtp.php': FLAWED(), 'admin/users.php': FLAWED('class Users {'), 'admin/language/phpmailer.lang-fr.php': '<?php\n', 'admin/language/en.php': OWN,
    'fpdf.php': FLAWED('class FPDF {'), 'font/courier.php': '<?php\n', 'bill.php': FLAWED('class Bill extends FPDF {'),
  });
  assert.deepEqual(read(project), ['admin/language/en.php', 'admin/users.php', 'bill.php']);
  assert.deepEqual(names(project), ['FPDF null undefined:undefined', 'PHPMailer 5.2.1 admin/class.phpmailer.php:2']);
  assert.match(project.skippedFiles.find((f) => f.path === 'fpdf.php').reason, /^part of FPDF$/);
});

test('files with the same name as a library, but without the rest of it, are read', async () => {
  const files = { 'phpmailer.php': FLAWED(), 'tcpdf.php': FLAWED(), 'lib/jwt.php': FLAWED(), 'core/codeigniter.php': FLAWED(), 'init.php': FLAWED(), 'version.php': FLAWED(), 'fpdf.php': FLAWED(), 'libraries/config.class.php': FLAWED() };
  const project = await fromZip(files);
  assert.deepEqual(read(project), Object.keys(files).sort());
  assert.deepEqual(project.copied, []);
});

test('a library that is checked itself is not left out', async () => {
  const files = { 'composer.json': '{ "name": "phpmailer/phpmailer" }', 'src/PHPMailer.php': "<?php\nclass PHPMailer { const VERSION = '6.9.1'; }\n", 'src/SMTP.php': FLAWED() };
  const project = await fromZip(files);
  assert.deepEqual(read(project), Object.keys(files).sort());
  assert.deepEqual(project.copied, []);
});

const CI_INDEX = `<?php
	define('ENVIRONMENT', isset($_SERVER['CI_ENV']) ? $_SERVER['CI_ENV'] : 'development');
switch (ENVIRONMENT)
{
	case 'development':
		error_reporting(-1);
		ini_set('display_errors', 1);
	break;
	case 'testing':
	case 'production':
		ini_set('display_errors', 0);
	break;
	default:
		exit(1);
}
`;
const CODEIGNITER = {
  'index.php': CI_INDEX, 'system/core/CodeIgniter.php': "<?php\n\n\tconst CI_VERSION = '3.1.9';\n", 'system/core/Common.php': FLAWED(), 'system/database/DB_driver.php': FLAWED(), 'user_guide/index.html': '<html><body>Guide</body></html>',
  'application/config/mimes.php': '<?php\nreturn array();\n', 'application/config/config.php': "<?php\n$config['base_url'] = '';\n", 'application/views/errors/html/error_404.php': '<html><body>404</body></html>',
  'application/controllers/Shop.php': FLAWED('class Shop extends CI_Controller {'),
  'application/controllers/index.html': '<!DOCTYPE html>\n<html>\n<head>\n\t<title>403 Forbidden</title>\n</head>\n<body>\n<p>Directory access is forbidden.</p>\n</body>\n</html>\n',
};

test('CodeIgniter: only what the people of the app wrote is read', async () => {
  const project = await fromZip(CODEIGNITER);
  assert.deepEqual(read(project), ['application/config/config.php', 'application/controllers/Shop.php', 'index.php']);
  assert.deepEqual(names(project), ['CodeIgniter 3.1.9 system/core/CodeIgniter.php:3']);
  assert.deepEqual(project.skippedFolders.filter((f) => f.kind === 'copied').map((f) => f.path).sort(), ['application/views/errors', 'system', 'user_guide']);
});

const WORDPRESS = {
  'index.php': "<?php\nrequire __DIR__ . '/wp-blog-header.php';\n", 'wp-config.php': "<?php\ndefine('WP_DEBUG', false);\n", 'wp-login.php': FLAWED(), 'wp-admin/users.php': FLAWED(), 'wp-includes/version.php': "<?php\n\n$wp_version = '4.5.3';\n",
  'wp-content/plugins/akismet/akismet.php': FLAWED(), 'wp-content/plugins/akismet/readme.txt': '=== Akismet ===\n', 'wp-content/themes/twentysixteen/functions.php': FLAWED(), 'wp-content/themes/index.php': '<?php\n',
};

test('WordPress: own plugins and themes are read, and an old version is reported', async () => {
  const project = await fromZip({ ...WORDPRESS, 'wp-content/plugins/our-shop/our-shop.php': FLAWED('class Our_Shop {'), 'wp-content/themes/our-theme/functions.php': OWN });
  assert.deepEqual(read(project), ['wp-config.php', 'wp-content/plugins/our-shop/our-shop.php', 'wp-content/themes/our-theme/functions.php']);
  const { hits, notes } = await runChecks(CODE_CHECKS, project, { project, online: false });
  const old = hits.find((h) => h.rule === 'version-without-updates');
  assert.equal(`${old.file}:${old.line}`, 'wp-includes/version.php:3');
  assert.match(old.title ?? '', /WordPress 4\.5/);
  assert.ok([...project.notes, ...notes].some((n) => /^WordPress, its known themes and the plugins from its directory were written by others/.test(n.text ?? n)));
  assert.ok(hits.some((h) => h.rule === 'sql-injection' && h.file === 'wp-content/plugins/our-shop/our-shop.php'));
});

test('WordPress without any own code gets no score', async () => {
  const project = await fromZip(WORDPRESS);
  const report = buildReport({ name: 'app', project, ...(await scanApp({ project }, { online: false })) });
  assert.equal(report.verdict.score, null);
  assert.match(report.verdict.text, /Only code that was written by others was found, such as WordPress itself\./);
});

test('other systems are recognised by files that lie together', () => {
  const systems = {
    'Yii': ['framework/YiiBase.php', 'framework/base/CApplication.php'],
    'CakePHP': ['lib/Cake/VERSION.txt', 'lib/Cake/Core/App.php'],
    'Drupal': ['includes/bootstrap.inc', 'misc/drupal.js'],
    'Joomla': ['libraries/src/Version.php', 'includes/framework.php'],
    'phpMyAdmin': ['db/libraries/classes/Config.php'],
    'Zend Framework': ['library/Zend/Version.php', 'library/Zend/Loader/Autoloader.php'],
  };
  for (const [label, paths] of Object.entries(systems)) assert.deepEqual(findCopied([...paths, 'app/index.php']).found.map((f) => f.label), [label]);
  assert.deepEqual(findCopied(['app/index.php', 'app/users.php']).found, []);
  // Some keep only a part of Drupal in their repository.
  const drupal = findCopied(['html/authorize.php', 'html/CHANGELOG.txt', 'html/index.php', 'html/modules/system/system.admin.inc', 'html/modules/node/node.module', 'html/sites/all/modules/shop/shop.module']);
  assert.deepEqual(drupal.found.map((f) => [f.label, f.versionIn.map(([file]) => file)]), [['Drupal', ['html/CHANGELOG.txt']]]);
  assert.deepEqual([[...drupal.folders], [...drupal.files.keys()].sort()], [['html/modules'], ['html/authorize.php', 'html/index.php']]);
  assert.deepEqual(findCopied(['authorize.php', 'index.php', 'modules/shop/shop.php']).found, []);
  // What is only there to try something out does not run in the app.
  assert.deepEqual(findCopied(['tests/system/core/CodeIgniter.php', 'tests/system/core/Common.php']).found, []);
});

test('installed.json counts when there is no composer.lock', async () => {
  const list = JSON.stringify({ packages: [{ name: 'guzzlehttp/guzzle', version: '6.3.0' }, { name: 'phpunit/phpunit', version: '7.0.0' }], 'dev-package-names': ['phpunit/phpunit'] });
  const files = { 'index.php': OWN, 'vendor/composer/installed.json': list, 'vendor/composer/autoload_real.php': '<?php\n', 'vendor/phpmailer/phpmailer/src/PHPMailer.php': "<?php\nclass PHPMailer { const VERSION = '6.0.5'; }\n", 'vendor/phpmailer/phpmailer/src/SMTP.php': '<?php\n' };
  const found = async (more) => otherPackages(await fromZip({ ...files, ...more })).map((p) => `${p.name} ${p.version}${p.dev ? ' dev' : ''}`).sort();
  assert.deepEqual(await found({}), ['guzzlehttp/guzzle 6.3.0', 'phpunit/phpunit 7.0.0 dev']);
  assert.deepEqual(await found({ 'vendor/composer/installed.json': '[{ "name": "guzzlehttp/guzzle", "version": "6.2.0" }]' }), ['guzzlehttp/guzzle 6.2.0']);
  assert.deepEqual(await found({ 'composer.lock': JSON.stringify({ packages: [{ name: 'guzzlehttp/guzzle', version: '6.5.0' }] }) }), ['guzzlehttp/guzzle 6.5.0']);
  for (const broken of ['', '{', 'null', '[null]', '{"packages":7}']) assert.deepEqual(await found({ 'vendor/composer/installed.json': broken }), []);
});

test('the names of JAR files say which package and version they are', () => {
  const cases = {
    'log4j-1.2.17.jar': 'log4j:log4j 1.2.17', 'log4j-core-2.14.1.jar': 'org.apache.logging.log4j:log4j-core 2.14.1', 'mysql-connector-java-5.1.23-bin.jar': 'mysql:mysql-connector-java 5.1.23',
    'commons-lang3-3.12.0.jar': 'org.apache.commons:commons-lang3 3.12.0', 'spring-core-5.2.0.RELEASE.jar': 'org.springframework:spring-core 5.2.0.RELEASE', 'guava-31.1-jre.jar': 'com.google.guava:guava 31.1-jre',
    'dom4j-1.6.1.jar': 'dom4j:dom4j 1.6.1', 'dom4j-2.1.3.jar': 'org.dom4j:dom4j 2.1.3', 'hibernate-validator-6.0.1.Final.jar': 'org.hibernate.validator:hibernate-validator 6.0.1.Final', 'poi-3.17.jar': 'org.apache.poi:poi 3.17',
  };
  for (const [file, expected] of Object.entries(cases)) {
    const found = readJarName(file);
    assert.equal(`${found.name} ${found.version}`, expected);
  }
  for (const file of ['shop.jar', 'log4j.jar', 'my-log4j-1.2.jar', 'poi-helper.jar', '1.jar', '.jar']) assert.equal(readJarName(file), null);
  const project = makeProject({ 'src/Main.java': 'class Main {}' }, { pkg: null, assets: ['WEB-INF/lib/poi-3.17.jar', 'WEB-INF/lib/own.jar', 'gradle/wrapper/gradle-wrapper.jar', 'src/test/resources/h2-1.4.200.jar'].map((path) => ({ path, size: 9000, kind: 'binary' })) });
  assert.deepEqual(otherPackages(project).map((p) => `${p.name} ${p.file}`), ['org.apache.poi:poi WEB-INF/lib/poi-3.17.jar']);
});

// ---- The lookup, with a local stand-in for the OSV database ----

const KNOWN = { 'phpmailer/phpmailer': '6.5.0', 'codeigniter/framework': '3.1.10', 'log4j:log4j': null, 'org.apache.poi:poi': '4.1.1' };
let server;
let services;
before(async () => {
  server = http.createServer(async (req, res) => {
    let body = '';
    for await (const part of req) body += part;
    const send = (value, status = 200) => res.writeHead(status).end(JSON.stringify(value));
    if (req.url.endsWith('/querybatch')) return send({ results: JSON.parse(body).queries.map((q) => (q.package.name in KNOWN ? { vulns: [{ id: `GHSA-${Object.keys(KNOWN).indexOf(q.package.name)}` }] } : {})) });
    const [name, fixed] = Object.entries(KNOWN)[/GHSA-(\d)\.json$/.exec(req.url)?.[1]] ?? [];
    return name ? send({ id: 'GHSA-x', summary: 'Strangers can run code', database_specific: { severity: 'CRITICAL' }, affected: [{ package: { name }, ranges: [{ type: 'ECOSYSTEM', events: [{ introduced: '0' }, ...(fixed ? [{ fixed }] : [])] }] }] }) : send({}, 404);
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  services = Object.fromEntries(['npm', 'pypi', 'osv', 'osvFiles', 'maven', 'mavenCopy'].map((name) => [name, `http://127.0.0.1:${server.address().port}/${name}`]));
});
after(() => server.close());
async function lookUp(project) {
  const notes = [];
  const hits = await runCheck(problems, project, { services, note: (text) => notes.push(text), cannot: (text) => notes.push(text) });
  return { hits: hits.map((h) => ({ at: `${h.file}:${h.line ?? '-'}`, title: h.title, fix: h.fix })), notes };
}

test('known problems of copies are reported once, with how to replace them', async () => {
  const twice = Object.fromEntries(Object.entries(PHPMAILER).map(([name, text]) => [name.replace('mail/', 'admin/mail/'), text.replace('5.2.9', '5.2.21')]));
  const one = await lookUp(await fromZip({ 'index.php': OWN, ...PHPMAILER }));
  assert.deepEqual(one.hits, [{
    at: 'mail/PHPMailer/class.phpmailer.php:4', title: 'phpmailer/phpmailer 5.2.9 has 1 known security problem',
    fix: 'Replace the folder mail/PHPMailer/ with phpmailer/phpmailer 6.5.0 or later. Or install it with Composer and delete the copy, so that one command updates it next time: composer require phpmailer/phpmailer:^6.5.0. Test the app afterwards.',
  }]);
  const two = await lookUp(await fromZip({ 'index.php': OWN, ...PHPMAILER, ...twice }));
  assert.deepEqual([...new Set(two.hits.map((h) => h.title))], ['phpmailer/phpmailer 5.2.9 and 5.2.21 have 1 known security problem']);
  assert.match(two.hits[0].fix, /^Replace the 2 copies in your app with /);
  const system = await lookUp(await fromZip(CODEIGNITER));
  assert.deepEqual(system.hits.map((h) => h.at), ['system/core/CodeIgniter.php:3']);
  assert.match(system.hits[0].fix, /^Update CodeIgniter to 3\.1\.10 or later\. Its upgrade guide says which files and folders to replace\. Make a copy of the files and the database before you start\./);
});

test('known problems of JAR files, and files that do not say what they are', async () => {
  const assets = ['web/WEB-INF/lib/log4j-1.2.17.jar', 'web/WEB-INF/lib/poi-3.17.jar', 'web/WEB-INF/lib/javax.mail.jar'].map((path) => ({ path, size: 9000, kind: 'binary' }));
  const { hits, notes } = await lookUp(makeProject({ 'src/Main.java': 'class Main {}' }, { pkg: null, assets }));
  const fixOf = (name) => hits.find((h) => h.title.startsWith(name)).fix;
  assert.match(fixOf('org.apache.poi:poi'), /^Replace the file web\/WEB-INF\/lib\/poi-3\.17\.jar with org\.apache\.poi:poi 4\.1\.1 or later\. Or let Maven or Gradle bring in the packages/);
  assert.match(fixOf('log4j:log4j'), /^No fixed version of log4j:log4j is listed\./);
  assert.ok(notes.some((n) => n === 'Copied libraries that do not say their version were not looked up: web/WEB-INF/lib/javax.mail.jar.'));
});
