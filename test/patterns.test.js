// Patterns that take forever on some text, in the languages other than JavaScript.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import patterns from '../src/checks/text/patterns.js';
import { makeProject, runCheck } from './helpers.js';

const found = async (path, code) => (await runCheck(patterns, makeProject({ [path]: code }))).map((h) => `${h.line} ${h.rule} ${h.certainty}`);

// language, file, slow, quick
const CASES = [
  ['Python', 'shop/names.py',
    'import re\nNAME = re.compile(r"^(\\w+\\s?)*$")\ndef is_name(text):\n    return NAME.match(text)\n',
    'import re\nNAME = re.compile(r"^\\w+(?:\\s\\w+)*$")\ndef is_name(text):\n    return NAME.match(text)\n', '2 slow-pattern likely'],
  ['Python, in several pieces', 'shop/names.py',
    'import re\ndef is_name(text):\n    return re.fullmatch(r"(?P<first>[a-z]+)"\n                        r"(?:[a-z]+,?)*", text, re.I)\n',
    'import re\ndef is_name(text):\n    return re.fullmatch(r"(?P<first>[a-z]+)"\n                        r"(?:,[a-z]+)*", text, re.I)\n', '3 slow-pattern likely'],
  ['Django', 'shop/models.py',
    'from django.core.validators import RegexValidator\ncheck = RegexValidator(r"^(\\d+)+$", "Only digits")\n',
    'from django.core.validators import RegexValidator\ncheck = RegexValidator(r"^\\d+$", "Only digits")\n', '2 slow-pattern likely'],
  ['Java', 'src/main/java/Names.java',
    'class Names {\n  static final Pattern NAME = Pattern.compile("^(\\\\w+\\\\s?)*$");\n}\n',
    'class Names {\n  static final Pattern NAME = Pattern.compile("^\\\\w+(\\\\s\\\\w+)*$");\n}\n', '2 slow-pattern potential'],
  ['Java, the whole text', 'src/main/java/Names.java',
    'class Names {\n  boolean isName(String text) { return text.matches("(\\\\w+\\\\s?)*"); }\n}\n',
    'class Names {\n  boolean isName(String text) { return text.matches("\\\\w+(\\\\s\\\\w+)*"); }\n}\n', '2 slow-pattern potential'],
  ['Kotlin', 'app/Names.kt', 'val name = Regex("^([a-z]+-?)*$")\n', 'val name = Regex("^[a-z]+(-[a-z]+)*$")\n', '1 slow-pattern potential'],
  ['C#', 'Names.cs',
    'class Names {\n  bool IsName(string text) => Regex.IsMatch(text, @"^(\\w+\\s?)*$");\n}\n',
    'class Names {\n  bool IsName(string text) => Regex.IsMatch(text, @"^(\\w+\\s?)*$", RegexOptions.None, TimeSpan.FromSeconds(1));\n}\n', '2 slow-pattern likely'],
  ['Ruby', 'app/models/user.rb',
    'class User < ApplicationRecord\n  validates :name, format: { with: /\\A(\\w+\\s?)*\\z/ }\nend\n',
    'class User < ApplicationRecord\n  validates :name, format: { with: /\\A\\w+(\\s\\w+)*\\z/ }\nend\n', '2 slow-pattern potential'],
  ['Dart', 'lib/names.dart', "final name = RegExp(r'^(\\w+\\s?)*$');\n", "final name = RegExp(r'^\\w+(\\s\\w+)*$');\n", '1 slow-pattern likely'],
];

for (const [name, path, slow, quick, expected] of CASES) test(`a pattern that can take forever: ${name}`, async () => {
  assert.deepEqual(await found(path, slow), [expected]);
  assert.deepEqual(await found(path, quick), []);
});

test('patterns that never go back, comments and other calls', async () => {
  assert.deepEqual(await found('Names.java', 'class Names {\n  static final Pattern NAME = Pattern.compile("^(?>\\\\w+\\\\s?)*$");\n  static final Pattern OTHER = Pattern.compile("^(\\\\w++\\\\s?)*$");\n}\n'), []);
  assert.deepEqual(await found('names.py', '# re.compile(r"^(\\w+\\s?)*$")\nimport re\nparts = "a b".split(" ")\n'), []);
  assert.deepEqual(await found('names.go', 'package names\nvar name = regexp.MustCompile(`^(\\w+\\s?)*$`)\n'), [], 'Go never goes back');
});
