// Flaws in phone apps for Android and iPhone.
const V = (s) => `CVSS:3.1/${s}`;
const SAFE_STORAGE = 'the Android Keystore, the iPhone Keychain, flutter_secure_storage in Flutter, or expo-secure-store and react-native-keychain in React Native';

export default {
  'phone-password-stored': {
    field: 'security', severity: 'high', cwe: 'CWE-312', cvss: V('AV:L/AC:L/PR:L/UI:N/S:U/C:H/I:H/A:N'),
    title: 'Passwords are saved unprotected on the phone',
    why: 'This storage is an ordinary file. It ends up in backups, and a harmful app on an unlocked ("rooted") phone can read it.',
    fix: `Do not save the password at all. Save a login token instead, in protected storage: ${SAFE_STORAGE}.`,
  },
  'phone-token-stored': {
    field: 'security', severity: 'medium', cwe: 'CWE-922', cvss: V('AV:L/AC:L/PR:L/UI:N/S:U/C:H/I:N/A:N'),
    title: 'Login tokens are saved unprotected on the phone',
    why: 'Whoever can read this file, for example through a backup, can use the account without the password.',
    fix: `Use protected storage: ${SAFE_STORAGE}.`,
  },
  'phone-backup': {
    field: 'security', severity: 'low', cwe: 'CWE-922', cvss: V('AV:P/AC:L/PR:N/UI:N/S:U/C:L/I:N/A:N'),
    title: 'The saved login is copied into backups of the phone',
    why: 'Android copies what an app has saved to the cloud and to new phones, unless the app says no. A login that is saved there goes along.',
    fix: 'Switch these backups off, or name the files that have to stay on the phone in android:dataExtractionRules.',
    example: '<application android:allowBackup="false">',
  },
  'phone-no-https': {
    field: 'security', severity: 'medium', cwe: 'CWE-319', cvss: V('AV:N/AC:H/PR:N/UI:N/S:U/C:H/I:N/A:N'),
    title: 'The app may send data without protection',
    why: 'Traffic to an http:// address is not encrypted, so someone on the same Wi-Fi can read and change it. Phones block it unless the app switches that protection off.',
    fix: 'Use https:// for every address and remove the exception. If you need http:// while you develop, allow only that one address, in the debug version.',
  },
  'phone-open-part': {
    field: 'security', severity: 'medium', cwe: 'CWE-926', cvss: V('AV:L/AC:L/PR:N/UI:R/S:U/C:H/I:L/A:N'),
    title: 'Other apps on the phone can use parts of this app',
    why: 'A harmful app can start this part, send it data or read from it, without the user noticing.',
    fix: 'Set android:exported="false", unless other apps really need it. If they do, protect it with a permission and check everything it receives.',
  },
  'phone-shared-file': {
    field: 'security', severity: 'medium', cwe: 'CWE-922', cvss: V('AV:L/AC:L/PR:L/UI:N/S:U/C:H/I:N/A:N'),
    title: 'Files are saved where other apps can read them',
    why: 'The shared folder of the phone is open to other apps and to anyone with a cable. Private data does not belong there.',
    fix: 'Save files in the app\'s own folder: context.filesDir, or context.cacheDir for something short-lived.',
  },
  'phone-webview': {
    field: 'security', severity: 'medium', cwe: 'CWE-749', cvss: V('AV:N/AC:H/PR:N/UI:R/S:U/C:H/I:L/A:N'),
    title: 'Web pages inside the app can reach into it',
    why: 'The app shows web pages and lets them use its own functions or files. If someone manages to change such a page, that access is theirs.',
    fix: 'Load only your own pages, over https://. Offer them as few functions as possible, and leave file access and debugging switched off.',
  },
  'phone-debuggable': {
    field: 'security', severity: 'high', cwe: 'CWE-489', cvss: V('AV:L/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:N'),
    title: 'The released app can be opened with a debugger',
    why: 'Anyone with the phone and a cable can look inside the running app, read its data and change what it does. Google Play refuses such apps.',
    fix: 'Remove this setting. Android Studio switches debugging on by itself for the versions you test with.',
  },
  'phone-env-inside': {
    field: 'security', severity: 'medium', cwe: 'CWE-522', cvss: V('AV:N/AC:L/PR:N/UI:N/S:U/C:L/I:L/A:N'),
    title: 'A settings file with keys is packed into the app',
    why: 'An app is a ZIP that anyone can open. Every key in this file can be read by everyone who has the app.',
    fix: 'Keep secret keys on your own server and let the app ask that server. Put only values in the app that everyone may see.',
  },
  'phone-wide-permission': {
    field: 'privacy', severity: 'low', cwe: 'CWE-250',
    title: 'The app asks for far-reaching permissions',
    why: 'People do not trust an app that wants more than it needs, and app stores refuse it without a good reason.',
    fix: 'Remove every permission that the app can do without.',
  },
  'phone-no-internet': {
    field: 'reliability', severity: 'high',
    title: 'The released Android app cannot use the internet',
    why: 'Flutter adds this permission only to the version you test with. In the version that people install, every request fails.',
    fix: 'Add this line to android/app/src/main/AndroidManifest.xml, above <application>.',
    example: '<uses-permission android:name="android.permission.INTERNET" />',
  },
  'phone-no-reason-text': {
    field: 'reliability', severity: 'high',
    title: 'The iPhone app fails when it asks for a permission',
    why: 'An iPhone app has to explain why it needs the camera, the microphone or the location. Without that text the app closes or the request fails, and the App Store refuses it.',
    fix: 'Add the missing text to Info.plist.',
    example: '<key>NSCameraUsageDescription</key>\n<string>To take a picture for your profile.</string>',
  },
  'phone-used-after-wait': {
    field: 'reliability', severity: 'medium',
    title: 'A screen is updated after people may have left it',
    why: 'While the app waits for an answer, someone can go back. Updating a screen that is gone causes an error.',
    fix: 'After each wait, check that the screen is still there.',
    example: 'final items = await load();\nif (!mounted) return;\nsetState(() => _items = items);',
  },
  'phone-no-dispose': {
    field: 'reliability', severity: 'low',
    title: 'Screens do not clean up after themselves',
    why: 'Controllers, timers and subscriptions keep running after their screen is closed. The longer the app is used, the slower it gets.',
    fix: 'Switch them off in dispose().',
    example: '@override\nvoid dispose() {\n  _email.dispose();\n  super.dispose();\n}',
  },
  'phone-frozen-screen': {
    field: 'performance', severity: 'medium',
    title: 'The screen freezes while the app works',
    why: 'This work blocks the part of the app that draws the screen, so nothing reacts until it is done. After a few seconds the phone offers to close the app.',
    fix: 'Do the work in the background and update the screen afterwards: a coroutine in Kotlin, async and await in Swift, or an isolate in Flutter.',
  },
  'phone-no-description': {
    field: 'accessibility', severity: 'medium',
    title: 'Buttons or fields in the app have no description',
    why: 'People who use a screen reader only hear "button", and do not know what it does.',
    fix: 'Give each one a short text: tooltip or semanticLabel in Flutter, contentDescription or hint on Android, accessibilityLabel on iPhone and in React Native.',
    example: "IconButton(icon: Icon(Icons.delete), tooltip: 'Delete', onPressed: remove)",
  },
  'phone-text-size': {
    field: 'accessibility', severity: 'medium',
    title: 'Text does not grow with the settings of the phone',
    why: 'Many people set a larger text size on their phone. This text stays small, because its size is fixed.',
    fix: 'Give text sizes in sp.',
    example: 'android:textSize="16sp"',
  },
  'phone-old-target': {
    field: 'setup', severity: 'medium',
    title: 'Google Play no longer accepts this version',
    why: 'New apps and updates have to be made for a recent version of Android. An app for an older version also misses newer protections.',
    fix: 'Raise targetSdk, then test the app on a phone with that version of Android.',
  },
  'phone-no-privacy-file': {
    field: 'setup', severity: 'medium',
    title: 'The App Store may refuse the iPhone app, because its privacy file is missing',
    why: 'Since May 2024, an app has to say why it uses certain functions, such as UserDefaults. Apple can refuse apps that do not.',
    fix: 'In Xcode, add a file of the type "App Privacy" and list each of these functions with its reason.',
    example: `<!-- PrivacyInfo.xcprivacy: the app reads and writes its own settings -->
<key>NSPrivacyAccessedAPITypes</key>
<array>
  <dict>
    <key>NSPrivacyAccessedAPIType</key>
    <string>NSPrivacyAccessedAPICategoryUserDefaults</string>
    <key>NSPrivacyAccessedAPITypeReasons</key>
    <array><string>CA92.1</string></array>
  </dict>
</array>`,
  },
  'phone-debug-signing': {
    field: 'setup', severity: 'low',
    title: 'The released app is signed with a test key',
    why: 'App stores refuse it. Every computer has a different test key, so people who install the app directly may not be able to update it.',
    fix: 'Create your own signing key, keep it outside the project, and use it for the release version.',
  },
};
