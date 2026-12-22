// Flaws in the rules of the app itself, such as who sets the price.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import check from '../src/checks/js/index.js';
import { makeProject, rulesOf, runCheck } from './helpers.js';

const pkg = { dependencies: { express: '^4.18.0', mongoose: '^8.0.0', 'express-session': '^1.18.0', stripe: '^17.0.0', bcrypt: '^5.1.0' } };
const models = "const Order = require('./Order');\nconst Account = require('./Account');\nconst Product = require('./Product');\nconst User = require('./User');\nconst bcrypt = require('bcrypt');\nconst stripe = require('stripe')(process.env.STRIPE_KEY);";
const route = (body, path = '/x') => `const router = require('express').Router();\n${models}\nrouter.post('${path}', async (req, res) => {\n  try {\n${body}\n  } catch (err) { res.status(500).json({ error: 'Failed' }); }\n});\nmodule.exports = router;\n`;

// rule, name, flawed code, clean code
const CASES = [
  ['price-from-browser', 'order total', route('const order = await Order.create({ user: req.user.id, items: req.body.items, totalPrice: req.body.totalPrice });\nres.json({ id: order.id });'), route('const prices = await loadPrices(req.body.items);\nconst total = req.body.items.reduce((sum, i) => sum + prices.get(i.id) * i.quantity, 0);\nconst order = await Order.create({ user: req.user.id, totalPrice: total });\nres.json({ id: order.id });')],
  ['price-from-browser', 'added up from sent prices', route('const total = req.body.items.reduce((sum, item) => sum + item.price * item.quantity, 0);\nconst order = new Order({ total });\nawait order.save();\nres.json({ id: order.id });'), route('const products = await Product.find({ _id: { $in: ids } }).limit(50);\nconst total = products.reduce((sum, item) => sum + item.price, 0);\nconst order = new Order({ total });\nawait order.save();\nres.json({ id: order.id });')],
  ['price-from-browser', 'payment amount', route("const intent = await stripe.paymentIntents.create({ amount: Math.round(req.body.amount * 100), currency: 'usd' });\nres.json({ secret: intent.client_secret });"), route("const product = await Product.findById(String(req.body.id));\nconst intent = await stripe.paymentIntents.create({ amount: product.price * 100, currency: 'usd' });\nres.json({ secret: intent.client_secret });")],
  ['price-from-browser', 'checkout lines', route("const session = await stripe.checkout.sessions.create({ mode: 'payment', line_items: [{ price_data: { currency: 'usd', unit_amount: req.body.price * 100 }, quantity: 1 }] });\nres.json({ url: session.url });"), route("const session = await stripe.checkout.sessions.create({ mode: 'payment', line_items: [{ price: process.env.PRICE_ID, quantity: req.body.quantity }] });\nres.json({ url: session.url });")],
  ['price-from-browser', 'compared with the real price', route('await Order.create({ total: req.body.total });\nres.sendStatus(204);'), route("const real = await totalOf(req.body.items);\nif (Number(req.body.total) !== real.price) return res.status(400).json({ error: 'The price changed' });\nawait Order.create({ total: req.body.total });\nres.sendStatus(204);")],
  ['negative-amount', 'transfer', route('const from = await Account.findById(req.user.account);\nfrom.balance -= Number(req.body.amount);\nawait from.save();\nres.sendStatus(204);'), route("const amount = Number(req.body.amount);\nif (!(amount > 0)) return res.status(400).json({ error: 'Wrong amount' });\nconst from = await Account.findById(req.user.account);\nfrom.balance -= amount;\nawait from.save();\nres.sendStatus(204);")],
  ['negative-amount', '$inc', route('await Account.updateOne({ _id: req.user.account }, { $inc: { balance: req.body.amount } });\nres.sendStatus(204);'), `const { z } = require('zod');\nconst schema = z.object({ amount: z.number().positive() });\n${route('const { amount } = schema.parse(req.body);\nawait Account.updateOne({ _id: req.user.account }, { $inc: { balance: amount } });\nres.sendStatus(204);')}`],
  ['race-on-balance', 'read, change, save', route('const account = await Account.findById(req.user.account);\naccount.balance -= 5;\nawait account.save();\nres.sendStatus(204);'), route('await Account.updateOne({ _id: req.user.account, balance: { $gte: 5 } }, { $inc: { balance: -5 } });\nres.sendStatus(204);')],
  ['race-on-balance', 'stock', route('const product = await Product.findById(String(req.body.id));\nproduct.countInStock = product.countInStock - 1;\nawait product.save();\nres.sendStatus(204);'), route('const session = await mongoose.startSession();\nconst product = await Product.findById(String(req.body.id)).session(session);\nproduct.countInStock = product.countInStock - 1;\nawait product.save();\nres.sendStatus(204);')],
  ['login-reveals-users', 'two answers', route("const user = await User.findOne({ email: String(req.body.email) });\nif (!user) return res.status(404).json({ error: 'User not found' });\nif (!(await bcrypt.compare(req.body.password, user.password))) return res.status(401).json({ error: 'Wrong password' });\nres.sendStatus(204);", '/login'), route("const user = await User.findOne({ email: String(req.body.email) });\nif (!user || !(await bcrypt.compare(req.body.password, user.password))) return res.status(401).json({ error: 'Invalid email or password' });\nres.sendStatus(204);", '/login')],
  ['login-reveals-users', 'only where people log in', route("const user = await User.findOne({ email: String(req.body.email) });\nif (!user) return res.status(404).json({ error: 'No account with that email exists' });\nres.sendStatus(204);", '/forgot-password'), route("const user = await User.findById(String(req.params.id));\nif (!user) return res.status(404).json({ error: 'User not found' });\nres.sendStatus(204);", '/users/:id')],
  ['session-not-renewed', 'login', route("const user = await User.findOne({ email: String(req.body.email) });\nif (!user || !(await bcrypt.compare(req.body.password, user.password))) return res.sendStatus(401);\nreq.session.userId = user.id;\nres.sendStatus(204);", '/login'), route("const user = await User.findOne({ email: String(req.body.email) });\nif (!user || !(await bcrypt.compare(req.body.password, user.password))) return res.sendStatus(401);\nreq.session.regenerate(() => { req.session.userId = user.id; res.sendStatus(204); });", '/login')],
  ['session-not-renewed', 'a fix that is only in a comment', route("// req.session.regenerate(() => {})\nif (!(await bcrypt.compare(req.body.password, 'x'))) return res.sendStatus(401);\nreq.session.user = { id: 1 };\nres.sendStatus(204);", '/login'), route('req.session.user = null;\nres.sendStatus(204);', '/logout')],
  ['low-hash-rounds', 'bcrypt', "const bcrypt = require('bcrypt');\nexports.hash = (p) => bcrypt.hash(p, 6);", "const bcrypt = require('bcrypt');\nconst ROUNDS = 12;\nexports.hash = (p) => bcrypt.hash(p, ROUNDS);"],
  ['predictable-token', 'hash of the email', "const md5 = require('md5');\nexports.link = (user) => { const resetToken = md5(user.email); return `/reset?t=${resetToken}`; };", "const crypto = require('crypto');\nexports.link = (user) => { const resetToken = crypto.createHmac('sha256', process.env.SECRET).update(user.email).digest('hex'); return `/reset?t=${resetToken}`; };"],
  ['predictable-token', 'createHash', "const crypto = require('crypto');\nexports.check = (req, user) => req.query.token === crypto.createHash('sha256').update(user.email).digest('hex');", "const crypto = require('crypto');\nexports.picture = (user) => { const gravatarKey = crypto.createHash('md5').update(user.email).digest('hex'); return `https://gravatar.example/${gravatarKey}`; };"],
  ['template-settings-from-input', 'whole request', route("res.render('profile', req.body);"), route("res.render('profile', { name: req.body.name });")],
  ['template-settings-from-input', 'spread', route("res.render('profile', { title: 'Me', ...req.query });"), route("res.render('profile', { title: 'Me', ...defaults });")],
  ['whole-user-sent', 'after then', "const User = require('./User');\nexports.list = (req, res) => { User.findAll({}).then((users) => { res.json({ users }); }).catch(() => res.sendStatus(500)); };", "const User = require('./User');\nexports.list = (req, res) => { User.findAll({ attributes: ['id', 'name'] }).then((users) => { res.json({ users }); }).catch(() => res.sendStatus(500)); };"],
  ['xxe', 'settings inside a text', "const vm = require('vm');\nexports.read = (data) => vm.runInContext('libxml.parseXml(data, { noblanks: true, noent: true })', vm.createContext({ data }), { timeout: 2000 });", "const vm = require('vm');\nexports.read = (data) => vm.runInContext('libxml.parseXml(data, { noblanks: true })', vm.createContext({ data }), { timeout: 2000 });"],
  ['ssrf', 'a test that decides nothing', route("const url = req.body.url;\nif (url.match(/internal/)) console.warn('odd');\nconst r = await fetch(url);\nif (!r.ok) throw new Error();\nres.sendStatus(204);"), route("const url = req.body.url;\nif (!/^https:\\/\\/images\\.example\\.com\\//.test(url)) return res.sendStatus(400);\nconst r = await fetch(url);\nif (!r.ok) throw new Error();\nres.sendStatus(204);")],
  ['slow-pattern', 'repeat inside a repeat', 'exports.isCode = (text) => /^([0-9]+)+#$/.test(text);', 'exports.isCode = (text) => /^[0-9]+#$/.test(text);'],
  ['shared-variable', 'missing const', "exports.show = (req, res) => { output = { name: req.user.name }; res.render('me', { output }); };", "exports.show = (req, res) => { const output = { name: req.user.name }; res.render('me', { output }); };"],
];

for (const [rule, name, flawed, clean] of CASES) {
  test(`${rule}: ${name}`, async () => {
    const bad = await runCheck(check, makeProject({ 'server/x.js': flawed }, { pkg }));
    assert.ok(rulesOf(bad).includes(rule), `missed in flawed code. Found: ${rulesOf(bad)}`);
    const good = await runCheck(check, makeProject({ 'server/x.js': clean }, { pkg }));
    assert.ok(!rulesOf(good).includes(rule), `false alarm in clean code: ${JSON.stringify(good.filter((h) => h.rule === rule))}`);
  });
}

test('a donation may have any amount, so its price only needs a look', async () => {
  const code = route("const intent = await stripe.paymentIntents.create({ amount: req.body.amount, currency: 'usd', description: 'Donation' });\nres.json({ secret: intent.client_secret });");
  const hits = (await runCheck(check, makeProject({ 'server/x.js': code }, { pkg }))).filter((h) => h.rule === 'price-from-browser');
  assert.deepEqual(hits.map((h) => h.certainty), ['potential']);
});

test('an undeclared name is reported once, and not again as unknown', async () => {
  const hits = await runCheck(check, makeProject({ 'server/x.js': "exports.a = () => { total = 1; };\nexports.b = () => { total = 2; return total; };\n" }, { pkg }));
  assert.deepEqual(hits.filter((h) => /shared|undefined/.test(h.rule)).map((h) => `${h.rule}:${h.line}`), ['shared-variable:1']);
  const module = await runCheck(check, makeProject({ 'server/x.mjs': 'export const a = () => { total = 1; };\n' }, { pkg }));
  assert.ok(rulesOf(module).includes('undefined-name'));
});
