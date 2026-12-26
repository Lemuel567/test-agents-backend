// PHP libraries and finished systems, such as PHPMailer or WordPress, that people put into their app as a folder, without a package manager.
// Others wrote that code, so it is not checked. Only its version matters, because old versions have known problems.

import { isExamplePath, isTestPath } from './files.js';

// name: on Packagist, when problems are listed there. file: gives it away, and with: one of these lies near it. All paths are seen from the folder where `file` begins.
// own: how the folder is called when nothing else is in it. Otherwise only `parts` are left out, or everything in the folder when it is `whole`.
// version: where it stands, as [file, pattern]. More than one group is joined with dots.
const LIBRARIES = [
  { name: 'phpmailer/phpmailer', label: 'PHPMailer', file: 'class.phpmailer.php', own: /php_?mailer/, version: [['class.phpmailer.php', /\$Version\s*=\s*['"]([\d.]+)/]],
    parts: /^(?:class\.(?:phpmailer|smtp|pop3|phpmaileroauth(?:google)?)\.php|phpmailerautoload\.php|language\/phpmailer\.lang-[\w-]+\.php)$/ },
  { name: 'phpmailer/phpmailer', label: 'PHPMailer', file: 'phpmailer.php', with: ['smtp.php'], own: /php_?mailer/, version: [['phpmailer.php', /const\s+VERSION\s*=\s*['"]([\d.]+)/]],
    parts: /^(?:phpmailer|smtp|pop3|exception|oauth|oauthtokenprovider|dsnconfigurator)\.php$/ },
  { name: 'tecnickcom/tcpdf', label: 'TCPDF', file: 'tcpdf.php', with: ['include/tcpdf_static.php', 'config/tcpdf_config.php', 'tcpdf_barcodes_1d.php', 'barcodes.php'], own: /tc_?pdf/,
    version: [['include/tcpdf_static.php', /\$tcpdf_version\s*=\s*'([\d.]+)/], ['tcpdf.php', /^\/\/ Version\s*:\s*([\d.]+)/m]],
    parts: /^(?:tcpdf\w*|(?:2d)?barcodes|qrcode|pdf417|htmlcolors|unicode_data|encodings_maps)\.php$|^include\/(?:tcpdf_\w+\.php$|barcodes\/)|^config\/(?:tcpdf_config\w*\.php$|lang\/)|^fonts\/[\w-]+\.(?:php|z)$/ },
  { label: 'FPDF', file: 'fpdf.php', with: ['font/courier.php', 'font/courier.json', 'font/helvetica.php', 'makefont/makefont.php'], own: /fpdf/, parts: /^(?:fpdf\.php$|font\/[\w-]+\.(?:php|json|z)$|makefont\/)/ },
  { name: 'dompdf/dompdf', label: 'Dompdf', file: 'dompdf.php', with: ['options.php', 'dompdf_config.inc.php'], own: /dom_?pdf/, whole: true, version: [['../version', /^\s*v?(\d[\d.]+)/], ['version', /^\s*v?(\d[\d.]+)/]] },
  { name: 'mpdf/mpdf', label: 'mPDF', licence: 'GPL-2.0-only', file: 'mpdf.php', with: ['config_fonts.php', 'classes/ttfontsuni.php', 'config/configvariables.php'], own: /mpdf/, whole: true,
    version: [['mpdf.php', /(?:mPDF_VERSION'\s*,|const\s+VERSION\s*=)\s*'([\d.]+)/]] },
  { name: 'smarty/smarty', label: 'Smarty', file: 'smarty.class.php', with: ['sysplugins/smarty_internal_data.php', 'smarty_compiler.class.php', 'plugins/function.html_options.php'], own: /smarty/, whole: true,
    version: [['smarty.class.php', /(?:SMARTY_VERSION\s*=|\$_version\s*=)\s*['"](?:Smarty-)?([\d.]+)/]] },
  { name: 'phpoffice/phpexcel', label: 'PHPExcel', abandoned: 'phpoffice/phpspreadsheet', file: 'phpexcel.php', with: ['phpexcel/iofactory.php'], own: /phpexcel/, parts: /^phpexcel(?:\.php$|\/)/,
    version: [['phpexcel.php', /@version\s+v?(\d[\d.]+)/]] },
  { name: 'ezyang/htmlpurifier', label: 'HTML Purifier', file: 'htmlpurifier.php', with: ['htmlpurifier/config.php'], own: /html_?purifier/, parts: /^htmlpurifier(?:(?:\.[\w-]+)?\.php$|\/)/,
    version: [['htmlpurifier.php', /(?:\$version|const\s+VERSION)\s*=\s*'([\d.]+)/]] },
  { name: 'studio-42/elfinder', label: 'elFinder', file: 'elfinder.class.php', with: ['elfinderconnector.class.php'], own: /elfinder/, parts: /^elfinder[\w.]*\.php$/,
    version: [['elfinder.class.php', /\$ApiVersion\s*=\s*([\d.]+)[\s\S]{0,900}?\$ApiRevision\s*=\s*(\d+)/]] },
  { name: 'james-heinrich/getid3', label: 'getID3', file: 'getid3.php', with: ['getid3.lib.php'], own: /get_?id3/, parts: /^(?:getid3|module|write|extension)\b[\w.-]*\.php$/, version: [['getid3.php', /\bVERSION\s*=\s*'([\d.]+)/]] },
  { name: 'swiftmailer/swiftmailer', label: 'Swift Mailer', abandoned: 'symfony/mailer', file: 'swift_required.php', with: ['classes/swift.php'], own: /swift_?mailer/, version: [['../version', /Swift-([\d.]+)/]],
    parts: /^(?:swift\w*\.php$|classes\/swift(?:\.php$|\/)|dependency_maps\/|(?:preferences|mime_types)\.php$)/ },
  { name: 'adodb/adodb-php', label: 'ADOdb', file: 'adodb.inc.php', with: ['adodb-time.inc.php', 'adodb-lib.inc.php'], own: /adodb/, whole: true, version: [['adodb.inc.php', /\$ADODB_vers\s*=\s*'[Vv]?([\d.]+)/]] },
  { label: 'NuSOAP', file: 'nusoap.php', with: ['class.soapclient.php', 'class.nusoap_base.php'], own: /nusoap/, parts: /^(?:nusoap\w*|class\.(?:nusoap_base|soap\w*|wsdl\w*|xmlschema))\.php$/ },
  { label: 'PHP QR Code', file: 'qrlib.php', with: ['qrencode.php', 'phpqrcode.php'], own: /qr_?(?:code|lib)/, parts: /^(?:qr(?:lib|const|config|tools|spec|image|input|bitstream|split|rscode|mask|encode)|phpqrcode)\.php$/ },
  { label: 'phpseclib', file: 'crypt/rsa.php', with: ['math/biginteger.php', 'net/ssh2.php'], own: /phpseclib/, parts: /^(?:crypt|math|net|file|system)\// },
  { label: 'PHP-JWT', file: 'jwt.php', with: ['beforevalidexception.php'], own: /jwt/, parts: /^(?:jwt|jwk|key|cachedkeyset|beforevalidexception|expiredexception|signatureinvalidexception|jwtexceptionwithpayloadinterface)\.php$/ },
  { label: 'Stripe', file: 'init.php', with: ['lib/stripe.php'], own: /stripe/ },
  { label: 'Razorpay', file: 'razorpay.php', with: ['src/api.php'], own: /razorpay/ },
];

// Finished systems and frameworks that come as a whole folder tree. folders and files belong to them, the rest was written by the people of the app.
// around: files next to the folder of the framework that come with it, and that people hardly ever change.
const CI_FILES = /^application\/config\/(?:doctypes|foreign_chars|memcached|migration|mimes|profiler|smileys|user_agents)\.php$/;
const WORDPRESS_THEMES = 'twenty[a-z-]+|astra|hello-elementor|generatepress|oceanwp|kadence|neve|divi|avada|flatsome|storefront|blocksy|betheme|enfold|the7|newspaper|woodmart|porto|salient|bridge|sydney|zakra|colibri-wp|hestia';
const DRUPAL_7 = ['includes', 'misc', 'modules', 'profiles', 'scripts', 'themes', 'sites/all/modules/contrib'];
const DRUPAL_7_FILES = /^(?:authorize|cron|index|install|update|xmlrpc)\.php$/;
const SYSTEMS = [
  { product: 'WordPress', label: 'WordPress', file: 'wp-includes/version.php', version: [['wp-includes/version.php', /\$wp_version\s*=\s*'(\d[\d.]*)/]], folders: ['wp-admin', 'wp-includes'],
    files: /^(?:(?:wp-(?!config\.php$)[\w-]+|index|xmlrpc)\.php|wp-content\/(?:(?:plugins\/|themes\/)?index|plugins\/hello)\.php|license\.txt|readme\.html)$/,
    plugins: new RegExp(`^wp-content/(?:plugins/[^/]+(?=/readme\\.txt$)|plugins/(?:js_composer|revslider|elementor-pro|layerslider|wp-rocket|gravityforms)(?=/)|themes/(?:${WORDPRESS_THEMES})(?=/))`) },
  { name: 'codeigniter/framework', label: 'CodeIgniter', file: 'core/codeigniter.php', with: ['core/common.php'], whole: true, folders: ['../user_guide', '../application/views/errors', '../application/errors'], around: CI_FILES,
    version: [['core/codeigniter.php', /CI_VERSION['"]?\s*[=,]\s*['"]([\d.]+)/]] },
  { name: 'codeigniter4/framework', label: 'CodeIgniter', file: 'codeigniter.php', with: ['autoloader/autoloader.php'], whole: true, version: [['codeigniter.php', /CI_VERSION\s*=\s*'([\d.]+)/]] },
  { name: 'yiisoft/yii', label: 'Yii', file: 'yiibase.php', with: ['base/capplication.php'], whole: true, version: [['yiibase.php', /function getVersion\(\)\s*\{\s*return\s*'([\d.]+)/]] },
  { name: 'cakephp/cakephp', label: 'CakePHP', file: 'version.txt', with: ['core/app.php'], needs: /^cake$/, whole: true, version: [['version.txt', /^(\d+\.\d+\.\d+)/m]] },
  { name: 'zendframework/zendframework1', label: 'Zend Framework', file: 'version.php', with: ['loader/autoloader.php'], needs: /^zend$/, whole: true, version: [['version.php', /const\s+VERSION\s*=\s*'([\d.]+)/]] },
  { name: 'drupal/core', label: 'Drupal', file: 'lib/drupal.php', with: ['core.services.yml'], whole: true, folders: ['../modules/contrib', '../themes/contrib', '../profiles/contrib'], version: [['lib/drupal.php', /const\s+VERSION\s*=\s*'([\d.]+)/]] },
  { name: 'drupal/core', label: 'Drupal', file: 'includes/bootstrap.inc', with: ['misc/drupal.js'], folders: DRUPAL_7, files: DRUPAL_7_FILES, version: [['includes/bootstrap.inc', /define\('VERSION',\s*'([\d.]+)/]] },
  { name: 'drupal/core', label: 'Drupal', file: 'authorize.php', with: ['modules/system/system.admin.inc'], folders: DRUPAL_7, files: DRUPAL_7_FILES,
    version: [['includes/bootstrap.inc', /define\('VERSION',\s*'([\d.]+)/], ['changelog.txt', /^Drupal ([\d.]+)/m], ['modules/system/system.info', /^version\s*=\s*"([\d.]+)/m]] },
  { name: 'joomla/joomla-cms', label: 'Joomla', file: 'libraries/src/version.php', with: ['includes/framework.php'], folders: ['libraries', 'includes', 'installation', 'layouts', 'media', 'api', 'cli', 'administrator/includes'],
    version: [['libraries/src/version.php', /MAJOR_VERSION\s*=\s*(\d+)[\s\S]{0,900}?MINOR_VERSION\s*=\s*(\d+)[\s\S]{0,900}?PATCH_VERSION\s*=\s*(\d+)/]] },
  { name: 'opencart/opencart', label: 'OpenCart', file: 'system/startup.php', with: ['catalog/controller/common/home.php'], folders: ['system/engine', 'system/library', 'system/helper'], version: [['index.php', /define\('VERSION',\s*'([\d.]+)/]] },
  { name: 'phpmyadmin/phpmyadmin', label: 'phpMyAdmin', file: 'libraries/classes/config.php', whole: true,
    version: [['libraries/classes/version.php', /\bVERSION\s*=\s*'([\d.]+)/], ['libraries/classes/config.php', /PMA_VERSION'\s*,\s*'([\d.]+)/]] },
  { name: 'phpmyadmin/phpmyadmin', label: 'phpMyAdmin', file: 'libraries/config.class.php', with: ['libraries/common.inc.php'], whole: true, version: [['libraries/config.class.php', /PMA_VERSION'\s*,\s*'([\d.]+)/]] },
];

const BY_FILE = Map.groupBy([...LIBRARIES, ...SYSTEMS.map((s) => ({ ...s, isSystem: true }))], (entry) => entry.file.split('/').at(-1));
// The code of a library often lies in such a folder below its own.
const INNER = /^(?:src|libs?|library|classes|class|source|php|core|inc|includes?)$/;

const join = (dir, path) => {
  const parts = dir ? dir.split('/') : [];
  for (const p of path.split('/')) if (p === '..') parts.pop(); else parts.push(p);
  return parts.join('/');
};
const above = (path) => (path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '');
const nameOf = (path) => path.slice(path.lastIndexOf('/') + 1);

// Looks for them in the list of all paths. ownName: what the app calls itself in its composer.json, because a library can be checked too.
// Gives { found: [{ name, product, label, folder, versionIn: [[path, pattern]] }], folders: Set, files: Map(path → why it is left out) }.
export function findCopied(paths, { ownName = '' } = {}) {
  const found = [];
  const folders = new Set();
  const files = new Map();
  const mains = paths.filter((p) => BY_FILE.has(nameOf(p).toLowerCase()) && !/(^|\/)node_modules\//.test(p));
  if (!mains.length) return { found, folders, files };
  const real = new Map(paths.map((p) => [p.toLowerCase(), p])); // Windows does not care about capitals, and neither do people.
  const has = (dir, path) => real.has(join(dir, path));

  for (const main of mains.sort((a, b) => a.length - b.length)) {
    const low = main.toLowerCase();
    for (const entry of BY_FILE.get(nameOf(low))) {
      if (low !== entry.file && !low.endsWith(`/${entry.file}`)) continue;
      const lowDir = low.slice(0, Math.max(0, low.length - entry.file.length - 1));
      const dir = main.slice(0, lowDir.length);
      if (entry.with && !entry.with.some((p) => has(lowDir, p))) continue;
      if (entry.needs && !entry.needs.test(nameOf(lowDir))) continue;
      if (!entry.isSystem && entry.name && entry.name === ownName) continue;
      const own = [lowDir, INNER.test(nameOf(lowDir)) ? above(lowDir) : null].find((d) => d && entry.own?.test(nameOf(d)));
      const folder = own ? dir.slice(0, own.length) : entry.whole && dir ? dir : null;
      if (entry.whole && !folder) continue;
      if (folder) folders.add(folder);
      const inside = [...(entry.folders ?? [])].map((f) => join(dir, f));
      if (inside.length || entry.files || entry.plugins || (!folder && entry.parts)) {
        const isInside = new Set(inside.map((f) => f.toLowerCase()));
        const start = dir ? `${lowDir}/` : '';
        const next = above(lowDir) ? `${above(lowDir)}/` : '';
        for (const [l, p] of real) {
          for (let d = above(l); d; d = above(d)) if (isInside.has(d)) folders.add(p.slice(0, d.length));
          if (entry.around && l.startsWith(next) && entry.around.test(l.slice(next.length))) files.set(p, `part of ${entry.label}`);
          if (!l.startsWith(start)) continue;
          const rest = l.slice(start.length);
          const plugin = entry.plugins?.exec(rest);
          if (plugin) folders.add(p.slice(0, start.length + plugin[0].length));
          if (entry.files?.test(rest)) files.set(p, `part of ${entry.label}`);
          else if (!folder && entry.parts?.test(rest)) files.set(p, `part of ${entry.label}`);
        }
      }
      if (!found.some((f) => f.label === entry.label && f.dir === dir)) {
        found.push({
          name: entry.name ?? null, product: entry.product ?? null, label: entry.label, abandoned: entry.abandoned, licence: entry.licence, isSystem: Boolean(entry.isSystem), dir, folder: folder ?? dir,
          versionIn: (entry.version ?? []).map(([file, pattern]) => [real.get(join(lowDir, file)), pattern]).filter(([path]) => path),
        });
      }
    }
  }
  // What a system brings with it is updated together with the system.
  const systems = found.filter((f) => f.isSystem);
  const isIn = (path, dir) => path !== dir && path.startsWith(`${dir}/`);
  const partOf = (f) => [...folders].some((d) => (isIn(f.dir, d) || f.dir === d) && systems.some((s) => s !== f && (s.folder === d || s.dir === '' || isIn(d, s.dir)) && s.dir !== f.dir));
  const isOnlyTried = (f) => isTestPath(`${f.folder}/x.php`) || isExamplePath(`${f.folder}/x.php`);
  return { found: found.filter((f) => !partOf(f) && !isOnlyTried(f)), folders, files };
}

// Reads the version out of the files that hold it. open(path) gives the text of a file, or null.
export async function versionsOf(found, open) {
  const out = [];
  const texts = [];
  for (const { versionIn, ...item } of found) {
    let version = null;
    for (const [path, pattern] of versionIn) {
      const text = await open(path);
      const m = text && pattern.exec(text);
      if (!m) continue;
      version = m.slice(1).filter(Boolean).join('.').replace(/\.+$/, '');
      const start = m.index + m[0].indexOf(m[1]);
      out.push({ ...item, version, file: path, line: text.slice(0, start).split('\n').length });
      texts.push({ path, text });
      break;
    }
    if (!version) out.push({ ...item, version: null, isUnknown: versionIn.length > 0 });
  }
  return { copied: out, texts };
}
