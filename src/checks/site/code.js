// Reads the code that the site hands to every visitor, like the code of an app that was handed in. It only opens what the pages themselves load.
import { readOutside } from '../../engine/outside.js';
import { tidy } from '../../engine/tidy.js';
import { RULES } from '../../rules/index.js';
import encryption from '../encryption/index.js';
import js from '../js/index.js';
import ai from '../project/ai.js';
import secrets from '../project/secrets.js';
import upkeep from '../project/upkeep.js';
import filters from '../text/filters.js';
import patterns from '../text/patterns.js';
import pages from '../web/pages.js';
import { oncePerSite } from './once.js';

const CHECKS = [js, filters, patterns, encryption, ai, secrets, pages, upkeep];
const KEYS = ['leaked-key', 'leaked-webhook', 'test-key', 'browser-api-key', 'private-key-file', 'database-password-in-url'];
// A build tool changes how a script is written, but not what it does. These flaws look the same afterwards.
const IN_BUILT = new Set([
  ...KEYS, 'hardcoded-secret', 'hardcoded-login', 'password-on-page', 'login-in-browser', 'ai-key-in-app', 'password-in-browser-storage', 'token-in-browser-storage', 'html-from-variable', 'xss-from-input', 'code-from-text', 'code-from-input', 'open-redirect', 'message-any-origin', 'predictable-token',
  'dead-form', 'fake-success', 'dead-button', 'dead-link', 'broken-link', 'no-lost-page', 'looks-clickable', 'field-not-sent', 'template-page', 'placeholder-text', 'placeholder-image', 'open-sign-in', 'data-in-one-browser', 'network-start-page', 'misspelled-word',
  'image-no-alt', 'input-no-label', 'no-autofill', 'control-no-name', 'click-no-keyboard', 'fake-link', 'focus-hidden', 'tab-order', 'media-access', 'frame-no-title', 'aria-misuse',
  'hardcoded-localhost', 'unsafe-json-parse', 'fetch-no-status-check', 'promise-no-catch', 'missing-key', 'index-key',
  'score-from-browser', 'right-answers-sent',
  'low-contrast', 'mobile-overflow', 'library-missing', 'wrong-checksum', 'same-title', 'answer-not-in-options', 'open-upload-preset', 'setting-not-in-browser',
  'password-in-address', 'password-over-http', 'personal-data-in-logs', 'trackers', 'no-privacy-page',
]);
// The rest of the page can still give these parts something to do, in a way that a packed script does not show.
const LESS_SURE = new Set(['dead-form', 'dead-button', 'dead-link', 'broken-link', 'looks-clickable', 'promise-no-catch']);
// A server on the visitor's own computer. Libraries write such an address too, but without a port.
const LOCAL = /["'`](https?:\/\/(?:localhost|127\.0\.0\.1):(?!9999\b)\d+)/g;

export default {
  id: 'site-code',
  surface: 'Code that the site gives to every visitor',
  fields: (site) => ['security', 'privacy', 'reliability', 'completeness', 'accessibility', 'web', ...(site?.outside?.project.files.some((f) => f.isCode && !f.isBuilt) ? ['quality'] : [])],
  notApplicable: 'The live address does not show a web page.',
  applies: (site) => Boolean(site?.blocked || site?.start?.html),

  // project: the code that was handed in together with the address, if any
  async run({ site, project: handedIn, report, note, progress, signal }) {
    const outside = await readOutside(site, { signal, progress: (part) => progress(part * 0.6) });
    site.outside = outside;
    const { project, maps, forDevelopers, isCut } = outside;
    for (const url of forDevelopers.slice(0, 5)) report({ rule: 'development-build', url, certainty: 'confirmed', note: 'This script comes from a server for developers, not from the finished site' });
    if (maps.length) report({ rule: 'public-source-maps', url: maps[0], certainty: 'confirmed', note: `It holds ${outside.sources} original ${outside.sources === 1 ? 'file' : 'files'}, such as ${project.files.find((f) => !f.url)?.path ?? 'the code of the pages'}` });
    if (isCut) note('This site has more scripts than SENTINEL reads in one check, so some of them were left out.', { incomplete: true });

    const found = [];
    // With the code at hand, the live scripts only have to show what was put into them while the app was built.
    for (const check of handedIn ? [secrets] : CHECKS) {
      signal?.throwIfAborted();
      if (!check.applies(project)) continue;
      const cannot = (text) => note(text, { incomplete: true });
      await check.run({ project, online: false, signal, note, cannot, report: (hit) => found.push({ certainty: 'confirmed', ...hit }), progress: (part) => progress(0.6 + 0.4 * part) });
    }
    for (const file of project.all) {
      if (!handedIn || !file.url || file.isBuilt) continue;
      for (const m of file.text.matchAll(LOCAL)) found.push({ rule: 'hardcoded-localhost', file: file.path, line: file.lineAt(m.index), certainty: 'likely', note: m[1] });
    }

    const once = oncePerSite(report);
    for (const hit of tidy(found, project)) {
      const file = hit.file ? project.fileAt(hit.file) : null;
      if (!file || (handedIn && ![...KEYS, 'hardcoded-localhost'].includes(hit.rule))) continue;
      if (file.isPacked && !IN_BUILT.has(hit.rule)) continue;
      if (file.isBuilt) {
        if (!IN_BUILT.has(hit.rule)) continue;
        if (LESS_SURE.has(hit.rule) && hit.certainty === 'confirmed') hit.certainty = 'likely';
      }
      // A server puts pages together, so nobody can say how tidy the code behind them is.
      if (file.isLive && RULES[hit.rule].field !== 'quality') once.report({ ...hit, url: file.url });
      else if (!file.isLive) report({ ...hit, ...(file.url && { url: file.url }) });
    }
    once.finish();
    if (project.files.some((f) => f.isBuilt)) note('A build tool packed the scripts of this site. SENTINEL made them readable again, but the names of files and most names of variables are lost. So the code shown in this report looks a little different from yours.');
  },
};
