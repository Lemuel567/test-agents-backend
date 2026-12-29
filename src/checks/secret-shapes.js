// Tells real-looking secrets apart from labels, placeholders and sample values.
export const SECRET_FIELD = /(^|[_.-]|[a-z])(password|passwd|pwd|secret|secret_?key|api_?key|apikey|access_?key|auth_?token|access_?token|private_?key|client_?secret|jwt_?secret|encryption_?key|signing_?key|db_?pass|smtp_?pass)$|^(pass|token|secret|bearer|passphrase)$/i;

const PLACEHOLDER = /^(your|my|the|some|enter|insert|replace|change|add|put|paste|example|sample|dummy|fake|test(ing)?|todo|tbd|none|null|undefined|true|false|xxx|abc|foo|bar|n\/a|secret|password|token|string|key|value|default|placeholder|redacted|hidden)([\W_].*|here|key|secret|token|password|\d*)?$|x{4,}|\*{3,}|\.{3}|…|<[^<>]*>|\$\{|\{\{|%\(|^\$|change[_-]?(me|this)|made[_-]up|your[_-]|_here$|-here$|goes[_-]?here|example\.|placeholder/i;

// Whether a setting holds something secret, so that a built-in value for it is a flaw: JWT_SECRET yes, JWT_EXPIRES and SESSION_COOKIE no.
const HOLDS_SECRET = /SECRET|PASSW|(?:PRIVATE|API|APP|JWT|TOKEN|SESSION|COOKIE|CRYPT\w*?|SIGN(?:ING)?|AUTH|HMAC|ACCESS|MASTER)[_.:-]?KEY|(?:^|[_.:-])(?:JWT|TOKEN|SESSION|PWD|PASS)$/i;
const HOLDS_ANOTHER = /PUBLIC|PUBLISHABLE|EXPIR|LIFETIME|(?:^|[_.:-])(?:URL|URI|NAME|TTL|AGE|ISSUER|AUDIENCE|ALGO\w*|TABLE|BROKER|TIMEOUT|LENGTH|MIN|MAX|ROUNDS|DRIVER|HEADER|PREFIX|PATH|FILE|HOST|PORT|TYPE|ID|FIELD|HASHER|POLICY|STORE|DOMAIN|ENABLED|RATE|LIMIT|ATTEMPTS|TRIES|RETRIES|COUNT|DAYS|HOURS|MINUTES|SECONDS|SIZE|COST|STRENGTH|REQUIRED|REGEX|PATTERN|VERSION)$/i;

export function isSecretSetting(name) {
  const words = name.replace(/([a-z\d])([A-Z])/g, '$1_$2'); // passwordRetryLimit
  return HOLDS_SECRET.test(words) && !HOLDS_ANOTHER.test(words);
}

// env('TYPESENSE_API_KEY', 'xyz') only fills in something for the key of another service. A filler for the app's own key would let everyone in.
export function isDefaultSecret(name, value) {
  const isForAnother = /^(?!(?:APP|API|MY|OWN|SERVER|ADMIN|INTERNAL|SERVICE|BACKEND|MASTER|SITE|X)_)[A-Z\d]+(?:_[A-Z\d]+)*_API_?KEY$/.test(name);
  // 'your-secret' opens nothing at a storage service, and 'shop-test' is the database for the tests.
  const isFiller = FROM_ANOTHER.test(name) || /(?:^|_)S3_|STORAGE/.test(name) ? /^(?:your|my)[-_ ]|^<|x{4,}|placeholder|example/i.test(value) : /(?:^|[-_])test(?:ing)?$/i.test(value) && !OWN_KEY.test(name);
  return isSecretSetting(name) && !isFiller && !(isForAnother && !looksLikeSecret(value, name));
}

// Keys that an app signs or encrypts with itself. Those of other services come from them, so a short one is only a filler.
const OWN_KEY = /^(?:[A-Z\d]+[_.-])*(?:JWT|SESSION|COOKIE|TOKEN|AUTH|NEXTAUTH|ACCESS|REFRESH|APP|APPLICATION|SIGN(?:ING)?|ENCRYPTION|CRYPT\w*|HMAC|CSRF|EXPRESS|PASSPORT|SERVER)(?:[_.-]?[A-Z\d]+){0,2}?[_.-]?(?:SECRET|KEY)(?:[_.-]?KEY)?$|^(?:[A-Z\d]+[_.-])*(?:SECRET|SECRET[_.-]?KEY|SECRET[_.-]?TOKEN|SECRET[_.-]?KEY[_.-]?BASE|JWT)$/i;
const FROM_ANOTHER = /AWS|AZURE|AMAZON|GOOGLE|GITHUB|GITLAB|FACEBOOK|META_|TWITTER|LINKEDIN|DISCORD|SLACK|SPOTIFY|STRIPE|PAYPAL|RAZORPAY|PAYSTACK|TWILIO|SENDGRID|MAIL|SMTP|CLOUDINARY|OPENAI|ANTHROPIC|GEMINI|SUPABASE|FIREBASE|CLERK|AUTH0|OKTA|KEYCLOAK|\bS3|MINIO|CAPTCHA|TURNSTILE|CLIENT|CONSUMER|API|PUBLIC|PUSHER|ALGOLIA|MAPBOX|ACCESS[_.-]?KEY|KEY[_.-]?ID|EXPIR|TELEGRAM|WEBHOOK|SHOPIFY|ZOOM|AGORA|LIVEKIT|VAPID|PUSH|PRIVATE|RSA|PAY/i;
const EASY_WORDS = /secrets?|jwt|json|web|tokens?|keys?|pass(?:word|phrase)?|session|cookie|app(?:lication)?|auth(?:entication)?|login|access|refresh|sign(?:ing|ature)?|string|value|text|here|please|change|replace|me|my|your|our|the|this|is|an?|some|super|top|very|really|secure|ultra|mega|random|long|strong|new|old|in|it|for|to|be|should|must|at|least|characters?|chars?|bits?|production|prod|dev(?:elopment)?|test(?:ing)?|example|sample|demo|default|hello|world|foo|bar|baz|qwerty|admin|user|node|express|react|mern|django|flask|spring|boot|laravel|shop|store|blog|todo|chat|project|server|backend|api|abc|xyz|shh+|keyboard|cat|not|so|safe|private|encryption|with|use|only|of|and|\d+/g;

// Whether the key that protects the logins of an app is a common word or very short.
export function isEasyKey(name, value) {
  const v = value.trim();
  if (!OWN_KEY.test(name) || FROM_ANOTHER.test(name) || !v || /^(?:true|false|null|none|undefined|\d{1,3}[smhd]?|required|optional)$/i.test(v)) return false;
  if (/^[$%<{[(]|\$\{|\{\{|^(?:env|ref|vault|ssm|file|ENC)[:(]|^https?:|^\/|\.(?:pem|key|json|ya?ml|txt)$/i.test(v)) return false; // The value comes from another place.
  if (v.length < 10) return true;
  return v.length < 60 && v.toLowerCase().replace(EASY_WORDS, '').replace(/[^a-z]/g, '').length < 3;
}

// Such as password_digest
export const COLUMN_NAME = /^[a-z]+(_[a-z]+)*_(hash|digest|salt|field|name|id|column|confirmation|hint)$/i;

// Keys that are made to be seen by everyone, because pages send them along: PostHog, Stripe, Mapbox, Google ads, Razorpay.
const PUBLIC_KEY = /^(?:phc_|pk_(?:live|test)_|pk\.eyJ|ca-pub-|rzp_(?:live|test)_)/;

// Whether a value only repeats its own name, as names in storage and codes for errors do: { api_secret: 'api_secret' }, ACCESS_TOKEN = 'auth/invalid_access_token'.
function repeatsName(value, name) {
  if (value.toLowerCase() === name.toLowerCase()) return /[a-z][A-Z]|[_.-]/.test(name);
  const plain = (s) => s.replace(/[\W_]/g, '').toLowerCase();
  return /(?:api|access|private|subscription|license)[_-]?key$|[a-z_-]token$/i.test(name) && /^[a-z]+(?:[-_./:][a-z]+)*$/i.test(value) && plain(value).endsWith(plain(name));
}

// The name of a text or of a template: password: 'label.password', tmplResetPassword = "auth/reset_password"
function isNameOfText(value, name) {
  if (!/^[a-z]+(?:[-_./:][a-z]+)+$/i.test(value)) return false;
  const plain = (s) => s.replace(/[\W_]/g, '').toLowerCase().replace(/passwd|pwd/g, 'password');
  const last = plain(value.split(/[./:]/).at(-1));
  return /[./:]/.test(value) && last.length > 3 && plain(name).endsWith(last);
}

// Such as '(?:api|private)[-_]?key'
export const isSearchPattern = (value) => /\(\?[:=!<]|\][*+?{]/.test(value);

export function looksLikeSecret(value, name = '') {
  const v = String(value).trim();
  if (v.length < 6 || v.length > 500 || /\s/.test(v)) return false;
  if (PLACEHOLDER.test(v) || PUBLIC_KEY.test(v) || repeatsName(v, name) || isNameOfText(v, name)) return false;
  if (/^%[^%]+%$/.test(v) || isSearchPattern(v)) return false; // %env(APP_SECRET)% points to a setting.
  if (/^(https?:|\/|\.\/|#|\.|--|data:|@|env\(|var\.|local\.)/.test(v)) return false; // Addresses, paths and selectors.
  if (/^[A-Z][A-Z0-9]*(_[A-Z0-9]+)+$/.test(v)) return false; // Name of a setting.
  if (/^[a-z]+([A-Z][a-z]+)+$/.test(v) && !/\d/.test(v)) return false; // Name of a variable.
  if (COLUMN_NAME.test(v)) return false;
  if (/^[a-z]+([-_.:][a-z]+)+$/i.test(v) && !/\d/.test(v) && !/secret|key|pass/i.test(v)) return false; // Name of a file, event or class.
  if (/^(password|passwd|pwd|pass)$/i.test(name.replace(/^.*[_.-]/, ''))) return !/^(text|string|current-password|new-password|required|invalid|hashed?|strong|weak)$/i.test(v);
  if (/^[a-z]+[-_:.]?\d{1,4}$/i.test(v)) return false; // Such as "user:2" or "step3".
  if (/^[A-Za-z]+$/.test(v) && v.length < 12) return /secret|key|token|pass/i.test(name) && /^(jwt|session|cookie)/i.test(name);
  return true;
}

// Settings with the address, name or number of a service. They give nothing away, unless it is the full address of a database.
const HARMLESS_NAME = /(?<!DATABASE|DB|MONGO\w*)_(ID|URL|URI|HOST|PORT|NAME|MODEL|REGION|VERSION|ENDPOINT|ENABLED|TIMEOUT)$/;
// Firebase's "databaseURL" is a plain web address without a password. Every page of such an app needs it.
export const isHarmlessSetting = (name, { value = '', key = '' } = {}) => HARMLESS_NAME.test(name) || key === 'databaseURL' || (/_(?:URL|URI)$/.test(name) && (/FIREBASE/.test(name) || /^https?:\/\/[^@\s]+$/.test(value)));

// Ciphers that can be broken, and ECB mode, which shows patterns in the data: "des-ede3-cbc", "AES/ECB/PKCS5Padding", "rc4".
export function isWeakCipher(name) {
  return /^(des|desede|3des|tripledes|rc2|rc4|arcfour|bf|blowfish|cast5?|seed|idea)\b|[-_/]ecb\b/i.test(name.trim());
}

// Cookies whose name says that they hold who someone is, or what they may do.
const SAYS_WHO = /^((current|logged)_?in_?)?(user|account|customer|member|admin)(_?(id|name|email|role|type|data|info))?$|^(uid|role|user_?role|is_?admin|is_?logged_?in|logged_?in|authenticated|is_?auth(enticated)?|email|username)$/i;

const PROTECTED = /sign|jwt|encrypt|hmac|seal|random|uuid|uniqid|nanoid|token|fernet|secrets\.|session_?id|csrf|serializer|cipher|\bhash/i;

// user.id, String(user._id), user.getEmail(), strconv.Itoa(user.ID), username
const IS_PERSON = /^(?:(?:String|str|strconv\.\w+|String\.valueOf|fmt\.Sprint|Convert\.ToString)\()?(?:\w+\.){0,3}(?:get)?(?:user_?id|user_?name|e?mail|login|(?<=(?:user|account|customer|member|person|u)\.(?:get)?_?)_?id)(?:\(\))?(?:\.(?:toString|ToString|to_s|String|hex)(?:\(\))?)?\)?;?$/i;

// Whether a cookie lets visitors change who they are: "who" for a plain name or number, "packed" for data that is only packed as text.
// value: the code of its value, together with the code that made it.
export function unsignedCookie(name, value) {
  if (/sess|auth|login|token/i.test(name) && IS_PERSON.test(value.trim())) return 'who';
  if (PROTECTED.test(value) || /csrf|xsrf/i.test(name)) return null;
  if (/sess|auth|login|user|account|profile/i.test(name) && /base64|btoa|b64encode|JSON\.stringify|json\.dumps|json_encode|\bserialize\(/i.test(value)) return 'packed';
  return SAYS_WHO.test(name) ? 'who' : null;
}

// Whether a password in an address, such as postgres://user:pass@host, is only a sample.
export function isSamplePassword(value, host = '') {
  return PLACEHOLDER.test(value) || /^(test_?pass(word)?|pass|pwd|postgres|root|admin|user|username|1234?5?6?|secret|\[.*\])$/i.test(value) || /^(localhost|127\.0\.0\.1|example\.|host$|db$|\[?host)/i.test(host) || /[<>{}$]/.test(value);
}
