import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { KINDS } from '../src/ai/questions.js';
import js from '../src/checks/js/index.js';
import { FIELD_IDS } from '../src/engine/fields.js';
import { cvssScore } from '../src/engine/cvss.js';
import { SEVERITIES } from '../src/engine/report.js';
import { owaspFor, RULES } from '../src/rules/index.js';
import { sideOf } from '../src/checks/js/side.js';
import { hidesEverything } from '../src/checks/site/pages.js';
import { makeProject, runCheck } from './helpers.js';

const root = new URL('../src/checks/', import.meta.url);
const code = readdirSync(root, { recursive: true }).filter((f) => f.endsWith('.js')).map((f) => readFileSync(new URL(f, root), 'utf8')).join('\n');

test('every rule says what is wrong, why it matters and how to fix it', () => {
  for (const [id, rule] of Object.entries(RULES)) {
    assert.ok(FIELD_IDS.includes(rule.field), `${id}: unknown field ${rule.field}`);
    assert.ok(SEVERITIES.includes(rule.severity), `${id}: unknown severity ${rule.severity}`);
    for (const part of ['title', 'why', 'fix']) assert.ok(rule[part]?.length > 9, `${id} has no ${part}`);
    if ('atMost' in rule) assert.ok(rule.atMost > 0 && rule.atMost < 90, `${id}: the best score for its field`);
    if (rule.cvss) assert.ok(cvssScore(rule.cvss) > 0, `${id}: wrong CVSS`);
    if (rule.field === 'security' && rule.severity !== 'info') assert.match(rule.cwe ?? '', /^CWE-\d+$/, `${id} has no CWE`);
    // CWE-1333 is on none of the OWASP lists.
    if (rule.cwe && rule.cwe !== 'CWE-1333') assert.ok(owaspFor(rule.cwe), `${id}: ${rule.cwe} has no OWASP category`);
  }
});

test('the CVSS score of a rule agrees with its severity', () => {
  const level = (score) => (score >= 9 ? 'critical' : score >= 7 ? 'high' : score >= 4 ? 'medium' : 'low');
  const wrong = Object.entries(RULES).filter(([, r]) => r.cvss && level(cvssScore(r.cvss)) !== r.severity).map(([id, r]) => `${id}: ${r.severity}, but ${cvssScore(r.cvss)}`);
  assert.deepEqual(wrong, []);
});

test('every rule is used by a check, or by the AI reader', () => {
  const byAi = Object.keys(KINDS).map((kind) => `by-ai-${kind}`);
  assert.deepEqual(byAi.filter((id) => !RULES[id]), []);
  assert.deepEqual(Object.keys(RULES).filter((id) => !code.includes(`'${id}'`) && !byAi.includes(id)), []);
});

test('scripts that PHP puts together are not called broken', async () => {
  const page = (script) => makeProject({ 'page.php': `<?php\n$html = "\n<script>\n${script}\n</script>";\n` }, { pkg: null });
  assert.deepEqual((await runCheck(js, page('window.open(\\"" . ROOT . "page.php\\", \\"_blank\\");'))).filter((h) => h.rule === 'syntax-error'), []);
  assert.equal((await runCheck(js, page('window.open(;'))).filter((h) => h.rule === 'syntax-error').length, 1);
});

test('files made to freeze SENTINEL do not', () => {
  const from = performance.now();
  const project = makeProject({ 'a.js': `${'/**/'.repeat(90)}x` });
  sideOf(project.byPath.get('a.js'), project);
  hidesEverything(`user-agent: *\n${'\n'.repeat(90_000)}x`);
  assert.ok(performance.now() - from < 1000);
});
