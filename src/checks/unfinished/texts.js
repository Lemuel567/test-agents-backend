import { findQuestions, hasQuestions } from '../quizzes.js';
import { misspelledIn, speller } from './spelling.js';

// Texts for people in code that makes no pages itself: messages of a server, strings of a phone app, and lists with translations into English
const FOR_DEVELOPERS = /\b(?:log(?:ger|ging)?|console|print(?:f|ln|_r)?|raise|throw|assert\w*|debug|Exception|Error|describe|it|test|TODO|FIXME)\b|^\s*(?:#|\/\/|\*|--|"""|''')/;
const STRINGS = /"((?:[^"\\\n]|\\.){6,400})"|'((?:[^'\\\n]|\\.){6,400})'/g;
const ENGLISH_LIST = /(?:^|\/)(?:locales?|i18n|lang|languages?|translations?|messages)\/(?:[\w-]+\/)*(?:en(?:[-_]\w+)?(?:\/[\w.-]+)?|[\w-]+[._-]en)\.(?:json|ya?ml|php|properties)$|(?:^|\/)res\/values\/strings\.xml$/i;

// The checks of scripts and pages read the texts in those files.
const READ_ELSEWHERE = /^(?:javascript|typescript|vue|svelte|astro|html|template|css|sql|shell|docs|lock|keys)$/;
const reads = (file) => !file.isTest && !file.isExample && (ENGLISH_LIST.test(file.path) || (file.isCode && !READ_ELSEWHERE.test(file.lang)));

function findMisspelled(project, report) {
  for (const file of project.files) {
    if (!reads(file)) continue;
    const isList = ENGLISH_LIST.test(file.path);
    const tell = speller((line, note) => report({ rule: 'misspelled-word', file: file.path, line, certainty: 'likely', note }), true);
    if (/strings\.xml$/i.test(file.path)) {
      for (const m of file.text.matchAll(/<(?:string|item)\b[^>]*>([^<]{4,2000})</g)) tell(file.lineAt(m.index), m[1]);
      continue;
    }
    for (const m of file.text.matchAll(STRINGS)) {
      const said = m[1] ?? m[2];
      if (!/[a-z] [a-z]/i.test(said) || !/^[\s\w"'(<*!¡¿:%{-]/.test(said)) continue;
      if (!misspelledIn(said, { inEnglish: true }).length) continue;
      const start = file.text.lastIndexOf('\n', m.index) + 1;
      if (!isList && FOR_DEVELOPERS.test(file.text.slice(start, m.index))) continue;
      tell(file.lineAt(m.index), said);
    }
  }
}

export default {
  id: 'texts',
  surface: 'Messages, questions and lists of texts',
  fields: ['completeness', 'reliability'],
  notApplicable: 'The texts of this app stand in its pages and scripts.',
  applies: (project) => project.files.some(reads) || project.all.some(hasQuestions),
  run({ project, report }) {
    findMisspelled(project, report);
    findQuestions(project, report);
  },
};
