// What names say, in every language and way of writing: resetPasswordToken, reset_password_token and $resetToken.
export const wordsOf = (name) => name.replace(/^[$@:_]+/, '').replace(/([a-z\d])([A-Z])/g, '$1_$2').toLowerCase().split(/[^a-z\d]+/).filter(Boolean);

const CODES = new Set(['otp', 'passcode', 'onetimepassword', 'onetimecode', 'onetimepin']);
const PURPOSE = new Set(['reset', 'forgot', 'forget', 'recover', 'recovery', 'verification', 'verify', 'confirm', 'confirmation', 'activation', 'activate', 'magic', '2fa', 'mfa', 'sms', 'temp', 'temporary']);
const THING = new Set(['token', 'code', 'key', 'pin', 'otp', 'link', 'url', 'password']);
const NOT_THE_CODE = new Set(['expires', 'expiry', 'expired', 'expiration', 'expire', 'exp', 'at', 'sent', 'count', 'attempts', 'attempt', 'tries', 'enabled', 'is', 'has', 'type', 'length', 'status', 'valid', 'time', 'date', 'secret', 'service', 'repository', 'repo', 'model', 'schema', 'controller', 'error', 'message', 'id', 'record', 'doc', 'entry', 'data', 'required', 'ttl', 'minutes', 'seconds', 'limit', 'generator', 'method', 'route', 'page', 'form', 'subject', 'template', 'email', 'html', 'response', 'result', 'request', 'req', 'res', 'dto', 'created', 'used', 'verified', 'public', 'api', 'publishable', 'site', 'hash', 'hashed', 'encrypted', 'digest']);

// Whether a name stands for a secret code that proves who someone is: otp, resetToken, verification_code
export function isCodeName(name) {
  const words = wordsOf(name);
  if (words.some((w) => NOT_THE_CODE.has(w))) return false;
  if (words.some((w) => CODES.has(w))) return true;
  if (words.length === 1 && /^(?:reset|verification|confirmation|activation)(?:token|code|key|pin)$/.test(words[0])) return true;
  const isNewPassword = words.includes('password') && !words.some((w) => w === 'token' || w === 'code' || w === 'link');
  if (isNewPassword) return words.some((w) => w === 'temp' || w === 'temporary');
  return words.some((w) => PURPOSE.has(w)) && words.some((w) => THING.has(w));
}

// Names that may stand for such a code, when the function is about one.
export const isPlainCodeName = (name) => /^\$?(?:code|token|pin|random_?(?:code|number|token)?|rand|num|number|generated_?(?:code|token)|new_?(?:code|token|pin)|link|url|magic|raw_?token)$/i.test(name);

// Functions about codes for a new password, a login or an address.
export const ABOUT_CODES = /forg[eo]t|reset|recover|\botp|_otp|\b2fa|\bmfa|two_?factor|one_?time|magic|password_?less|verif|confirm_?(?:mail|email|phone|code|account)|activat|send_?(?:code|sms|pin)|resend|request_?(?:code|password)/i;
export const ABOUT_NEW_PASSWORD = /forg[eo]t|reset|recover/i;

// Only on the computer of a developer: if (process.env.NODE_ENV !== 'production')
export const ONLY_AT_HOME = /NODE_ENV|\bis_?(?:dev|development|local|test|debug|prod|production)\b|\bDEBUG\b|\bdevelopment\b|APP_ENV|app\.debug|IsDevelopment|Rails\.env|ENVIRONMENT\b|\bdev_?mode\b|\bdemo\b/i;

// Someone with an account asked for this: req.user, session["user"], current_user, auth()->user(), principal
export const LOGGED_IN = /\b(?:req|request|ctx|context|c|res)\.(?:user|auth|session|account|state\.user|locals\.user|currentUser|(?:current_?|auth_?)?(?:user|member|customer|account|admin)_?id|uid|auth_?user|decoded\w*|token_?data)\b|\bcurrent_?user\b|\bg\.user\b|\bsession\b|\$_SESSION\b|\bAuth::|\bauth\(\)|->user\(\)|\bprincipal\b|SecurityContextHolder|\bAuthentication\b|@AuthenticationPrincipal|_userManager\.Get|\b(?:c|ctx)\.(?:Get|MustGet|Locals|Value)\(|r\.Context\(\)|getServerSession|getSession\(|getUser\(\)|\bauth\(\)|jwt_identity|userId\s*=\s*(?:await\s+)?auth/i;

// User.FindFirst(ClaimTypes.NameIdentifier) in C#. In JavaScript, User.findOne() only looks somebody up.
const CLAIMS = /\bUser\??\.(?:Identity|Find(?:First|All|Value|Id)|Get[A-Z]|Claims|IsInRole|Has[A-Z])/;

const ADMIN = /\b(?:req|request|ctx|context|c|session|auth|token|decoded|payload|claims|principal|self)\b[\w.$?>()[\]'"-]{0,50}?(?:\brole|\.is_?admin|\.is_?staff|\.is_?superuser)|\bcurrent_?user\w*[\w.$?>()[\]'"-]{0,40}?(?:role|admin|staff|superuser)|\$_SESSION\[[^\]]*(?:role|admin|level|type)|IsInRole|has_?(?:any_?)?role|has_?perm|hasAuthority|PreAuthorize|\bauthorize!?[ (]|\bpolicy\(|Gate::|->can\(|\bcan\(|\.can\?|admin_?required|require_?admin|ensure_?admin|only_?admin|\bis_?admin\(|roles_?(?:required|allowed)|RolesAllowed|IsAdminUser|\[Authorize\([^)]*(?:Roles|Policy)|permission_?required/i;

// What came with the request does not say who is logged in: req.body.role, request.headers["x-role"], $_COOKIE["role"]
const FROM_REQUEST = /\b(?:req|request|ctx\.request|c\.req|ctx)\??\.(?:body|headers?|query|params|cookies|get|form|args|json|values|GET|POST|COOKIES|META|data|query_params)\b(?:\.get)?[\w.$?()[\]'"-]{0,60}|\$_(?:POST|GET|REQUEST|COOKIE)\[[^\]]{0,40}\]|\$request->(?!user\b)\w+(?:\([^()]*\))?|\$request\[[^\]]{0,40}\]|\brequest\(\s*['"][^'"]*['"]\s*\)|\brequest\.(?:get[A-Z]\w*\(\)|Role|IsAdmin|UserType)\b/g;

// The function itself asks whether the person who is logged in is an administrator.
export const asksAdmin = (text) => ADMIN.test(text.replace(FROM_REQUEST, ' '));
export const isLoggedIn = (text) => CLAIMS.test(text) || LOGGED_IN.test(text.replace(/\bsession\.(?:add|commit|execute|flush|query|refresh|delete|merge|scalar\w*|get\b(?=\(\s*[A-Z]))\b|\bdb\.session\b/g, ' '));
