// Whether the app has tests, and whether they really check something.
import { closing } from '../text/reading.js';

// Only at the start of a line. A test inside a text, such as sample code, does not count.
const JS_TEST = /^[ \t]*(?:for[ \t]*\([^\n]*\)[ \t]*\{?[ \t]*)?(?:(?:void|await|return)[ \t]+)?(it|test|specify)(\.(?:only|skip|todo|concurrent|each\([^)]*\)))*\s*\(\s*(["'`])/gm;
const CHECKS = /\b(expect|assert\w*|should|chai|sinon\.assert|t\.(is|true|false|ok|equal|deepEqual|same|throws|pass|snapshot)|toBe|toEqual|toHave|toMatch|cy\.|page\.|browser\.|snapshot|verify|expectTypeOf|supertest|request\([^)]*\)[\s\S]*\.expect|findBy\w*|getBy\w*|waitFor\w*|done|rejects|resolves|fail)\b/;
const CI = /(^|\/)(\.github\/workflows\/.+\.ya?ml|\.gitlab-ci\.ya?ml|\.circleci\/config\.yml|azure-pipelines\.ya?ml|bitbucket-pipelines\.yml|jenkinsfile|\.travis\.yml|\.drone\.yml|appveyor\.yml|\.woodpecker\.ya?ml|cloudbuild\.ya?ml)$/i;

function isRealTest(file) {
  if (!file.isTest || !file.isCode) return false;
  return /\b(it|test|describe|suite)(\.\w+)*\s*\(|def test_|@Test\b|\[(Fact|Test|TestMethod|Theory)\]|func Test\w+\(|function test\w+\(|RSpec\.describe|\bit ['"]|unittest|pytest|testWidgets\(|Deno\.test/.test(file.text);
}

export default {
  id: 'tests',
  surface: 'Automated tests',
  fields: ['testing'],
  notApplicable: 'No program code was found.',
  applies: (project) => project.files.some((f) => f.isCode),

  async run({ project, report }) {
    const code = project.files.filter((f) => f.isCode && !f.isTest && !f.isExample && !/\.config\.|\.d\.ts$/.test(f.name));
    const tests = project.files.filter(isRealTest);
    const lines = code.reduce((n, f) => n + f.lines.filter((l) => l.trim()).length, 0);
    if (!tests.length) {
      if (lines > 100) report({ rule: 'no-tests', certainty: 'confirmed' });
    } else if (code.length >= 12) {
      const tested = tests.reduce((n, f) => n + f.lines.filter((l) => l.trim()).length, 0);
      if (tests.length < code.length * 0.08 && tested < lines * 0.1) report({ rule: 'few-tests', certainty: 'confirmed', note: `${tests.length} test ${tests.length === 1 ? 'file' : 'files'} for ${code.length} code files` });
    }

    for (const p of project.packages) {
      const script = p.json.scripts?.test;
      if (typeof script === 'string' && /no test specified|echo\s+["']?error/i.test(script)) report({ rule: 'placeholder-test-script', file: p.file.path, line: p.file.lines.findIndex((l) => /"test"\s*:/.test(l)) + 1, certainty: 'confirmed' });
    }
    if (tests.length && ![...project.paths].some((p) => CI.test(p)) && !project.packages.some((p) => /husky|lefthook|simple-git-hooks/.test(JSON.stringify(p.json)))) report({ rule: 'no-ci', certainty: project.origin === 'github' ? 'confirmed' : 'likely' });

    for (const file of tests) {
      if (/^(javascript|typescript|vue|svelte)$/.test(file.lang)) readJsTests(file, report);
      else if (file.lang === 'python') readPythonTests(file, report);
      else for (const m of file.text.matchAll(/@(Ignore|Disabled)\b|\bt\.Skip\(|\[Ignore|Skip\s*=\s*"|\bxit\s|\bxdescribe\b/g)) report({ rule: 'skipped-test', file: file.path, line: file.lineAt(m.index), certainty: 'confirmed' });
    }
  },
};

function readJsTests(file, report) {
  const text = file.text.replace(/\/\*[\s\S]*?\*\/|(^|\s)\/\/[^\n]*/g, (m) => m.replace(/[^\n]/g, ' '));
  const at = (index) => file.lineAt(index);
  for (const m of text.matchAll(/^[ \t]*(?:(?:void|await|return)[ \t]+)?(?:(?:it|test|describe|context|suite)\.only\s*\(|(?:fit|fdescribe)\s*\(\s*["'`])/gm)) report({ rule: 'focused-test', file: file.path, line: at(m.index), certainty: 'confirmed' });
  for (const m of text.matchAll(/^[ \t]*(?:(?:void|await|return)[ \t]+)?(?:(?:it|test|describe|context|suite)\.(?:skip|todo)|xit|xdescribe|xtest)\s*\(\s*["'`]/gm)) report({ rule: 'skipped-test', file: file.path, line: at(m.index), certainty: 'confirmed' });
  // Helper functions that do the checking for the tests.
  const helpers = [...text.matchAll(/(?:function\s+(\w+)|const\s+(\w+)\s*=\s*(?:async\s*)?(?:\([^)]*\)|\w+)\s*=>)/g)].map((m) => m[1] ?? m[2]).filter((name) => {
    const from = text.indexOf(name);
    return CHECKS.test(text.slice(from, from + 1500));
  });
  for (const m of text.matchAll(JS_TEST)) {
    if (/skip|todo/.test(m[2] ?? '')) continue;
    const open = m.index + m[0].lastIndexOf('(');
    const end = closing(text, open);
    if (end < 0) continue;
    const body = text.slice(open, end);
    if (!/=>|function/.test(body)) continue;
    const inside = body.slice(body.search(/=>|function/));
    if (CHECKS.test(inside) || helpers.some((h) => new RegExp(`\\b${h}\\s*\\(`).test(inside)) || /\b(expect|assert|check|verify|should|run|test)\w*\(/i.test(inside.replace(/^function/, ''))) continue;
    report({ rule: 'test-no-check', file: file.path, line: at(m.index), certainty: 'likely' });
  }
}

function readPythonTests(file, report) {
  const lines = file.lines;
  lines.forEach((text, i) => {
    if (/^\s*@(pytest\.mark\.skip\b|unittest\.skip\b)/.test(text)) report({ rule: 'skipped-test', file: file.path, line: i + 1, certainty: 'confirmed' });
    const m = /^(\s*)(?:async\s+)?def\s+test_\w+\(/.exec(text);
    if (!m) return;
    let k = i + 1;
    const body = [];
    while (k < lines.length && (!lines[k].trim() || lines[k].length - lines[k].trimStart().length > m[1].length || /^\s*\)/.test(lines[k]))) body.push(lines[k++]);
    if (!/\bassert\w*|raises|self\.assert|self\.fail|\.(expect|check|should|verify)\w*\(|snapshot|approx|\bcheck_\w+\(|_test\(|warns\(/.test(body.join('\n'))) report({ rule: 'test-no-check', file: file.path, line: i + 1, certainty: 'likely' });
  });
}
