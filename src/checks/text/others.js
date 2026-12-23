// Java, Kotlin, C#, Go, Ruby, Dart, Swift, Rust and Scala: well-known risky patterns. The first five are also followed value by value.
import { checkFlow, FLOW_LANGS, readApp } from '../code/index.js';
import { isServerPage } from '../code/server-pages.js';
import { looksLikeSecret, SECRET_FIELD, unsignedCookie } from '../secret-shapes.js';
import { brief, SECRET_WORD, SQL, SQL_CASE, textsIn, VALUE_SPOT, withoutComments } from './reading.js';

const NAMES = { java: 'Java', kotlin: 'Kotlin', csharp: 'C#', go: 'Go', ruby: 'Ruby', dart: 'Dart', swift: 'Swift', rust: 'Rust', scala: 'Scala' };
const LANGS = Object.keys(NAMES);
const JVM = ['java', 'kotlin', 'scala'];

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
  [['java'], /\b\w+(?:\.\w+\(\))?\s*(?:==|!=)\s*"[^"]*"|"[^"]+"\s*(?:==|!=)\s*\w+/, 'broken-logic', 'confirmed', 'In Java, == checks for the same object. Compare text with equals()'],
  [[...JVM, 'csharp', 'dart', 'swift'], /catch\s*(?:\([^)]{0,400}\)|\w+)?\s*\{\s*\}/, 'swallowed-error', 'confirmed'],
  [['csharp'], /\b(?:BinaryFormatter|SoapFormatter|NetDataContractSerializer|LosFormatter)\b\s*\(/, 'unsafe-deserialization', 'likely', 'This reader can run code hidden in the data'],
  [['csharp'], /TypeNameHandling\.(?:All|Auto|Objects)/, 'unsafe-deserialization', 'potential', 'TypeNameHandling lets the data choose which class is created'],
  [['csharp'], /\b(?:MD5|SHA1)(?:Managed|CryptoServiceProvider)?\.(?:Create|HashData)\(|new\s+(?:MD5|SHA1)\w*\(/, 'weak-hash', 'potential', 'Uses MD5 or SHA-1'],
  [['csharp'], /ServerCertificate(?:Custom)?ValidationCallback\s*\+?=\s*(?:\([^)]*\)|delegate)[^;]*true|DangerousAcceptAnyServerCertificateValidator/, 'tls-check-off', 'confirmed'],
  [['csharp'], /\.AllowAnyOrigin\(\)/, 'cors-any-site', 'confirmed'],
  [['csharp'], /SetIsOriginAllowed\([^)]*=>\s*true\)[\s\S]{0,160}AllowCredentials/, 'cors-any-site-login', 'confirmed'],
  [['csharp'], /Html\.Raw\((?!\s*["'])/, 'html-from-variable', 'potential', 'Html.Raw() does not clean the value'],
  [['go'], /InsecureSkipVerify\s*:\s*true/, 'tls-check-off', 'confirmed'],
  [['go'], /\b(?:md5|sha1)\.(?:New|Sum)\w*\(/, 'weak-hash', 'potential', 'Uses MD5 or SHA-1'],
  [['go'], /template\.(?:HTML|JS|URL)\(\s*[a-z]/, 'html-from-variable', 'potential', 'template.HTML() switches off cleaning'],
  [['go'], /Access-Control-Allow-Origin"\s*,\s*"\*"|AllowAllOrigins\s*[:=]+\s*true|AllowOrigins\s*:\s*\[\]string\{\s*"\*"/, 'cors-any-site', 'confirmed'],
  [['go'], /if\s+err\s*!=\s*nil\s*\{\s*\}|^[ \t]*_\s*=\s*err\s*$/m, 'swallowed-error', 'confirmed'],
  [['go'], /\bhttp\.(?:Get|Post)\(/, 'request-no-timeout', 'likely', 'The default Go client never gives up. Use http.Client{Timeout: …}'],
  [['ruby'], /skip_before_action\s+:verify_authenticity_token/, 'csrf-off', 'likely'], // with: :null_session is fine: a request without the code counts as logged out.
  [['ruby'], /\b(?:YAML|Psych)\.(?:load|unsafe_load)\(|Marshal\.(?:load|restore)\(/, 'unsafe-deserialization', 'potential', 'Use YAML.safe_load or JSON'],
  [['ruby'], /\bparams(?:\.require\([^)]*\))?\.permit!/, 'mass-assignment', 'confirmed', 'permit! accepts every field'],
  [['ruby'], /\.(?:create|update|new|update_attributes)!?\(\s*params(?:\[[^\]]*\])?\s*\)/, 'mass-assignment', 'likely', 'All parameters are passed on'],
  [['ruby'], /(?<!["']|\.to_json|\.inspect)\.html_safe\b|\braw\((?!\s*["'])/, 'html-from-variable', 'potential', 'html_safe switches off cleaning'],
  [['ruby'], /redirect_to\s*\(?\s*params\[/, 'open-redirect', 'likely', 'params decide where visitors are sent'],
  [['ruby'], /\beval\s*\(?\s*params|\.(?:constantize|send)\s*\(?\s*params|params\[[^\]]*\]\.constantize/, 'code-from-input', 'likely', 'params decide which code runs'],
  [['ruby'], /verify_mode\s*=\s*OpenSSL::SSL::VERIFY_NONE/, 'tls-check-off', 'confirmed'],
  [['ruby'], /\brescue\s*(?:=>\s*\w+)?\s*\n\s*(?:nil\s*\n\s*)?end/, 'swallowed-error', 'confirmed'],
  [['dart'], /badCertificateCallback\s*=\s*\([^)]*\)\s*(?:=>\s*true|\{\s*return\s+true)/, 'tls-check-off', 'confirmed'],
  [['swift'], /\btry!\s/, 'will-crash', 'potential', 'try! stops the app when something goes wrong'],
  [['dart', 'swift', 'kotlin', 'java'], /["']https?:\/\/(?:localhost|10\.0\.2\.2|127\.0\.0\.1)[:/][^"']*["']/, 'hardcoded-localhost', 'potential', 'This address only works on your own computer'],
];

export default {
  id: 'code-other',
  surface: 'Java, C#, Go, Ruby and other code',
  fields: ['security', 'reliability', 'quality'],
  notApplicable: 'The app has no code in these languages.',
  applies: (project) => project.files.some((f) => LANGS.includes(f.lang) || isServerPage(f)),

  async run({ project, report, note }) {
    const files = project.files.filter((f) => LANGS.includes(f.lang));
    const app = readApp(project);
    const { seen, isWhole } = app.infos.length ? checkFlow(app, report) : { seen: new Set(), isWhole: true };
    if (!isWhole) note('The app has a lot of Java, Kotlin, C#, Go or Ruby code. There was no time to follow what visitors send through all of it, so something may have been missed there.', { incomplete: true });
    for (const file of [...files, ...app.infos.map((i) => i.file).filter((f) => f.isPage)]) if (!file.isTest) app.guard.run(file.path, () => checkFile(file, seen, report));
    app.guard.tell(note);
    const fewer = [...new Set(files.filter((f) => !FLOW_LANGS.includes(f.lang)).map((f) => NAMES[f.lang]))];
    if (fewer.length) note(`${fewer.join(', ')} code gets fewer checks than the other languages. It is searched for well-known risky patterns.`);
  },
};

// What the closer look already reported on a line, in other words.
const SAME = { 'html-from-variable': 'xss-from-input', 'unsafe-deserialization': 'unsafe-deserialization', 'weak-hash': 'fast-password-hash' };

function checkFile(file, seen, report) {
  const code = withoutComments(file.text, file.lang);
  const hit = (rule, index, certainty, note, secrets) => {
    const line = file.lineAt(index);
    if (!seen.has(`${rule}|${file.path}|${line}`) && !seen.has(`${SAME[rule]}|${file.path}|${line}`)) report({ rule, file: file.path, line, certainty, note, secrets });
  };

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

  if (!FLOW_LANGS.includes(file.lang)) checkQueries(file, code, hit);

  if (/DocumentBuilderFactory\.newInstance|SAXParserFactory\.newInstance|XMLInputFactory\.new/.test(code) && !/disallow-doctype-decl|SUPPORT_DTD|ACCESS_EXTERNAL_DTD|FEATURE_SECURE_PROCESSING/.test(code)) hit('xxe', code.search(/DocumentBuilderFactory\.newInstance|SAXParserFactory\.newInstance|XMLInputFactory\.new/), 'likely', 'External entities are not switched off');
  if (file.lang === 'csharp' && /UseDeveloperExceptionPage\(\)/.test(code) && !/IsDevelopment\(\)/.test(code)) hit('error-details-leak', code.search(/UseDeveloperExceptionPage/), 'confirmed', 'The developer error page is always on');

  // new Cookie("role", role), Cookies.Append("UserId", id), http.Cookie{Name: "user", Value: name}, cookies[:user_id] = id
  for (const m of code.matchAll(/\bnew\s+(?:Http)?Cookie\(\s*"([\w-]+)"\s*,\s*([^;\n]+)|\bCookies\.Append\(\s*"([\w-]+)"\s*,\s*([^;\n]+)|\bhttp\.Cookie\{[^{}]{0,400}?Name:\s*"([\w-]+)"[^{}]{0,400}?Value:\s*([^,}\n]+)|(?<![.\w])cookies(?:\.permanent)?\[[:'"](\w+)['"]?\]\s*=(?!=)\s*([^\n]+)/g)) {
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
  for (const m of code.matchAll(/^[ \t]*(?:TODO|unimplemented!|throw new NotImplementedException)\(/gm)) hit('todo-notes', m.index, 'confirmed', 'Not written yet');
}

// Queries that are put together from text, such as "SELECT … WHERE id = $id" in Dart.
function checkQueries(file, code, hit) {
  for (const { index, end, value: text } of textsIn(code, file.lang === 'dart' ? ['"""', "'''", '"', "'"] : ['"""', '"'])) {
    if (!SQL.test(text) || !SQL_CASE.test(text)) continue;
    const holes = [];
    const inside = { dart: /\$\{?([\w.]+)\}?/g, scala: /\$\{?([\w.]+)\}?/g, swift: /\\\(([^()]+)\)/g }[file.lang];
    if (inside) for (const h of text.matchAll(inside)) holes.push({ expression: h[1], before: text.slice(0, h.index) });
    const joined = /^\s*\+\s*([\w.()[\]":]+)/.exec(code.slice(end, end + 200));
    if (joined) holes.push({ expression: joined[1], before: text });
    const weak = holes.find((h) => VALUE_SPOT.test(h.before) && !/^[A-Z][A-Z0-9_.]+$/.test(h.expression));
    if (weak) hit('sql-string-building', index, /['"]%?\s*$/.test(weak.before) ? 'likely' : 'potential', `${brief(weak.expression)} is joined into the query`);
  }
}
