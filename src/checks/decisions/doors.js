// Functions that a browser can call directly, although they do not look like an address: Next.js server actions, tRPC and Firebase functions.
import { hasLogin } from '../project/logins.js';
import { asksAdmin, isLoggedIn } from './words.js';

const CHANGES = /\.\s*(?:create|createMany|update|updateMany|upsert|delete|deleteMany|insert|insertOne|insertMany|remove|save|push|set|add|updateOne|updateMany|deleteOne|findByIdAnd\w+|findOneAnd\w+|destroy)\s*\(|\b(?:setDoc|addDoc|updateDoc|deleteDoc)\s*\(|\b(?:insert\s+into|delete\s+from|update\s+\w+\s+set)\b/i;
const DELETES = /\.\s*(?:delete|deleteMany|remove|deleteOne|destroy|findByIdAndDelete|findByIdAndRemove)\s*\(|\bdeleteDoc\s*\(|\bdelete\s+from\b/i;
// Meant for people without an account
const FOR_ALL = /log_?in|sign_?in|sign_?up|sign_?out|log_?out|regist|contact|subscrib|newsletter|feedback|search|forg[eo]t|reset|verif|confirm|track|view|visit|waitlist|wait_?list|theme|locale|language|cookie|cart|checkout|webhook|seed|vote|like|analytics|book(?:ing)?_?(?:create|request)?$|enquir|inquir|survey|quiz|answer|lead|donat|apply|rsvp/i;
const ASKS_LOGIN = /\b(?:auth|getSession|getServerSession|currentUser|getUser|getCurrentUser|validateRequest|verifySession|requireUser|requireAuth|requireAdmin|requireSession|checkAuth|ensureAuth\w*|protect\w*|assertUser|isAuthenticated|getAuth|withAuth|authenticate\w*|authorize\w*|verify\w*Token|getToken|check\w*(?:Permission|Role|Access|Admin)|has(?:Permission|Role|Access))\s*\(|\bsession\b|\bctx\.(?:user|session|auth)\b|\b(?:request|req|context)\.auth\b|verifyIdToken|\bcookies\(\)/i;

const spaced = (name) => name.replace(/([a-z\d])([A-Z])/g, '$1_$2');

export function checkDoors(fns, { project, report }) {
  const withLogin = hasLogin(project) || /getSession|getServerSession|\bauth\(\)|currentUser|protectedProcedure|request\.auth|context\.auth|firebase\/auth|cookies\(\)/.test(project.codeText);
  const hit = (file, line, note, isSure) => report({ rule: 'no-login-check', file, line, certainty: isSure && withLogin ? 'likely' : 'potential', note });
  for (const fn of fns) {
    if (!fn.isAction || !CHANGES.test(fn.bare) || FOR_ALL.test(spaced(fn.name)) || ASKS_LOGIN.test(fn.text) || isLoggedIn(fn.text) || asksAdmin(fn.text)) continue;
    hit(fn.file.path, fn.lineAt(0), `The server action ${fn.name || 'on this page'} changes data. Any browser can call it`, true);
  }
  for (const file of project.files) {
    if (!/^(?:javascript|typescript)$/.test(file.lang) || file.isTest || file.isExample) continue;
    if (/\bpublicProcedure\b/.test(file.text)) checkProcedures(file, hit);
    if (/\bonCall\s*[(<]/.test(file.text) && /firebase-functions|functions\.https/.test(file.text)) checkCallable(file, fns, hit);
  }
}

// remove: publicProcedure.input(…).mutation(({ ctx, input }) => ctx.db.user.delete(…))
function checkProcedures(file, hit) {
  const starts = [...file.text.matchAll(/([A-Za-z_$][\w$]*)\s*:\s*(\w*[pP]rocedure)\b/g)];
  starts.forEach((m, i) => {
    if (m[2] !== 'publicProcedure') return;
    const code = file.text.slice(m.index, starts[i + 1]?.index ?? m.index + 6000);
    if (!/\.mutation\s*\(/.test(code) || !CHANGES.test(code) || FOR_ALL.test(spaced(m[1])) || ASKS_LOGIN.test(code)) return;
    hit(file.path, file.lineAt(m.index), `${m[1]} changes data and is a publicProcedure`, DELETES.test(code) || /\bupdate/i.test(code));
  });
}

// exports.removeUser = onCall(async (request) => { … })
function checkCallable(file, fns, hit) {
  for (const fn of fns) {
    if (fn.file !== file || !CHANGES.test(fn.bare) || ASKS_LOGIN.test(fn.text) || FOR_ALL.test(spaced(fn.name))) continue;
    const before = file.text.slice(Math.max(0, fn.at - 160), fn.at);
    if (!/\bonCall\s*(?:<[^>]*>)?\s*\(\s*(?:\{[^{}]*\}\s*,\s*)?(?:async\s*)?$/.test(before) || /enforceAppCheck\s*:\s*true/.test(before)) continue;
    hit(file.path, fn.lineAt(0), `The function ${fn.name || 'here'} changes data and does not look at request.auth`, true);
  }
}
