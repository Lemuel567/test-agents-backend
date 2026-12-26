// Patterns (regular expressions) that take forever on some text, in Python, Java, Kotlin, C#, Ruby and Dart.
// JavaScript has its own check. Go, Rust and PHP stop or stay quick by themselves.
import { createGuard } from '../guard.js';
import { slowPart } from '../slow-pattern.js';
import { closing, splitArguments, textOf, withoutComments } from './reading.js';

// Which calls take a pattern, and at which place: re.sub(pattern, by, text), Regex.IsMatch(text, pattern)
const LANGUAGES = {
  python: [[/(?<![\w.])(?:re|regex)\.(?:compile|match|search|fullmatch|findall|finditer|split|subn?)\s*\(/g, 0], [/(?<![\w.])(?:RegexValidator|re_path|RegexField)\s*\(/g, 0], [/\bregex\s*=\s*(?=r?["'])/g, null]],
  java: [[/\bPattern\.(?:compile|matches)\s*\(/g, 0], [/\.(?:matches|replaceAll|replaceFirst|split)\s*\((?=\s*")/g, 0], [/@Pattern\s*\([^"\n)]{0,80}\bregexp\s*=\s*(?=")/g, null]],
  kotlin: [[/\bPattern\.compile\s*\(/g, 0], [/(?<![\w.])Regex\s*\(/g, 0], [/@(?:field:|get:)?Pattern\s*\([^"\n)]{0,80}\bregexp\s*=\s*(?=")/g, null]],
  csharp: [[/\bnew\s+Regex\s*\(/g, 0], [/(?<![\w.])Regex\.(?:IsMatch|Match|Matches|Replace|Split|Count)\s*\(/g, 1]],
  dart: [[/(?<![\w.])RegExp\s*\(/g, 0]],
  ruby: [[/(?<![\w.])Regexp\.new\s*\(/g, 0], [/(?:=~|!~|\bwhen|\bwith:|\.(?:match\??|scan|g?sub!?|split|slice|index|start_with\?)\(?)\s*(?=\/[^/\s])/g, null]],
};
const NAMES = { python: 'Python', java: 'Java', kotlin: 'Kotlin', csharp: 'C#', dart: 'Dart', ruby: 'Ruby' };
const HAS_LIMIT = /TimeSpan|[tT]imeout|NonBacktracking/; // C# can stop a pattern after some time.
const WHOLE = /\.(?:matches|fullmatch)\s*\($/; // These also need the end of the text to match.

export default {
  id: 'patterns',
  surface: 'Patterns that check text',
  fields: ['security'],
  notApplicable: 'No patterns that check text were found in Python, Java, Kotlin, C#, Ruby or Dart.',
  applies: (project) => project.files.some(reads),

  async run({ project, report, note }) {
    const guard = createGuard();
    for (const file of project.files.filter(reads)) guard.run(file.path, () => {
      const code = withoutComments(file.text, file.lang);
      const seen = new Set();
      for (const { index, pattern, flags, isWhole } of patternsIn(code, file.lang)) {
        const slow = slowPart(isWhole ? `^(?:${pattern})$` : pattern, flags);
        const line = file.lineAt(index);
        if (!slow || seen.has(line)) continue;
        seen.add(line);
        // Newer versions of Java and Ruby remember what they have tried, which helps for most patterns.
        const isNewer = /^(?:java|kotlin|ruby)$/.test(file.lang);
        report({
          rule: 'slow-pattern', file: file.path, line, certainty: isNewer ? 'potential' : 'likely',
          note: `The slow part is ${slow.length > 60 ? `${slow.slice(0, 57)}...` : slow}${isNewer ? `. New versions of ${NAMES[file.lang]} cope with many such patterns, older ones do not` : ''}`,
        });
      }
    });
    guard.tell(note);
  },
};

const START = /\bre(?:gex)?\.|[Rr]eg[Ee]x|RegExp|Pattern|re_path|=~|\b(?:with:|when)\s*\/|\.(?:match|scan|g?sub|split|matches|replaceAll|replaceFirst)\b/;
const reads = (f) => f.lang in LANGUAGES && !f.isTest && !f.isExample && f.text.length < 600_000 && START.test(f.text);

function* patternsIn(code, lang) {
  if (lang === 'csharp' && /REGEX_DEFAULT_MATCH_TIMEOUT/.test(code)) return;
  for (const [calls, place] of LANGUAGES[lang]) for (const m of code.matchAll(calls)) {
    const start = m.index + m[0].length;
    if (place === null) {
      const text = lang === 'ruby' ? /^\s*\/((?:\\.|\[(?:\\.|[^\]\\\n])*\]|[^/\\[\n])+)\/([imx]*)/.exec(code.slice(start, start + 1500)) : null;
      if (text) yield* made(m.index, text[1], text[2], lang);
      else if (lang !== 'ruby') {
        const literal = /^[rRuU]?(?:"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*')/.exec(code.slice(start, start + 1500));
        if (literal) yield* made(m.index, textOf(literal[0], lang), '', lang, /@/.test(m[0]));
      }
      continue;
    }
    const close = closing(`(${code.slice(start, start + 3000)}`, 0);
    if (close < 0) continue;
    const args = splitArguments(code.slice(start, start + close - 1));
    if (args[place] === undefined || (lang === 'csharp' && HAS_LIMIT.test(args.join()))) continue;
    yield* made(m.index, joined(args[place], lang), args.slice(place + 1).join(), lang, WHOLE.test(m[0]) || /\bPattern\.matches/.test(m[0]));
  }
}

// "abc" + "def", or in Python "abc" "def"
function joined(arg, lang) {
  const parts = arg.trim().match(/[rRuUbBf@$]{0,2}(?:"(?:\\[\s\S]|[^"\\])*"|'(?:\\[\s\S]|[^'\\])*')/g);
  if (!parts || arg.replace(/[rRuUbBf@$]{0,2}(?:"(?:\\[\s\S]|[^"\\])*"|'(?:\\[\s\S]|[^'\\])*')/g, '').replace(/[\s+()]/g, '')) return null;
  const texts = parts.map((p) => textOf(p, lang));
  return texts.includes(null) ? null : texts.join('');
}

// The same pattern in the way JavaScript writes it. Patterns that never go back, such as (?>a+) or a++, are no pattern there, so nothing is said about them.
function* made(index, text, options, lang, isWhole = false) {
  if (!text) return;
  const own = /^\(\?([a-zA-Z]+)\)/.exec(text);
  const all = `${own?.[1] ?? ''} ${options ?? ''}`;
  if (/x/.test(own?.[1] ?? '') || /VERBOSE|re\.X\b|COMMENTS|IgnorePatternWhitespace/.test(all) || (lang === 'ruby' && /x/.test(options ?? ''))) return;
  const flags = [
    /i/.test(own?.[1] ?? '') || /IGNORECASE|re\.I\b|CASE_INSENSITIVE|IgnoreCase|IGNORE_CASE|caseSensitive:\s*false/.test(all) || (lang === 'ruby' && /i/.test(options ?? '')) ? 'i' : '',
    /s/.test(own?.[1] ?? '') || /DOTALL|re\.S\b|Singleline|DOT_MATCHES_ALL|dotAll:\s*true/.test(all) || (lang === 'ruby' && /m/.test(options ?? '')) ? 's' : '',
  ].join('');
  const pattern = text.slice(own ? own[0].length : 0).replace(/\(\?P</g, '(?<').replace(/\(\?P=(\w+)\)/g, '\\k<$1>').replace(/\\A/g, '^').replace(/\\[Zz]/g, '$');
  yield { index, pattern, flags, isWhole };
}
