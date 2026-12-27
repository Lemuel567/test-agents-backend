// Java, Kotlin, C#, Go, Ruby, Dart, Swift, Rust and Scala: well-known risky patterns. The first five are also followed value by value.
import { checkFlow, FLOW_LANGS, readApp } from '../code/index.js';
import { isServerPage } from '../code/server-pages.js';
import { fixedDefault } from '../project/framework-settings.js';
import { looksLikeSecret, SECRET_FIELD, unsignedCookie } from '../secret-shapes.js';
import { fixedLogins } from './fixed-login.js';
import { brief, closing, SECRET_WORD, SQL, SQL_CASE, textsIn, VALUE_SPOT, withoutComments } from './reading.js';

const NAMES = { java: 'Java', kotlin: 'Kotlin', csharp: 'C#', go: 'Go', ruby: 'Ruby', dart: 'Dart', swift: 'Swift', rust: 'Rust', scala: 'Scala', c: 'C/C++' };
const LANGS = Object.keys(NAMES);
const JVM = ['java', 'kotlin', 'scala'];

// [languages, pattern, rule, certainty, note]
const PATTERNS = [
  [JVM, /new\s+ObjectInputStream\s*\(|ObjectInputStream\(/, 'unsafe-deserialization', 'potential', 'ObjectInputStream can run code hidden in the data'],
  [JVM, /MessageDigest\.getInstance\(\s*"(?:MD5|SHA-?1)"/, 'weak-hash', 'potential', 'Uses MD5 or SHA-1'],
  [JVM, /Cipher\.getInstance\(\s*"(?:(?:DES|DESede|RC2|RC4|ARCFOUR|Blowfish)\b[^"]*|AES|(?!RSA\b)\w+\/ECB\/\w+)"|\b(?:KeyGenerator|SecretKeyFactory)\.getInstance\(\s*"(?:DES|DESede|RC2|RC4|ARCFOUR|Blowfish)"/i, 'weak-encryption', 'confirmed', 'Uses DES, RC4 or ECB mode. "AES" alone also means ECB'],
  [['csharp'], /\b(?:DES|TripleDES|RC2)\w*\.Create\(|new\s+(?:DES|TripleDES|RC2)\w*\(|CipherMode\.ECB\b/, 'weak-encryption', 'confirmed', 'Uses DES, RC2 or ECB mode'],
  [['go'], /\bdes\.New(?:TripleDES)?Cipher\(|\brc4\.NewCipher\(/, 'weak-encryption', 'confirmed', 'Uses DES or RC4'],
  [['ruby'], /OpenSSL::Cipher(?:::\w+)?\.new\(\s*['"](?:(?:des|rc2|rc4|bf|cast)\b[^'"]*|[^'"]*-ecb)['"]/i, 'weak-encryption', 'confirmed', 'Uses an old cipher or ECB mode'],
  [['swift'], /\bkCCAlgorithm(?:DES|3DES|RC4|RC2|CAST|Blowfish)\b|\bkCCOptionECBMode\b/, 'weak-encryption', 'confirmed', 'Uses an old cipher or ECB mode'],
  [['dart'], /\bAESMode\.ecb\b/, 'weak-encryption', 'confirmed', 'Uses ECB mode'],
  [JVM, /\.csrf\(\)\s*\.disable\(\)|csrf\s*\(?\s*(?:AbstractHttpConfigurer::disable|\{\s*(?:it\.)?disable\(\)|\w+\s*->\s*\w+\.disable\(\))/, 'csrf-off', 'potential', 'Fine for an API that uses tokens instead of cookies'],
  [JVM, /@CrossOrigin\s*(?:$|\(\s*(?:(?:origins|value)\s*=\s*)?[[{]?\s*"\*")|\b(?:setAllowedOrigins|allowedOrigins)\s*[(=]\s*(?:(?:(?:List|Set|Arrays|Collections)\.\w{2,20}|listOf|setOf|mutableListOf)\(\s*)?"\*"|addAllowedOrigin\(\s*"\*"/m, 'cors-any-site', 'confirmed'],
  [['kotlin'], /^[ \t]*anyHost\(\)/m, 'cors-any-site', 'confirmed'],
  [JVM, /(?:allowedOriginPatterns|setAllowedOriginPatterns|addAllowedOriginPattern)\s*[(=]\s*(?:(?:(?:List|Set|Arrays|Collections)\.\w{2,20}|listOf|setOf)\(\s*)?"\*"[\s\S]{0,300}?[aA]llowCredentials\s*[(=]\s*true/, 'cors-any-site-login', 'confirmed'],
  [JVM, /setHostnameVerifier\([^)]*->\s*true|ALLOW_ALL_HOSTNAME_VERIFIER|NoopHostnameVerifier|checkServerTrusted\([^)]*\)[^{;]*\{\s*\}/, 'tls-check-off', 'confirmed'],
  [['java'], /\b\w+(?:\.\w+\(\))?\s*(?:==|!=)\s*"[^"]*"|"[^"]+"\s*(?:==|!=)\s*\w+/, 'broken-logic', 'confirmed', 'In Java, == checks for the same object. Compare text with equals()'],
  [[...JVM, 'csharp', 'dart', 'swift'], /catch\s*(?:\([^)]{0,400}\)|\w+)?\s*\{\s*\}/, 'swallowed-error', 'confirmed'],
  [['csharp'], /\b(?:BinaryFormatter|SoapFormatter|NetDataContractSerializer|LosFormatter)\b\s*\(/, 'unsafe-deserialization', 'likely', 'This reader can run code hidden in the data'],
  [['csharp'], /TypeNameHandling\.(?:All|Auto|Objects)/, 'unsafe-deserialization', 'potential', 'TypeNameHandling lets the data choose which class is created'],
  [['csharp'], /\b(?:MD5|SHA1)(?:Managed|CryptoServiceProvider)?\.(?:Create|HashData)\(|new\s+(?:MD5|SHA1)\w*\(/, 'weak-hash', 'potential', 'Uses MD5 or SHA-1'],
  [['csharp'], /ServerCertificate(?:Custom)?ValidationCallback\s*\+?=\s*(?:\([^)]*\)|delegate)[^;]*true|DangerousAcceptAnyServerCertificateValidator/, 'tls-check-off', 'confirmed'],
  [['csharp'], /\.AllowAnyOrigin\(\)|\.WithOrigins\(\s*"\*"/, 'cors-any-site', 'confirmed'],
  [['csharp'], /SetIsOriginAllowed\([^)]*=>\s*true\)[\s\S]{0,160}AllowCredentials/, 'cors-any-site-login', 'confirmed'],
  [['csharp'], /\[IgnoreAntiforgeryToken\b[^\]\n]{0,60}\](?!(?:\s*\[[^\]\n]{0,200}\])*\s*public\s+class\s+ErrorModel\b)/, 'csrf-off', 'potential', 'Fine for an API that uses tokens instead of cookies'],
  [['csharp'], /\bXmlResolver\s*=\s*new\s+(?:System\.Xml\.)?Xml(?:Url|Preloaded)Resolver\b/, 'xxe', 'likely', 'XmlUrlResolver fetches the files that the XML asks for'],
  [['csharp'], /Html\.Raw\((?!\s*["'])/, 'html-from-variable', 'potential', 'Html.Raw() does not clean the value'],
  [['go'], /InsecureSkipVerify\s*:\s*true/, 'tls-check-off', 'confirmed'],
  [['go'], /\b(?:md5|sha1)\.(?:New|Sum)\w*\(/, 'weak-hash', 'potential', 'Uses MD5 or SHA-1'],
  [['go'], /template\.(?:HTML|JS|URL)\(\s*[a-z]/, 'html-from-variable', 'potential', 'template.HTML() switches off cleaning'],
  [['go'], /Access-Control-Allow-Origin"\s*,\s*"\*"|AllowAllOrigins\s*[:=]+\s*true|Allow(?:ed)?Origins\s*:\s*(?:\[\]string\{\s*)?"\*"|\bcors\.(?:Default|AllowAll)\(\)/, 'cors-any-site', 'confirmed'],
  [['go'], /if\s+err\s*!=\s*nil\s*\{\s*\}|^[ \t]*_\s*=\s*err\s*$/m, 'swallowed-error', 'confirmed'],
  [['go'], /\bhttp\.(?:Get|Post)\(/, 'request-no-timeout', 'likely', 'The default Go client never gives up. Use http.Client{Timeout: …}'],
  [['ruby'], /skip_before_action\s+:verify_authenticity_token/, 'csrf-off', 'likely'], // with: :null_session is fine: a request without the code counts as logged out.
  [['ruby'], /\b(?:config|c|cfg|opts?|options)\.(?:\w+\.){0,4}(?:noent|dtdload)\b|\bNokogiri::XML::ParseOptions::(?:NOENT|DTDLOAD)\b|\bdefault_substitute_entities\s*=\s*true|Nokogiri::XML(?:\.parse)?\([^\n]{0,200}\)\s*(?:\{|do)\s*\|\w+\|[^\n]{0,80}\.noent\b/, 'xxe', 'likely', 'Links to other files inside the XML are followed'],
  [['ruby'], /^[ \t]*origins\s*\(?\s*['"]\*['"]/m, 'cors-any-site', 'confirmed'],
  [['ruby'], /\b(?:YAML|Psych)\.(?:load|unsafe_load)\(|Marshal\.(?:load|restore)\(/, 'unsafe-deserialization', 'potential', 'Use YAML.safe_load or JSON'],
  [['ruby'], /\bparams(?:\.require\([^)]*\))?\.permit!/, 'mass-assignment', 'confirmed', 'permit! accepts every field'],
  [['ruby'], /\.(?:create|update|new|update_attributes)!?\(\s*params(?:\[[^\]]*\])?\s*\)/, 'mass-assignment', 'likely', 'All parameters are passed on'],
  [['ruby'], /(?<!["']|\.to_json|\.inspect)\.html_safe\b|\braw\((?!\s*["'])/, 'html-from-variable', 'potential', 'html_safe switches off cleaning'],
  [['ruby'], /redirect_to\s*\(?\s*params\[/, 'open-redirect', 'likely', 'params decide where visitors are sent'],
  [['ruby'], /\beval\s*\(?\s*params|\.(?:constantize|send)\s*\(?\s*params|params\[[^\]\n]{0,80}\]\.constantize/, 'code-from-input', 'likely', 'params decide which code runs'],
  [['ruby'], /verify_mode\s*=\s*OpenSSL::SSL::VERIFY_NONE/, 'tls-check-off', 'confirmed'],
  [['ruby'], /\brescue\s*(?:=>\s*\w+)?\s*\n\s*(?:nil\s*\n\s*)?end/, 'swallowed-error', 'confirmed'],
  [['dart'], /badCertificateCallback\s*=\s*\([^)]*\)\s*(?:=>\s*true|\{\s*return\s+true)/, 'tls-check-off', 'confirmed'],
  [['swift'], /\btry!\s/, 'will-crash', 'potential', 'try! stops the app when something goes wrong'],
  [['scala'], /\b(?:sql|sqlu|fr)"(?:""|[^"\n])*#\$/, 'sql-string-building', 'likely', '#$ puts the value into the query as it is. $ alone is safe'],
  [['scala'], /\b(?:Process|Seq)\s*\(\s*s"[^"\n]*\$|\bs"[^"\n]*\$[^"\n]*"\s*\.?!!?(?!=)/, 'command-string-building', 'potential', 'A value is part of the command'],
  [['rust'], /\bdanger_accept_invalid_(?:certs|hostnames)\s*\(\s*true|\bSslVerifyMode::NONE\b/, 'tls-check-off', 'confirmed'],
  [['rust'], /\bmd5::compute\s*\(|\b(?:Md5|Sha1)::(?:new|digest)\s*\(/, 'weak-hash', 'potential', 'Uses MD5 or SHA-1'],
  [['rust'], /\bCorsLayer::very_permissive\s*\(/, 'cors-any-site-login', 'confirmed'],
  [['rust'], /\bCors(?:Layer)?::permissive\s*\(|\.allow_origin\s*\(\s*Any\s*\)|\.allow_any_origin\s*\(/, 'cors-any-site', 'confirmed'],
  [['rust'], /\bHtml\s*\(\s*format!\s*\(|\bPreEscaped\s*\(\s*(?!\s*["r])|\.content_type\(\s*"text\/html[^"]*"\s*\)\s*\.body\s*\(\s*format!/, 'html-from-variable', 'potential', 'The values are not cleaned before they go into the page'],
  [['rust'], /\bCommand::new\s*\(\s*"(?:\/bin\/)?(?:sh|bash|cmd)"\s*\)[^;]{0,200}\bformat!/, 'command-string-building', 'potential', 'A value is part of the command'],
  [['rust'], /^[ \t]*todo!\s*\(/m, 'todo-notes', 'confirmed', 'Not written yet. The program stops here'],
  [['c'], /(?<![\w.>:])gets\s*\(/, 'unlimited-copy', 'confirmed', 'gets() never checks how much it reads. Use fgets()'],
  [['c'], /(?<![\w.>:])(?:f|s)?scanf\s*\([^;"\n]{0,200}"(?:[^"\n%]|%(?!s|\[)){0,300}%(?:s|\[)/, 'unlimited-copy', 'likely', 'Put the size in, such as %15s'],
  [['c'], /(?<![\w.>:])str(?:cpy|cat)\s*\([^;,"]{1,200},\s*(?!\s*["'])[^;")]/, 'unlimited-copy', 'potential', 'Check that the text fits first, or use a function that takes the size'],
  [['c'], /(?<![\w.>:])v?sprintf\s*\([^;,"]{1,200},\s*"[^"\n]*%s/, 'unlimited-copy', 'potential', 'Use snprintf(), which takes the size'],
  [['c'], /(?<![\w.>:])strn(?:cpy|cat)\s*\([^;,]{1,200},\s*([^;,\s][^;,]{0,200}?)\s*,\s*strlen\s*\(\s*\1\s*\)/, 'unlimited-copy', 'likely', 'The limit has to be the size of the target, not of the source'],
  [['c'], /(?<![\w.>:])(?:printf\s*\(|(?:fprintf|syslog)\s*\([^;,"()]{1,60},|sprintf\s*\([^;,"()]{1,60},|snprintf\s*\([^;,"()]{1,60},[^;,"]{1,60},)\s*(?=[a-z_]\w*(?:\[\w*\])?\s*\))(?!\s*(?:fmt|format)\b)/, 'format-from-variable', 'likely', 'Write printf("%s", value) instead'],
  [['c'], /(?<![\w.>:])(?:system|popen)\s*\(\s*(?=[a-z_]\w*(?:\.c_str\(\))?\s*[,)])/, 'command-string-building', 'potential', 'The command is not a fixed text'],
  [['c'], /\bCURLOPT_SSL_VERIFY(?:PEER|HOST)\s*,\s*(?:0L?|false|FALSE)\b|\bSSL_(?:CTX_)?set_verify\s*\([^;,]{1,60},\s*SSL_VERIFY_NONE\b/, 'tls-check-off', 'confirmed'],
  [['c'], /\b(?:MD5|SHA1)(?:_Init)?\s*\(|\bEVP_(?:md5|sha1)\s*\(|\bQCryptographicHash::(?:Md5|Sha1)\b/, 'weak-hash', 'potential', 'Uses MD5 or SHA-1'],
  [['c'], /\bEVP_(?:des|rc2|rc4|bf)\w*\s*\(|\bEVP_\w+_ecb\s*\(|\bDES_(?:ecb|ncbc|cbc)_encrypt\s*\(/, 'weak-encryption', 'confirmed', 'Uses an old cipher or ECB mode'],
  [['c'], /\bcatch\s*\([^)]{0,200}\)\s*\{\s*\}/, 'swallowed-error', 'confirmed'],
  [['dart', 'swift', 'kotlin', 'java'], /["']https?:\/\/(?:localhost|10\.0\.2\.2|127\.0\.0\.1)[:/][^"']*["']/, 'hardcoded-localhost', 'potential', 'This address only works on your own computer'],
];

export default {
  id: 'code-other',
  isEssential: true,
  surface: 'Java, C#, Go, Ruby and other code',
  fields: ['security', 'reliability', 'quality'],
  notApplicable: 'The app has no code in these languages.',
  applies: (project) => project.files.some((f) => LANGS.includes(f.lang) || isServerPage(f)),

  async run({ project, report, note }) {
    const files = project.files.filter((f) => LANGS.includes(f.lang));
    const app = readApp(project);
    const { seen, isWhole } = app.infos.length ? checkFlow(app, report) : { seen: new Set(), isWhole: true };
    if (!isWhole) note('The app has a lot of Java, Kotlin, C#, Go or Ruby code. There was no time to follow what visitors send through all of it, so something may have been missed there.', { incomplete: true });
    for (const file of [...files, ...app.infos.map((i) => i.file).filter((f) => f.isPage)]) if (!file.isTest) app.guard.run(file.path, () => checkFile(file, seen, report, project));
    app.guard.tell(note);
    const fewer = [...new Set(files.filter((f) => /^(dart|swift)$/.test(f.lang)).map((f) => NAMES[f.lang]))];
    if (fewer.length) note(`${fewer.join(' and ')} code gets fewer checks than the other languages. Input from users is not followed through it.`, { incomplete: true });
  },
};

// Access-Control-Allow-Origin with "*", or with the address of whoever asks.
function checkOrigins(code, hit) {
  for (const m of code.matchAll(/["']Access-Control-Allow-Origin["']\]?\s*(?:,|=>?|:)\s*([^;\n]{1,160})/gi)) {
    if (/^["']\*["']/.test(m[1])) {
      hit('cors-any-site', m.index, 'confirmed');
      continue;
    }
    const own = /^(\w+)\s*\)?\s*$/.exec(m[1])?.[1];
    const value = own ? new RegExp(`\\b${own}\\s*:?=\\s*([^;\\n]{1,200})`).exec(code)?.[1] ?? '' : m[1];
    if (!/["']Origin["']|HTTP_ORIGIN|\brequest\.origin\b|\bHeaders\.Origin\b/i.test(value)) continue;
    const around = code.slice(Math.max(0, m.index - 1500), m.index + 300);
    if (/contains|include\?|equals|match|ends_?with|starts_?with|HasSuffix|HasPrefix|allowed(?!-)|whitelist|\borigin\s*[!=]=\s*["'\w]*(?<!null|nil|"")(?=\W)/i.test(around.replace(/Access-Control-Allow-\w+/gi, ''))) continue;
    if (/\bif\s*\(?(?!\s*!)[^{};]{0,120}?(?:is_?dev|dev_?mode|development|is_?local|debug)[^{};]{0,120}\{[^{}]*$/i.test(code.slice(Math.max(0, m.index - 600), m.index))) continue; // Only on the computer of a developer
    const withLogin = /Access-Control-Allow-Credentials["']\]?\s*(?:,|=>?|:)\s*["']?true/i.test(code);
    hit(withLogin ? 'cors-any-site-login' : 'cors-any-site', m.index, 'confirmed', 'Every website that asks is allowed');
  }
}

// Java and Go wait for an answer as long as it takes, unless the code says otherwise.
function checkWaits(file, code, project, hit) {
  const first = (pattern, note) => {
    const m = pattern.exec(code);
    if (m) hit('request-no-timeout', m.index, 'likely', note);
  };
  if (/^(?:java|kotlin)$/.test(file.lang)) {
    if (!/[tT]imeout|JarURLConnection/.test(code)) first(/\.openConnection\(\s*\w*\s*\)/, 'Call setConnectTimeout() and setReadTimeout() on the connection');
    if (!/\.timeout\(/.test(code)) first(/\bHttpRequest\.newBuilder\(/, 'Call timeout() on the request');
    if (!project.ask('java sets timeouts', (text) => /[tT]imeout\w*\(|RequestFactory/.test(text))) first(/\bnew\s+RestTemplate\(\s*\)|(?<![\w.])(?<!\bnew\s)RestTemplate\(\s*\)/, 'RestTemplate waits as long as it takes. Set a connect and a read timeout');
  }
  if (file.lang === 'go' && !/WithTimeout|WithDeadline/.test(code)) {
    first(/\bhttp\.Client\{(?![^{}]{0,400}\bTimeout\b)[^{}]{0,400}\}/, 'http.Client has no Timeout');
    first(/\bhttp\.DefaultClient\.(?:Do|Get|Post|Head)\(/, 'The default Go client never gives up. Use http.Client{Timeout: …}');
  }
}

// What the closer look already reported on a line, in other words.
const SAME = { 'html-from-variable': 'xss-from-input', 'unsafe-deserialization': 'unsafe-deserialization', 'weak-hash': 'fast-password-hash' };

// Report.new(params[:period]) gets one word, where User.new(params[:user]) gets a whole form.
function isOneValue(call, before, project) {
  const key = /params\[\s*:?["']?(\w+)/.exec(call)?.[1];
  const on = /(?<![\w.])((?:[A-Z]\w*::)*[A-Z]\w*)$/.exec(before.slice(-200))?.[1].split('::').at(-1);
  if (!key || !on || key === on.replace(/([a-z\d])([A-Z])/g, '$1_$2').toLowerCase()) return false;
  return !project.ask(`ruby model ${on}`, (text) => new RegExp(`\\bclass\\s+(?:\\w+::)*${on}\\s*<\\s*(?:ApplicationRecord|ActiveRecord::Base|\\w*Record)\\b`).test(text));
}

// XML that belongs to the app: parse(new ClassPathResource("a.xml").getInputStream()), parse(new File("a.xml"))
const OWN_XML = /\bClassPathResource\s*\(|\bgetResource(?:AsStream)?\s*\(|\bnew\s+File\s*\(\s*"[^"]*"\s*\)|\bPaths?\.(?:get|of)\s*\(\s*"[^"]*"\s*\)/;
// Where XML is read without switching off entities, which can pull in other files. One method can be safe and the next one not.
const XML_READER = /\b(?:DocumentBuilderFactory|SAXParserFactory)\s*\.\s*newInstance|\bXMLInputFactory\s*\.\s*new\w+|\bXMLReaderFactory\s*\.\s*createXMLReader|\bnew\s+(?:SAXReader|SAXBuilder)\s*\(\s*\)/g;
const XML_CLOSED = /disallow-doctype-decl["']\s*,(?!\s*false)|(?<=^|\W)(?:DISALLOW_DOCTYPE\w*|SUPPORT_DTD|ACCESS_EXTERNAL_DTD|FEATURE_SECURE_PROCESSING|IS_SUPPORTING_EXTERNAL_ENTITIES)\b|external-general-entities["']\s*,\s*false|setEntityResolver/i;

function openXmlReaders(code) {
  const out = [];
  for (const m of code.matchAll(XML_READER)) {
    const part = methodAround(code, m.index);
    const name = /(\w+)\s*=\s*(?:\([\w.]+\)\s*)?$/.exec(code.slice(Math.max(0, m.index - 80), m.index))?.[1];
    if (XML_CLOSED.test(part ?? code) || readsOwnFile(part ?? code) || (part && readsOwnFile(code))) continue;
    // Made safe by another method: secure(factory). Or handed on, so that the settings are somewhere else in the file.
    const isHandedOn = !part || !name || new RegExp(`(?<!\\.)\\b\\w+\\(\\s*${name}\\s*[,)]|\\breturn\\s+${name}\\b|\\bthis\\.${name}\\s*=`).test(part);
    if (isHandedOn && XML_CLOSED.test(code)) continue;
    out.push(m.index);
    if (out.length === 8) break;
  }
  return out;
}

// The method that a place stands in, or null for a field of the class.
function methodAround(code, at) {
  let depth = 0;
  for (let i = at; i > Math.max(0, at - 20_000); i--) {
    if (code[i] === '}') depth++;
    else if (code[i] !== '{') continue;
    else if (depth) depth--;
    else {
      const before = code.slice(Math.max(0, i - 300), i);
      if (!/\)\s*(?:throws\s+[\w.,\s]+|:\s*[\w<>?.]+\s*)?$/.test(before) || /\b(?:if|for|while|switch|catch|synchronized)\s*\((?:[^()]|\([^()]*\))*\)\s*$/.test(before)) continue;
      const end = closing(code, i);
      return end > at ? code.slice(i, end) : null;
    }
  }
  return null;
}

function readsOwnFile(code) {
  const isOwn = (value, depth = 0) => {
    if (OWN_XML.test(value)) return true;
    const name = /^\s*(?:new\s+\w+\s*\(\s*)?(\w+)/.exec(value)?.[1];
    const set = name && depth < 3 ? new RegExp(`\\b${name}\\s*=\\s*([^;]{1,300});`).exec(code)?.[1] : null;
    return Boolean(set) && isOwn(set, depth + 1);
  };
  const read = [...code.matchAll(/\.(?:parse|createXML(?:Stream|Event)Reader)\s*\(([^;]{1,300}?)\)\s*;/g)];
  return read.length > 0 && read.every((m) => isOwn(m[1]));
}

// The code next to a place, up to the ends of the functions before and after it
function functionAround(code, at) {
  const before = code.slice(Math.max(0, at - 300), at);
  const after = code.slice(at, at + 300);
  const end = after.search(/\n {0,4}\t?\}[ \t]*\r?\n/);
  return before.slice(Math.max(0, before.search(/\n {0,4}\t?\}[ \t]*\r?\n(?![\s\S]*\n {0,4}\t?\}[ \t]*\r?\n)/))) + (end < 0 ? after : after.slice(0, end));
}

function checkFile(file, seen, report, project) {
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
      if (rule === 'mass-assignment' && isOneValue(m[0], code.slice(Math.max(0, m.index - 60), m.index), project)) continue;
      if (rule === 'swallowed-error' && /\/\/|\/\*|(?:^|\s)#/.test(file.text.slice(m.index, m.index + m[0].length))) continue; // Someone wrote down why nothing happens here.
      const near = rule === 'weak-hash' ? functionAround(code, m.index) : '';
      if (/passw/i.test(near) && !/["'](?:session|token|reset|verify|activate|cookie)\b/i.test(near)) hit('fast-password-hash', m.index, 'likely');
      else if (!(rule === 'weak-hash' && /etag|cache|checksum|gravatar/i.test(code.slice(Math.max(0, m.index - 200), m.index + 200)))) hit(rule, m.index, certainty, note);
      if (++count >= 40) break;
    }
  }

  // text/template has the same functions as html/template, but it writes every value as it is.
  const plain = file.lang === 'go' && !/"html\/template"|text\/(?:plain|css|xml|javascript)|application\/\w/.test(code) ? /"text\/template"/.exec(code) : null;
  if (plain && /\.Execute(?:Template)?\(\s*(?:w|rw|res|resp|writer|(?:c|ctx|gc)\.(?:Writer|Response\(\)(?:\.Writer)?))\s*,/.test(code)) report({ rule: 'html-from-variable', file: file.path, line: file.lineAt(plain.index), certainty: 'likely', note: 'text/template shows every value as it is', example: 'import "html/template"' });

  if (!FLOW_LANGS.includes(file.lang)) {
    checkQueries(file, code, hit);
    for (const { index, value, certainty } of fixedLogins(code)) hit('hardcoded-login', index, certainty, undefined, [value]);
  }
  checkOrigins(code, hit);
  checkWaits(file, code, project, hit);

  // The XML readers of Android load nothing from outside.
  if (JVM.includes(file.lang) && !project.ask('an app for Android, without a server', (all) => project.files.some((f) => f.name === 'AndroidManifest.xml') && !/org\.springframework|\bservlet\.http|\bws\.rs\b|io\.ktor\.server/.test(all))) for (const index of openXmlReaders(code)) hit('xxe', index, 'likely', 'External entities are not switched off');
  if (file.lang === 'csharp' && /UseDeveloperExceptionPage\(\)/.test(code) && !/IsDevelopment\(\)/.test(code)) hit('error-details-leak', code.search(/UseDeveloperExceptionPage/), 'confirmed', 'The developer error page is always on');

  // new Cookie("role", role), Cookies.Append("UserId", id), http.Cookie{Name: "user", Value: name}, cookies[:user_id] = id
  for (const m of code.matchAll(/\bnew\s+(?:Http)?Cookie\(\s*"([\w-]+)"\s*,\s*([^;\n]+)|\bCookies\.Append\(\s*"([\w-]+)"\s*,\s*([^;\n]+)|\bhttp\.Cookie\{[^{}]{0,400}?Name:\s*"([\w-]+)"[^{}]{0,400}?Value:\s*([^,}\n]+)|(?<![.\w])cookies(?:\.permanent)?\[[:'"](\w+)['"]?\]\s*=(?!=)\s*([^\n]+)/g)) {
    const [name, value] = m.slice(1).filter(Boolean);
    if (value && !/^(""|''|null\b|nil\b)/.test(value.trim()) && unsignedCookie(name, value)) hit('login-cookie-not-signed', m.index, 'potential', `The "${name}" cookie can be changed in the browser`);
  }

  if (/^(java|kotlin)$/.test(file.lang)) for (const m of code.matchAll(/@Value\s*\(\s*(?:value\s*=\s*)?"(\\?\$\{[^"\n]{3,200}\})"/g)) {
    const fixed = fixedDefault(m[1].replace(/^\\/, ''));
    if (fixed) hit('default-secret', m.index, 'confirmed', `Used when ${fixed.name} is missing`, [fixed.value]);
  }

  // Secrets and codes in assignments.
  const assign = /\b(\w+)\s*(?::\s*[\w?<>]+\s*)?(?:=|:=|:)\s*@?(["'])([^"'\n]{4,200})\2/g;
  for (const m of code.matchAll(assign)) if (SECRET_FIELD.test(m[1]) && !SECRET_WORD.test(m[3]) && looksLikeSecret(m[3], m[1])) hit('hardcoded-secret', m.index, 'likely', `The value of "${m[1]}" is written out`, [m[3]]);
  const random = { c: /\brand\(\)/, dart: /\bRandom\(\)/ }[file.lang]; // The other languages: see code/random.js
  if (random) {
    // Random random = new Random();  …  int otp = random.nextInt(900000)
    const made = file.lang === 'dart' ? [...code.matchAll(/(?<![\w.])(\w+)\s*(?::\s*Random\s*)?=\s*(?:new\s+)?Random\(\s*\)/g)].map((m) => m[1]) : [];
    const isRandom = (value) => random.test(value) || made.some((name) => new RegExp(`(?<![\\w.])${name}\\.[nN]ext`).test(value));
    for (const m of code.matchAll(/\b(\w*(?:[tT]oken|[oO]tp|OTP|[sS]ecret|[pP]assword|[rR]esetCode|[vV]erificationCode|[sS]essionId))\b[^=\n]{0,20}=\s*([^;\n]+)/g)) if (isRandom(m[2])) hit('predictable-token', m.index, 'likely', `"${m[1]}" comes from an ordinary random generator`);
  }
  for (const m of code.matchAll(/^[ \t]*(?:TODO|unimplemented!|throw new NotImplementedException|throw UnimplementedError)\(/gm)) hit('todo-notes', m.index, 'confirmed', 'Not written yet');
}

// Queries that are put together from text, such as "SELECT … WHERE id = $id" in Dart.
function checkQueries(file, code, hit) {
  for (const { index, end, value: text } of textsIn(code, file.lang === 'dart' ? ['"""', "'''", '"', "'"] : ['"""', '"'])) {
    if (!SQL.test(text) || !SQL_CASE.test(text)) continue;
    if (file.lang === 'scala' && /\b(?:t?sqlu?|SQL|fr0?)$/.test(code.slice(Math.max(0, index - 6), index))) continue; // sql"… $id" sends the value separately.
    const holes = [];
    const inside = { dart: /\$\{?([\w.]+)\}?/g, scala: /\$\{?([\w.]+)\}?/g, swift: /\\\(([^()]+)\)/g, rust: /\{(\w*)\}/g, c: /(%s)/g }[file.lang];
    if (inside) for (const h of text.matchAll(inside)) holes.push({ expression: h[1], before: text.slice(0, h.index) });
    const joined = /^\s*\+\s*([\w.()[\]":]+)/.exec(code.slice(end, end + 200));
    if (joined) holes.push({ expression: joined[1], before: text });
    const weak = holes.find((h) => VALUE_SPOT.test(h.before) && !/^[A-Z][A-Z0-9_.]+$/.test(h.expression));
    if (weak) hit('sql-string-building', index, /['"]%?\s*$/.test(weak.before) ? 'likely' : 'potential', `${/^(?:%s)?$/.test(weak.expression) ? 'A value' : brief(weak.expression)} is joined into the query`);
  }
}
