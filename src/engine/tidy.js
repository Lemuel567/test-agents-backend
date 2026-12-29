// Goes through everything that the checks have found, before it becomes the report.
import { RULES } from '../rules/index.js';
import { isEntryName } from '../checks/project/structure.js';
import { isSampleData } from './files.js';

const IN_TESTS = new Set(['leaked-key', 'leaked-webhook', 'private-key-file', 'database-password-in-url', 'merge-conflict', 'syntax-error']);
// When both are found on one line, only the first says something new.
const COVERS = {
  'sql-injection': ['sql-string-building'], 'command-injection': ['command-string-building'], 'code-from-input': ['code-from-text'],
  'xss-from-input': ['html-from-variable'], 'leaked-key': ['hardcoded-secret', 'default-secret'], 'leaked-webhook': ['hardcoded-secret'], 'test-key': ['hardcoded-secret'],
  'login-in-browser': ['plain-text-password'], 'browser-api-key': ['hardcoded-secret'], 'database-password-in-url': ['hardcoded-secret'], 'hardcoded-login': ['hardcoded-secret', 'plain-text-password'], 'easy-first-account': ['hardcoded-secret'], 'password-on-page': ['hardcoded-secret', 'easy-first-account', 'hardcoded-login'], 'cors-any-site-login': ['cors-any-site'],
  'fast-password-hash': ['weak-hash'], 'docker-secret': ['hardcoded-secret'], 'secret-in-public-setting': ['hardcoded-secret'], 'default-secret': ['hardcoded-secret'],
  'will-crash': ['unsafe-json-parse'], 'endless-loading': ['effect-deps'], 'old-value-used': ['effect-deps'],
  'always-true': ['broken-logic'], 'login-without-password': ['always-true', 'broken-logic'],
  'control-no-name': ['fake-link'], 'dead-link': ['fake-link'], 'broken-import': ['wrong-case-import'], 'jwt-not-verified': ['jwt-no-expiry'],
};
const LEVELS = ['potential', 'likely', 'confirmed'];
const lower = (certainty, to) => (LEVELS.indexOf(certainty) > LEVELS.indexOf(to) ? to : certainty);

// Leaves out what does not matter, and lowers the certainty where the surroundings give reason to.
export function tidy(hits, project) {
  const seen = new Map();
  const kept = [];
  for (const hit of hits) {
    const rule = RULES[hit.rule];
    const file = hit.file ? project?.byPath.get(hit.file) : null;
    if (file?.isTest && rule.field !== 'testing') {
      if (!IN_TESTS.has(hit.rule)) continue;
      hit.certainty = lower(hit.certainty, 'potential');
    }
    if (file?.isExample) {
      if (rule.field !== 'security') continue;
      hit.certainty = lower(hit.certainty, 'potential');
    }
    if (hit.file && isSampleData(hit.file) && (hit.rule === 'easy-first-account' || (hit.rule === 'hardcoded-secret' && /"[^"]*(pass|pwd)[^"]*"/i.test(hit.note ?? '')))) {
      hit.certainty = 'potential';
      hit.note = `${hit.note ? `${hit.note}. ` : ''}It looks like sample data. Make sure these accounts never exist in the real app`;
    }
    if (hit.rule === 'syntax-error' && project?.loadedFiles && !project.loadedFiles.has(hit.file) && !isEntryName(file?.name ?? '') && /^(javascript|typescript)$/.test(file?.lang ?? '')) {
      hit.certainty = 'potential';
      hit.note = `${hit.note}. Nothing else loads this file, so it may not matter`;
    }
    const key = [hit.rule, hit.group ?? '', hit.file ?? hit.url ?? '', hit.line ?? '', hit.line ? '' : hit.note ?? ''].join('|');
    // Of two findings in one place, the surer one stays: GET and POST may lead to the same function.
    const known = seen.get(key);
    if (known !== undefined) {
      if (LEVELS.indexOf(hit.certainty) > LEVELS.indexOf(kept[known].certainty)) kept[known] = hit;
      continue;
    }
    seen.set(key, kept.length);
    kept.push(hit);
  }
  const atLine = new Map();
  for (const h of kept) if (h.file && h.line) (atLine.get(`${h.file}:${h.line}`) ?? atLine.set(`${h.file}:${h.line}`, new Set()).get(`${h.file}:${h.line}`)).add(h.rule);
  // A browser measures the colours on the live pages, which is better than reading them in the styles.
  const isMeasured = kept.some((h) => h.rule === 'accessibility-issue' && h.group === 'color-contrast');
  return kept.filter((h) => !(isMeasured && h.rule === 'low-contrast' && h.url)).filter((h) => !h.file || !h.line || ![...atLine.get(`${h.file}:${h.line}`)].some((other) => COVERS[other]?.includes(h.rule)));
}
