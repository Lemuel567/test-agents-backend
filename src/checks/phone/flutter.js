// Flutter: the package list, the permission that its template leaves out, and common slips in Dart screens.
import { closing, withoutComments } from '../text/reading.js';

const USES_NET = /^(http|dio|chopper|retrofit|graphql|graphql_flutter|web_socket_channel|socket_io_client|cached_network_image)$/;
// The Android part of these packages may already ask for internet access.
const BRINGS_NET = /fire(base|store)|google_|webview|onesignal|sentry|mapbox|agora|stripe|razorpay|paystack|flutterwave|facebook|ads$|zego|jitsi|twilio|pusher|amplify|appsflyer|intercom|crisp|audio|video|download|connectivity|supabase|appwrite/;

// Everything under "dependencies:" in the pubspec files: { name, file, line }.
export function pubspecPackages(project) {
  const out = [];
  for (const file of project.files) {
    if (file.name !== 'pubspec.yaml' || file.isTest) continue;
    let isInside = false;
    file.lines.forEach((text, i) => {
      if (/^\S/.test(text)) isInside = /^dependencies:/.test(text);
      const name = isInside && /^ {2}([a-z_]\w*):/.exec(text)?.[1];
      if (name) out.push({ name, file, line: i + 1 });
    });
  }
  return out;
}

export function checkFlutter(project, packages, hit) {
  for (const file of project.files) {
    if (file.isTest) continue;
    if (file.name === 'pubspec.yaml') readPubspec(file, project, packages.filter((p) => p.file === file), hit);
    else if (file.lang === 'dart') {
      readScreens(file, hit);
      readLog(file, hit);
    }
  }
}

function readPubspec(file, project, own, hit) {
  const manifest = project.byPath.get(`${file.dir ? `${file.dir}/` : ''}android/app/src/main/AndroidManifest.xml`);
  const user = own.find((p) => USES_NET.test(p.name));
  if (manifest && user && !manifest.text.includes('android.permission.INTERNET') && !own.some((p) => BRINGS_NET.test(p.name))) hit('phone-no-internet', manifest, 1, 'likely', `The app uses the package "${user.name}"`);
  file.lines.forEach((text, i) => {
    const packed = /^\s+-\s+["']?((?:[\w-]+\/)*[\w-]*\.env[\w.-]*)["']?\s*$/.exec(text)?.[1];
    if (packed && !/example|sample/i.test(packed)) hit('phone-env-inside', file, i + 1, 'likely', `${packed} is on the list of files that are packed into the app`);
  });
}

// print('login with $password'), debugPrint('pin: ' + pin). Every app with a log reader can show it, and so can crash reports.
const WRITES_LOG = /(?<![\w.])(?:print|debugPrint|log|developer\.log|(?:_?logger|_?log|Logger\(\))\.\w+)\s*\(/g;
const PRIVATE_NAME = /(?:^|[a-z_.])(?:password|passwd|pwd|passcode|pin|otp|cvv|secret|accesstoken|refreshtoken|authtoken|privatekey)$|^token$/i;

function readLog(file, hit) {
  if (file.isExample) return;
  const code = withoutComments(file.text, 'dart');
  for (const m of code.matchAll(WRITES_LOG)) {
    const open = m.index + m[0].length - 1;
    const end = closing(code, open);
    if (end < 0 || end - open > 1000 || /\bkDebugMode\b[^;}]{0,120}$/.test(code.slice(Math.max(0, m.index - 200), m.index))) continue;
    const inside = code.slice(open + 1, end - (code[end - 1] === ')' ? 1 : 0));
    const values = [...inside.matchAll(/\$\{([^{}]{1,200})\}|\$(\w+)/g)].map((x) => x[1] ?? x[2]);
    // Outside of the quotes: 'pin: ' + pin, or the value alone
    values.push(...inside.replace(/'(?:\\.|[^'\\\n])*'|"(?:\\.|[^"\\\n])*"/g, "''").split(/[+,]/));
    const named = values.map((v) => v.trim().replace(/\.text(?:\.trim\(\))?$|\.toString\(\)$|[!?]+$/g, '').replace(/controller$/i, '')).find((v) => /^[\w.!?]+$/.test(v) && PRIVATE_NAME.test(v));
    if (named) hit('personal-data-in-logs', file, file.lineAt(m.index), 'likely', `"${named}" is written to the log of the phone`);
  }
}

const GONE = /\bsetState\s*\(|\bNavigator\s*\.\s*(?:of\s*\(\s*context\b|(?:push|pop)\w*\s*(?:<[^>()]*>)?\s*\(\s*context\b)|\bScaffoldMessenger\s*\.\s*of\s*\(\s*context\b/g;
const KEEPERS = 'TextEditingController|AnimationController|ScrollController|PageController|TabController|VideoPlayerController|CameraController|FocusNode|StreamController';

function readScreens(file, hit) {
  if (!/extends\s+(?:Stateless|Stateful|Consumer|Hook)\w*Widget|extends\s+\w*State\s*</.test(file.text)) return;
  const code = withoutComments(file.text, 'dart');
  const line = (index) => file.lineAt(index);
  const isState = /extends\s+\w*State\s*</.test(code);

  // await …; setState(…) without looking whether the screen is still there.
  const seen = new Set();
  for (const m of isState ? code.matchAll(/\)\s*async\s*\{/g) : []) {
    const open = m.index + m[0].length - 1;
    const end = closing(code, open);
    if (end < 0) continue;
    const body = code.slice(open, end);
    for (const use of body.matchAll(GONE)) {
      const waits = [...body.slice(0, use.index).matchAll(/\bawait\b/g)].filter((w) => body.slice(w.index + 5, use.index).trim());
      if (!waits.length || /\bmounted\b/.test(body.slice(waits.at(-1).index, use.index)) || seen.has(open + use.index)) continue;
      seen.add(open + use.index);
      hit('phone-used-after-wait', file, line(open + use.index), 'likely', `${use[0].replace(/\s*\($|\s*\(.*$/, '')}() after await`);
      break;
    }
  }

  if (isState) {
    const left = [];
    let first = null;
    // A field of the screen that is filled with something new: _email = TextEditingController(), _ticks = stream.listen(…).
    for (const m of code.matchAll(new RegExp(`^ {2,8}(?:(?:late|final|var)\\s+)*(?:(?:${KEEPERS}|Timer|StreamSubscription)(?:<[^>\\n]*>)?\\??\\s+)?(\\w+)\\s*=\\s*(?:(?:new\\s+)?(?:${KEEPERS}|Timer)(?:\\.\\w+)?\\s*\\(|[\\w.()]+\\.listen\\s*\\()`, 'gm'))) {
      const name = m[1];
      const isField = new RegExp(`^ {2}(?:(?:late|final|var)\\s+)*(?:[A-Z]\\w*(?:<[^>\\n]*>)?\\??\\s+)?${name}\\s*[;=]`, 'm').test(code);
      if (!isField || left.includes(name) || new RegExp(`\\b${name}\\s*[?!]?\\s*\\.{1,2}\\s*(?:dispose|cancel|close)\\s*\\(`).test(code)) continue;
      left.push(name);
      first ??= m.index;
    }
    if (left.length) hit('phone-no-dispose', file, line(first), 'likely', left.slice(0, 5).join(', '));
  }

  for (const m of code.matchAll(/\b(IconButton|FloatingActionButton|GestureDetector|InkWell)\s*\(/g)) {
    const end = closing(code, m.index + m[0].length - 1);
    if (end < 0) continue;
    const inside = code.slice(m.index, end);
    if (/\b(?:tooltip|semanticLabel|semanticsLabel)\s*:|\b(?:child|label)\s*:\s*(?:const\s+)?Text\b/.test(inside)) continue;
    if (/^(GestureDetector|InkWell)$/.test(m[1]) && !/\bchild\s*:\s*(?:const\s+)?(?:Icon|Image\s*\.\s*\w+|SvgPicture\s*\.\s*\w+)\s*\(/.test(inside)) continue;
    if (/\b(?:Tooltip|Semantics)\s*\([^()]*$/.test(code.slice(Math.max(0, m.index - 200), m.index))) continue;
    hit('phone-no-description', file, line(m.index), 'likely', `${m[1]} without a text`);
  }
}
