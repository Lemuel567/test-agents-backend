import assert from 'node:assert/strict';
import { test } from 'node:test';
import accounts from '../src/checks/project/accounts.js';
import graphql from '../src/checks/project/graphql.js';
import lookups from '../src/checks/text/lookups.js';
import others from '../src/checks/text/others.js';
import js from '../src/checks/js/index.js';
import php from '../src/checks/text/php.js';
import python from '../src/checks/text/python.js';
import { makeProject, rulesOf, runCheck } from './helpers.js';

// [check, rule, what, file, code with the flaw, code without it]
const CASES = [
  [lookups, 'ldap-injection', 'JavaScript', 'a.js', "import ldap from 'ldapjs';\nclient.search(BASE, { filter: `(uid=${req.body.username})`, scope: 'sub' });", "import ldap from 'ldapjs';\nclient.search(BASE, { filter: new ldap.EqualityFilter({ attribute: 'uid', value: req.body.username }) });\nconst all = '(objectClass=person)';"],
  [lookups, 'ldap-injection', 'Python', 'a.py', 'import ldap\nconn.search_s(BASE, ldap.SCOPE_SUBTREE, f"(&(objectClass=person)(uid={username}))")', 'import ldap\nfrom ldap.filter import escape_filter_chars\nconn.search_s(BASE, ldap.SCOPE_SUBTREE, f"(uid={escape_filter_chars(username)})")'],
  [lookups, 'ldap-injection', 'Python with format()', 'a.py', 'import ldap3\nconn.search(BASE, "(&(objectClass={})(mail={}))".format("person", request.form["mail"]))', 'import ldap3\nconn.search(BASE, "(&(objectClass={})(mail=*))".format("person"))'],
  [lookups, 'ldap-injection', 'Ruby', 'a.rb', "require 'net/ldap'\nfilter = Net::LDAP::Filter.eq('uid', params[:name])", "require 'net/ldap'\nfilter = Net::LDAP::Filter.equals('uid', params[:name]) & Net::LDAP::Filter.eq('objectClass', 'person')"],
  [lookups, 'ldap-injection', 'PHP', 'a.php', '<?php\n$r = ldap_search($c, $dn, "(uid=" . $_POST["user"] . ")");', '<?php\n$r = ldap_search($c, $dn, "(uid=" . ldap_escape($_POST["user"]) . ")");'],
  [others, 'ldap-injection', 'Java', 'a.java', 'import javax.naming.directory.*;\nString filter = "(&(uid=" + username + ")(active=TRUE))";', 'import javax.naming.directory.*;\nString filter = "(&(uid={0})(active=TRUE))";'],
  [others, 'xpath-injection', 'Java', 'a.java', 'import javax.xml.xpath.*;\nString q = "//user[name/text()=\'" + username + "\' and pass/text()=\'" + pass + "\']";', 'import javax.xml.xpath.*;\nString q = "//user[name/text()=$name]";'],
  [lookups, 'xpath-injection', 'Python', 'a.py', "from lxml import etree\nr = tree.xpath(\"//user[name='%s']\" % name)", 'from lxml import etree\nr = tree.xpath("//user[name=$name]", name=name)'],
  [lookups, 'xpath-injection', 'a script that clicks through pages', 'a.py', "from lxml import etree\nr = tree.xpath(f\"//user[name='{name}']\")", "from selenium import webdriver\nd.find_element(By.XPATH, f\"//button[text()='{name}']\")"],
  [php, 'mail-header-injection', 'PHP', 'a.php', '<?php\n$email = $_POST["email"];\n$headers = "From: " . $email . "\\r\\n";\nmail($to, "Contact", $text, $headers);', '<?php\n$email = filter_var($_POST["email"], FILTER_VALIDATE_EMAIL);\n$headers = "From: " . $email . "\\r\\n";\nmail($to, "Contact", $text, $headers);'],
  [php, 'mail-header-injection', 'a check beforehand', 'a.php', '<?php\nmail($to, "Contact", $text, "From: " . $_POST["name"]);', '<?php\nif (!filter_var($_POST["email"], FILTER_VALIDATE_EMAIL)) exit;\nmail($to, "Contact", $text, "From: " . $_POST["email"]);'],
  [graphql, 'graphql-no-limit', 'server', 'a.js', "import { ApolloServer } from '@apollo/server';\nconst server = new ApolloServer({ typeDefs, resolvers });", "import { ApolloServer } from '@apollo/server';\nimport depthLimit from 'graphql-depth-limit';\nconst server = new ApolloServer({ typeDefs, resolvers, validationRules: [depthLimit(6)] });"],
  [graphql, 'graphql-tools-open', 'server', 'a.js', "import { graphqlHTTP } from 'express-graphql';\napp.use('/graphql', graphqlHTTP({ schema, graphiql: true }));", "import { graphqlHTTP } from 'express-graphql';\napp.use('/graphql', graphqlHTTP({ schema, graphiql: process.env.NODE_ENV !== 'production' }));"],
  [accounts, 'reset-link-host', 'JavaScript', 'a.js', "app.post('/forgot', async (req, res) => {\n  await send({ text: 'http://' + req.headers.host + '/reset/' + token });\n});", "app.post('/forgot', async (req, res) => {\n  await send({ text: `${process.env.SITE_URL}/reset/${token}` });\n});"],
  [accounts, 'reset-link-host', 'a variable in between', 'a.js', "app.post('/forgot', async (req, res) => {\n  const baseUrl = `${req.protocol}://${req.get('host')}`;\n  const link = `${baseUrl}/reset-password/${token}`;\n});", "app.post('/forgot', async (req, res) => {\n  const baseUrl = process.env.SITE_URL;\n  const link = `${baseUrl}/reset-password/${token}`;\n  log(req.get('host'));\n});"],
  [accounts, 'reset-link-host', 'PHP', 'a.php', '<?php\n$link = "https://" . $_SERVER["HTTP_HOST"] . "/reset.php?token=" . $token;', '<?php\n$link = SITE_URL . "/reset.php?token=" . $token;'],
  [accounts, 'reset-link-host', 'a comment', 'a.js', "app.post('/forgot', async (req, res) => {\n  const path = req.path.replace(/\\/*$/, '');\n  await send({ text: `http://${req.headers.host}/reset/${token}` });\n});\n/* end */", "app.post('/forgot', async (req, res) => {\n  // Never `http://${req.headers.host}/reset/${token}`\n  await send({ text: `${process.env.SITE_URL}/reset/${token}` });\n});"],
  [accounts, 'reset-token-no-end', 'JavaScript', 'a.js', "import crypto from 'node:crypto';\nuser.resetToken = crypto.randomBytes(20).toString('hex');\nawait user.save();", "import crypto from 'node:crypto';\nuser.resetToken = crypto.randomBytes(20).toString('hex');\nuser.resetExpires = Date.now() + 3600000;\nawait user.save();"],
  [accounts, 'oauth-no-state', 'a link', 'a.js', 'const url = `https://github.com/login/oauth/authorize?client_id=${ID}&scope=user`;', 'const url = `https://github.com/login/oauth/authorize?client_id=${ID}&state=${state}`;'],
  [accounts, 'oauth-no-state', 'Passport', 'a.js', "passport.use(new GitHubStrategy({ clientID: ID, clientSecret: S, callbackURL: '/cb' }, verify));", "passport.use(new GitHubStrategy({ clientID: ID, clientSecret: S, callbackURL: '/cb', state: true }, verify));"],
];

for (const [check, rule, what, path, bad, good] of CASES) {
  test(`${rule}: ${what}`, async () => {
    const flawed = makeProject({ [path]: bad }, { pkg: null });
    assert.equal(check.applies(flawed), true);
    assert.ok(rulesOf(await runCheck(check, flawed)).includes(rule), 'the flaw is found');
    assert.ok(!rulesOf(await runCheck(check, makeProject({ [path]: good }, { pkg: null }))).includes(rule), 'clean code is left alone');
  });
}

test('GraphQL types that point back at each other', async () => {
  const project = makeProject({ 'schema.graphql': 'type User {\n  id: ID!\n  posts: [Post!]!\n}\ntype Post {\n  author: User!\n}\ntype Query {\n  me: User\n}', 'a.js': "import { ApolloServer } from '@apollo/server';" }, { pkg: null });
  assert.deepEqual((await runCheck(graphql, project)).map((h) => [h.certainty, h.note]), [['likely', 'A question can go round and round: User → posts → author']]);
});

test('Django checks the address of the site by itself', async () => {
  const project = makeProject({ 'a.py': 'def forgot(request):\n    link = request.build_absolute_uri("/reset/" + token)' }, { pkg: null });
  assert.deepEqual(rulesOf(await runCheck(accounts, project)), []);
});

const PLAN = "import { ApolloServer } from '@apollo/server';\nconst typeDefs = `#graphql\n  type Query { user(id: ID!): User, page(size: Int): [User] }\n  type Mutation { rename(id: ID!, name: String!): User, addPost(title: String): Post, login(name: String): String }\n`;\n";

test('what someone asks for in GraphQL is followed like any other input', async () => {
  const flawed = makeProject({ 'server.js': `${PLAN}const resolvers = { Query: {\n  user: (parent, args) => db.query(\`SELECT * FROM users WHERE id = '\${args.id}'\`),\n  find: async (_, { name }) => db.query("SELECT * FROM users WHERE name = '" + name + "'"),\n} };` });
  assert.deepEqual((await runCheck(js, flawed)).filter((h) => h.rule === 'sql-injection').map((h) => h.note), ['args.id goes into the query', 'args.name goes into the query']);
  const numbers = makeProject({ 'server.js': `${PLAN}const resolvers = { Query: {\n  page: (parent, args) => db.query(\`SELECT * FROM users LIMIT \${args.size}\`),\n  more: (_, { size }) => db.query("SELECT * FROM users LIMIT " + size),\n} };` });
  assert.ok(!rulesOf(await runCheck(js, numbers)).includes('sql-injection'));
  const py = 'import graphene\nimport os\nclass Fetch(graphene.Mutation):\n    class Arguments:\n        host = graphene.String()\n        port = graphene.Int()\n    def mutate(self, info, host, port):\n        os.popen(f"ping {host}")\n';
  assert.deepEqual((await runCheck(python, makeProject({ 'a.py': py }))).filter((h) => h.rule === 'command-injection').map((h) => [h.line, h.note]), [[8, 'host goes into the command']]);
  assert.ok(!rulesOf(await runCheck(python, makeProject({ 'a.py': py.replace('{host}', '{port}') }))).includes('command-injection'));
});

test('GraphQL changes that never look at who is asking', async () => {
  const files = (guard = '') => ({
    'server.js': `${PLAN}import { addPost } from './posts.js';\nconst resolvers = {\n  Query: { user: (p, a, { user }) => user },\n  Mutation: {\n    rename: async (parent, args, context) => {\n      if (!context.user) throw new Error('no');\n      return User.updateOne({ _id: args.id });\n    },\n    addPost,\n    login: (parent, args) => Session.create(args),\n  },\n};`,
    'posts.js': `export const addPost = async (parent, args, context) => {\n  ${guard}return Post.create(args);\n};`,
  });
  const project = makeProject(files());
  assert.deepEqual((await runCheck(graphql, project)).filter((h) => h.rule === 'no-login-check').map((h) => [h.file, h.certainty, h.note]), [['server.js', 'likely', 'The GraphQL change "addPost"']]);
  assert.deepEqual(project.endpoints.map((e) => `${e.method} ${e.path} ${e.login}`), ['QUERY user yes', 'MUTATION rename yes', 'MUTATION addPost no', 'MUTATION login public']);
  assert.ok(!rulesOf(await runCheck(graphql, makeProject(files('requireAuth(context);\n  ')))).includes('no-login-check'));
});

test('names that were never declared are followed too', async () => {
  const app = (value) => makeProject({ 'app.js': `const fs = require('fs');\napp.get('/f', (req, res) => {\n  file = ${value};\n  fs.readFile(file, 'utf8', (e, text) => res.json({ text }));\n});\nfunction other() { file = req.query.name; }\n` });
  assert.ok(rulesOf(await runCheck(js, app("'./files/' + req.query.name"))).includes('path-traversal'));
  assert.ok(!rulesOf(await runCheck(js, app("'./files/list.txt'"))).includes('path-traversal'));
});

test('a piece of a query in SQLAlchemy', async () => {
  const view = (call) => ({ 'a.py': `from flask import Flask, request\nfrom sqlalchemy import text\napp = Flask(__name__)\n@app.route('/find')\ndef find():\n    name = request.args.get('name')\n    return jsonify(Item.query.filter(${call}).all())\n` });
  assert.ok(rulesOf(await runCheck(python, makeProject(view(`text("title = '%s'" % name)`)))).includes('sql-injection'));
  assert.ok(!rulesOf(await runCheck(python, makeProject(view(`text("title = :name")).params(name=name`)))).includes('sql-injection'));
});
