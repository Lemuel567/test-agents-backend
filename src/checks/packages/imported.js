// Which packages the code itself uses.
import { sideOf } from '../js/side.js';
import { withoutComments } from '../text/reading.js';

const IMPORT = /(?:\bfrom\s*|\bimport\s*(?:\(\s*)?|\brequire\(\s*)['"]((?:@[\w.-]+\/)?[\w.-]+)(?:\/[^'"\n]*)?['"]/g;
// Types are gone when the app runs.
const TYPES = /\b(?:import|export)\s+type\s[^'";]{0,2000}?\bfrom\s*['"][^'"\n]{1,200}['"]/g;
const PYTHON = /^[ \t]*(?:from|import)[ \t]+(\w+)/gm;
// Files that only work while the app is made: settings of build tools, scripts and tests.
const FOR_MAKERS = /(^|\/)(?:[\w.-]+\.config\.\w+|\.[\w-]+rc\.\w+|(?:gulp|grunt|jake|plop|nox|fab)file[\w.-]*|(?:webpack|rollup|vite|babel|jest|karma|metro|postcss|tailwind|craco|protractor|eslint|prettier|stylelint)[\w.-]*\.[cm]?[jt]s|setup(?:Tests?|Proxy)?\.(?:[jt]sx?|py)|(?:mock|fake|seed)[\w.-]*\.[cm]?[jt]sx?|tasks\.py|docs\/conf\.py)$|(^|\/)(?:scripts?|tools?|tasks?|build|config|\.?storybook|webpack|gulp)\//i;

// { all, running, inPages }: the npm packages that any code uses, that the running app uses, and that are sent to visitors.
export const imported = (project) => project.ask('imported-packages', () => {
  const found = { all: new Set(), running: new Set(), inPages: new Set() };
  for (const f of project.files) {
    if (!/^(?:javascript|typescript|vue|svelte|astro|html)$/.test(f.lang) || f.isTest) continue;
    const names = [...f.text.matchAll(IMPORT)].map((m) => m[1]);
    if (!names.length) continue;
    const isInPage = sideOf(f, project) === 'browser';
    for (const name of names) {
      found.all.add(name);
      if (isInPage) found.inPages.add(name);
    }
    if (f.isExample || FOR_MAKERS.test(f.path)) continue;
    const code = /script$/.test(f.lang) ? withoutComments(f.text, f.lang) : f.text;
    for (const [, name] of code.replace(TYPES, '').matchAll(IMPORT)) found.running.add(name);
  }
  return found;
});

// The Python modules that the running app uses
export const importedPython = (project) => project.ask('imported-python', () => new Set(project.files
  .filter((f) => f.lang === 'python' && !f.isTest && !f.isExample && !FOR_MAKERS.test(f.path))
  .flatMap((f) => [...f.text.matchAll(PYTHON)].map((m) => m[1].toLowerCase()))));
