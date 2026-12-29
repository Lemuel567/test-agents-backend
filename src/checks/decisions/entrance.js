// Getting in and out: tokens that nobody checks, logins that only ask for a name, logouts that end nothing, and codes that others can work out.
import { COOKIE_LOGIN, spacedPath } from '../project/logins.js';
import { brief, SQL, textsIn } from '../text/reading.js';
import { isCodeName, ONLY_AT_HOME } from './words.js';

const isScript = (fn) => /^(?:javascript|typescript)$/.test(fn.lang);
// The name of a function says what it should do, not what it does.
const withoutName = (fn, text = fn.text) => (fn.name && /^\w+$/.test(fn.name) ? text.replace(new RegExp(`\\b${fn.name}\\b`, 'g'), ' ') : text);

// --- Tokens and cookies that are only unpacked ---
// token.split('.'), strings.Split(header, "."), token.split("\\.")
const TAKES_APART = /([\w$.\]['"?()]{0,60})\.split\(\s*(?:["'`]\.["'`]|\/\\\.\/|r?["']\\{1,2}\.["'])\s*(?:,\s*-?\d\s*)?\)|\bstrings\.SplitN?\([^\n]{0,120}?,\s*"\."|\.Split\(\s*["']\.["']\s*\)/;
const UNPACKS = /base64|\batob\(|b64decode|decode64/i;
const READS_DATA = /JSON\s*\.\s*parse|json\.loads|Unmarshal|readValue|fromJson|Deserialize|JSONObject|JSON\.load/;
const CHECKS_SEAL = /hmac|verif|signature|compare_digest|timingSafeEqual|\bsign(?:ed|er|ing)?\s*\(|public_?key|jwks|MessageDigest|unprotect|decrypt|itsdangerous|Fernet|unseal/i;
const FROM_VISITOR = /authorization|bearer|\bcookies?\b|\bheaders?\b/i;
const ASKS_REQUEST = /\b(?:req|request|ctx|context|event|socket|c)\b\??\.(?:\w+\??\.){0,3}(?:headers?|cookies?|get|auth|token)\b|\b(?:headers|cookies)\(\)/;
const CHECKED_ELSEWHERE = /jwt\.verify\(|jwtVerify\(|jwt\.decode\([^)\n]*(?:key|secret)|jwt\.Parse|ValidateToken|AddJwtBearer|Jwts\.parser|JWT\.require|oauth2ResourceServer|express-?jwt|JWT\.decode\(/i;

export function checkUnpacked(fn, { project, report }) {
  if (fn.lang === 'php' || !UNPACKS.test(fn.text) || !READS_DATA.test(fn.text)) return;
  const text = withoutName(fn);
  if (CHECKS_SEAL.test(text)) return;
  const at = TAKES_APART.exec(text);
  if (at && /token|jwt|bearer|authorization/i.test(fn.text) && !/id_?token/i.test(at[1] ?? '')) {
    if (isScript(fn) ? !ASKS_REQUEST.test(text) : !FROM_VISITOR.test(text)) return;
    const isChecked = project.ask('checks login tokens', (code) => CHECKED_ELSEWHERE.test(code));
    report({ rule: 'jwt-not-verified', file: fn.file.path, line: fn.lineAt(fn.text.indexOf(at[0])), certainty: isChecked ? 'potential' : 'likely', note: 'The token is only unpacked. Nothing checks its signature' });
    return;
  }
  // var info = JsonConvert.DeserializeObject(Decode(Request.Cookies["login"])); … Users.First(u => u.Email == info["user"])
  const cookie = /@CookieValue|\b(?:Request|request|req)\??\.(?:Cookies|cookies|COOKIES)\b[^\n]{0,40}|\bcookies\[[^\]\n]{0,40}\]|\.Cookie\(\s*"[^"\n]{0,40}"\)/.exec(fn.text);
  if (!cookie || isScript(fn) || !LOOKS_UP_PERSON.test(text)) return;
  report({ rule: 'login-cookie-not-signed', file: fn.file.path, line: fn.lineAt(cookie.index), certainty: 'likely', note: 'The cookie is only unpacked, and the server believes what it says' });
}
const LOOKS_UP_PERSON = /\b(?:find|get|load|select|first|where|query|single|fetch)\w*\s*\([^\n]{0,80}?(?:user|e_?mail|account|member|customer|person|login|\bid\b|name)|\b(?:users?|accounts?|members?|customers?)\s*\.\s*(?:find|get|load|first|where|single)\w*\s*\(/i;

// --- Logins that only ask for a name ---
const LOGIN_PATH = /(?:^|[/_.-])(?:log_?-?in|sign_?-?in|log_?-?on|authenticate|auth|sessions?)\/?$/i;
const OTHER_LOGIN = /guest|demo|anonym|impersonat|\bdev|test|mock|fake|google|github|facebook|oauth|sso|saml|callback|social|provider/i;
const GIVES_LOGIN = /\bjwt\.(?:sign|encode)\(|\bsign(?:Async|Token|Jwt|JWT)?\(\s*\{|\b(?:create|generate|make|issue|sign|new|build)_?\w{0,12}_?(?:token|jwt|session)\w{0,4}\s*\(|(?<!\.)\bsession\[[^\]\n]{1,40}\]\s*=(?!=)|\.session\.\w+\s*=(?!=)|\$_SESSION\s*\[[^\]\n]{1,40}\]\s*=(?!=)|\blogin_user\(|\bSignInAsync\(|\bauth\(\)\s*->\s*login|\bAuth::login|\btokens?\.\w*(?:create|sign|issue)\w*\(/i;
const BY_NAME = /(?<![a-z])(?:e-?mail|user_?name|user|login|phone|name|account)(?![a-z])/i;
const FINDS = /\b(?:find|get|select|query|load|first|where|fetch|look_?up|filter)\w*\s*\(|\bSELECT\b/i;
const PROOF = /pass|pwd|\bpin\b|otp|\bcode\b|_code|Code\b|credential|secret|signature|verif|challenge|nonce|magic|oauth|google|github|gitlab|facebook|twitter|discord|apple|microsoft|azure|firebase|supabase|clerk|auth0|saml|sso|oidc|ldap|kerberos|ticket|assertion|attempt|authenticat|captcha|webauthn|passkey|wallet|refresh|id_?token|api_?key|certificate|fingerprint|(?:check|valid|confirm|compare|match|guard)\w*\s*\(|\bisValid|hash/i;
// process.env.JWT_SECRET and SECRET_KEY are settings of the server, and no proof of the visitor.
const withoutSettings = (text) => text.replace(/process\.env\.\w+|os\.environ[^\n,)]*|getenv\([^)\n]*\)|\bconfig(?:\.\w+|\[[^\]\n]*\]|\([^)\n]*\))+|\b[A-Z][A-Z\d]*(?:_[A-Z\d]+)+\b/g, ' ').replace(/\b(?:jwt|token|app|session)_?(?:secret|key)(?:_?key)?\b|status_?code|Unauthori[sz]ed\w*/gi, ' ');

// "Wrong email or password" only talks about one. A question to the database is no sentence.
function withoutSentences(text) {
  let out = '';
  let from = 0;
  for (const t of textsIn(text, ['"""', "'''", '"', "'", '`'], { oneLine: true })) {
    if (!/\S\s+\S/.test(t.value) || SQL.test(t.value) || t.value.includes('${')) continue;
    out += `${text.slice(from, t.index)}""`;
    from = t.end;
  }
  return out + text.slice(from);
}

export function checkNameOnly(fn, { report }) {
  const route = fn.routes.find((r) => /^(?:POST|ALL|GET)$/.test(r.method) && LOGIN_PATH.test(spacedPath(r.path)) && !r.guards.length && !r.central);
  if (!route || fn.isPage || OTHER_LOGIN.test(fn.says) || ONLY_AT_HOME.test(fn.text)) return;
  const gives = GIVES_LOGIN.exec(fn.text);
  if (!gives || !BY_NAME.test(fn.text) || !FINDS.test(fn.text)) return;
  if (PROOF.test(withoutSettings(withoutSentences(withoutName(fn))))) return;
  report({ rule: 'login-without-password', file: fn.file.path, line: fn.lineAt(gives.index), certainty: 'likely', note: `${route.method} ${route.path} never looks at a password` });
}

// --- Logouts that end nothing ---
const LOGOUT_PATH = /(?:^|[/_.-])(?:log_?-?out|sign_?-?out|log_?-?off)\/?$/i;
const ENDS = /clear|destroy|delete|remove|unset|invalidat|revok|expir|log_?out|sign_?out|log_?off|black_?list|block_?list|deny|forget|flush|reset|\bnull\b|\bnil\b|\bNone\b|max_?-?age|\bpop\(|\bdel\b|end_?session|kill|regenerate|undefined|=\s*(?:""|''|``|\{\}|\[\]|false)/i;
// What only answers: res.redirect('/'), render_template('bye.html'). Any other function, such as sessions.end(req), may end the login.
const ANSWERER = /^(?:res|response|resp|reply|rw?|w|c|ctx|context|req|request|console|logger|log|JSON|http|Response|NextResponse|HttpResponse|ResponseEntity|messages|flash|model|this|self|Path|path|URL|url)\b/;
const ONLY_ANSWERS = /^(?:redirect|render|render_template|json|jsonify|send|sendStatus|status|end|url_for|return|if|for|while|switch|function|async|await|def|log|info|debug|print|console|get|post|route|use|Ok|Redirect|RedirectToAction|View|JSON|NoContent|Status|Header|Set|Write|WriteHeader|header|type|format|flash|setHeader|sendFile|join|String)$/;

export function checkLogout(fn, { project, report }) {
  const route = fn.routes.find((r) => LOGOUT_PATH.test(spacedPath(r.path)));
  if (!route || fn.isPage || !COOKIE_LOGIN.test(project.codeText)) return;
  // Only the name in its own first line goes: $this->loginService->logout() inside of it does the work.
  const own = fn.name ? new RegExp(`\\b${fn.name}\\s*(?=[(=:<])`) : null;
  const head = fn.bare.search(/[{:]\s*\n|=>|\{/) + 1 || fn.bare.length;
  const bare = ((own ? fn.bare.slice(0, head).replace(own, ' ') : fn.bare.slice(0, head)) + fn.bare.slice(head)).replace(/@[A-Za-z_][\w.]*(?:\([^()\n]*\))?/g, ' '); // Notes such as @app.post(…) are no calls.
  if (ENDS.test(bare) || /max-?age|expires|set-cookie|logout|signout/i.test(fn.text.replaceAll(route.path, ' ').replace(/logged\s+out/gi, ' ').replace(new RegExp(`\\b${fn.name || '-'}\\b`, 'g'), ' '))) return;
  for (const m of bare.matchAll(/(?<![\w$])((?:[A-Za-z_$][\w$]*\s*(?:\.|->|::)\s*)*)([A-Za-z_]\w*)\s*\(/g)) if (!ONLY_ANSWERS.test(m[2]) || (m[1] && !ANSWERER.test(m[1]))) return;
  report({ rule: 'logout-does-nothing', file: fn.file.path, line: fn.lineAt(0), certainty: 'likely', note: `${route.method} ${route.path} only sends an answer` });
}

// --- Codes that are only a hash of what others know ---
const HASHES = /\b(?:md5\w*|sha_?\d+\w*|crc32|Md5\w*|MD5\w*|SHA\d+\w*|hexdigest|HashData|ComputeHash|DigestUtils|hash)\b/;
const HASHED_NAME = /(?<![a-z])(?:e_?mail|login|user_?name|user_?id|phone|id|name)(?![a-z])/i;
const HARMLESS_WORD = /^(?:_*(?:user|account|customer|member|person|model|entity|self|this|request|req|form|data|body|row|u|_?get_?\w*|_?post|_?request|e_?mail|mail|login|user_?name|name|user_?id|id|phone|time|now|date(?:_?time)?|utc_?now|ticks|timestamp|microtime|encode|utf_?8|encoding|text|convert|(?:to_?)?(?:hex|base64)?_?(?:string|str|lower|upper|case|lower_?case|upper_?case)|hex|hash\w*|md5\w*|sha_?\d*\w*|crc32|digest\w*|hexdigest|compute_?hash|create|sum\w*|sprintf|format|bytes?|trim|strip|replace|standard_?charsets|message_?digest|crypto|new|fmt|binary|raw|true|false|tobytes)_*)$/i;

export function checkGuessable(fn, { report }) {
  if (isScript(fn) || !HASHES.test(fn.text)) return; // JavaScript: see js/logic.js
  for (const m of fn.text.matchAll(/(?:(?<![\w$])[$@]?\w+(?:\.|->|\[\s*["'])|(?<![\w$])[$@]?)([A-Za-z_]\w*)["'\]]*[ \t]*(?::=|=(?![=>~]))[ \t]*([^;\n]{4,300})/g)) {
    const [, name] = m;
    const value = m[2].replace(/([a-z\d])([A-Z])/g, '$1_$2'); // user.getLogin() is get_Login()
    if (!isCodeName(name) || !HASHES.test(value) || !HASHED_NAME.test(value)) continue;
    const words = value.replace(/(["'])(?:\\.|(?!\1)[^\\]){0,80}\1/g, ' ').match(/[A-Za-z_]\w*/g) ?? [];
    if (!words.every((w) => HARMLESS_WORD.test(w))) continue; // With a random part or a secret key, nobody else can work it out.
    report({ rule: 'predictable-token', file: fn.file.path, line: fn.lineAt(m.index), certainty: 'likely', note: `"${name}" is only a hash of ${brief(HASHED_NAME.exec(value.replace(HASHES, ' '))?.[0] ?? 'known values', 30)}, so anyone can work it out` });
  }
}

// --- All settings in an answer ---
const ALL_SETTINGS = {
  script: /(?:\bjson|\bsend|\bend|\brender|\bstringify|\breturn|[:,([{]|\.\.\.)\s*\(?\s*(process\.env)\s*(?=[,)}\];]|$)/gm,
  python: /\b(?:jsonify|JsonResponse|Response|render_template|dict|str|return)\s*\(?\s*[^\n]{0,60}?\b(os\.environ)\b(?!\s*(?:\.|\[))/g,
  go: /\b(os\.Environ\(\))/g,
  java: /\b(System\.getenv\(\s*\))/g,
  csharp: /\b(Environment\.GetEnvironmentVariables\(\s*\))/g,
  ruby: /\b(ENV(?:\.to_h(?:ash)?|\.to_json|\.inspect))\b/g,
  php: /\b(?:json_encode|print_r|var_dump)\s*\(\s*(\$_ENV|getenv\(\s*\))\s*[,)]/g,
};
ALL_SETTINGS.javascript = ALL_SETTINGS.typescript = ALL_SETTINGS.script;
ALL_SETTINGS.kotlin = ALL_SETTINGS.java;
const SENDS = /\b(?:res|response|reply|ctx|c|h)\b(?:\s*\.\s*\w+\([^()]*\)){0,2}\s*\.\s*(?:json|send|end|render|write)\s*\(|\bResponse\.json|\breturn\b|\bjsonify|JsonResponse|\becho\b|\brender\b|\.JSON\(|\.Encode\(|\bprint_r|\bvar_dump/;

export function checkSettingsSent(fn, { report }) {
  if (!fn.routes.length || fn.forAdmins || !ALL_SETTINGS[fn.lang] || ONLY_AT_HOME.test(fn.text.replace(/\bNODE_ENV\b/g, ' '))) return;
  for (const m of fn.text.matchAll(ALL_SETTINGS[fn.lang])) {
    // Only when the statement itself answers. A program that is started with these settings is no answer.
    const at = m.index + m[0].indexOf(m[1]);
    const from = Math.max(fn.text.lastIndexOf(';', at), fn.text.lastIndexOf('\n\n', at), 0);
    if (!SENDS.test(fn.text.slice(from, at + 60)) || /\b(?:spawn|exec\w*|fork|Command|Popen|run|environ)\s*\(|\benv\s*[=:]\s*\{\s*\.\.\.\s*$/.test(fn.text.slice(from, at))) continue;
    return void report({ rule: 'settings-in-answer', file: fn.file.path, line: fn.lineAt(at), certainty: 'likely', note: `${fn.routes[0].method} ${fn.routes[0].path} sends ${m[1]}` });
  }
}
