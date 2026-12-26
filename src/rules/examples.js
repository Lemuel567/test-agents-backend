// The example under "How to fix it", in the language and for the framework of the file where the flaw is.
// Rules bring an example of their own, mostly for Express. The others are in the folder examples/, one file per language.
import { readdirSync, readFileSync } from 'node:fs';
import { mainlyWrittenWith, writtenWith } from '../engine/written-with.js';
import { RULES } from './index.js';

// What a rule's own example is written in, where that is not JavaScript. SQL, HTML, settings and commands fit "any" app.
const WRITTEN_IN = {
  any: `firebase-open-rules slow-pattern table-open-to-all old-tls cloud-port-open cloud-storage-public cloud-not-encrypted
    cloud-all-rights cluster-no-limits docker-root compose-open-database docker-latest phone-no-internet phone-no-reason-text phone-text-size
    phone-no-privacy-file phone-backup job-cannot-run cookie-for-subdomains easy-secret
    email-not-unique money-rounding column-no-index password-in-address missing-dependency borrowed-dependency unused-dependency loose-version
    placeholder-test-script no-start-command image-no-alt input-no-label no-autofill control-no-name frame-no-title focus-hidden
    no-page-language no-page-title no-description no-icon no-viewport script-no-integrity site-render-blocking site-not-cached site-no-hsts
    site-no-csp site-can-be-framed site-no-nosniff site-no-referrer-policy site-weak-cookie`,
  python: 'ldap-injection xpath-injection template-injection debug-mode-on any-host-allowed mutable-default request-no-timeout',
  php: 'mail-header-injection file-include-input redirect-without-exit loose-secret-check',
  java: 'old-rsa-padding xxe',
  csharp: 'input-check-off',
  properties: 'inside-page-open',
  c: 'unlimited-copy format-from-variable',
  dart: 'phone-used-after-wait phone-no-dispose phone-no-description',
};
const languageOfRule = new Map(Object.entries(WRITTEN_IN).flatMap(([language, rules]) => rules.split(/\s+/).map((rule) => [rule, language])));

// Reads one file of examples. "== [laravel] rule, rule" stands before each example and says what it is written for.
// Without the brackets that is the language of the file. "-" is an example that would not help, which becomes null here.
export function readExamples(text, language) {
  const [, ...parts] = text.replace(/\r\n/g, '\n').split('\n== ');
  return parts.flatMap((part) => {
    const [head, ...lines] = part.split('\n');
    const [, marks, rules] = /^(?:\[([^\]]+)\] )?(.+)$/.exec(head);
    const example = lines.join('\n').trim();
    return (marks ?? language).split(', ').flatMap((kind) => rules.split(', ').map((rule) => ({ kind, rule, example: example === '-' ? null : example })));
  });
}

// What an example is written for → rule → example.
export const EXAMPLES = new Map();
const FOLDER = new URL('./examples/', import.meta.url);
for (const name of readdirSync(FOLDER)) {
  for (const { kind, rule, example } of readExamples(readFileSync(new URL(name, FOLDER), 'utf8'), name.replace('.txt', ''))) {
    if (!EXAMPLES.has(kind)) EXAMPLES.set(kind, new Map());
    EXAMPLES.get(kind).set(rule, example);
  }
}

// An account in an SQL file or in the settings: the cure belongs in the code of the app.
const CURED_IN_CODE = new Set(['easy-first-account', 'plain-text-password']);

export function exampleFor({ rule, file, url, check }, project) {
  const own = RULES[rule]?.example ?? null;
  // A finding about the whole app, such as missing tests, belongs to no file.
  const isData = CURED_IN_CODE.has(rule) && project?.fileAt(file)?.isCode === false;
  const kinds = file && !isData ? writtenWith(file, project, check) : url ? [] : mainlyWrittenWith(project);
  const kind = [...kinds, 'any'].find((k) => EXAMPLES.get(k)?.has(rule));
  if (kind) return EXAMPLES.get(kind).get(rule);
  const language = languageOfRule.get(rule) ?? 'javascript';
  return !file || language === 'any' || kinds.includes(language) ? own : null;
}
