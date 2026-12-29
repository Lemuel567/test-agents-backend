// Who decides what: roles, payments, secret codes and safety checks, in every language. A professional finds these by reading how an app is meant to work.
import { createGuard } from '../guard.js';
import { signUpPlace } from '../project/leaving.js';
import { checkAnswers, checkPeople } from './answers.js';
import { checkByAddress } from './by-address.js';
import { checkCodeLimit, checkCodes } from './codes.js';
import { checkDoors } from './doors.js';
import { checkOnePerPerson, checkRightAnswers, checkScore, checkTimeLimit } from './exams.js';
import { checkRepeats } from './repeats.js';
import { checkGuessable, checkLogout, checkNameOnly, checkSettingsSent, checkUnpacked } from './entrance.js';
import { checkFailing } from './failing.js';
import { functionsIn } from './functions.js';
import { checkMoney } from './money.js';
import { checkPaid, checkUsedOnce } from './payments.js';
import { checkOpenSignUp, checkPeopleData } from './people.js';
import { checkIdentity, checkPasswordChange } from './powers.js';
import { checkReset } from './resets.js';
import { checkRoleUse } from './role-use.js';
import { checkRoles } from './roles.js';
import { checkSettings } from './settings.js';
import { checkComparisons } from './signatures.js';
import { checkSockets, checkVisitorAddress } from './visitors.js';

const CODE = /^(?:javascript|typescript|python|php|java|kotlin|csharp|go|ruby|sql)$/;
// Each address looks by itself whether someone is logged in: if (!req.user) …
const ASKS = /!\s*(?:req|request|ctx|c|res)\.(?:user|auth|currentUser|state\.user|locals\.user|session\.user\w*|session\?\.user)\b/;

export default {
  id: 'decisions',
  surface: 'Who decides: roles, payments, secret codes and safety checks',
  fields: ['security'],
  notApplicable: 'No code that runs on a server was found.',
  applies: (project) => project.files.some((f) => CODE.test(f.lang) && !f.isTest),

  async run({ project, report, note, progress }) {
    const guard = createGuard();
    const fns = functionsIn(project);
    const handlersAsk = fns.some((fn) => fn.routes.length && ASKS.test(fn.text));
    const context = { project, report, handlersAsk };
    let n = 0;
    for (const fn of fns) {
      guard.run(fn.file.path, () => {
        checkCodes(fn, context);
        checkFailing(fn, context);
        checkByAddress(fn, context);
        checkRoles(fn, context);
        checkIdentity(fn, context);
        checkPasswordChange(fn, context);
        checkReset(fn, context);
        checkPaid(fn, context);
        checkMoney(fn, context);
        checkUsedOnce(fn, context);
        checkComparisons(fn, context);
        checkAnswers(fn, context);
        checkPeopleData(fn, context);
        checkRightAnswers(fn, context);
        checkOnePerPerson(fn, context);
        checkScore(fn, context);
        checkUnpacked(fn, context);
        checkNameOnly(fn, context);
        checkLogout(fn, context);
        checkGuessable(fn, context);
        checkSettingsSent(fn, context);
      });
      if (++n % 200 === 0) await progress(n / fns.length);
    }
    checkCodeLimit(fns, context);
    checkDoors(fns, context);
    checkPeople(fns, context);
    checkOpenSignUp(fns, context, openSignUp(project));
    checkRoleUse(context);
    checkTimeLimit(fns, context);
    checkRepeats(fns, context);
    checkSettings(context);
    checkVisitorAddress(context);
    checkSockets(context);
    guard.tell(note);
  },
};

// Where strangers can make an account by themselves, or null
function openSignUp(project) {
  const place = signUpPlace(project);
  const route = place && project.routes?.find((r) => r.file === place.file && r.line === place.line && r.method !== 'GET');
  return route && !route.guards.length && !route.handler?.auth && !route.central && !route.forAdmins ? place : null;
}
