// What a login needs besides a password: a limit on guesses, a rule for new passwords, and forms that carry a one-time code. In every language.
import { sideOf } from '../js/side.js';
import { withoutComments } from '../text/reading.js';

// Paths that belong to logging in, or that are open on purpose. Tested on spacedPath(…).
export const PUBLIC_PATH = /(^|[/_-])(log-?in|log-?on|sign-?in|sign-?up|register|registrations?|log-?out|log-?off|sign-?out|auth|oauth2?|sso|callback|forgot\w*|reset\w*|recover\w*|verify\w*|confirm\w*|activat\w*|refresh|token|session|otp|mfa|webhooks?|hooks?|contact\w*|newsletter|subscribe\w*|feedback|captcha|csrf|public|graphql)([/_.:-]|$)/i;
// These are only harmless to read.
export const OPEN_TO_READ = /(^|[/_-])(health\w*|ping|status|ready|live|metrics|search|robots|sitemap|favicon|docs|swagger|openapi|version|locale|i18n|error)([/_.:-]|$)/i;
// The address holds something that only the right person has: /unsubscribe/{signed_name}, /ping/{ping_key}
export const SECRET_IN_PATH = /[:<{[]\$?(?:\w+:)?(?:signed_?\w+|\w*?(?:signature|secret|token|(?:api|ping|access|share|auth|private|invite|feed)_?key))(?![\w])/i;
// Only how the page looks to one visitor.
export const HARMLESS = /(^|\/)(?:locale|language|lang|theme|dark-?mode|color-?scheme|currency|time-?zone|cookie-?consent|consent)s?(?:\/[:<{[][^/]*)?\/?$/i;
// The page of a person, found by the name that everyone knows them by: /profiles/{username}
export const PUBLIC_PERSON = /(^|\/)(profiles?|users?|people|members?|authors?|u)\/[^\w/]*(\w+:)?(user_?name|handle|nick_?name|login|slug)\b/i;
export const SIGN_UP = /(^|\/)(users?|accounts?|customers?|members)\/?$/i;
export const SIGN_UP_NAME = /(^|[/_-])(register|registrations?|sign-?up)([/_-]|$)/i;
// POST /create, whose code stores a new person together with a password
const NEW_PERSON = /\b(?:create|add|insert|save|store|register|new)_?(?:new_?)?(?:users?|accounts?|customers?|members?|persons?)\b|\b(?:users?|accounts?|customers?|members?)\w{0,12}(?:\.|->|::)(?:create|insert\w*|add|save|store|register)\b|\bnew\s+(?:\w+\.)*(?:User|Account|Customer|Member)\w{0,8}\s*[({;]|\binsert\s+into\s+[\w.`"\[]*(?:users?|accounts?|customers?|members?)\b/i;
// POST /people/{id} changes somebody who is there already.
export const isSignUp = (r) => Boolean(r.handler.signsUp) && !/[:<{[](?:\w+:)?\w*(?:id|pk)\b/i.test(r.path);
export const signsUp = (code) => /pass(?:word|wd)?\b|pwd\b/i.test(code) && NEW_PERSON.test(code) && !/(?:old|current|existing)_?pass|\bdelete|\bremove|\b(?:create|drop)(?:\s+table|\w*tables?|_all)\b/i.test(code); // Setting up all tables is no sign-up.
const LOGIN_PATH = /(^|[/_-])(log-?in|log-?on|sign-?in|auth|authenticate|token|session)s?\/?$/i;

// "/mobileRegister" → "/mobile-Register", "/login.php" → "/login"
export const spacedPath = (path) => path.replace(/([a-z\d])([A-Z])/g, '$1-$2').replace(/\.php$/i, '');

// Anything that slows down people who send too many requests.
export const LIMITER = /rate-?_?limit|ratelimit|slow-?down|throttl|limiter|tooManyRequests|TooManyRequests|status\(429\)|slowapi|flask_limiter|bucket4j|rack-?attack|httprate|tollbooth|golang\.org\/x\/time\/rate/i;
// Anything that stops people who keep guessing one password.
const LOCKOUT = /brute|login_?attempts?|failed_?(?:logins\b|attempts?|access|(?:login|password)_?(?:count|attempt|tries))|(?:count|number|num|max)_?(?:of_?)?failed|login_?(?:fail\w*_?(?:count|attempt)|tries|retries)|lock(?:ed)?_?until|lockout(?!OnFailure|Enabled|End)|PasswordSignInAsync\([^;]*,\s*(?:lockoutOnFailure\s*:\s*)?true\s*\)|AccessFailedAsync|:lockable|django-?axes/i;

const SESSIONS = /^(express-session|cookie-session)$/;
// The browser sends the login along by itself, also when another website opens the address.
export const COOKIE_LOGIN = /express-session|cookie-session|cookie-parser|passport|\breq(?:uest)?\.cookies\b|flask_login|\bsession\[|login_required|contrib\.auth|SessionMiddleware|\$_SESSION|getSession\(|formLogin|SignInManager|AddCookie\(|FormsAuthentication|gorilla\/sessions|gin-contrib\/sessions|has_secure_password|before_action|authenticate_user!|Auth::(?:check|user|id|attempt)\(|->middleware\(['"\[ ]*auth\b(?!:)|createCookieSessionStorage|next-auth|iron-session|\bset_userdata\(|\bsession\(\)->set\(|\bAuthenticationUtils\b/i;
const HAS_LOGIN = /jsonwebtoken|@fastify\/(?:jwt|auth|secure-session)|hono\/jwt|koa-jwt|fast-jwt|remix-auth|supabase\.auth|firebase\/auth|jose['"]|passport|express-session|cookie-session|flask_login|flask_jwt|next-auth|lucia|@clerk|OAuth2PasswordBearer|login_required|iron-session|better-auth|springframework\.security|HttpSecurity|org\.apache\.shiro|io\.jsonwebtoken|com\.auth0\.jwt|\bgetSession\([^)]*\)\s*\.setAttribute\(\s*"\w*(?:user|login|auth)|AddAuthentication|SignInManager|FormsAuthentication|golang-jwt|dgrijalva\/jwt|gorilla\/sessions|gin-contrib\/sessions|has_secure_password|authenticate_user|\bsession\[:\w*user\w*\]\s*=|Auth::(?:attempt|login)|auth\(\)->attempt/i;
const LOGIN_PACKAGE = /spring-boot-starter-security|spring-security|\bdevise\b|sorcery|golang-jwt|gorilla\/sessions|laravel\/(?:sanctum|passport|breeze|fortify)|AspNetCore\.(?:Authentication|Identity)|shiro/i;

export const hasLogin = (project) => HAS_LOGIN.test(project.codeText) || LOGIN_PACKAGE.test(project.packageText);

export function checkLogins(project, routes, report) {
  checkGuesses(project, routes, report);
  checkPasswordRule(project, routes, report);
  if (loads(project, SESSIONS)) checkExpressForms(project, routes, report);
  checkOtherForms(project, routes, report);
  checkPhpForms(project, report);
}

export function isLimited(project) {
  const lists = project.packages.map((p) => Object.keys(project.dependenciesOf(p)).join(' ')).join(' ');
  return [project.codeText, project.packageText, lists].some((text) => LIMITER.test(text) || LOCKOUT.test(text));
}

export function loginOf(routes) {
  const byPath = (r) => /^(POST|ALL)$/.test(r.method) && LOGIN_PATH.test(spacedPath(r.path)) && !/refresh|log-?out|csrf/i.test(r.path);
  const pages = routes.filter((r) => r.logsIn); // PHP pages that check a password
  return pages.find(byPath) ?? pages[0] ?? routes.find(byPath);
}

// Logins that come with Django and its packages. They do not count how often somebody tries.
const READY_LOGIN = /\bLoginView(?:\.as_view)?\(|["']django\.contrib\.auth\.urls["']|(?<!import[^\n]{0,80})\b(?:obtain_auth_token\b|(?:TokenObtainPairView|ObtainAuthToken)\.as_view\()|["'](?:dj_)?rest_auth\.urls["']|["']djoser\.urls\.\w+["']/;
function readyLogin(project) {
  for (const f of project.files) {
    const m = f.lang === 'python' && !f.isTest && !f.isExample ? READY_LOGIN.exec(f.text) : null;
    if (m && !/^\s*(?:#|from\b|import\b|class\b)/.test(f.lines[f.lineAt(m.index) - 1])) return { file: f.path, line: f.lineAt(m.index), note: 'The ready-made login of Django does not count wrong tries' };
  }
  return null;
}

function checkGuesses(project, routes, report) {
  const login = loginOf(routes);
  const ready = login || isLimited(project) ? null : readyLogin(project);
  if (ready) report({ rule: 'login-no-rate-limit', ...ready, certainty: 'likely' });
  if (login && !isLimited(project)) report({ rule: 'login-no-rate-limit', file: login.file, line: login.line, certainty: 'likely', note: `${login.method} ${login.path}` });
}

// Sign-ups that store a password without any rule for it, anywhere in the code.
const PASSWORD_RULE = [
  /pass(word|wd|phrase|code)?\w*['"]?[^;]{0,160}?(\bmin\w*\s*[(:=]|\.length\b|\blength\(|isLength|isStrong|\.matches\(|\.test\(|\bpattern\b|regex|zxcvbn|[mM]inLength)|PASS\w*(REGEX|_RE|PATTERN)/i,
  /@(?:Size|Length|Pattern|\w*Password\w*)\b[^;]{0,160}\bpass/i, // Java and Kotlin
  /MinimumLength|MinLength\(|RequiredLength|AddIdentity|AddDefaultIdentity|IdentityUser|PasswordOptions|RegularExpression\([^;]{0,200}Pass/, // C#
  /[pP]assw\w*\s+\*?string\s+`[^`]*\b(?:min|gte?)=|\blen\(\s*(?:\[\]rune\()?[\w.]*[pP]ass\w*/, // Go
  /validates?\w*\b[^\n]{0,300}:password\b[^\n]{0,300}(?:length|format|minimum|with:)|validates_(?:length|format)_of\s+:password|password_length|:validatable/, // Ruby
  /Password::|['"]password['"]\s*=>\s*[^\n]*(?:min:|regex:|Password)|strlen\(\s*\$\w*pass/i, // PHP
  /validate_password|min_length|UserCreationForm|SetPasswordForm|allauth|fastapi_users|Length\(\s*min|len\(\s*[\w.]*pass/i, // Python
];

// These services have a rule of their own.
const RULE_OF_SERVICE = /@supabase|firebase|better-auth|clerk|auth0/i;

// A rule in the page is only a help for people who type. Whoever sends the request in another way does not meet it.
const hasPasswordRule = (project) => RULE_OF_SERVICE.test(project.codeText)
  || project.files.some((f) => f.isCode && !f.isTest && PASSWORD_RULE.some((p) => p.test(f.text)) && !(/^(?:javascript|typescript|vue|svelte)$/.test(f.lang) && sideOf(f, project) === 'browser'));

// signUp(@Body() data: CreateUserDto): when the form has a type of its own, it says whether there is a password at all.
function asksForPassword(project, signUp) {
  const file = project.files.find((f) => f.path === signUp.file);
  if (!file) return true;
  const near = file.lines.slice(signUp.line - 1, signUp.line + 14).join('\n');
  if (/pass/i.test(near)) return true;
  const forms = [...near.matchAll(/@(?:Body|RequestBody|Valid|ModelAttribute)\b(?:\([^()\n]*\))?[^,()\n]{0,60}?\b([A-Z]\w+)\b|\[FromBody\]\s*([A-Z]\w+)/g)].map((m) => m[1] ?? m[2]);
  const known = forms.flatMap((name) => project.files.filter((f) => f.isCode && new RegExp(`\\b(?:class|interface|record|type)\\s+${name}\\b`).test(f.text)));
  return !known.length || known.some((f) => /pass/i.test(f.text) || /\bextends\b/.test(f.text));
}

function checkPasswordRule(project, routes, report) {
  const signUp = routes.find((r) => r.method === 'POST' && SIGN_UP_NAME.test(spacedPath(r.path))) ?? routes.find((r) => r.method === 'POST' && (SIGN_UP.test(r.path) || (isSignUp(r) && !r.guards.length)));
  if (!signUp || !project.hashesPasswords || hasPasswordRule(project) || !asksForPassword(project, signUp)) return;
  report({ rule: 'no-password-rule', file: signUp.file, line: signUp.line, certainty: 'likely', note: `${signUp.method} ${signUp.path}` });
}

// Whether any code loads one of these packages. Being on the package list is not enough.
export const loads = (project, names) => [...(project.facts?.values() ?? [])].some((f) => f.imports.some((i) => names.test(i.source)));

const NO_CODE = 'Logins use a cookie, and no form carries a one-time code';

// Forms in an app that logs people in with a session cookie, and no sign of a one-time code or a SameSite cookie.
function checkExpressForms(project, routes, report) {
  if (!/urlencoded\s*\(/.test(project.codeText) || !routes.some((r) => r.method === 'POST' && !PUBLIC_PATH.test(spacedPath(r.path)))) return;
  if (loads(project, /csurf|csrf|xsrf|lusca/) || /csrf|xsrf|sameSite/i.test(project.codeText)) return;
  for (const f of project.facts.values()) {
    const use = f.imports.find((i) => SESSIONS.test(i.source));
    const file = use && project.byPath.get(f.path);
    if (file && !file.isTest && !file.isExample) return void report({ rule: 'csrf-off', file: f.path, line: use.line, certainty: 'likely', note: NO_CODE });
  }
}

// The same for the frameworks that do not add a one-time code by themselves: [language, reads a form, logs in with a cookie, has a protection]
const FORMS = [
  ['java', /\bgetParameter\(|@RequestParam\b|@ModelAttribute\b/, /\bgetSession\([^()]{0,80}\)[\s\S]{0,400}?\.setAttribute\(\s*"\w*(?:user|login|auth|name|account|member)/i, /csrf|xsrf|SameSite|springframework\.security|RestCsrf|csrfPrevention/i],
  ['csharp', /\[HttpPost\b[^\][]{0,200}\][^{;]{0,600}?\b(?:Action|View|Redirect\w{0,30})Result\b/, /AddCookie\(|SignInManager|FormsAuthentication|AddIdentity|AddDefaultIdentity|HttpContext\.Session\.Set|\bSession\["/, /Anti-?[fF]orgery|SameSiteMode\.Strict/],
  // Flask. Django adds a code by itself, and the logins of Starlette carry SameSite.
  ['python', /\brequest\.(?:form|values)\b/, /\bfrom[ \t]+flask\b[\s\S]*?(?:\bsession\[[^\]\n]{1,40}\][ \t]*=|\blogin_user\()/, /csrf|xsrf|flask_wtf|FlaskForm|same_?site|seasurf/i],
  ['go', /\.(?:PostFormValue|FormValue|ParseForm|PostForm)\(/, /gorilla\/sessions|gin-contrib\/sessions|securecookie|alexedwards\/scs|http\.SetCookie\(/, /csrf|nosurf|SameSite|CrossOriginProtection/i],
];

function checkOtherForms(project, routes, report) {
  if (!loginOf(routes) && !/SignInManager|FormsAuthentication/.test(project.codeText)) return;
  for (const [lang, form, login, protection] of FORMS) {
    const files = project.files.filter((f) => f.lang === lang && !f.isTest && !f.isExample);
    if (!files.length || !files.some((f) => login.test(f.text)) || !hasForms(project)) continue;
    if (project.files.some((f) => f.lang !== 'docs' && protection.test(f.text))) continue;
    for (const f of files) {
      const m = form.exec(f.text);
      if (m) return void report({ rule: 'csrf-off', file: f.path, line: f.lineAt(m.index), certainty: 'likely', note: NO_CODE });
    }
  }
}

// PHP frameworks where the one-time code is a setting: [file with the settings, whether it is switched off there, what the settings say]
const CODE_SETTINGS = [
  [/(^|\/)config\/config\.php$/, /^[ \t]*\$config\[\s*['"]csrf_protection['"]\s*\]\s*=\s*false\b/im, 'csrf_protection is FALSE'], // CodeIgniter 3
  [/(^|\/)config\/[\w/-]+\.ya?ml$/, /^[ \t]+csrf_protection:[ \t]*(?:false\b|\n[ \t]+enabled:[ \t]*false\b)/m, 'csrf_protection is false'], // Symfony
  [/\.php$/, /\$enableCsrfValidation\s*=\s*false\b|['"]enableCsrfValidation['"]\s*=>\s*false\b/, 'enableCsrfValidation is false'], // Yii
  [/(^|\/)Config\/Filters\.php$/, /\$globals\s*=\s*\[(?![\s\S]*^[ \t]*['"]csrf['"]\s*(?:,|\]|=>\s*\[))/m, 'The filter "csrf" is not switched on'], // CodeIgniter 4
];

function checkPhpForms(project, report) {
  if (!COOKIE_LOGIN.test(project.codeText) || !(hasForms(project) || project.files.some((f) => !f.isTest && /\$\.post\(|\b(?:type|method)\s*:\s*['"]post['"]/i.test(f.text)))) return;
  const own = project.files.filter((f) => !f.isTest && !f.isExample);
  if (own.some((f) => /^(php|yaml|config)$/.test(f.lang) && /same_?site['"\]\s:=>]{1,12}(?:lax|strict)\b/i.test(f.text))) return;
  if (own.some((f) => f.lang === 'php' && /(^|\/)(controllers?|core|libraries|hooks|middlewares?)\//i.test(f.path) && /csrf|xsrf|nonce|form_token/i.test(f.text) && !/enableCsrfValidation/.test(f.text))) return;
  for (const [place, isOff, note] of CODE_SETTINGS) for (const f of own) {
    const m = place.test(f.path) && isOff.exec(f.lang === 'php' ? withoutComments(f.text, 'php') : f.text);
    if (m) return void report({ rule: 'csrf-off', file: f.path, line: f.lineAt(m.index + m[0].search(/\S/)), certainty: 'likely', note: `${note}, and logins use a cookie` });
  }
}

// Pages with a form that sends data.
const hasForms = (project) => project.files.some((f) => f.lang === 'php' && !f.isTest && /\bform_open(?:_multipart)?\s*\(|\bextends\s+AbstractType\b|<form\b[^>]{0,500}\bmethod\s*=\s*["']?post/i.test(f.text)) || project.files.some((f) => /^(html|template)$/.test(f.lang) && !f.isTest && /<form\b[^>]{0,500}\bmethod\s*=\s*["']?post/i.test(f.text)) || project.files.some((f) => f.lang === 'template' && /Html\.BeginForm|form_with|<form\b[^<>]*asp-action/.test(f.text));
