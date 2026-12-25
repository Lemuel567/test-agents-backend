// A slow server gives each part more time, and when the time is over there is still a report.
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import js from '../src/checks/js/index.js';
import { buildReport } from '../src/engine/report.js';
import { scanApp } from '../src/engine/scan.js';
import { isTimeUp, setTime, until } from '../src/engine/time.js';
import { makeProject } from './helpers.js';

afterEach(() => setTime(null));

test('a slow server gives each part more time, but not more than there is', () => {
  const inSeconds = (ms) => Math.round((until(ms) - Date.now()) / 1000);
  assert.deepEqual([inSeconds(60_000), isTimeUp()], [60, false]);
  setTime({ pace: 2.5, end: Date.now() + 100_000 });
  assert.deepEqual([inSeconds(10_000), inSeconds(60_000), isTimeUp()], [25, 100, false]);
  setTime({ end: Date.now() - 1 });
  assert.equal(isTimeUp(), true);
});

test('when the time is over, what is left is named in the report', async () => {
  const project = makeProject({ 'server.js': "const app = require('express')();\napp.listen(3000);\n" });
  const seen = [];
  // The time runs out as soon as the first check has begun.
  const result = await scanApp({ project }, { online: false, onProgress: async (percent, step, check) => {
    seen.push(check);
    setTime({ end: Date.now() - 1 });
  } });
  assert.deepEqual([...new Set(seen)], ['code-js']);
  const report = buildReport({ name: 'Shop', project, site: null, ...result, startedAt: new Date().toISOString() });
  const left = report.coverage.filter((c) => c.status === 'failed' && /no time left/.test(c.why)).map((c) => c.id);
  assert.deepEqual(['structure', 'decisions', 'secrets', 'docs', 'package-problems'].filter((id) => !left.includes(id)), []);
  assert.ok(report.fields.some((f) => f.score === null), 'a field that was hardly looked at has no score');
});

test('files that there was no time for are not passed over in silence', async () => {
  const notes = [];
  setTime({ end: Date.now() - 1 });
  await js.run({ project: makeProject({ 'a.js': 'var x = 1;\n', 'b.js': 'var y = 1;\n' }), report() {}, note: (text, more) => notes.push([text, more]), progress: async () => {} });
  assert.deepEqual(notes, [['Reading the JavaScript took too long, so the last 2 files were not checked.', { incomplete: true }]]);
});
