import assert from 'node:assert/strict';
import { test } from 'node:test';
import phone from '../src/checks/phone/index.js';
import js from '../src/checks/js/index.js';
import { makeProject, rulesOf, runCheck } from './helpers.js';

const manifest = (inside, app = '') => `<manifest xmlns:android="http://schemas.android.com/apk/res/android">\n<application android:label="Shop" ${app}>\n${inside}\n</application>\n</manifest>`;
const plist = (inside) => `<?xml version="1.0"?>\n<plist version="1.0">\n<dict>\n<key>CFBundleExecutable</key>\n<string>App</string>\n<key>LSRequiresIPhoneOS</key>\n<true/>\n${inside}\n</dict>\n</plist>`;
const pubspec = (packages, more = '') => `name: shop\ndependencies:\n  flutter:\n    sdk: flutter\n${packages.map((p) => `  ${p}: ^1.0.0\n`).join('')}\nflutter:\n  uses-material-design: true\n${more}`;
const widget = (body) => `import 'package:flutter/material.dart';\nclass _HomeState extends State<Home> {\n${body}\n}`;
const activity = (body) => `import android.os.Bundle\nclass MainActivity : AppCompatActivity() {\n${body}\n}`;
const screen = (inside) => `<LinearLayout xmlns:android="http://schemas.android.com/apk/res/android">\n${inside}\n</LinearLayout>`;
const M = 'app/src/main/AndroidManifest.xml';
const L = 'app/src/main/res/layout/main.xml';
const G = 'app/build.gradle';
const release = (inside) => `android {\n  compileSdk 36\n  buildTypes {\n    release {\n      minifyEnabled true\n      ${inside}\n    }\n    debug {\n      debuggable true\n      signingConfig signingConfigs.debug\n    }\n  }\n}`;

const DARK = 'import UIKit\nUserDefaults.standard.set(true, forKey: "dark")';
const MAUI = { 'Shop.csproj': '<Project>\n<PropertyGroup>\n<TargetFrameworks>net10.0-android;net10.0-ios</TargetFrameworks>\n<UseMaui>true</UseMaui>\n</PropertyGroup>\n</Project>', 'Platforms/iOS/Info.plist': plist(''), 'Platforms/Android/AndroidManifest.xml': manifest('') };
const KEEP = { 'app/src/main/java/a.kt': activity('fun keep() { getSharedPreferences("x", 0).edit().putString("authToken", token).apply() }') };

// [rule, what, files with the flaw, files without it]
const CASES = [
  ['phone-no-privacy-file', 'saved settings', { 'App/Info.plist': plist(''), 'App/a.swift': DARK }, { 'App/Info.plist': plist(''), 'App/a.swift': DARK, 'App/PrivacyInfo.xcprivacy': '<plist version="1.0">\n<dict/>\n</plist>' }],
  ['phone-no-privacy-file', 'none of these functions', { 'App/Info.plist': plist(''), 'App/a.swift': DARK }, { 'App/Info.plist': plist(''), 'App/a.swift': 'import UIKit\nlet a = 1' }],
  ['phone-no-privacy-file', '.NET MAUI', MAUI, { ...MAUI, 'Platforms/iOS/PrivacyInfo.xcprivacy': '<plist version="1.0">\n<dict/>\n</plist>' }],
  ['phone-backup', 'a login in the settings', { [M]: manifest(''), ...KEEP }, { [M]: manifest('', 'android:allowBackup="false"'), ...KEEP }],
  ['phone-backup', 'switched on', { [M]: manifest('', 'android:allowBackup="true"'), ...KEEP }, { [M]: manifest('', 'android:allowBackup="true" android:dataExtractionRules="@xml/rules"'), ...KEEP }],
  ['phone-backup', 'the app that saves the login', { [M]: manifest(''), ...KEEP }, { [M]: manifest('', 'android:allowBackup="false"'), ...KEEP, 'other/src/main/AndroidManifest.xml': manifest('') }],
  ['phone-backup', 'nothing secret is saved', { [M]: manifest(''), ...KEEP }, { [M]: manifest('', 'android:allowBackup="true"') }],
  ['phone-debuggable', 'manifest', { [M]: manifest('', 'android:debuggable="true"') }, { [M]: manifest('', 'android:debuggable="false"') }],
  ['phone-debuggable', 'release version', { [G]: release('debuggable true'), [M]: manifest('') }, { [G]: release(''), [M]: manifest('') }],
  ['phone-debug-signing', 'release version', { [G]: release('signingConfig signingConfigs.debug'), [M]: manifest('') }, { [G]: release('signingConfig signingConfigs.release'), [M]: manifest('') }],
  ['phone-debug-signing', 'Kotlin settings', { 'android/app/build.gradle.kts': 'android {\n  buildTypes {\n    release {\n      // TODO: Add your own signing config.\n      signingConfig = signingConfigs.getByName("debug")\n    }\n  }\n}', [M]: manifest('') }, { 'android/app/build.gradle.kts': 'android {\n  buildTypes {\n    release {\n      signingConfig = signingConfigs.getByName("release")\n    }\n  }\n}', [M]: manifest('') }],
  ['phone-no-https', 'manifest', { [M]: manifest('', 'android:usesCleartextTraffic="true"') }, { 'app/src/debug/AndroidManifest.xml': manifest('', 'android:usesCleartextTraffic="true"'), [M]: manifest('') }],
  ['phone-no-https', 'network rules', { [M]: manifest(''), 'app/src/main/res/xml/net.xml': '<network-security-config>\n<base-config cleartextTrafficPermitted="true"/>\n</network-security-config>' }, { [M]: manifest(''), 'app/src/main/res/xml/net.xml': '<network-security-config>\n<domain-config cleartextTrafficPermitted="true">\n<domain includeSubdomains="true">10.0.2.2</domain>\n</domain-config>\n</network-security-config>' }],
  ['phone-no-https', 'Info.plist', { 'ios/Runner/Info.plist': plist('<key>NSAppTransportSecurity</key>\n<dict>\n<key>NSAllowsArbitraryLoads</key>\n<true/>\n</dict>') }, { 'ios/Runner/Info.plist': plist('<key>NSAppTransportSecurity</key>\n<dict>\n<key>NSAllowsLocalNetworking</key>\n<true/>\n</dict>') }],
  ['phone-no-https', 'an address in the code', { 'lib/api.dart': "import 'package:flutter/material.dart';\nconst base = 'http://api.shop.com/v1';" }, { 'lib/api.dart': "import 'package:flutter/material.dart';\n// Was 'http://api.shop.com/v1'\nconst base = 'https://api.shop.com/v1';\nconst local = 'http://10.0.2.2:8080';" }],
  ['phone-open-part', 'screen', { [M]: manifest('<activity android:name=".TransferActivity" android:exported="true"/>') }, { [M]: manifest('<activity android:name=".MainActivity" android:exported="true">\n<intent-filter>\n<action android:name="android.intent.action.MAIN"/>\n</intent-filter>\n</activity>\n<service android:name=".Sync" android:exported="true" android:permission="com.shop.SYNC"/>') }],
  ['phone-open-part', 'data store', { [M]: manifest('<provider android:name=".NotesProvider" android:authorities="notes" android:exported="true"/>') }, { [M]: manifest('<provider android:name=".NotesProvider" android:authorities="notes" android:exported="false"/>') }],
  ['phone-wide-permission', 'text messages', { [M]: `<manifest>\n<uses-permission android:name="android.permission.READ_SMS"/>\n<application/>\n</manifest>` }, { [M]: `<manifest>\n<!-- <uses-permission android:name="android.permission.READ_SMS"/> -->\n<uses-permission android:name="android.permission.INTERNET"/>\n<application/>\n</manifest>` }],
  ['phone-no-description', 'picture button', { [M]: manifest(''), [L]: screen('<ImageButton android:id="@+id/delete" android:src="@drawable/bin"/>') }, { [M]: manifest(''), [L]: screen('<ImageButton android:id="@+id/delete" android:contentDescription="@string/delete" android:src="@drawable/bin"/>') }],
  ['phone-no-description', 'field', { [M]: manifest(''), [L]: screen('<EditText android:id="@+id/email"/>') }, { [M]: manifest(''), [L]: screen('<EditText android:id="@+id/email" android:hint="@string/email"/>\n<TextView android:labelFor="@id/city" android:text="City"/>\n<EditText android:id="@+id/city"/>') }],
  ['phone-no-description', 'Flutter', { 'lib/a.dart': widget("Widget build(c) => IconButton(icon: Icon(Icons.delete), onPressed: () { remove(1); });") }, { 'lib/a.dart': widget("Widget build(c) => Row(children: [IconButton(icon: Icon(Icons.delete), tooltip: 'Delete', onPressed: remove), GestureDetector(onTap: go, child: Text('Open'))]);") }],
  ['phone-no-description', 'Compose', { 'a.kt': 'import androidx.compose.material.Icon\nfun Bar() {\n  IconButton(onClick = { go() }) {\n    Icon(Icons.Default.Menu, contentDescription = null)\n  }\n}' }, { 'a.kt': 'import androidx.compose.material.Icon\nfun Bar() {\n  IconButton(onClick = { go() }) {\n    Icon(Icons.Default.Menu, contentDescription = "Menu")\n  }\n}' }],
  ['phone-text-size', 'layout', { [M]: manifest(''), [L]: screen('<TextView android:text="Hi" android:textSize="14dp"/>') }, { [M]: manifest(''), [L]: screen('<TextView android:text="Hi" android:textSize="14sp"/>') }],
  ['phone-old-target', 'Gradle', { [M]: manifest(''), [G]: 'android {\n  defaultConfig {\n    targetSdkVersion 33\n  }\n}' }, { [M]: manifest(''), [G]: 'android {\n  defaultConfig {\n    targetSdk = 36\n  }\n}', 'lib/build.gradle': "plugins { id 'com.android.library' }\nandroid { defaultConfig { targetSdk 33 } }" }],
  ['phone-webview', 'functions for pages', { 'a.java': 'import android.webkit.WebView;\nclass A { void f() { view.addJavascriptInterface(new Bridge(), "app"); } }' }, { 'a.java': 'import android.webkit.WebView;\nclass A { void f() { view.loadUrl("https://shop.com"); } }' }],
  ['phone-webview', 'debugger', { 'a.kt': 'import android.webkit.WebView\nfun f() { WebView.setWebContentsDebuggingEnabled(true) }' }, { 'a.kt': 'import android.webkit.WebView\nfun f() { if (BuildConfig.DEBUG) { WebView.setWebContentsDebuggingEnabled(true) } }' }],
  ['tls-check-off', 'wrong certificates', { 'a.java': 'import android.webkit.WebView;\nclass A extends WebViewClient { public void onReceivedSslError(WebView v, SslErrorHandler handler, SslError e) { handler.proceed(); } }' }, { 'a.java': 'import android.webkit.WebView;\nclass A extends WebViewClient { public void onReceivedSslError(WebView v, SslErrorHandler handler, SslError e) { handler.cancel(); } }' }],
  ['tls-check-off', 'iPhone', { 'a.swift': 'import UIKit\nfunc urlSession() { completionHandler(.useCredential, URLCredential(trust: serverTrust)) }' }, { 'a.swift': 'import UIKit\nfunc urlSession() { if SecTrustEvaluateWithError(serverTrust, nil) { completionHandler(.useCredential, URLCredential(trust: serverTrust)) } }' }],
  ['phone-frozen-screen', 'database', { 'a.kt': 'import androidx.room.Room\nval db = Room.databaseBuilder(c, Db::class.java, "x").allowMainThreadQueries().build()' }, { 'a.kt': 'import androidx.room.Room\nval db = Room.databaseBuilder(c, Db::class.java, "x").build()' }],
  ['phone-frozen-screen', 'waiting', { 'a.kt': activity('  fun load() { Thread.sleep(3000) }') }, { 'a.kt': activity('  fun load() { thread { Thread.sleep(3000) } }') }],
  ['phone-password-stored', 'Flutter', { 'lib/a.dart': "import 'package:flutter/material.dart';\nvoid keep(p) { prefs.setString('password', p); }" }, { 'lib/a.dart': "import 'package:flutter/material.dart';\nvoid keep(p) { prefs.setString('theme', p); prefs.setString('password_hint_seen', p); }" }],
  ['phone-password-stored', 'Android', { 'a.kt': activity('  fun keep() { val p = getSharedPreferences("u", 0); p.edit().putString("password", pw).apply() }') }, { 'a.kt': activity('  fun keep() { val p = EncryptedSharedPreferences.create("u"); p.edit().putString("password", pw).apply() }') }],
  ['phone-token-stored', 'iPhone', { 'a.swift': 'import UIKit\nfunc keep() { UserDefaults.standard.set(token, forKey: "authToken") }' }, { 'a.swift': 'import UIKit\nfunc keep() { UserDefaults.standard.set(true, forKey: "darkMode"); UserDefaults.standard.set(t, forKey: "pushToken") }' }],
  ['phone-token-stored', 'Android', { 'a.java': 'import android.app.Activity;\nclass A { void keep() { SharedPreferences p = get(); p.edit().putString("access_token", t).apply(); } }' }, { 'a.java': 'import android.app.Activity;\nclass A { void keep() { SharedPreferences p = get(); bundle.putString("access_token", t); } }' }],
  ['phone-no-internet', 'Flutter', { 'pubspec.yaml': pubspec(['http']), 'android/app/src/main/AndroidManifest.xml': manifest('') }, { 'pubspec.yaml': pubspec(['http']), 'android/app/src/main/AndroidManifest.xml': '<manifest>\n<uses-permission android:name="android.permission.INTERNET"/>\n<application/>\n</manifest>' }],
  ['phone-env-inside', 'Flutter', { 'pubspec.yaml': pubspec([], '  assets:\n    - .env\n    - images/') }, { 'pubspec.yaml': pubspec([], '  assets:\n    - images/') }],
  ['phone-env-inside', 'React Native', { 'package.json': '{"dependencies":{"react-native":"0.80.0"}}', 'a.js': "import { OPENAI_API_KEY } from '@env';\nexport const k = OPENAI_API_KEY;\nimport { View } from 'react-native';" }, { 'package.json': '{"dependencies":{"react-native":"0.80.0"}}', 'a.js': "import { API_URL } from '@env';\nexport const k = API_URL;\nimport { View } from 'react-native';" }],
  ['phone-no-reason-text', 'camera', { 'App/Info.plist': plist(''), 'App/a.swift': 'import UIKit\nlet d = AVCaptureDevice.default(for: .video)' }, { 'App/Info.plist': plist('<key>NSCameraUsageDescription</key>\n<string>For your profile</string>'), 'App/a.swift': 'import UIKit\nlet d = AVCaptureDevice.default(for: .video)' }],
  ['phone-no-reason-text', 'a package that needs it', { 'ios/Runner/Info.plist': plist(''), 'pubspec.yaml': pubspec(['geolocator']) }, { 'ios/Runner/Info.plist': plist('<key>NSLocationWhenInUseUsageDescription</key>\n<string>To find shops</string>'), 'pubspec.yaml': pubspec(['geolocator']) }],
  ['phone-used-after-wait', 'setState', { 'lib/a.dart': widget('  Future<void> load() async {\n    final items = await api.items();\n    setState(() => _items = items);\n  }') }, { 'lib/a.dart': widget('  Future<void> load() async {\n    final items = await api.items();\n    if (!mounted) return;\n    setState(() => _items = items);\n  }\n  Future<void> open() async {\n    await Navigator.of(context).push(route);\n  }') }],
  ['phone-no-dispose', 'only what the screen made itself', { 'lib/a.dart': widget('  late final ScrollController _scroll;\n  late StreamSubscription<int> _ticks;\n  void initState() {\n    super.initState();\n    _scroll = ScrollController();\n    _ticks = stream.listen(show);\n  }') }, { 'lib/a.dart': widget('  final ScrollController scroll;\n  late ScrollController _own = widget.scroll;\n  void initState() {\n    super.initState();\n    _own = widget.scroll;\n    final once = Timer(wait, go);\n    ticks = stream.listen(show);\n  }') }],
  ['phone-no-dispose', 'controller', { 'lib/a.dart': widget('  final _email = TextEditingController();\n  Timer? _timer;') }, { 'lib/a.dart': widget('  final _email = TextEditingController();\n  Timer? _timer;\n  void dispose() {\n    _email.dispose();\n    _timer?.cancel();\n    super.dispose();\n  }') }],
  ['phone-open-part', 'open because of its messages', { [M]: manifest('<activity android:name=".KeysActivity">\n<intent-filter>\n<action android:name="shop.action.VIEW_KEYS"/>\n</intent-filter>\n</activity>') }, { [M]: manifest('<activity android:name=".KeysActivity" android:exported="false">\n<intent-filter>\n<action android:name="shop.action.VIEW_KEYS"/>\n</intent-filter>\n</activity>') }],
  ['phone-shared-file', 'shared folder', { 'a.java': 'import android.os.Environment;\nclass A { File f = new File(Environment.getExternalStorageDirectory(), "statement.html"); }' }, { 'a.java': 'import android.os.Environment;\nclass A { File f = new File(getFilesDir(), "statement.html"); }' }],
  ['weak-encryption', 'the same starting value', { 'a.java': 'import android.util.Base64;\nclass A { byte[] ivBytes = { 0x00, 0x00, 0x00, 0x00 };\n void f() { spec = new IvParameterSpec(ivBytes); } }' }, { 'a.java': 'import android.util.Base64;\nclass A { void f() { byte[] iv = new byte[16]; new SecureRandom().nextBytes(iv); spec = new IvParameterSpec(iv); } }' }],
  ['personal-data-in-logs', 'log', { 'a.java': 'import android.util.Log;\nclass A { void f() { Log.d("login", "account=" + username + ":" + password); } }' }, { 'a.java': 'import android.util.Log;\nclass A { void f() { Log.d("login", "Wrong password for " + id); Log.d("login", "Password error: " + e.getMessage()); } }' }],
  ['personal-data-in-logs', 'a named card', { 'a.kt': 'import android.util.Log\nfun f() { Log.e("pay", "Error with credit card: " + field.text.toString()) }' }, { 'a.kt': 'import android.util.Log\nfun f() { Log.e("pay", "Error with credit card: " + error.message) }' }],
  ['hardcoded-login', 'a value in the app', { 'a.java': 'import android.widget.EditText;\nclass A { void f() { if (hckey.getText().toString().equals("vendorsecretkey")) open(); if (password.equals("letmein1")) open(); } }' }, { 'a.java': 'import android.widget.EditText;\nclass A { void f() { if (password.equals(confirm)) save(); if (key.equals("theme")) paint(); } }' }],
  ['hardcoded-secret', 'signing password', { [M]: manifest(''), [G]: 'android {\n  signingConfigs {\n    release {\n      storePassword "Tr0ub4dor!x"\n    }\n  }\n}' }, { [M]: manifest(''), [G]: 'android {\n  signingConfigs {\n    release {\n      storePassword System.getenv("STORE_PASSWORD")\n    }\n    debug {\n      storePassword "android"\n    }\n  }\n}' }],
];

for (const [rule, what, bad, good] of CASES) {
  test(`${rule}: ${what}`, async () => {
    const flawed = makeProject(bad, { pkg: null });
    assert.equal(phone.applies(flawed), true);
    assert.ok(rulesOf(await runCheck(phone, flawed)).includes(rule), 'the flaw is found');
    assert.ok(!rulesOf(await runCheck(phone, makeProject(good, { pkg: null }))).includes(rule), 'clean code is left alone');
  });
}

test('React Native: storage, addresses and buttons with only a picture', async () => {
  const pkg = { dependencies: { 'react-native': '0.80.0' } };
  const app = (body) => makeProject({ 'App.jsx': `import { TouchableOpacity, Text } from 'react-native';\nimport AsyncStorage from '@react-native-async-storage/async-storage';\n${body}` }, { pkg });
  const flawed = app("export const keep = (t) => AsyncStorage.setItem('token', t);\nexport const load = () => fetch('http://api.shop.com/items');\nexport const Bin = ({ go }) => <TouchableOpacity onPress={go}><Ionicons name=\"trash\" /></TouchableOpacity>;");
  const hits = [...await runCheck(js, flawed), ...await runCheck(phone, flawed)];
  assert.deepEqual(rulesOf(hits).filter((r) => /phone|browser|mixed/.test(r)), ['phone-no-description', 'phone-no-https', 'phone-token-stored']);
  const clean = app("export const keep = (t) => AsyncStorage.setItem('theme', t);\nexport const load = () => fetch('https://api.shop.com/items');\nexport const Bin = ({ go }) => <TouchableOpacity onPress={go}><Ionicons name=\"trash\" /><Text>Delete</Text></TouchableOpacity>;");
  assert.deepEqual(rulesOf([...await runCheck(js, clean), ...await runCheck(phone, clean)]).filter((r) => /phone|browser|mixed/.test(r)), []);
});

test('React Native: a button around another one is judged by everything in it', async () => {
  const app = (body) => makeProject({ 'App.jsx': `import { TouchableOpacity, Image, Text } from 'react-native';\nexport default ({ go }) => ${body};` }, { pkg: { dependencies: { 'react-native': '0.80.0' } } });
  const places = async (body) => (await runCheck(phone, app(body))).filter((h) => h.rule === 'phone-no-description').map((h) => h.line);
  const inner = '  <TouchableOpacity>\n    <Image source={logo} />\n  </TouchableOpacity>\n';
  assert.deepEqual(await places(`<TouchableOpacity onPress={() => go(1)}>\n${inner}  <Text>{name}</Text>\n</TouchableOpacity>`), []);
  assert.deepEqual(await places(`<TouchableOpacity onPress={() => go(1)}>\n${inner}</TouchableOpacity>`), [2]);
});

test('an app that Expo builds writes its own iPhone settings', async () => {
  const project = makeProject({ 'app.json': '{"expo":{"plugins":["expo-camera"]}}' }, { pkg: { dependencies: { expo: '^54.0.0', 'react-native': '0.81.0', 'react-native-vision-camera': '^4.0.0' } } });
  assert.deepEqual(await runCheck(phone, project), []);
});

test('an app for a Mac needs no privacy file', async () => {
  const project = makeProject({ 'App/Info.plist': '<plist version="1.0">\n<dict>\n<key>CFBundleExecutable</key>\n<string>App</string>\n<key>LSMinimumSystemVersion</key>\n<string>14.0</string>\n</dict>\n</plist>', 'App/a.swift': 'import AppKit\nUserDefaults.standard.set(true, forKey: "dark")' }, { pkg: null });
  assert.ok(!rulesOf(await runCheck(phone, project)).includes('phone-no-privacy-file'));
});

test('a server in Java is not a phone app', () => {
  assert.equal(phone.applies(makeProject({ 'src/Main.java': 'import org.springframework.boot.SpringApplication;\nclass Main {}' }, { pkg: null })), false);
});
