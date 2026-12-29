// The checks that need PHP files to be read exactly: typing mistakes, unknown names, and database calls that cannot work.
import { until } from '../../engine/time.js';
import { createGuard } from '../guard.js';
import { checkPhpAnswers } from './php-answers.js';
import { checkPhpClasses } from './php-classes.js';
import { checkPhpConnections } from './php-connect.js';
import { checkPhpDatabase } from './php-database.js';
import { checkPhpExits } from './php-exits.js';
import { checkPhpForms } from './php-forms.js';
import { checkPhpLogins } from './php-logins.js';
import { checkPhpNames, holdsEverything } from './php-names.js';
import { phpMistake } from './php-syntax.js';
import { parsePhp } from './php-tree.js';
import { readScopes } from './php-scopes.js';
import { createPhpWorld } from './php-world.js';

const TIME_LIMIT = 45_000;

const isOwn = (f) => f.lang === 'php' && !f.isTest && !f.isExample;

export default {
  id: 'php-exact',
  surface: 'Whether the PHP code can run',
  fields: ['reliability', 'completeness', 'security'],
  notApplicable: 'The app has no PHP code.',
  applies: (project) => project.files.some(isOwn),

  async run({ project, report, note }) {
    const guard = createGuard();
    project.phpFiles = null; // Nobody needs it any more, and it is large.
    checkPhpExactly({ files: project.files.filter(isOwn), project, guard, report, note });
    guard.tell(note);
  },
};

function checkPhpExactly({ files, project, guard, report, note }) {
  const world = createPhpWorld(files, project, guard);
  for (const [file, parsed] of world.mistakes) {
    const mistake = guard.run(file.path, () => phpMistake(file, parsed));
    if (mistake) report({ rule: 'syntax-error', file: file.path, line: mistake.line, certainty: 'confirmed', note: mistake.note });
  }
  const end = until(TIME_LIMIT);
  let left = 0;
  for (const info of world.infos) {
    if (Date.now() > end) {
      left++;
      continue;
    }
    const { file } = info;
    guard.run(file.path, () => {
      const parsed = parsePhp(file);
      const mistake = phpMistake(file, parsed);
      if (mistake) return void report({ rule: 'syntax-error', file: file.path, line: mistake.line, certainty: 'confirmed', note: mistake.note });
      const facts = readScopes(parsed.tree);
      const hit = (rule, line, certainty, about, more = {}) => report({ rule, file: file.path, line, certainty, note: about, ...more });
      for (const { fn, scope } of ownFunctions(info, facts)) scope.fact = fn;
      checkPhpNames({ info, facts, world, project }, hit);
      checkPhpClasses({ info, facts, world, isClosed: holdsEverything(world, project) }, hit);
      checkPhpDatabase({ info, facts, world }, hit);
      checkPhpConnections({ info, facts, world }, hit);
      checkPhpLogins({ info, facts, world }, hit);
      checkPhpExits({ info, facts, world }, hit);
      checkPhpAnswers({ info, facts, world, project }, hit);
    });
  }
  guard.run('the forms', () => checkPhpForms({ world, project }, report));
  if (left) note(`${left} PHP files were not checked for unknown names, because the app is very large.`, { incomplete: true });
}

// The functions of this file as the other files know them: both rounds read them in the same order.
function ownFunctions(info, facts) {
  return facts.functions.flatMap((f, i) => (info.functions[i]?.name === f.name ? [{ fn: info.functions[i], scope: f.scope }] : []));
}
