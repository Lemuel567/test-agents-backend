// Whether the app has tests, and whether they really check something.
import { closing, replaceComments, withoutComments } from '../text/reading.js';
import { unreadIn } from '../text/unread.js';

// Only at the start of a line. A test inside a text, such as sample code, does not count.
const JS_TEST = /^[ \t]*(?:for[ \t]*\([^\n]*\)[ \t]*\{?[ \t]*)?(?:(?:void|await|return)[ \t]+)?(it|test|specify)(\.(?:only|skip|todo|concurrent|each\([^)]*\)))*\s*\(\s*(["'`])/gm;
const CHECKS = /\b(expect|assert\w*|should|chai|sinon\.assert|t\.(is|true|false|ok|equal|deepEqual|same|throws|pass|snapshot)|toBe|toEqual|toHave|toMatch|cy\.|page\.|browser\.|snapshot|verify|expectTypeOf|supertest|request\([^)]*\)[\s\S]*\.expect|findBy\w*|getBy\w*|waitFor\w*|done|rejects|resolves|fail)\b/;
const CI = /(^|\/)(\.github\/workflows\/.+\.ya?ml|\.gitlab-ci\.ya?ml|\.circleci\/config\.yml|azure-pipelines\.ya?ml|bitbucket-pipelines\.yml|jenkinsfile|\.travis\.yml|\.drone\.yml|appveyor\.yml|\.woodpecker\.ya?ml|cloudbuild\.ya?ml)$/i;

// Rust keeps small tests in the same file as the code.
const OWN_WAY = {
  rust: /#\[(?:\w+::){0,5}test\b[^\]\n]*\]/,
  scala: /\b(?:Any)?(?:Flat|Word|Free|Fun|Feature|Prop)(?:Spec|Suite)\b|\b(?:PlaySpec|Specification|ZIOSpecDefault|TestSuite)\b|@Test\b|\btest\s*\(\s*"/,
  swift: /\bXCTestCase\b|@Test\b|\bQuickSpec\b/,
  c: /\bTEST(?:_[A-Z]+)?\s*\(|\bBOOST_\w*TEST|\bQTEST_|\b(?:ck|cu|g|cr)_assert|\bassert\w*\s*\(/i,
};

function isRealTest(file) {
  if (!(file.isTest || file.lang === 'rust') || !file.isCode) return false;
  if (OWN_WAY[file.lang]) return OWN_WAY[file.lang].test(file.text);
  return /\b(it|test|describe|suite)(\.\w+)*\s*\(|\btest ['"]|def test_|@[tT]est\b|#\[Test\b|\[(Fact|Test|TestMethod|TestCase|Theory)\b[\]\(,]|\bTestCase\b|func (?:Test|Example|Benchmark)\w*\(|function test\w+\(|RSpec\.describe|\bit ['"]|unittest|pytest|testWidgets\(|Deno\.test/.test(file.text);
}

const countLines = (files) => files.reduce((n, f) => n + f.lines.filter((l) => l.trim()).length, 0);
const partsOf = (project) => project.ask('code-and-tests', () => {
  const code = project.files.filter((f) => f.isCode && !f.isTest && !f.isExample && !/\.config\.|\.d\.ts$/.test(f.name));
  return { code, lines: countLines(code), tests: project.files.filter(isRealTest) };
});

// A small app is quickly tried by hand.
const SMALL = {
  title: 'There are no automated tests', severity: 'low', atMost: 50,
  why: 'The app is still small, so you can try everything by hand. As it grows, you will not notice any more what a change breaks.',
  fix: 'Write one or two for the most important thing it does, and add more as it grows.',
};

const EMPTY_SCRIPT = /no test specified|echo\s+["']?error/i;
const emptyScripts = (project) => project.packages.filter((p) => typeof p.json.scripts?.test === 'string' && EMPTY_SCRIPT.test(p.json.scripts.test));

export default {
  id: 'tests',
  surface: 'Automated tests',
  fields: ['testing'],
  notApplicable: 'There is no program code, or too little of it to ask for tests.',
  applies: (project) => {
    const { lines, tests } = partsOf(project);
    return lines >= 30 || tests.length > 0 || emptyScripts(project).length > 0;
  },

  async run({ project, report, cannot }) {
    const { code, lines, tests } = partsOf(project);
    if (!tests.length) {
      if (unreadIn(project).noneShare >= 0.1) cannot('No automated tests were found, but part of the app is in a language that is not read.');
      else if (lines > 100) report({ rule: 'no-tests', certainty: 'confirmed' });
      else report({ rule: 'no-tests', certainty: 'confirmed', ...SMALL });
    } else if (code.length >= 12) {
      if (tests.length < code.length * 0.08 && countLines(tests) < lines * 0.1) report({ rule: 'few-tests', certainty: 'confirmed', note: `${tests.length} test ${tests.length === 1 ? 'file' : 'files'} for ${code.length} code files` });
    }

    for (const p of emptyScripts(project)) report({ rule: 'placeholder-test-script', file: p.file.path, line: p.file.lines.findIndex((l) => /"test"\s*:/.test(l)) + 1, certainty: 'confirmed' });
    if (tests.length && ![...project.paths].some((p) => CI.test(p)) && !project.packages.some((p) => /husky|lefthook|simple-git-hooks/.test(JSON.stringify(p.json)))) report({ rule: 'no-ci', certainty: project.origin === 'github' ? 'confirmed' : 'likely' });

    for (const file of tests) {
      if (/^(javascript|typescript|vue|svelte)$/.test(file.lang)) readJsTests(file, report, project);
      else if (file.lang === 'python') readPythonTests(file, report);
      else readOtherTests(file, report);
    }
  },
};

const SKIPPED = /@(?:Ignore|Disabled)\b|\bt\.Skip(?:Now|f)?\(|\[Ignore|Skip\s*=\s*"|\bxit\s|\bxdescribe\b|#\[ignore\b|\bXCTSkip\b|->markTest(?:Skipped|Incomplete)\(|^[ \t]*skip(?:\(?\s*['"]|\s*$)/gm;
// What stands in front of a test.
const MARKS = {
  java: /@(?:Test|ParameterizedTest|RepeatedTest)\b(?!\s*\([^()]{0,200}\bexpected)/g,
  csharp: /\[(?:Fact|Theory|Test|TestMethod)\]|\[TestCase\(/g,
  go: /^func\s+(?=Test[A-Z_]\w*\s*\(\s*\w+\s+\*testing\.T\s*\))/gm,
  php: /\bfunction\s+(?=test\w+\s*\()|#\[Test\]/g,
};
MARKS.kotlin = MARKS.java;

// The name of the function behind @Test or [Fact], and the bracket that opens its body.
function testAfter(text, from, lang) {
  let name = '';
  for (let i = from; i < Math.min(text.length, from + 3000); i++) {
    const c = text[i];
    if (c === '"' || c === '`') {
      const end = text.indexOf(c, i + 1);
      if (end < 0) return null;
      if (c === '`') name = text.slice(i + 1, end); // fun `adds a product`()
      i = end;
    } else if (c === '(' || c === '[') {
      const end = closing(text.slice(0, i + 3000), i);
      if (end < 0) return null;
      if (c === '(') name = /(\w+)\s*$/.exec(text.slice(Math.max(from, i - 120), i))?.[1] ?? name;
      i = end;
    } else if (c === '=' && lang === 'kotlin' && !/^=\s*run(?:Test|Blocking)\w*\s*[({]/.test(text.slice(i, i + 60))) return null;
    else if (c === '=' && lang === 'kotlin') return { name, open: text.indexOf('{', i) };
    else if (c === '{') return { name, open: i };
    else if (c === ';' || c === '}') return null;
  }
  return null;
}
const CHECKED = /assert|verif|expect|should|\bcheck\w*\s*\(|\bfail\w*\s*\(|\bthrows?\w*\s*\(|\bthen\w*\s*\(|\bensure|\bmust|\breceived|didNotReceive|validate|matches|isEqualTo|\brequire\b|\brefute|\bwont_|raise_error|is_expected|have_|flunk|->(?:see|dontSee|doesnt)|compare|cupaloy|snapshot|screenshot|\bcapture\w*\s*[({]|roborazzi|paparazzi|golden|baselineProfile|benchmark|measure\w*\s*[({]|\bperform\w*\s*\(|\bon(?:View|Node|AllNodes)\w*\s*\(|StepVerifier/i;
// "build_isAccepted", "startDoesNotThrow": the test is right when nothing goes wrong.
const JUST_RUNS = /accept|not?_?throw|no_?(?:error|exception|crash|panic)|doesnt|does_?not|without_?(?:error|exception|crash)|smoke|starts|loads|compiles|contextLoads/i;

function readOtherTests(file, report) {
  const text = withoutComments(file.text, file.lang);
  const at = (rule, index, certainty) => report({ rule, file: file.path, line: file.lineAt(index), certainty });
  for (const m of text.matchAll(SKIPPED)) at('skipped-test', m.index + m[0].search(/\S/), 'confirmed');
  if (file.lang === 'ruby') {
    // it "adds" do … end, test "adds" do … end, def test_adds … end
    for (const m of text.matchAll(/^([ \t]*)(?:(?:it|specify|test)\b[ \t(]*["'][^\n]*\bdo|def[ \t]+test_\w+[^\n]*)[ \t]*\n/gm)) {
      const end = text.indexOf(`\n${m[1]}end`, m.index + m[0].length - 1);
      const body = end < 0 ? '' : text.slice(m.index + m[0].length, end);
      if (body.trim() && !CHECKED.test(body) && !/\b(?:skip|pending)\b/.test(body)) at('test-no-check', m.index + m[1].length, 'likely');
    }
    return;
  }
  const helpers = [...text.matchAll(/(?<![.\w])(\w+)\s*\([^(){};]{0,300}\)\s*(?::\s*\w+\s*)?(?:throws\s+[\w.,\s]{1,200}?)?\{/g)].filter((m) => !/^(?:if|for|while|switch|catch|when|using|lock|synchronized|try|func|function|fun)$/.test(m[1]) && CHECKED.test(text.slice(m.index + m[0].length, m.index + m[0].length + 1500))).map((m) => m[1]);
  for (const m of text.matchAll(MARKS[file.lang] ?? /(?!)/g)) {
    const found = testAfter(text, m.index + (m[0].endsWith('(') ? m[0].length - 1 : m[0].length), file.lang);
    const end = found ? closing(text, found.open) : -1;
    const body = end < 0 ? '' : text.slice(found.open + 1, end);
    if (!body.trim() || JUST_RUNS.test(found.name) || CHECKED.test(body) || /\bt\.\w+\(|[(,]\s*t\s*[,)]/.test(file.lang === 'go' ? body : '') || /Skip|Incomplete/.test(body) || helpers.some((h) => h !== found.name && new RegExp(`\\b${h}\\s*\\(`).test(body))) continue;
    at('test-no-check', text.lastIndexOf(found.name, found.open), 'likely');
  }
}

const ONE_FILE = ['jest', 'vitest', '@jest/globals', 'ts-jest', '@swc/jest', 'jest-preset-angular', 'jest-expo', '@nx/jest', '@nx/vite', 'react-scripts'];

function readJsTests(file, report, project) {
  const text = replaceComments(file.text, /(^|\s)\/\/[^\n]*/g, (m) => m.replace(/[^\n]/g, ' '));
  const at = (index) => file.lineAt(index);
  const focused = [...text.matchAll(/^[ \t]*(?:(?:void|await|return)[ \t]+)?(?:(?:it|test|describe|context|suite)\.only\s*\(|(?:fit|fdescribe)\s*\(\s*["'`])/gm)];
  const parts = focused.map((m) => [m.index, closing(text, text.indexOf('(', m.index))]);
  const leavesOut = !project.hasPackage(...ONE_FILE) || /@playwright\/test|\bcypress\b|['"]mocha['"]/.test(file.text) || [...text.matchAll(JS_TEST)].some((m) => !/\.(?:skip|todo)/.test(m[2] ?? '') && !parts.some(([from, to]) => m.index >= from && (to < 0 || m.index < to)));
  if (leavesOut) for (const m of focused) report({ rule: 'focused-test', file: file.path, line: at(m.index), certainty: 'confirmed' });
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
    if (!/\bassert\w*|raises|self\.assert|self\.fail|\._*(?:assert|expect|check|should|verify|ensure)\w*\(|snapshot|approx|\bcheck_\w+\(|_test\(|warns\(/.test(body.join('\n'))) report({ rule: 'test-no-check', file: file.path, line: i + 1, certainty: 'likely' });
  });
}
