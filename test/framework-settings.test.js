// Settings of Spring, ASP.NET, Rails and Go, and the tables of the database.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import settings from '../src/checks/project/server-settings.js';
import tables from '../src/checks/project/tables.js';
import { makeProject, rulesOf, runCheck } from './helpers.js';

const security = { 'pom.xml': '<project><artifactId>spring-boot-starter-security</artifactId></project>' };

// rule, name, path, flawed file, clean file, other files
const SETTINGS = [
  ['inside-page-open', 'Spring actuator', 'src/main/resources/application.properties', 'management.endpoints.web.exposure.include=*\n', 'management.endpoints.web.exposure.include=health,info\n'],
  ['inside-page-open', 'Spring actuator in YAML', 'src/main/resources/application.yml', 'management:\n  endpoints:\n    web:\n      exposure:\n        include: "*"\n', 'management:\n  endpoints:\n    web:\n      exposure:\n        include: health\n'],
  ['inside-page-open', 'H2 console', 'src/main/resources/application.properties', 'spring.h2.console.enabled=true\nspring.h2.console.settings.web-allow-others=true\n', 'spring.h2.console.enabled=false\n'],
  ['error-details-leak', 'Spring stack traces', 'src/main/resources/application.properties', 'server.error.include-stacktrace=always\n', 'server.error.include-stacktrace=never\n'],
  ['weak-login-cookie', 'Spring session cookie', 'src/main/resources/application.properties', 'server.servlet.session.cookie.http-only=false\n', 'server.servlet.session.cookie.http-only=true\n'],
  ['database-emptied', 'Hibernate', 'src/main/resources/application.properties', 'spring.datasource.url=jdbc:postgresql://db/shop\nspring.jpa.hibernate.ddl-auto=create\n', 'spring.datasource.url=jdbc:h2:mem:shop\nspring.jpa.hibernate.ddl-auto=create-drop\n'],
  ['default-secret', 'Spring', 'src/main/resources/application.yml', 'app:\n  jwt-secret: ${JWT_SECRET:corner-shop-secret-9}\n', 'app:\n  jwt-secret: ${JWT_SECRET}\n  jwt-expiration: ${JWT_SECRET_TTL:86400}\n'],
  ['whole-folder-served', 'Go', 'main.go', 'package main\nfunc main() {\n\thttp.Handle("/", http.FileServer(http.Dir(".")))\n}\n', 'package main\nfunc main() {\n\thttp.Handle("/", http.FileServer(http.Dir("./static")))\n}\n'],
  ['directory-listing', 'Go', 'main.go', 'package main\nfunc main() {\n\thttp.Handle("/files/", http.FileServer(http.Dir("./uploads")))\n}\n', 'package main\nfunc main() {\n\thttp.Handle("/files/", http.FileServer(http.Dir("./css")))\n}\n'],
  ['input-check-off', 'ASP.NET page', 'Search.aspx', '<%@ Page Language="C#" ValidateRequest="false" %>\n<p>Hello</p>', '<%@ Page Language="C#" %>\n<p>Hello</p>'],
  ['input-check-off', 'ASP.NET MVC', 'HomeController.cs', 'class HomeController {\n  [ValidateInput(false)]\n  public ActionResult Save(string body) { return View(); }\n}', 'class HomeController {\n  public ActionResult Save(string body) { return View(); }\n}'],
  ['debug-mode-on', 'ASP.NET', 'Web.config', '<configuration><system.web><compilation debug="true" /></system.web></configuration>', '<configuration><system.web><compilation debug="false" /></system.web></configuration>'],
  ['inside-page-open', 'ASP.NET trace', 'Web.config', '<configuration><system.web><trace enabled="true" /></system.web></configuration>', '<configuration><system.web><!-- <trace enabled="true" /> --></system.web></configuration>'],
  ['error-details-leak', 'ASP.NET errors', 'Web.config', '<configuration><system.web><customErrors mode="Off" /></system.web></configuration>', '<configuration><system.web><customErrors mode="RemoteOnly" /></system.web></configuration>'],
  ['input-check-off', 'ASP.NET', 'Web.config', '<configuration><system.web><pages validateRequest="false" /></system.web></configuration>', '<configuration><system.web><pages /></system.web></configuration>'],
  ['directory-listing', 'ASP.NET', 'Web.config', '<configuration><system.webServer><directoryBrowse enabled="true" /></system.webServer></configuration>', '<configuration><system.webServer><directoryBrowse enabled="false" /></system.webServer></configuration>'],
  ['plain-text-password', 'ASP.NET', 'Web.config', '<configuration><credentials passwordFormat="Clear"></credentials></configuration>', '<configuration></configuration>'],
  ['error-details-leak', 'Rails', 'config/environments/production.rb', 'Rails.application.configure do\n  config.consider_all_requests_local = true\nend\n', 'Rails.application.configure do\n  config.consider_all_requests_local = false\nend\n'],
  ['csrf-off', 'Rails', 'config/application.rb', 'config.action_controller.allow_forgery_protection = false\n', '# config.action_controller.allow_forgery_protection = false\n'],
  ['weak-login-cookie', 'Rails', 'config/initializers/session_store.rb', 'Rails.application.config.session_store :cookie_store, key: "_shop", httponly: false\n', 'Rails.application.config.session_store :cookie_store, key: "_shop"\n'],
  ['inside-page-open', 'Go pprof', 'main.go', 'package main\n\nimport (\n\t"net/http"\n\t_ "net/http/pprof"\n)\n', 'package main\n\nimport "net/http"\n'],
  ['inside-page-open', 'phpinfo', 'info.php', '<?php phpinfo(); ?>', '<?php // phpinfo(); ?>'],
];
for (const [rule, name, path, flawed, clean] of SETTINGS) {
  test(`${rule}: ${name}`, async () => {
    const bad = await runCheck(settings, makeProject({ [path]: flawed, ...(name.includes('YAML') ? security : {}) }, { pkg: null }));
    assert.ok(rulesOf(bad).includes(rule), `missed. Found: ${rulesOf(bad)}`);
    const good = settings.applies(makeProject({ [path]: clean }, { pkg: null })) ? await runCheck(settings, makeProject({ [path]: clean }, { pkg: null })) : [];
    assert.ok(!rulesOf(good).includes(rule), `false alarm: ${JSON.stringify(good)}`);
  });
}

test('settings that are only for working on the app are left alone', async () => {
  const hits = await runCheck(settings, makeProject({ 'src/main/resources/application-dev.properties': 'management.endpoints.web.exposure.include=*\nserver.error.include-stacktrace=always\n', 'appsettings.Development.json': '{ "DetailedErrors": true }' }, { pkg: null }));
  assert.deepEqual(rulesOf(hits), []);
});

// rule, name, path, flawed file, clean file
const TABLES = [
  ['email-not-unique', 'SQL', 'db/schema.sql', 'CREATE TABLE users (id SERIAL PRIMARY KEY, email TEXT NOT NULL, password_hash TEXT NOT NULL);', 'CREATE TABLE users (id SERIAL PRIMARY KEY, email TEXT NOT NULL UNIQUE, password_hash TEXT NOT NULL);'],
  ['email-not-unique', 'SQL, set later', 'db/schema.sql', 'CREATE TABLE users (id INT, email TEXT, password TEXT);\nCREATE INDEX by_email ON users (email);', 'CREATE TABLE users (id INT, email TEXT, password TEXT);\nCREATE UNIQUE INDEX by_email ON users (lower(email));'],
  ['email-not-unique', 'Prisma', 'prisma/schema.prisma', 'model User {\n  id Int @id\n  email String\n  password String\n}\n', 'model User {\n  id Int @id\n  email String @unique\n  password String\n}\n'],
  ['email-not-unique', 'Mongoose', 'models/user.js', "const s = new mongoose.Schema({ email: { type: String }, password: String });\nmodule.exports = mongoose.model('User', s);", "const s = new mongoose.Schema({ email: { type: String, unique: true }, password: String });\nmodule.exports = mongoose.model('User', s);"],
  ['email-not-unique', 'Sequelize', 'models/user.js', "module.exports = (sequelize, DataTypes) => sequelize.define('User', { email: DataTypes.STRING, password: DataTypes.STRING });", "module.exports = (sequelize, DataTypes) => sequelize.define('User', { email: { type: DataTypes.STRING, unique: true }, password: DataTypes.STRING });"],
  ['email-not-unique', 'Django', 'shop/models.py', 'from django.db import models\n\nclass Customer(models.Model):\n    email = models.EmailField()\n    password = models.CharField(max_length=200)\n', 'from django.db import models\n\nclass Customer(models.Model):\n    email = models.EmailField(unique=True)\n    password = models.CharField(max_length=200)\n'],
  ['email-not-unique', 'Laravel', 'database/migrations/1_users.php', "<?php\nSchema::create('users', function (Blueprint $table) {\n  $table->id();\n  $table->string('email');\n  $table->string('password');\n});", "<?php\nSchema::create('users', function (Blueprint $table) {\n  $table->id();\n  $table->string('email')->unique();\n  $table->string('password');\n});"],
  ['email-not-unique', 'Rails', 'db/schema.rb', 'ActiveRecord::Schema.define do\n  create_table "users" do |t|\n    t.string "email"\n    t.string "password_digest"\n  end\nend\n', 'ActiveRecord::Schema.define do\n  create_table "users" do |t|\n    t.string "email"\n    t.string "password_digest"\n    t.index ["email"], name: "by_email", unique: true\n  end\nend\n'],
  ['email-not-unique', 'JPA', 'src/main/java/shop/User.java', '@Entity\npublic class User {\n  @Id private Long id;\n  private String email;\n  private String password;\n}\n', '@Entity\npublic class User {\n  @Id private Long id;\n  @Column(unique = true) private String email;\n  private String password;\n}\n'],
  ['email-not-unique', 'GORM', 'user.go', 'package shop\n\nimport "gorm.io/gorm"\n\ntype User struct {\n\tgorm.Model\n\tEmail string\n\tPassword string\n}\n', 'package shop\n\nimport "gorm.io/gorm"\n\ntype User struct {\n\tgorm.Model\n\tEmail string `gorm:"uniqueIndex"`\n\tPassword string\n}\n'],
  ['money-rounding', 'SQL', 'db/schema.sql', 'CREATE TABLE items (id INT PRIMARY KEY, price FLOAT NOT NULL);', 'CREATE TABLE items (id INT PRIMARY KEY, price DECIMAL(10, 2) NOT NULL, weight FLOAT);'],
  ['money-rounding', 'Django', 'shop/models.py', 'from django.db import models\n\nclass Item(models.Model):\n    price = models.FloatField()\n', 'from django.db import models\n\nclass Item(models.Model):\n    price = models.DecimalField(max_digits=10, decimal_places=2)\n'],
  ['money-rounding', 'Laravel', 'database/migrations/1_items.php', "<?php\nSchema::create('items', function (Blueprint $table) {\n  $table->float('price');\n});", "<?php\nSchema::create('items', function (Blueprint $table) {\n  $table->decimal('price', 10, 2);\n});"],
  ['column-no-index', 'SQL', 'db/schema.sql', 'CREATE TABLE users (id SERIAL PRIMARY KEY);\nCREATE TABLE orders (id SERIAL PRIMARY KEY, user_id INT REFERENCES users(id));', 'CREATE TABLE users (id SERIAL PRIMARY KEY);\nCREATE TABLE orders (id SERIAL PRIMARY KEY, user_id INT REFERENCES users(id));\nCREATE INDEX by_user ON orders (user_id);'],
  ['column-no-index', 'Rails', 'db/schema.rb', 'ActiveRecord::Schema.define do\n  create_table "orders" do |t|\n    t.references :user, index: false\n  end\nend\n', 'ActiveRecord::Schema.define do\n  create_table "orders" do |t|\n    t.references :user\n  end\nend\n'],
  ['database-emptied', 'Sequelize', 'server.js', 'sequelize.sync({ force: true }).then(start);', 'sequelize.sync().then(start);'],
  ['database-emptied', 'SQLAlchemy', 'app/main.py', 'def start():\n    db.drop_all()\n    db.create_all()\n', 'def start():\n    db.create_all()\n'],
  ['database-emptied', 'Entity Framework', 'Program.cs', 'context.Database.EnsureDeleted();\ncontext.Database.EnsureCreated();', 'context.Database.EnsureCreated();'],
];
for (const [rule, name, path, flawed, clean] of TABLES) {
  test(`${rule}: ${name}`, async () => {
    const bad = await runCheck(tables, makeProject({ [path]: flawed }, { pkg: null }));
    assert.ok(rulesOf(bad).includes(rule), `missed. Found: ${rulesOf(bad)}`);
    const good = await runCheck(tables, makeProject({ [path]: clean }, { pkg: null }));
    assert.ok(!rulesOf(good).includes(rule), `false alarm: ${JSON.stringify(good)}`);
  });
}

test('two columns that are only unique together do not protect one of them', async () => {
  const hits = await runCheck(tables, makeProject({ 'database/migrations/1_users.php': "<?php\nSchema::create('users', function (Blueprint $table) {\n  $table->string('email');\n  $table->string('username');\n  $table->string('password');\n  $table->unique(['username', 'email']);\n});" }, { pkg: null }));
  assert.match(hits.find((h) => h.rule === 'email-not-unique')?.note ?? '', /username and email together/);
});

test('MySQL makes its own index for a link, and scripts may empty a database', async () => {
  assert.deepEqual(rulesOf(await runCheck(tables, makeProject({ 'db/schema.sql': 'CREATE TABLE orders (id INT PRIMARY KEY, user_id INT REFERENCES users(id)) ENGINE=InnoDB;' }, { pkg: null }))), []);
  assert.deepEqual(rulesOf(await runCheck(tables, makeProject({ 'scripts/reset-db.js': 'sequelize.sync({ force: true });', 'db/a.sql': 'CREATE TABLE a (id INT);' }, { pkg: null }))), []);
});
