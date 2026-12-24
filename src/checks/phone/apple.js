// iPhone: the Info.plist and risky calls in Swift.
import { withoutComments } from '../text/reading.js';

const LOCAL = /^(localhost|127\.|10\.|192\.168\.)|\.local$/;

// An iPhone app has to explain why it needs these. `swift` is what asks for it in the code, the others are packages that do.
const REASONS = [
  { keys: ['NSCameraUsageDescription'], what: 'the camera', swift: /\bAVCaptureDevice\b|sourceType\s*=\s*\.camera\b/, dart: /ImageSource\.camera\b/, packages: /^(camera|mobile_scanner|qr_code_scanner\w*|react-native-vision-camera|react-native-camera|@capacitor\/camera)$/ },
  { keys: ['NSMicrophoneUsageDescription'], what: 'the microphone', swift: /\bAVAudioRecorder\s*\(|\brequestRecordPermission\b/, packages: /^(speech_to_text|flutter_sound|audio_waveforms|react-native-audio-recorder-player)$/ },
  { keys: ['NSLocationWhenInUseUsageDescription', 'NSLocationAlwaysAndWhenInUseUsageDescription'], what: 'the location', swift: /\brequest(?:WhenInUse|Always)Authorization\s*\(/, packages: /^(geolocator|location|react-native-geolocation-service|@react-native-community\/geolocation|@capacitor\/geolocation)$/ },
  { keys: ['NSContactsUsageDescription'], what: 'the contacts', swift: /\bCNContactStore\s*\(/, packages: /^(flutter_contacts|contacts_service|react-native-contacts)$/ },
  { keys: ['NSPhotoLibraryUsageDescription'], what: 'the photos', swift: /\bPHPhotoLibrary\.requestAuthorization\b/, packages: /^(photo_manager|@react-native-camera-roll\/camera-roll)$/ },
  { keys: ['NSFaceIDUsageDescription'], what: 'Face ID', swift: /\.deviceOwnerAuthenticationWithBiometrics\b/, packages: /^(local_auth|react-native-biometrics|react-native-touch-id)$/ },
];

// The App Store asks why an app uses these. The answer stands in PrivacyInfo.xcprivacy.
// https://developer.apple.com/documentation/bundleresources/describing-use-of-required-reason-api
const ASKED_ABOUT = [
  [/\bUserDefaults\b|@AppStorage\b/, 'UserDefaults'],
  [/\bsystemUptime\b|\bmach_absolute_time\s*\(/, 'the time since the phone was started'],
  [/\bvolumeAvailableCapacity\w*|\bsystemFreeSize\b/, 'the free space on the phone'],
  [/\b(?:contentModificationDate|creationDate)Key\b/, 'the dates of files'],
];

export function checkApple(project, packages, hit) {
  const plists = project.files.filter((f) => /(^|[/-])Info\.plist$/.test(f.path) && !f.isTest && f.text.includes('<plist'));
  // Newer Xcode projects keep these settings in the project file instead.
  const settings = project.all.filter((f) => f.name === 'project.pbxproj');
  for (const file of plists) readPlist(file, hit);

  const main = plists.find((f) => /CFBundleExecutable|CFBundlePackageType/.test(f.text) && /LSRequiresIPhoneOS|UILaunch|UIApplicationSceneManifest|UISupportedInterfaceOrientations/.test(f.text)) ?? plists[0];
  const said = [...plists, ...settings].map((f) => f.text).join('\n');
  const swift = project.files.filter((f) => f.lang === 'swift' && !f.isTest).map((file) => ({ file, code: withoutComments(file.text, 'swift') }));
  const dart = project.files.filter((f) => f.lang === 'dart' && !f.isTest);
  for (const { keys, what, swift: call, dart: inDart, packages: names } of main || settings.length ? REASONS : []) {
    if (keys.some((k) => said.includes(k))) continue;
    const user = swift.find((s) => call.test(s.code));
    const at = user ? { file: user.file, line: user.file.lineAt(user.code.search(call)) } : packages.find((p) => names.test(p.name)) ?? (inDart && place(dart.find((f) => inDart.test(f.text)), inDart));
    if (at) hit('phone-no-reason-text', main ?? at.file, main ? 1 : at.line, 'likely', `${keys[0]} is missing. ${at.file.path} uses ${what}`);
  }

  checkPrivacyFile(project, main, said, swift, hit);

  for (const { file, code } of swift) {
    const line = (index) => file.lineAt(index);
    if (!/SecTrustEvaluate|evaluateWithError|pinned/i.test(code)) for (const m of code.matchAll(/\.useCredential\s*,\s*URLCredential\s*\(\s*trust\s*:/g)) hit('tls-check-off', file, line(m.index), 'likely', 'Any certificate is accepted');
    for (const m of code.matchAll(/\bkSecAttrAccessibleAlways\w*/g)) hit('phone-token-stored', file, line(m.index), 'likely', 'The Keychain can be read while the phone is locked');
    for (const m of code.matchAll(/\bData\s*\(\s*contentsOf\s*:\s*(?:URL\s*\(\s*string|\w*(?:image|photo|avatar|remote|web)\w*URL\b)/gi)) if (!/DispatchQueue\.global|\bTask\b|\basync\b|URLSession/.test(code.slice(Math.max(0, m.index - 400), m.index))) hit('phone-frozen-screen', file, line(m.index), 'potential', 'Data(contentsOf:) waits for the download');
  }
}

const place = (file, pattern) => file && { file, line: file.lineAt(file.text.search(pattern)) };

function checkPrivacyFile(project, main, said, swift, hit) {
  if ([...project.paths].some((p) => p.endsWith('.xcprivacy'))) return;
  if (!/iphoneos/.test(said) && !/LSRequiresIPhoneOS|UILaunch|UIApplicationSceneManifest/.test(main?.text ?? '')) return; // Only for a Mac, for example.
  for (const { file, code } of swift) {
    const [pattern, what] = ASKED_ABOUT.find(([call]) => call.test(code)) ?? [];
    if (pattern) return hit('phone-no-privacy-file', file, file.lineAt(code.search(pattern)), 'likely', `The app uses ${what}, and it has no PrivacyInfo.xcprivacy`);
  }
  // .NET uses some of these functions itself.
  const maui = project.files.find((f) => /\.csproj$/.test(f.name) && /<UseMaui>\s*true/i.test(f.text) && /-ios\b/.test(f.text));
  if (maui) hit('phone-no-privacy-file', maui, maui.lineAt(maui.text.search(/<UseMaui>/i)), 'likely', '.NET itself uses some of these functions, and the app has no PrivacyInfo.xcprivacy');
}

function readPlist(file, hit) {
  const text = file.text.replace(/<!--[\s\S]*?-->/g, (m) => m.replace(/[^\n]/g, ' '));
  const all = /<key>NSAllowsArbitraryLoads<\/key>\s*<true\s*\/>/.exec(text);
  if (all) hit('phone-no-https', file, file.lineAt(all.index), 'confirmed', 'NSAllowsArbitraryLoads allows http:// for every address');
  for (const m of text.matchAll(/<key>([\w.-]+)<\/key>\s*<dict>((?:(?!<\/?dict>)[\s\S])*)<\/dict>/g)) {
    if (!LOCAL.test(m[1]) && /<key>NS(?:Temporary)?ExceptionAllowsInsecureHTTPLoads<\/key>\s*<true\s*\/>/.test(m[2])) hit('phone-no-https', file, file.lineAt(m.index), 'confirmed', `http:// is allowed for ${m[1]}`);
  }
}
