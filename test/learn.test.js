// Learning from people's answers: what it takes, what the exam stops, and what a lesson does to a report.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { applyLessons, kindOf, lessonsInUse, nameOfLanguage, study } from '../src/engine/learn.js';
import { buildReport, judge } from '../src/engine/report.js';
import { toMarkdown } from '../src/report/markdown.js';
import { makeProject } from './helpers.js';

const KIND = { rule: 'missing-alt', certainty: 'likely', language: 'html', isSerious: false };
// says: one letter for each app, r for right and w for wrong
const answers = (says, more = {}) => [...says].map((s, i) => ({ app: `app${i}`, person: 'ama', key: 'missing-alt', ...KIND, answer: s === 'r' ? 'right' : 'wrong', ...more }));
const result = (says, more) => study(answers(says, more)).kinds[0];

test('a kind of flaw that people call wrong again and again is played down', () => {
  assert.deepEqual([3, 4, 5].map((n) => result('w'.repeat(n)).isLearned), [false, true, true]);
  const { to, right, all, before, after } = result('wwwwrw');
  assert.deepEqual({ to, right, all, before, after }, { to: 'potential', right: 1, all: 6, before: 5, after: 1 });
});

test('the exam stops a lesson that hangs on a single app', () => {
  // With all five answers the numbers look good enough. Without one of the four wrong ones they do not, so SENTINEL would not have known better.
  const { to, before, after, isLearned } = result('wwwwr');
  assert.deepEqual({ to, before, after, isLearned }, { to: 'potential', before: 4, after: 5, isLearned: false });
  assert.equal(result('wwwrrr').isLearned, false);
  assert.equal(result('rrrrrrrr').isLearned, false, 'nothing to correct');
});

test('a serious flaw is only played down when nobody ever said that it was right', () => {
  const serious = (says) => result(says, { isSerious: 1, rule: 'sql-injection' }).isLearned;
  assert.deepEqual(['wwww', 'wwwww', 'w'.repeat(30), `${'w'.repeat(30)}r`].map(serious), [false, true, true, false]);
});

test('what people confirm again and again moves up, but never to "confirmed"', () => {
  const byHand = (says) => result(says, { certainty: 'potential' });
  assert.deepEqual(['rrrr', 'rrrrr', 'rrrrrw'].map((s) => byHand(s).isLearned), [false, true, false]);
  assert.equal(byHand('rrrrr').to, 'likely');
  assert.equal(byHand('wwwwwwww').isLearned, false, 'it already asks for a check by hand');
});

test('every app counts once, and only its newest answers', () => {
  const one = answers('wwwwww', { app: 'the-same' }).map((a, i) => ({ ...a, key: `missing-alt#${i}` }));
  assert.deepEqual([study(one).kinds[0].all, study(one).apps, study(one).answers], [1, 1, 6]);
  const changed = [...answers('wwwww'), ...answers('rrrrr')];
  assert.deepEqual([study(changed).kinds[0].right, study(changed).kinds[0].all], [5, 5]);
  const takenBack = [...answers('wwwww'), ...answers('wwwww').map((a) => ({ ...a, answer: 'none' }))];
  assert.deepEqual(study(takenBack), { answers: 0, apps: 0, people: 0, kinds: [] });
  assert.deepEqual(study(answers('wwwww').map((a) => ({ ...a, answer: 'fine' }))).kinds, [], '"Fine in my app" teaches nothing');
  // As many right as wrong findings in one app say nothing about the kind.
  const split = [{ ...answers('w')[0] }, { ...answers('r')[0], key: 'missing-alt#2' }];
  assert.equal(study(split).kinds[0].all, 0);
});

test('languages, certainties and serious flaws are learned apart from each other', () => {
  const mixed = [...answers('www'), ...answers('www', { language: 'php' }).map((a) => ({ ...a, app: `php-${a.app}` })), ...answers('www', { certainty: 'confirmed' }).map((a) => ({ ...a, app: `sure-${a.app}` }))];
  assert.deepEqual(study(mixed).kinds.map((k) => [k.all, k.isLearned]), [[3, false], [3, false], [3, false]]);
});

test('it says how many more apps are needed', () => {
  assert.deepEqual(['w', 'ww', 'www', 'wwwwr'].map((s) => result(s).needed), [3, 2, 1, 1]);
  assert.equal(result('rrr').needed, null, 'people agree, so there is nothing to learn');
  assert.equal(result('wwwr', { isSerious: 1 }).needed, null, 'this cannot be learned any more');
});

test('a lesson is only used when it was chosen and still passes', () => {
  const all = study(answers('wwwww'));
  const [{ id }] = all.kinds;
  assert.deepEqual(lessonsInUse(all, []), []);
  assert.deepEqual(lessonsInUse(all, [id, 'made-up']), [{ id, to: 'potential', right: 0, all: 5 }]);
  assert.deepEqual(lessonsInUse(study(answers('www')), [id]), [], 'too few answers are left');
});

const RUNS = [{ id: 'x', surface: 'X', fields: ['security', 'accessibility'], status: 'checked' }];
const project = makeProject({ 'a.html': '<img src="a.png">\n', 'src/Db.java': 'class Db {}\n' }, { pkg: null });
const HITS = [
  { rule: 'image-no-alt', certainty: 'likely', check: 'x', file: 'a.html', line: 1 },
  { rule: 'sql-injection', certainty: 'potential', check: 'x', file: 'src/Db.java', line: 1 },
];
const report = (lessons) => buildReport({ name: 'Shop', project, hits: HITS.map((h) => ({ ...h })), runs: RUNS, lessons });
const lessonFor = (finding, to, right, all) => ({ id: study([{ app: 'a', person: 'p', key: 'k', answer: 'right', ...kindOf(finding) }]).kinds[0].id, to, right, all });

test('a lesson changes how sure a finding is, and nothing else', () => {
  const plain = report();
  assert.ok(plain.findings.every((f) => !f.learned));
  const [sql, alt] = ['sql-injection', 'image-no-alt'].map((rule) => plain.findings.find((f) => f.rule === rule));
  const taught = report([lessonFor(alt, 'potential', 1, 6), lessonFor(sql, 'likely', 5, 5)]);
  const now = (rule) => taught.findings.find((f) => f.rule === rule);
  assert.deepEqual([now('image-no-alt').certainty, now('image-no-alt').learned], ['potential', { from: 'likely', right: 1, all: 6 }]);
  assert.deepEqual([now('sql-injection').certainty, now('sql-injection').learned], ['likely', { from: 'potential', right: 5, all: 5 }]);
  assert.equal(taught.findings.length, plain.findings.length, 'nothing is hidden');
  assert.deepEqual(taught.findings.map((f) => f.severity), plain.findings.map((f) => f.severity));
  assert.ok(taught.verdict.score < plain.verdict.score, 'a surer critical flaw costs more');
  assert.ok(taught.notes.some((n) => /learned from people's answers.*2 findings/.test(n)));
  assert.ok(!plain.notes.length);
  const text = toMarkdown(taught);
  assert.match(text, /Potential \(please check by hand\)\. SENTINEL learned this from people's answers: this kind of finding was wrong in 5 of 6 apps\./);
  assert.match(text, /Likely \(strong evidence\)\. SENTINEL learned this from people's answers: this kind of finding was right in 5 of 5 apps\./);
});

test('answers about a finding that was moved still count for the kind it came from', () => {
  const { findings } = report();
  const moved = applyLessons(findings, findings.map((f) => lessonFor(f, f.certainty === 'potential' ? 'likely' : 'potential', 0, 5)));
  assert.ok(moved.every((f) => f.learned));
  assert.deepEqual(moved.map(kindOf), findings.map(kindOf));
});

test('the kind of a finding says which language it is in, never which file', () => {
  const kind = (places) => kindOf({ rule: 'x', certainty: 'likely', severity: 'high', places });
  assert.deepEqual(kind([{ file: 'secret-project/src/Login.tsx' }]), { rule: 'x', certainty: 'likely', language: 'javascript', isSerious: true });
  assert.deepEqual([kind([{ url: 'https://example.com/me' }]).language, kind([{}]).language, kind([]).language], ['site', 'project', 'project']);
  assert.deepEqual(['javascript', 'site', 'project', 'env', 'other'].map(nameOfLanguage), ['JavaScript', 'Live pages', 'The whole project', '.env files', 'Other files']);
});

test('what a person confirms counts fully, and what is wrong or fine does not count', () => {
  const plain = report();
  const [sql, alt] = ['sql-injection', 'image-no-alt'].map((rule) => plain.findings.find((f) => f.rule === rule));
  assert.notEqual(plain.verdict.level, 'stop');
  const right = judge(plain, { [sql.key]: 'right' });
  assert.equal(right.verdict.level, 'stop');
  assert.ok(right.verdict.score <= 39);
  assert.equal(right.findings.find((f) => f.key === sql.key).certainty, 'potential', 'the report still says what SENTINEL thought');
  assert.match(toMarkdown(right), /\*\*Confidence:\*\* Confirmed by a person/);
  for (const answer of ['wrong', 'fine']) {
    const out = judge(plain, { [alt.key]: answer, 'gone-by-now': answer });
    assert.deepEqual(out.hidden, [alt.key], 'only findings of this report');
    assert.equal(out.fields.find((f) => f.id === 'accessibility').score, 100);
    assert.match(toMarkdown(out), answer === 'wrong' ? /Left out by a person[\s\S]*This is wrong\./ : /Left out by a person[\s\S]*This is fine in this app\./);
  }
});
