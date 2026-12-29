// Whether people who forget their password can get a new one.
import { signUpPlace } from './leaving.js';

const HELPS = new RegExp([
  String.raw`(?:forgot(?:ten)?|forget|reset|recover|lost|restore)[\s_-]*(?:(?:your|my|the|user|a)[\s_-]*)?(?:account[\s_-]*)?(?:password|passwd|passcode|pwd|pass)(?![a-z])`,
  String.raw`(?:password|passwd|pwd|pass)[\s_-]*(?:reset|recover|forgot|forget|lost)`,
  String.raw`resetPasswordForEmail|sendPasswordReset|account[\s_-]*recovery|magic[\s_-]*link|signInWithOtp|sendSignInLink|django\.contrib\.auth\.urls|:recoverable\b|\ballauth\b|\bdjoser\b`,
  String.raw`better-auth|@clerk|auth0|\bkeycloak|\bcognito`,
  // updatePassword(telephone, password, authCode)
  String.raw`(?:update|change|set|modify)_?password\([^()]{0,200}?(?:code|otp|token)\b`,
  String.raw`passwort\s+vergessen|mot\s+de\s+passe\s+oubli|olvid\w+\s+(?:tu|su|la|mi)?\s*contrase|esquec\w+\s+(?:a|sua|minha)?\s*senha|lupa\s+(?:password|kata\s*sandi)|(?:ş|s)ifremi\s+unuttum|password\s+dimenticata`,
].join('|'), 'i');
// The app keeps passwords of its own, and does not only ask Google or GitHub who somebody is.
const OWN_PASSWORDS = /createUserWithEmailAndPassword|UserCreationForm|\bsignUp\(\s*\{[^{}]{0,200}\bpassword\b|\b(?:insert\s+into|\.create\(|new\s+User\()[^;]{0,300}\bpassw/i;

export function reportLostPasswords(project, report) {
  const place = signUpPlace(project);
  if (!place || !(project.hashesPasswords || OWN_PASSWORDS.test(project.codeText))) return;
  if (project.files.some((f) => !f.isTest && !f.isExample && f.lang !== 'docs' && HELPS.test(f.text)) || HELPS.test(project.packageText)) return;
  // Somebody who looks after the accounts may give people a new one.
  const byAdmin = (project.routes ?? []).some((r) => /^(?:PUT|PATCH|POST)$/.test(r.method) && (r.forAdmins || r.handler?.role) && /users?|accounts?|members?|customers?/i.test(r.path) && /[:{<*]/.test(r.path));
  report({ rule: 'no-password-reset', file: place.file, line: place.line, certainty: byAdmin ? 'potential' : 'likely', note: place.note });
}
