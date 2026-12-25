// When a check runs out of memory or gets stuck, the next attempt goes on from what was already found.
import assert from 'node:assert/strict';
import { after, afterEach, test } from 'node:test';
import { CODE_CHECKS } from '../src/checks/index.js';
import { buildReport } from '../src/engine/report.js';
import { scanApp } from '../src/engine/scan.js';
import { setTime } from '../src/engine/time.js';
import { makeProject } from './helpers.js';
import { APP, startServer, tidyUp, worker } from './own-server.js';

after(tidyUp);
afterEach(() => setTime(null));

const IDS = CODE_CHECKS.map(({ check }) => check.id);
// A bit of everything. The page shows a value that the server hands to it, nothing loads old.js, the addresses come from three languages,
// and the report has to hide the password in users.sql.
const SHOP = {
  'server.js': `const express = require('express');
const { exec } = require('child_process');
const app = express();
app.get('/search', (req, res) => res.render('search', { q: req.query.q }));
app.post('/users/:id/delete', async (req, res) => { await User.deleteOne({ _id: req.params.id }); res.json({ ok: true }); });
app.get('/ping', (req, res) => exec('ping ' + req.query.host, (err, out) => res.send(out)));
app.listen(3000);
`,
  'views/search.ejs': '<!doctype html>\n<html lang="en"><head><title>Search</title></head><body><h1>Results for <%- q %></h1><img src="/a.png"></body></html>\n',
  'old.js': 'function broken( {\n',
  'settings.js': `module.exports = { password: ${JSON.stringify(['Tr0ub4dor', 'kettle', '9x'].join('-'))} };\n`,
  'reports.py': `from flask import Flask, request
app = Flask(__name__)
@app.route('/reports', methods=['POST'])
def reports():
    db.execute("SELECT * FROM reports WHERE name = '" + request.form['name'] + "'")
    return 'ok'
`,
  'src/main/java/shop/Orders.java': `package shop;
@RestController
public class Orders {
  @DeleteMapping("/orders/{id}")
  public void remove(@PathVariable Long id) { orders.deleteById(id); }
}
`,
  'users.sql': "INSERT INTO users (username, password) VALUES ('admin', 'password123');\n",
  Dockerfile: 'FROM node:latest\nCOPY . .\nCMD ["node", "server.js"]\n',
};
const WHY = 'It needed more memory for this app than this server gives a check, so what it looks for was not checked.';

// One attempt on an app of its own: the report, the checks that ran, and what each of them handed over on its way to the server.
async function attempt(options = {}) {
  const project = makeProject(SHOP);
  const ran = new Set();
  const parts = [];
  const result = await scanApp({ project }, { online: false, ...options, onProgress: async (percent, step, check) => ran.add(check), onPart: async (part) => parts.push(structuredClone(part)) });
  return { report: buildReport({ name: 'Shop', project, site: null, ...result, startedAt: '2026-01-01T00:00:00.000Z' }), ran: [...ran], parts };
}
const upTo = (parts, id) => structuredClone(parts.filter((p) => IDS.indexOf(p.id) < IDS.indexOf(id)));
const same = ({ finishedAt, ...report }) => report;

test('every check hands over what it found as soon as it is finished', async () => {
  const { parts, report } = await attempt();
  assert.deepEqual(parts.map((p) => p.id), IDS);
  assert.ok(report.findings.length > 15, `the app has enough to compare: ${report.findings.length}`);
  assert.deepEqual([...new Set(report.endpoints.map((e) => e.file.split('.').pop()))].sort(), ['java', 'js', 'py']);
  // These two need what the first checks left behind.
  assert.ok(report.findings.some((f) => f.rule === 'xss-from-input' && f.places[0].file === 'views/search.ejs'));
  assert.match(report.findings.find((f) => f.rule === 'syntax-error').places[0].note, /Nothing else loads this file/);
});

test('after a late check failed, only that one is missing, and the ones before it do not run again', async () => {
  const { parts } = await attempt();
  for (const failed of ['containers', 'upkeep', 'package-problems']) {
    const skip = [{ id: failed, why: WHY }];
    const second = await attempt({ skip, earlier: { parts: upTo(parts, failed), took: 60_000 } });
    assert.deepEqual(second.ran.filter((id) => IDS.indexOf(id) <= IDS.indexOf(failed)), []);
    const { code } = second.report.findings.find((f) => f.rule === 'easy-first-account').places[0];
    assert.match(code.lines[0], /VALUES \('admin', '•+ \(hidden\)'\)/);
    assert.deepEqual(same(second.report), same((await attempt({ skip })).report), `the report is the same as after a whole check without ${failed}`);
  }
});

test('checks that hand each other what they found all run again when one of them failed and there is time', async () => {
  const { parts } = await attempt();
  const skip = [{ id: 'structure', why: WHY }];
  setTime({ end: Date.now() + 120_000 });
  const second = await attempt({ skip, earlier: { parts: upTo(parts, 'structure'), took: 60_000 } });
  assert.ok(second.ran.includes('code-js'));
  setTime(null);
  assert.deepEqual(same(second.report), same((await attempt({ skip })).report));
});

test('without enough time to read everything again, the rest is still checked', async () => {
  const { parts, report } = await attempt();
  setTime({ end: Date.now() + 60_000 });
  const second = await attempt({ skip: [{ id: 'structure', why: WHY }], earlier: { parts: upTo(parts, 'structure'), took: 90_000 } });
  assert.ok(!second.ran.includes('code-js'));
  const about = Object.fromEntries(second.report.coverage.map((c) => [c.id, c]));
  assert.deepEqual(['code-js', 'secrets', 'pages', 'upkeep'].map((id) => about[id].status), report.coverage.filter((c) => ['code-js', 'secrets', 'pages', 'upkeep'].includes(c.id)).map((c) => c.status));
  assert.equal(about.structure.why, WHY);
  for (const id of ['api', 'decisions']) assert.match(about[id].why, /There was no time left/);
  assert.equal(about.graphql.status, 'not-applicable', 'what the app does not have is not missing');
  const found = second.report.findings.map((f) => f.rule);
  for (const rule of ['command-injection', 'sql-injection', 'xss-from-input', 'hardcoded-secret', 'docker-root']) assert.ok(found.includes(rule), `${rule} in ${found.join(' ')}`);
});

test('the server hands the results of the first attempt to the second', { timeout: 30_000 }, async () => {
  const own = (file) => JSON.stringify(new URL(`../src/${file}`, import.meta.url).href);
  // The real worker, but its memory runs out when it begins to look for copies. Two other checks say in which process they ran.
  const s = await startServer({
    workerFile: await worker('fails-late', `import upkeep from ${own('checks/project/upkeep.js')};
      import js from ${own('checks/js/index.js')};
      import docs from ${own('checks/project/docs.js')};
      upkeep.run = () => process.abort();
      for (const [name, check] of [['First', js], ['Later', docs]]) {
        const { run } = check;
        check.run = (given) => { given.note(name + ' in ' + process.pid); return run(given); };
      }
      await import(${own('worker.js')});`),
  });
  try {
    const p = s.person();
    await p.signUp();
    const { id } = (await p.upload(APP)).body.scan;
    await p.finished(id);
    const { report } = (await p.get(`/scans/${id}/report`)).body;
    assert.deepEqual(report.coverage.filter((c) => c.status === 'failed').map((c) => [c.id, c.why]), [['upkeep', WHY]]);
    assert.ok(report.findings.some((f) => f.rule === 'command-injection'));
    const [first, later] = ['First', 'Later'].map((name) => report.notes.filter((n) => n.startsWith(name)).map((n) => n.split(' ').pop()));
    assert.deepEqual([first.length, later.length], [1, 1]);
    assert.notEqual(first[0], later[0]);
  } finally {
    await s.stop();
  }
});
