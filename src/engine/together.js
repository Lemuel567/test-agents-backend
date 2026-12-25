// Flaws that are worse together than each of them alone. Attackers look for such chains first.
const RUNS_CODE = ['command-injection', 'code-from-input', 'template-injection', 'file-include-input', 'unsafe-deserialization', 'ai-can-run-code', 'ai-answer-run'];
const READS_DATA = ['sql-injection', 'nosql-injection', 'ldap-injection', 'path-traversal', 'xxe', 'whole-folder-served', 'firebase-open-rules', 'table-open-to-all', 'database-password-in-url', 'database-copy-included'];
const SCRIPT_GETS_IN = ['xss-from-input', 'html-from-variable'];

// parts: one flaw of every list has to be there. They are shown in this order.
export const COMBINATIONS = [
  {
    id: 'whole-server', parts: [RUNS_CODE, ['docker-root', 'compose-privileged', 'cloud-all-rights', 'env-file-included']],
    title: 'One request can take over the whole server',
    why: 'The first flaw lets a stranger run commands. The second one gives those commands more power than your app needs: full rights, or the keys to everything else.',
  },
  {
    id: 'all-passwords', parts: [READS_DATA, ['plain-text-password', 'fast-password-hash']],
    title: 'One flaw gives away every password',
    why: 'Through the first flaw someone can read the stored accounts, and the passwords in them are hardly protected. Many people use one password everywhere, so the damage does not stop at your app.',
  },
  {
    id: 'stolen-login', parts: [SCRIPT_GETS_IN, ['password-in-browser-storage', 'token-in-browser-storage', 'weak-login-cookie', 'site-weak-cookie']],
    title: 'One visitor can take over the login of another',
    why: 'Text from a visitor can end up in a page as a script. The login is kept where a script can read it. So whoever wrote the text can use your app as the person who opens that page.',
  },
  {
    id: 'forgotten-setting', parts: [['default-secret'], ['settings-not-documented']],
    title: 'One forgotten setting lets anyone log in',
    why: 'Without its secret setting the app falls back to a key that everybody can read in the code. Nothing tells the person who installs the app that this setting exists.',
  },
  {
    id: 'guessed-passwords', parts: [['login-no-rate-limit'], ['easy-first-account', 'no-password-rule', 'login-reveals-users']],
    title: 'Passwords can be guessed',
    why: 'Someone can try as many passwords as they like. The second flaw makes it easy: an account has a password that everybody tries first, short passwords are allowed, or the login tells which accounts exist.',
  },
  {
    id: 'guessed-codes', parts: [['code-no-limit'], ['short-code']],
    title: 'A login code can be guessed',
    why: 'Someone can try as many codes as they like, and there are only a few thousand different ones. A computer is through all of them in minutes.',
  },
  {
    id: 'kept-account', parts: [[...SCRIPT_GETS_IN, 'csrf-off', 'token-in-redirect', 'token-in-browser-storage', 'weak-login-cookie', 'site-weak-cookie'], ['password-change-no-check']],
    title: 'A borrowed login becomes a stolen account',
    why: 'The first flaw can let someone use the login of another person. The second one lets them choose a new password without knowing the old one, and then the owner cannot get in anymore.',
  },
  {
    id: 'reset-takeover', parts: [['reset-link-host'], ['reset-token-no-end', 'predictable-token']],
    title: 'A reset link can cost someone their account',
    why: 'A reset link can be made to point to another website, which then learns the secret part of it. Because that part stays valid too long or can be guessed, there is enough time to use it.',
  },
  {
    id: 'open-database', parts: [['compose-open-database', 'cloud-port-open'], ['db-no-password', 'docker-secret', 'database-password-in-url']],
    title: 'Strangers may be able to log in to the database',
    why: 'The database can be reached from outside, and its password is missing or can be read in the code. Nothing else stands in between.',
  },
  {
    id: 'free-orders', parts: [['price-from-browser', 'negative-amount'], ['webhook-not-verified', 'paid-from-browser']],
    title: 'Things can be ordered without paying for them',
    why: 'The app believes the amount that the browser sends, and it believes every message that says an order was paid. Neither is checked.',
  },
  {
    id: 'other-website', parts: [['cors-any-site-login', 'site-any-site-login'], ['csrf-off', 'weak-login-cookie', 'site-weak-cookie']],
    title: 'Another website can use your app in someone\'s name',
    why: 'Your server answers every website, and the browser sends the login of your visitor along. A page they open elsewhere can read and change their data here.',
  },
  {
    id: 'uploaded-program', parts: [['upload-unrestricted'], ['whole-folder-served', 'directory-listing', 'file-include-input', 'path-traversal']],
    title: 'An uploaded file can reach other people, or be run',
    why: 'Every kind of file is accepted, and the second flaw makes uploaded files easy to find, to open or even to run on the server.',
  },
  {
    id: 'lasting-login', parts: [['jwt-no-expiry', 'login-lasts-years'], ['token-in-browser-storage', 'phone-token-stored', 'personal-data-in-logs', 'token-in-redirect']],
    title: 'A stolen login keeps working for years',
    why: 'The login can be read by others, and it works for years or forever. Even a new password does not stop someone who has a copy.',
  },
  {
    id: 'no-second-lock', parts: [SCRIPT_GETS_IN, ['site-no-csp', 'site-weak-csp']],
    title: 'Nothing stops a script that gets into a page',
    why: 'Text from a visitor can end up in a page as a script. A browser can block such scripts when a website asks for it, but yours does not.',
  },
  {
    id: 'ai-bill', parts: [['ai-no-limit'], ['no-login-check', 'ai-key-in-app']],
    title: 'A stranger can run up your AI bill',
    why: 'Every question costs you money. Nothing limits how many someone may ask, and the second flaw means they do not even need an account.',
  },
  {
    id: 'one-error', parts: [['async-route-crash', 'will-crash'], ['session-memory-store']],
    title: 'One error logs everybody out',
    why: 'An error in one request stops the whole server. Logins are only kept in its memory, so after the restart everyone has to log in again.',
  },
  {
    id: 'slower-every-day', parts: [['query-in-loop'], ['load-everything']],
    title: 'The app gets slower with everything people add',
    why: 'It reads whole tables at once, and asks the database again for every single row. With 20 rows nobody notices. With 20,000 the page takes minutes.',
  },
  {
    id: 'silent-errors', parts: [['swallowed-error'], ['no-tests', 'fetch-no-status-check']],
    title: 'Something can be broken for weeks before you know',
    why: 'Errors are caught without telling anyone, and nothing else would notice them either.',
  },
];

// findings: sorted, the most serious ones first. Things that still need a look by hand prove nothing yet.
export function combine(findings) {
  const sure = findings.filter((f) => f.certainty !== 'potential');
  const out = [];
  for (const { id, title, why, parts } of COMBINATIONS) {
    const found = parts.map((rules) => sure.find((f) => rules.includes(f.rule)));
    if (found.every(Boolean)) out.push({ id, title, why, findings: found.map((f) => f.key) });
  }
  return out;
}
