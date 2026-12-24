// Android: the manifest, the network rules, the build files, the screens, and risky calls in Java and Kotlin.
import { looksLikeSecret, SECRET_FIELD } from '../secret-shapes.js';
import { closing, withoutComments } from '../text/reading.js';
import { elementsOf } from './xml.js';

// Since 31 August 2026, Google Play only accepts new apps and updates that target this version or a newer one.
// https://support.google.com/googleplay/android-developer/answer/11926878
const PLAY_NEEDS = 36;

const PRIVATE_IN_LOG = /(?<![\w"])(\w*(?:passw(?:or)?d|passcode|creditCard|cardNumber|cvv|accessToken|authToken|sessionToken|ssn)\w*)\b(?!\s*\.\s*(?:length|isEmpty|size)|\s*(?:==|!=))/i;

// Versions for tests and for the developer's own phone. They are not what people install.
const NOT_RELEASED = /(^|\/)src\/(debug|profile|mock|dev|staging|test\w*|androidTest\w*)\//i;
const LOCAL = /^(localhost|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)|\.local$/;

const FAR_REACHING = {
  __proto__: null,
  READ_SMS: 'read text messages', RECEIVE_SMS: 'read text messages', SEND_SMS: 'send text messages',
  READ_CALL_LOG: 'see who was called', WRITE_CALL_LOG: 'change the list of calls', PROCESS_OUTGOING_CALLS: 'see who is being called',
  MANAGE_EXTERNAL_STORAGE: 'open every file on the phone', ACCESS_BACKGROUND_LOCATION: 'follow the location while the app is closed',
  SYSTEM_ALERT_WINDOW: 'draw over other apps', QUERY_ALL_PACKAGES: 'see which apps are installed', REQUEST_INSTALL_PACKAGES: 'install other apps',
};

export function checkAndroid(project, hit) {
  for (const file of project.files) {
    if (file.isTest || NOT_RELEASED.test(file.path)) continue;
    if (file.name === 'AndroidManifest.xml') readManifest(file, hit);
    else if (/\/res\/xml[\w-]*\/[^/]+\.xml$/.test(file.path) && file.text.includes('<network-security-config')) readNetworkRules(file, hit);
    else if (/\/res\/layout[\w-]*\/[^/]+\.xml$/.test(file.path)) readScreen(file, hit);
    else if (/\.gradle(\.kts)?$/.test(file.name)) readBuildFile(file, hit);
    else if (/\.versions\.toml$/.test(file.name)) checkTarget(file, file.text, /^[ \t]*[\w-]*targetSdk[\w-]*\s*=\s*"(\d{2})"/gim, hit);
    else if (file.lang === 'java' || file.lang === 'kotlin') readCode(file, hit);
  }
}

// Android copies what an app has saved to the cloud, unless the app says no. savedIn: the files that save a login.
export function checkBackups(project, savedIn, hit) {
  const apps = project.files.filter((f) => f.name === 'AndroidManifest.xml' && !f.isTest && !NOT_RELEASED.test(f.path))
    .map((file) => ({ file, app: elementsOf(file.text).find((e) => e.name === 'application') })).filter((x) => x.app);
  // A project can hold several apps. The one that saves the login is the closest one.
  const shared = (a, b) => {
    const [x, y] = [a.split('/'), b.split('/')];
    return x.findIndex((part, i) => part !== y[i]);
  };
  const closest = new Set(savedIn.flatMap((path) => {
    const most = Math.max(...apps.map((x) => shared(x.file.path, path)));
    return apps.filter((x) => shared(x.file.path, path) === most);
  }));
  for (const { file, app } of closest) {
    const get = (name) => app.attributes[`android:${name}`];
    if (get('allowBackup') === 'false' || get('dataExtractionRules') || get('fullBackupContent')) continue;
    hit('phone-backup', file, file.lineAt(app.index), 'likely', get('allowBackup') ? 'android:allowBackup="true"' : 'android:allowBackup is not switched off');
  }
}

function readManifest(file, hit) {
  for (const e of elementsOf(file.text)) {
    const get = (name) => e.attributes[`android:${name}`];
    const line = file.lineAt(e.index);
    if (e.name === 'application') {
      if (get('debuggable') === 'true') hit('phone-debuggable', file, line, 'confirmed', 'android:debuggable="true"');
      if (get('usesCleartextTraffic') === 'true') hit('phone-no-https', file, line, 'confirmed', 'android:usesCleartextTraffic="true" allows http:// for every address');
    }
    // Before Android 12, a part that answers to a message was open to others unless the app said otherwise.
    if (/^(activity|activity-alias|service|receiver|provider)$/.test(e.name) && (get('exported') === 'true' || (get('exported') === undefined && /<intent-filter/.test(e.inside)))) {
      const isGuarded = get('permission') || (get('readPermission') && get('writePermission'));
      // Parts that the phone itself starts, or that open links, have to be open.
      const isExpected = [...e.inside.matchAll(/<action\s[^>]*android:name\s*=\s*"([^"]+)"/g)].some((a) => /^(android|androidx|com\.android|com\.google)\./.test(a[1]));
      if (!isGuarded && !isExpected) hit('phone-open-part', file, line, e.name === 'provider' ? 'likely' : 'potential', `${e.name === 'provider' ? 'Data store' : e.name === 'service' ? 'Service' : e.name === 'receiver' ? 'Receiver' : 'Screen'} ${(get('name') ?? '').split('.').at(-1)}`);
    }
    const permission = e.name.startsWith('uses-permission') && /^android\.permission\.(\w+)$/.exec(get('name') ?? '')?.[1];
    if (permission && Object.hasOwn(FAR_REACHING, permission)) hit('phone-wide-permission', file, line, 'potential', `${permission}: ${FAR_REACHING[permission]}`);
  }
}

function readNetworkRules(file, hit) {
  for (const e of elementsOf(file.text)) {
    if (!/^(base|domain)-config$/.test(e.name)) continue;
    const line = file.lineAt(e.index);
    const domains = [...e.inside.matchAll(/<domain\b[^<>]*>\s*([^<\s]+)\s*</g)].map((d) => d[1]).filter((d) => !LOCAL.test(d));
    if (e.attributes.cleartextTrafficPermitted === 'true' && (e.name === 'base-config' || domains.length)) hit('phone-no-https', file, line, 'confirmed', e.name === 'base-config' ? 'http:// is allowed for every address' : `http:// is allowed for ${domains.slice(0, 3).join(', ')}`);
    if (/<certificates\s[^>]*src\s*=\s*"user"/.test(e.inside)) hit('tls-check-off', file, line, 'potential', 'Certificates that somebody added to the phone are trusted too');
  }
}

function readScreen(file, hit) {
  const text = file.text;
  for (const e of elementsOf(text)) {
    const get = (name) => e.attributes[`android:${name}`];
    const line = file.lineAt(e.index);
    const isHidden = get('importantForAccessibility') === 'no' || e.attributes['tools:ignore']?.includes('ContentDescription');
    const canPress = get('onClick') || get('clickable') === 'true';
    if (/(^|\.)(ImageButton|FloatingActionButton)$/.test(e.name) && !get('contentDescription') && !isHidden) hit('phone-no-description', file, line, 'confirmed', `The button ${get('id')?.split('/').at(-1) ?? ''} has only a picture`.replace('  ', ' '));
    else if (/(^|\.)ImageView$/.test(e.name) && canPress && !get('contentDescription') && !isHidden) hit('phone-no-description', file, line, 'likely', 'A picture that can be pressed');
    if (/(^|\.)(EditText|TextInputEditText|AutoCompleteTextView)$/.test(e.name) && !get('hint') && !get('contentDescription')) {
      const id = get('id')?.split('/').at(-1);
      const isLabelled = (id && new RegExp(`android:labelFor\\s*=\\s*"@\\+?id/${id}"`).test(text)) || new RegExp(`TextInputLayout[^>]*hint[^>]*>[^<]*<[\\w.]*${e.name.split('.').at(-1)}\\b`).test(text.slice(Math.max(0, e.index - 900), e.index + e.name.length + 1));
      if (!isLabelled) hit('phone-no-description', file, line, 'likely', `The field ${id ?? ''} has no hint or label`.replace('  ', ' '));
    }
    if (/^\d+(\.\d+)?(dp|dip|px|pt|mm|in)$/.test(get('textSize') ?? '')) hit('phone-text-size', file, line, 'confirmed', `textSize="${get('textSize')}"`);
  }
}

// The text between the brackets after the first match, and where it starts.
function blockAfter(code, pattern) {
  const m = pattern.exec(code);
  if (!m) return null;
  const open = m.index + m[0].length - 1;
  const end = closing(code, open);
  return end < 0 ? null : { text: code.slice(open, end), from: open };
}

function checkTarget(file, code, pattern, hit) {
  for (const m of code.matchAll(pattern)) if (Number(m[1]) < PLAY_NEEDS) hit('phone-old-target', file, file.lineAt(m.index + m[0].length - 1), 'confirmed', `Made for Android API ${m[1]}. Google Play asks for ${PLAY_NEEDS} or higher`);
}

function readBuildFile(file, hit) {
  const code = withoutComments(file.text, 'kotlin');
  const builds = blockAfter(code, /\bbuildTypes\s*\{/);
  const release = builds && blockAfter(builds.text, /\brelease\s*\{|\b(?:getByName|named|create)\(\s*"release"\s*\)\s*\{/);
  if (release) {
    const from = builds.from + release.from;
    const debug = /\b(?:isDebuggable|debuggable)\s*=?\s*true\b/.exec(release.text);
    if (debug) hit('phone-debuggable', file, file.lineAt(from + debug.index), 'confirmed', debug[0]);
    const key = /\bsigningConfig\s*=?\s*signingConfigs\s*(?:\.\s*debug\b|\.\s*getByName\(\s*"debug"\s*\)|\[\s*"debug"\s*\])/.exec(release.text);
    if (key) hit('phone-debug-signing', file, file.lineAt(from + key.index), 'confirmed', 'The release version uses the debug key');
  }
  for (const m of code.matchAll(/\b(storePassword|keyPassword)\s*=?\s*(["'])([^"'$\n]+)\2/g)) if (m[3] !== 'android' && looksLikeSecret(m[3], 'password')) hit('hardcoded-secret', file, file.lineAt(m.index), 'likely', `The value of "${m[1]}" is written out`, [m[3]]);
  for (const m of code.matchAll(/\b(?:buildConfigField|resValue)\s*\(?\s*["'](?:String|string)["']\s*,\s*["'](\w+)["']\s*,\s*["'\\]+([^"'\\\n]+)/g)) {
    if (SECRET_FIELD.test(m[1].toLowerCase()) && looksLikeSecret(m[2], m[1])) hit('hardcoded-secret', file, file.lineAt(m.index), 'likely', `"${m[1]}" can be read by everyone who has the app`, [m[2]]);
  }
  if (!/com\.android\.library/.test(code)) checkTarget(file, code, /\btargetSdk(?:Version)?\s*(?:=|\()?\s*(\d{2})\b/g, hit);
}

// [pattern, rule, certainty, note]
const CALLS = [
  [/\bgetExternalStorage(?:PublicDirectory|Directory)\s*\(/g, 'phone-shared-file', 'potential', 'This folder is open to other apps'],
  [/\bMODE_WORLD_(?:READABLE|WRITEABLE)\b/g, 'phone-open-part', 'confirmed', 'Other apps can open this file'],
  [/\baddJavascriptInterface\s*\(/g, 'phone-webview', 'potential', 'Pages shown in the app can call its functions'],
  [/\bsetAllow(?:Universal|File)AccessFromFileURLs\s*\(\s*true|\ballow(?:Universal|File)AccessFromFileURLs\s*=\s*true/g, 'phone-webview', 'likely', 'Pages shown in the app can read its files'],
  [/\bonReceivedSslError\b[^}]{0,600}?\.proceed\s*\(\s*\)/g, 'tls-check-off', 'confirmed', 'Pages with a wrong certificate are shown anyway'],
  [/\ballowMainThreadQueries\s*\(\s*\)/g, 'phone-frozen-screen', 'confirmed', 'The database is read while the screen waits'],
  [/\bThreadPolicy\.Builder\s*\(\s*\)[^;\n]{0,80}\.permitAll\s*\(\s*\)/g, 'phone-frozen-screen', 'confirmed', 'The protection against this was switched off'],
];

function readCode(file, hit) {
  const code = withoutComments(file.text, file.lang);
  for (const [pattern, rule, certainty, note] of CALLS) for (const m of code.matchAll(pattern)) hit(rule, file, file.lineAt(m.index), certainty, note);
  // Encryption that always starts from the same value: a row of zeros, or fixed text.
  for (const m of code.matchAll(/\bnew\s+IvParameterSpec\s*\(\s*([^;\n]+)|(?<!new\s)\bIvParameterSpec\s*\(\s*([^;\n]+)/g)) {
    const value = m[1] ?? m[2];
    const name = /^(\w+)\s*\)/.exec(value)?.[1];
    const made = name ? new RegExp(`\\b${name}\\s*(?::\\s*\\w+\\s*)?=\\s*([^;]+)`).exec(code)?.[1] ?? '' : value;
    if (/^(?:new\s+byte\[\s*\d*\s*\](?!\s*\{)|ByteArray\(\s*\d+\s*\)|(?:new\s+byte\[\]\s*)?\{[\s\d,x()byte]*\}|"[^"]*"\s*\.\s*(?:getBytes|toByteArray))/.test(made.trim()) && !(name && new RegExp(`nextBytes\\(\\s*${name}|(?:arraycopy|read(?:Fully)?)\\([^;]*\\b${name}\\b`).test(code))) hit('weak-encryption', file, file.lineAt(m.index), 'likely', 'The starting value (IV) is always the same');
  }
  // Log.e("pay", "Card: " + card)
  for (const m of code.matchAll(/\bLog\s*\.\s*(?:[vdiwe]|wtf)\s*\(|\bSystem\.out\.print(?:ln)?\s*\(|\bTimber\s*\.\s*[vdiwe]\s*\(|(?<![.\w])println\s*\(/g)) {
    const open = m.index + m[0].length - 1;
    const inside = code.slice(open + 1, Math.max(open, closing(code, open)));
    const what = PRIVATE_IN_LOG.exec(inside.replace(/"(?:\\.|[^"\\\n])*"/g, (s) => (s.includes('$') ? s : '""')));
    const said = /"[^"]*\b(passwords?|credit card|card number|pin)\s*[:=]?\s*"\s*\+(?!\s*(?:e|ex|err\w*)\b)\s*[\w.()]*[a-z]/i.exec(inside);
    if (what || said) hit('personal-data-in-logs', file, file.lineAt(m.index), 'likely', `"${(what ?? said)[1]}" is written to the log of the phone`);
  }
  // if (typed.equals("letmein"))
  for (const m of code.matchAll(/([\w.()]*)\s*(?:\.equals(?:IgnoreCase)?\(\s*|==\s*)"([^"\n]{4,60})"|"([^"\n]{4,60})"\.equals(?:IgnoreCase)?\(\s*([\w.()]*)/g)) {
    const [on, value] = [m[1] ?? m[4], m[2] ?? m[3]];
    if (/(?:pass(?:word|wd|code)?|pwd|secret|(?:hc|api|license|access|vendor|activation)_?key|pin)\b/i.test(on.replace(/\.(?:getText|toString|trim|text|value)\b(?:\(\))?/g, '').replace(/\(\)$/, '')) && !/^(?:null|true|false|password|required|android|text\w*)$/i.test(value)) hit('hardcoded-login', file, file.lineAt(m.index), 'likely', `"${on.replace(/^\W+/, '').split('.')[0]}" is compared with a value that is written in the app`, [value]);
  }
  for (const m of code.matchAll(/\bsetWebContentsDebuggingEnabled\s*\(\s*true/g)) if (!/BuildConfig\.DEBUG|FLAG_DEBUGGABLE/.test(code.slice(Math.max(0, m.index - 250), m.index))) hit('phone-webview', file, file.lineAt(m.index), 'likely', 'Pages in the app can be opened with a debugger');
  if (/:\s*\w*Activity\s*\(|:\s*\w*Fragment\s*\(|\bextends\s+\w*(?:Activity|Fragment)\b/.test(code)) {
    for (const m of code.matchAll(/\bThread\.sleep\s*\(/g)) if (!/\bThread\s*[({]|\bthread\s*[({]|Runnable|\bvoid\s+run\s*\(|doInBackground|Dispatchers\.(?:IO|Default)|Executor/.test(code.slice(Math.max(0, m.index - 500), m.index))) hit('phone-frozen-screen', file, file.lineAt(m.index), 'likely', 'Thread.sleep() stops the screen');
  }
  // In Compose: IconButton(onClick = …) { Icon(Icons.Default.Delete, contentDescription = null) }
  for (const m of code.matchAll(/\bIconButton\s*\(/g)) {
    const end = closing(code, m.index + m[0].length - 1);
    const open = end < 0 ? -1 : code.slice(end + 1, end + 4).search(/\{/);
    if (open < 0) continue;
    const from = end + 1 + open;
    const inside = code.slice(from, closing(code, from));
    if (/\bcontentDescription\s*=\s*null\b/.test(inside) && !/\bText\s*\(|contentDescription\s*=\s*(?!\s|null)/.test(inside)) hit('phone-no-description', file, file.lineAt(m.index), 'likely', 'contentDescription = null in a button');
  }
}
