// Phone apps for Android and iPhone, also when they are made with Flutter or React Native.
import { withoutComments } from '../text/reading.js';
import { checkAndroid, checkBackups } from './android.js';
import { checkApple } from './apple.js';
import { checkFlutter, pubspecPackages } from './flutter.js';

const FRAMEWORKS = ['react-native', 'expo', '@capacitor/core', 'cordova-android', 'cordova-ios'];

// What only code for a phone brings in.
const PHONE_CODE = { dart: /package:flutter\//, swift: /^[ \t]*import\s+UIKit\b/m, kotlin: /^[ \t]*import\s+androidx?\./m, java: /^[ \t]*import\s+androidx?\./m };

const answers = new WeakMap(); // Many checks ask, some of them for every file.
export function isPhoneApp(project) {
  if (!answers.has(project)) answers.set(project, looksLikePhoneApp(project));
  return answers.get(project);
}
const looksLikePhoneApp = (project) => project.hasPackage(...FRAMEWORKS)
  || project.files.some((f) => !f.isTest && PHONE_CODE[f.lang]?.test(f.text))
  || project.files.some((f) => !f.isTest && (f.name === 'AndroidManifest.xml' || (/(^|[/-])Info\.plist$/.test(f.path) && /LSRequiresIPhoneOS|UILaunch|UIApplicationSceneManifest/.test(f.text)) || (f.name === 'pubspec.yaml' && /^[ \t]+sdk:\s*flutter/m.test(f.text))))
  || project.all.some((f) => f.name === 'project.pbxproj' && /SDKROOT = iphoneos/.test(f.text));

export default {
  id: 'phone-app',
  surface: 'Phone app',
  fields: ['security', 'privacy', 'reliability', 'performance', 'accessibility', 'setup'],
  notApplicable: 'This is not a phone app.',
  applies: isPhoneApp,

  async run({ project, report }) {
    const savedIn = []; // The files that save a login where Android copies it from.
    const hit = (rule, file, line, certainty, note, secrets) => {
      if (/^phone-(?:token|password)-stored$/.test(rule) && file.lang !== 'swift') savedIn.push(file.path);
      report({ rule, file: file.path, line, certainty, note, secrets });
    };
    const listed = project.packages.filter((p) => !p.file.isTest).flatMap((p) => Object.keys(p.json.dependencies ?? {}).map((name) => ({ name, file: p.file, line: p.file.lineAt(Math.max(0, p.file.text.indexOf(`"${name}"`))) })));
    const pubspec = pubspecPackages(project);
    const isManaged = project.hasPackage('expo') && !project.files.some((f) => /(^|\/)ios\/.*Info\.plist$/.test(f.path)); // Expo writes the settings files itself.
    checkAndroid(project, hit);
    if (!isManaged) checkApple(project, [...listed, ...pubspec], hit);
    checkFlutter(project, pubspec, hit);
    for (const file of project.files) {
      if (file.isTest || file.isExample) continue;
      checkStorage(file, hit);
      checkAddresses(file, project, hit);
      if (/^(javascript|typescript)$/.test(file.lang) && project.hasPackage('react-native')) checkReactNative(file, hit);
    }
    if (savedIn.length) checkBackups(project, savedIn, hit);
  },
};

const PASSWORD = /passw(?:or)?d|passcode|\bpwd\b|\bpin(?:_?code)?\b/i;
const NOT_ONE = /reset|forgot|forget|has|is_?set|hint|visib|show|change|remember|error|label|title/i;
const TOKEN = /token|jwt|session_?(?:id|key)|\bapi_?key/i;
const NOT_LOGIN = /push|fcm|apns|device|notif|csrf|count|expir/i;
// Storage that is an ordinary file: [what is saved, under which name].
const STORES = {
  dart: /\b\w*[pP]ref\w*\s*\.\s*setString\s*\(\s*([^,]+),\s*([^;]+?)\)|\b\w*(?:[bB]ox|[sS]torage)\w*\s*\.\s*(?:write|put)\s*\(\s*(['"][^'"]+['"])\s*,\s*([^;]+?)\)/g,
  swift: /UserDefaults\s*\.\s*standard\s*\.\s*set(?:Value)?\s*\(\s*([^,]{1,400}),\s*forKey\s*:\s*([^)]{1,200})\)|@AppStorage\s*\(\s*("[^"]+")/g,
  java: /\.\s*putString\s*\(\s*([^,;]{1,200}),\s*([^;\n]{1,300}?)\)/g,
  kotlin: /\bputString\s*\(\s*([^,;]{1,200}),\s*([^;\n]{1,300}?)\)/g,
};
const ADVICE = { dart: 'SharedPreferences is an ordinary file. Use flutter_secure_storage', swift: 'UserDefaults is an ordinary file. Use the Keychain', java: 'SharedPreferences is an ordinary file. Use the Android Keystore', kotlin: 'SharedPreferences is an ordinary file. Use the Android Keystore' };

function checkStorage(file, hit) {
  const pattern = STORES[file.lang];
  if (!pattern) return;
  const code = withoutComments(file.text, file.lang);
  if (/^(java|kotlin)$/.test(file.lang) && (!/SharedPreferences|PreferenceManager/.test(code) || /EncryptedSharedPreferences|\bencrypt\w*\s*\(/i.test(code))) return;
  if (file.lang === 'dart' && /FlutterSecureStorage/.test(code)) return;
  for (const m of code.matchAll(pattern)) {
    if (/(?:bundle|args|arguments|extras|outState|intent)\s*$/i.test(code.slice(Math.max(0, m.index - 24), m.index))) continue; // Handed from one screen to the next.
    const saved = m.slice(1).filter(Boolean).join(' ');
    const line = file.lineAt(m.index);
    if (PASSWORD.test(saved) && !NOT_ONE.test(saved)) hit('phone-password-stored', file, line, 'confirmed', ADVICE[file.lang]);
    else if (TOKEN.test(saved) && !NOT_LOGIN.test(saved)) hit('phone-token-stored', file, line, 'confirmed', ADVICE[file.lang]);
  }
}

const PLAIN_ADDRESS = /["'`]http:\/\/(?!localhost|127\.|10\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.|schemas\b|www\.w3|xmlns|ns\.|java\.sun|xml\.|(?:www\.)?apache\.org|(?:[\w-]+\.)*example\.)([\w-]+(?:\.[\w-]+)*\.[a-z]{2,}|\d+\.\d+\.\d+\.\d+)[^"'`\s]*["'`]/gi;

function checkAddresses(file, project, hit) {
  const isScript = /^(javascript|typescript)$/.test(file.lang);
  if (!/^(dart|swift|kotlin|java)$/.test(file.lang) && !(isScript && project.hasPackage('react-native'))) return;
  if (/\.gradle\.kts$/.test(file.name)) return;
  for (const m of withoutComments(file.text, file.lang).matchAll(PLAIN_ADDRESS)) hit('phone-no-https', file, file.lineAt(m.index), 'likely', `http://${m[1]}`);
}

// Where an element ends that may hold others with the same name.
function endOf(text, name, from) {
  let depth = 0;
  for (const m of text.slice(from).matchAll(new RegExp(`<${name}\\b(?:[^>"'{]|"[^"]*"|'[^']*'|=>|\\{(?:[^{}]|\\{[^{}]*\\})*\\})*?(/?)>|</${name}>`, 'g'))) {
    if (m[0].startsWith('</')) depth--;
    else if (!m[1]) depth++;
    if (depth <= 0) return from + m.index;
  }
  return from;
}

const ICON = /<(?:\w*Icons?|Ionicons|Feather|FontAwesome\w*|AntDesign|Entypo|Material\w*|Image|FastImage|Svg\w*)\b/;

function checkReactNative(file, hit) {
  if (!/from\s+['"]react-native['"]/.test(file.text)) return;
  for (const m of file.text.matchAll(/<(TouchableOpacity|TouchableHighlight|TouchableWithoutFeedback|Pressable)\b/g)) {
    const inside = file.text.slice(m.index, endOf(file.text, m[1], m.index));
    if (/^[^>]*(?:=>[^>]*)*\bon(?:Long)?Press\b/.test(inside) && inside.length < 4000 && ICON.test(inside) && !/<\w*(?:Text|Title|Label|Paragraph|Heading)\b|accessibilityLabel|aria-label|\baccessible=\{false\}|\{\s*(?:props\.)?children\b/.test(inside)) hit('phone-no-description', file, file.lineAt(m.index), 'likely', `${m[1]} with only a picture`);
  }
  for (const m of file.text.matchAll(/import\s*\{([^{}]*)\}\s*from\s*['"]@env['"]/g)) {
    const secret = m[1].split(',').map((n) => n.trim()).find((n) => /SECRET|PRIVATE|PASSWORD|OPENAI|ANTHROPIC|GEMINI|GROQ|SENDGRID|TWILIO|SERVICE_ROLE/i.test(n));
    if (secret) hit('phone-env-inside', file, file.lineAt(m.index), 'likely', `${secret} becomes part of the app`);
  }
}
