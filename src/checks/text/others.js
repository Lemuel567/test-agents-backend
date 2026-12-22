// Java, Kotlin, C#, Go, Ruby, Dart, Swift and Rust: well-known risky patterns, with light tracking of request values.
import { looksLikeSecret, SECRET_FIELD, unsignedCookie } from '../secret-shapes.js';
import { brief, SECRET_WORD, SQL, SQL_CASE, VALUE_SPOT } from './reading.js';

const NAMES = { java: 'Java', kotlin: 'Kotlin', csharp: 'C#', go: 'Go', ruby: 'Ruby', dart: 'Dart', swift: 'Swift', rust: 'Rust', scala: 'Scala' };
const LANGS = Object.keys(NAMES);
const JVM = ['java', 'kotlin', 'scala'];

// Where a visitor's value enters, and the variable it lands in.
const INPUT = {
  java: [/\b(\w+)\s*=\s*[^;]*\b(?:req|request|httpRequest)\.get(?:Parameter|Header|QueryString|PathInfo|Cookies)\w*\(/, /@(?:RequestParam|PathVariable|RequestHeader|QueryParam|PathParam|FormParam|CookieValue)\b(?:\([^)]*\))?\s+(?:final\s+)?String\s+(\w+)/],
  kotlin: [/\b(\w+)\s*=\s*[^\n]*\bcall\.(?:parameters|receiveParameters|request\.queryParameters)/, /@(?:RequestParam|PathVariable)\b(?:\([^)]*\))?\s+(\w+)\s*:\s*String/],
  scala: [],
  csharp: [/\b(\w+)\s*=\s*[^;]*\bRequest\.(?:Query|Form|QueryString|Params|Headers|Cookies)\b/, /\[From(?:Query|Body|Route|Form|Header)[^\]]*\]\s*string\??\s+(\w+)/],
  go: [/\b(\w+)\s*(?:,\s*\w+\s*)?:?=\s*[^\n]*(?:\.URL\.Query\(\)\.Get\(|\.FormValue\(|\.PostFormValue\(|\.PathValue\(|mux\.Vars\(|chi\.URLParam\(|\bc\.(?:Query|Param|PostForm|FormValue|QueryParam|DefaultQuery)\()/],
  ruby: [/\b(\w+)\s*=\s*[^\n]*\bparams\[/],
  dart: [], swift: [], rust: [],
};
const DIRECT = /\bparams\[[^\]]*\]|\brequest\.getParameter\([^)]*\)|\bRequest\.(?:Query|Form|QueryString)\[[^\]]*\]|\br\.(?:URL\.Query\(\)\.Get|FormValue)\([^)]*\)|\bc\.(?:Query|Param|PostForm)\([^)]*\)/;

// [languages, pattern, rule, certainty, note]
const PATTERNS = [
  [JVM, /new\s+ObjectInputStream\s*\(|ObjectInputStream\(/, 'unsafe-deserialization', 'potential', 'ObjectInputStream can run code hidden in the data'],
  [JVM, /MessageDigest\.getInstance\(\s*"(?:MD5|SHA-?1)"/, 'weak-hash', 'potential', 'Uses MD5 or SHA-1'],
  [JVM, /Cipher\.getInstance\(\s*"(?:(?:DES|DESede|RC2|RC4|ARCFOUR|Blowfish)\b[^"]*|AES|\w+\/ECB\/\w+)"/i, 'weak-encryption', 'confirmed', 'Uses DES, RC4 or ECB mode. "AES" alone also means ECB'],
  [['csharp'], /\b(?:DES|TripleDES|RC2)\w*\.Create\(|new\s+(?:DES|TripleDES|RC2)\w*\(|CipherMode\.ECB\b/, 'weak-encryption', 'confirmed', 'Uses DES, RC2 or ECB mode'],
  [['go'], /\bdes\.New(?:TripleDES)?Cipher\(|\brc4\.NewCipher\(/, 'weak-encryption', 'confirmed', 'Uses DES or RC4'],
  [['ruby'], /OpenSSL::Cipher(?:::\w+)?\.new\(\s*['"](?:(?:des|rc2|rc4|bf|cast)\b[^'"]*|[^'"]*-ecb)['"]/i, 'weak-encryption', 'confirmed', 'Uses an old cipher or ECB mode'],
  [['swift'], /\bkCCAlgorithm(?:DES|3DES|RC4|RC2|CAST|Blowfish)\b|\bkCCOptionECBMode\b/, 'weak-encryption', 'confirmed', 'Uses an old cipher or ECB mode'],
  [['dart'], /\bAESMode\.ecb\b/, 'weak-encryption', 'confirmed', 'Uses ECB mode'],
  [JVM, /\.csrf\(\)\s*\.disable\(\)|csrf\s*\(?\s*(?:AbstractHttpConfigurer::disable|\{\s*(?:it\.)?disable\(\)|\w+\s*->\s*\w+\.disable\(\))/, 'csrf-off', 'potential', 'Fine for an API that uses tokens instead of cookies'],
  [JVM, /@CrossOrigin\s*(?:$|\(\s*(?:origins\s*=\s*)?"\*")|allowedOrigins\(\s*"\*"|addAllowedOrigin\(\s*"\*"/m, 'cors-any-site', 'confirmed'],
  [JVM, /allowedOriginPatterns\(\s*"\*"\s*\)[\s\S]{0,120}allowCredentials\(\s*true/, 'cors-any-site-login', 'confirmed'],
  [JVM, /setHostnameVerifier\([^)]*->\s*true|ALLOW_ALL_HOSTNAME_VERIFIER|NoopHostnameVerifier|checkServerTrusted\([^)]*\)[^{;]*\{\s*\}/, 'tls-check-off', 'confirmed'],
  [JVM, /setJavaScriptEnabled\(\s*true[\s\S]{0,400}addJavascriptInterface/, 'message-any-origin', 'potential', 'Web pages shown in the app can call its code'],
  [['java'], /\b\w+(?:\.\w+\(\))?\s*(?:==|!=)\s*"[^"]*"|"[^"]+"\s*(?:==|!=)\s*\w+/, 'broken-logic', 'confirmed', 'In Java, == checks for the same object. Compare text with equals()'],
  [[...JVM, 'csharp', 'dart', 'swift'], /catch\s*(?:\([^)]*\)|\w+)?\s*\{\s*\}/, 'swallowed-error', 'confirmed'],
  [['csharp'], /\b(?:BinaryFormatter|SoapFormatter|NetDataContractSerializer|LosFormatter)\b\s*\(/, 'unsafe-deserialization', 'likely', 'This reader can run code hidden in the data'],
  [['csharp'], /TypeNameHandling\.(?:All|Auto|Objects)/, 'unsafe-deserialization', 'potential', 'TypeNameHandling lets the data choose which class is created'],
  [['csharp'], /\b(?:MD5|SHA1)(?:Managed|CryptoServiceProvider)?\.(?:Create|HashData)\(|new\s+(?:MD5|SHA1)\w*\(/, 'weak-hash', 'potential', 'Uses MD5 or SHA-1'],
  [['csharp'], /ServerCertificate(?:Custom)?ValidationCallback\s*\+?=\s*(?:\([^)]*\)|delegate)[^;]*true|DangerousAcceptAnyServerCertificateValidator/, 'tls-check-off', 'confirmed'],
  [['csharp'], /\.AllowAnyOrigin\(\)/, 'cors-any-site', 'confirmed'],
  [['csharp'], /SetIsOriginAllowed\([^)]*=>\s*true\)[\s\S]{0,160}AllowCredentials/, 'cors-any-site-login', 'confirmed'],
  [['csharp'], /Html\.Raw\(\s*(?!["'])/, 'html-from-variable', 'potential', 'Html.Raw() does not clean the value'],
  [['go'], /InsecureSkipVerify\s*:\s*true/, 'tls-check-off', 'confirmed'],
  [['go'], /\b(?:md5|sha1)\.(?:New|Sum)\w*\(/, 'weak-hash', 'potential', 'Uses MD5 or SHA-1'],
  [['go'], /template\.(?:HTML|JS|URL)\(\s*[a-z]/, 'html-from-variable', 'potential', 'template.HTML() switches off cleaning'],
  [['go'], /Access-Control-Allow-Origin"\s*,\s*"\*"|AllowAllOrigins\s*[:=]+\s*true|AllowOrigins\s*:\s*\[\]string\{\s*"\*"/, 'cors-any-site', 'confirmed'],
  [['go'], /if\s+err\s*!=\s*nil\s*\{\s*\}|^\s*_\s*=\s*err\s*$/m, 'swallowed-error', 'confirmed'],
  [['go'], /\bhttp\.(?:Get|Post)\(/, 'request-no-timeout', 'likely', 'The default Go client never gives up. Use http.Client{Timeout: …}'],
  [['ruby'], /skip_before_action\s+:verify_authenticity_token|protect_from_forgery\s+with:\s*:null_session/, 'csrf-off', 'likely'],
  [['ruby'], /\b(?:YAML|Psych)\.(?:load|unsafe_load)\(|Marshal\.(?:load|restore)\(/, 'unsafe-deserialization', 'potential', 'Use YAML.safe_load or JSON'],
  [['ruby'], /\bparams(?:\.require\([^)]*\))?\.permit!/, 'mass-assignment', 'confirmed', 'permit! accepts every field'],
  [['ruby'], /\.(?:create|update|new|update_attributes)!?\(\s*params(?:\[[^\]]*\])?\s*\)/, 'mass-assignment', 'likely', 'All parameters are passed on'],
  [['ruby'], /\.html_safe\b|\braw\(\s*(?!["'])/, 'html-from-variable', 'potential', 'html_safe switches off cleaning'],
  [['ruby'], /redirect_to\s*\(?\s*params\[/, 'open-redirect', 'likely', 'params decide where visitors are sent'],
  [['ruby'], /\beval\s*\(?\s*params|\.(?:constantize|send)\s*\(?\s*params|params\[[^\]]*\]\.constantize/, 'code-from-input', 'likely', 'params decide which code runs'],
  [['ruby'], /verify_mode\s*=\s*OpenSSL::SSL::VERIFY_NONE/, 'tls-check-off', 'confirmed'],
  [['ruby'], /\brescue\s*(?:=>\s*\w+)?\s*\n\s*(?:nil\s*\n\s*)?end/, 'swallowed-error', 'confirmed'],
  [['dart'], /badCertificateCallback\s*=\s*\([^)]*\)\s*(?:=>\s*true|\{\s*return\s+true)/, 'tls-check-off', 'confirmed'],
  [['dart'], /prefs?\w*\.setString\(\s*['"][^'"]*passw/i, 'password-in-browser-storage', 'confirmed', 'SharedPreferences is not protected. Use flutter_secure_storage'],
  [['dart'], /prefs?\w*\.setString\(\s*['"][^'"]*(?:token|jwt)/i, 'token-in-browser-storage', 'confirmed', 'SharedPreferences is not protected. Use flutter_secure_storage'],
  [['swift'], /UserDefaults\.standard\.set\([^)]*passw/i, 'password-in-browser-storage', 'confirmed', 'UserDefaults is not protected. Use the Keychain'],
  [['swift'], /UserDefaults\.standard\.set\([^)]*token/i, 'token-in-browser-storage', 'confirmed', 'UserDefaults is not protected. Use the Keychain'],
  [['swift'], /\btry!\s/, 'will-crash', 'potential', 'try! stops the app when something goes wrong'],
  [['dart', 'swift', 'kotlin', 'java'], /["']http:\/\/(?!localhost|127\.|10\.|192\.168\.|schemas|www\.w3|xmlns|java\.sun|apache\.org|maven|xml\.|example\.)[\w.-]+\.\w{2,}[^"']*["']/, 'site-mixed-content', 'potential', 'This address is not encrypted'],
  [['dart', 'swift', 'kotlin', 'java'], /["']https?:\/\/(?:localhost|10\.0\.2\.2|127\.0\.0\.1)[:/][^"']*["']/, 'hardcoded-localhost', 'potential', 'This address only works on your own computer'],
];

export function withoutComments(text, lang) {
  const blank = (m) => m.replace(/[^\n]/g, ' ');
  if (lang === 'ruby') return text.replace(/^=begin[\s\S]*?^=end/gm, blank).replace(/(^|\s)#(?!\{).*$/gm, blank);
  return text.replace(/"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, (m) => (m.startsWith('/') ? blank(m) : m));
}

export default {
  id: 'code-other',
  surface: 'Java, C#, Go, Ruby and other code',
  fields: ['security', 'reliability', 'quality'],
  notApplicable: 'The app has no code in these languages.',
  applies: (project) => project.files.some((f) => LANGS.includes(f.lang)),

  async run({ project, report, note }) {
    const found = new Set();
    for (const file of project.files) {
      if (!LANGS.includes(file.lang)) continue;
      found.add(NAMES[file.lang]);
      if (!file.isTest) checkFile(file, project, report);
    }
    note(`${[...found].join(', ')} code gets fewer checks than JavaScript, Python and PHP. It is searched for well-known risky patterns.`);
  },
};

function checkFile(file, project, report) {
  const code = withoutComments(file.text, file.lang);
  const hit = (rule, index, certainty, note, secrets) => report({ rule, file: file.path, line: file.lineAt(index), certainty, note, secrets });

  for (const [langs, pattern, rule, certainty, note] of PATTERNS) {
    if (!langs.includes(file.lang)) continue;
    const re = new RegExp(pattern.source, `g${pattern.flags.replace('g', '')}`);
    let count = 0;
    for (const m of code.matchAll(re)) {
      if (rule === 'weak-hash' && /passw/i.test(code.slice(Math.max(0, m.index - 300), m.index + 300))) hit('fast-password-hash', m.index, 'likely');
      else if (!(rule === 'weak-hash' && /etag|cache|checksum|gravatar/i.test(code.slice(Math.max(0, m.index - 200), m.index + 200)))) hit(rule, m.index, certainty, note);
      if (++count >= 40) break;
    }
  }

  // Values that come from the request, by variable name.
  const inputs = new Set();
  for (const re of INPUT[file.lang] ?? []) for (const m of code.matchAll(new RegExp(re.source, 'g'))) inputs.add(m[1]);
  const isInput = (expression) => {
    if (/Integer\.(parse|value)|Long\.(parse|value)|int\.(Try)?Parse|strconv\.|\.to_i\b|UUID\.|Guid\./.test(expression)) return null;
    if (DIRECT.test(expression)) return brief(DIRECT.exec(expression)[0]);
    return [...inputs].find((name) => new RegExp(`\\b${name}\\b`).test(expression)) ?? null;
  };

  const strings = file.lang === 'ruby' || file.lang === 'dart' ? /"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\\n])*'/g : /"""[\s\S]*?"""|\$?@?"(?:\\.|[^"\\\n])*"|`[^`]*`/g;
  for (const m of code.matchAll(strings)) {
    const text = m[0].replace(/^\$?@?["'`]+|["'`]+$/g, '');
    if (!SQL.test(text) || !SQL_CASE.test(text)) continue;
    const after = code.slice(m.index + m[0].length, m.index + m[0].length + 200);
    const holes = [];
    const inside = file.lang === 'ruby' ? /#\{([^}]+)\}/g : file.lang === 'kotlin' || file.lang === 'dart' ? /\$\{?([\w.]+)\}?/g : m[0].startsWith('$') ? /\{([^{}]+)\}/g : null;
    if (inside && !(file.lang === 'ruby' && m[0][0] === "'")) for (const h of text.matchAll(inside)) holes.push({ expression: h[1], before: text.slice(0, h.index) });
    const joined = /^\s*\+\s*([\w.()[\]":]+)/.exec(after);
    if (joined) holes.push({ expression: joined[1], before: text });
    const lead = code.slice(Math.max(0, m.index - 40), m.index);
    if (/(Sprintf|String\.format|string\.Format)\(\s*$/.test(lead)) {
      const args = /^\s*,\s*([^;\n]+)/.exec(after)?.[1];
      if (args) for (const a of args.split(',')) holes.push({ expression: a.replace(/\)+\s*$/, ''), before: text.split(/%[svq]|\{0\}/)[0] });
    }
    if (/FromSqlInterpolated\(\s*$|ExecuteSqlInterpolated\w*\(\s*$/.test(lead)) continue;
    const bad = holes.map((h) => isInput(h.expression)).find(Boolean);
    if (bad) hit('sql-injection', m.index, 'likely', `${bad} goes into the query`);
    else {
      const weak = holes.find((h) => VALUE_SPOT.test(h.before) && !/^[A-Z][A-Z0-9_.]+$/.test(h.expression));
      if (weak) hit('sql-string-building', m.index, /['"]%?\s*$/.test(weak.before) ? 'likely' : 'potential', `${brief(weak.expression)} is joined into the query`);
    }
  }

  const commands = {
    java: /\.exec\(\s*("[^"]*"\s*\+\s*[^)]+|\w+\s*\+[^)]+|[a-z]\w*)\s*\)/g, kotlin: /\.exec\(\s*("[^"]*\$[^"]*"|"[^"]*"\s*\+[^)]+)\s*\)/g,
    csharp: /Process\.Start\(([^)]*\+[^)]*|[^)]*\$"[^)]*)\)/g, go: /exec\.Command(?:Context)?\((?:\w+,\s*)?"(?:sh|bash|cmd)"\s*,\s*"(?:-c|\/c)"\s*,\s*([^)]+)\)/g,
    ruby: /(?:\bsystem|\bexec|%x|`)\s*\(?\s*("[^"]*#\{[^"]*"|[^`\n]*#\{[^`\n]*`)/g,
  }[file.lang];
  if (commands && (file.lang !== 'java' || /Runtime/.test(code))) {
    for (const m of code.matchAll(commands)) {
      const from = isInput(m[1]);
      if (from) hit('command-injection', m.index, 'likely', `${from} goes into the command`);
      else if (/\+|\$|#\{/.test(m[1])) hit('command-string-building', m.index, 'potential', `${brief(m[1])} is run as a command`);
    }
  }

  const files = { java: /new\s+File(?:InputStream|Reader|OutputStream)?\(([^)]+)\)|Paths\.get\(([^)]+)\)/g, csharp: /File\.(?:ReadAll\w+|Open\w*|Delete)\(([^)]+)\)|PhysicalFile\(([^)]+)\)/g, go: /(?:os\.(?:Open|ReadFile|Remove)|ioutil\.ReadFile|http\.ServeFile)\(([^)]+)\)/g, ruby: /(?:File\.(?:open|read|delete)|send_file)\s*\(?\s*([^)\n]+)/g }[file.lang];
  if (files && !/getCanonicalPath|normalize\(\)|GetFullPath|GetFileName\(|filepath\.(?:Base|Clean)|File\.basename|startsWith\(/.test(code)) {
    for (const m of code.matchAll(files)) {
      const from = isInput(m[1] ?? m[2] ?? '');
      if (from) hit('path-traversal', m.index, 'likely', `${from} is part of the file path`);
    }
  }

  if (/DocumentBuilderFactory\.newInstance|SAXParserFactory\.newInstance|XMLInputFactory\.new/.test(code) && !/disallow-doctype-decl|SUPPORT_DTD|ACCESS_EXTERNAL_DTD|FEATURE_SECURE_PROCESSING/.test(code)) hit('xxe', code.search(/DocumentBuilderFactory\.newInstance|SAXParserFactory\.newInstance|XMLInputFactory\.new/), 'likely', 'External entities are not switched off');
  if (file.lang === 'csharp' && /UseDeveloperExceptionPage\(\)/.test(code) && !/IsDevelopment\(\)/.test(code)) hit('error-details-leak', code.search(/UseDeveloperExceptionPage/), 'confirmed', 'The developer error page is always on');

  // new Cookie("role", role), Cookies.Append("UserId", id), http.Cookie{Name: "user", Value: name}, cookies[:user_id] = id
  for (const m of code.matchAll(/\bnew\s+(?:Http)?Cookie\(\s*"([\w-]+)"\s*,\s*([^;\n]+)|\bCookies\.Append\(\s*"([\w-]+)"\s*,\s*([^;\n]+)|\bhttp\.Cookie\{[^}]*?Name:\s*"([\w-]+)"[^}]*?Value:\s*([^,}\n]+)|(?<![.\w])cookies(?:\.permanent)?\[[:'"](\w+)['"]?\]\s*=(?!=)\s*([^\n]+)/g)) {
    const [name, value] = m.slice(1).filter(Boolean);
    if (value && !/^(""|''|null\b|nil\b)/.test(value.trim()) && unsignedCookie(name, value)) hit('login-cookie-not-signed', m.index, 'potential', `The "${name}" cookie can be changed in the browser`);
  }

  // Secrets and codes in assignments.
  const assign = /\b(\w+)\s*(?::\s*[\w?<>]+\s*)?(?:=|:=|:)\s*@?(["'])([^"'\n]{4,200})\2/g;
  for (const m of code.matchAll(assign)) if (SECRET_FIELD.test(m[1]) && !SECRET_WORD.test(m[3]) && looksLikeSecret(m[3], m[1])) hit('hardcoded-secret', m.index, 'likely', `The value of "${m[1]}" is written out`, [m[3]]);
  const random = { java: /new\s+Random\(|Math\.random\(/, kotlin: /Random\.next|Math\.random\(/, csharp: /new\s+Random\(/, go: /\brand\.(?:Int|Read|Seed|Intn)/, ruby: /\brand\(|Random\.rand/, dart: /Random\(\)/, swift: /arc4random_uniform/ }[file.lang];
  if (random && !(file.lang === 'go' && /"crypto\/rand"/.test(code)) && !(file.lang === 'swift')) {
    for (const m of code.matchAll(/\b(\w*(?:[tT]oken|[oO]tp|OTP|[sS]ecret|[pP]assword|[rR]esetCode|[vV]erificationCode|[sS]essionId))\b[^=\n]{0,20}=\s*([^;\n]+)/g)) if (random.test(m[2])) hit('predictable-token', m.index, 'likely', `"${m[1]}" comes from an ordinary random generator`);
  }
  if (file.lang === 'ruby') {
    for (const m of code.matchAll(/\b(?:where|find_by_sql|order|having|joins|group|pluck|exists\?)\s*\(?\s*("[^"]*#\{([^}]+)\}[^"]*")/g)) {
      if (SQL.test(m[1].slice(1))) continue;
      const from = isInput(m[2]);
      hit(from ? 'sql-injection' : 'sql-string-building', m.index, from ? 'likely' : 'potential', `${from ?? brief(m[2])} goes into the query`);
    }
  }
  for (const m of code.matchAll(/^\s*(?:TODO|unimplemented!|throw new NotImplementedException)\(/gm)) hit('todo-notes', m.index, 'confirmed', 'Not written yet');
  void project;
}
