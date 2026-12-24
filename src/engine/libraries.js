// Well-known libraries that pages load by themselves. Knows them by the address they are loaded from, by the name of the file, and by what stands in it.
import semver from 'semver';

// The name on npm: [what its files and folders are called, what stands at the top of a file before the version].
const LIBRARIES = {
  jquery: ['jquery', 'jQuery (?:JavaScript Library )?v'],
  'jquery-ui': ['jquery-ui|jqueryui|jquery\\.ui', 'jQuery UI (?:- )?v?'],
  'jquery-migrate': ['jquery-migrate|jquery\\.migrate', 'jQuery Migrate (?:- )?v'],
  'jquery-mobile': ['jquery-mobile|jquery\\.mobile', 'jQuery Mobile '],
  'jquery-validation': ['jquery-validation|jquery-validate|jquery\\.validate', 'jQuery Validation Plugin (?:- )?v?'],
  'jquery-form': ['jquery-form|jquery\\.form', 'jQuery Form Plugin\\s+\\*?\\s*version: '],
  bootstrap: ['bootstrap|twitter-bootstrap', 'Bootstrap(?::? [\\w-]+\\.js)? v|bootstrap-\\w+\\.js v'],
  'bootstrap-select': ['bootstrap-select', 'Bootstrap-select v'],
  'bootstrap-table': ['bootstrap-table'],
  bootbox: ['bootbox|bootbox\\.js', 'bootbox\\.js \\[?v?'],
  angular: ['angular|angular\\.js|angularjs', 'AngularJS v'],
  vue: ['vue', '(?:Vue\\.js|vue) v'],
  react: ['react', 'React (?:\\(with addons\\) )?v'],
  'react-dom': ['react-dom', 'ReactDOM v'],
  lodash: ['lodash|lodash\\.js', 'lodash |Lo-Dash '],
  underscore: ['underscore|underscore\\.js', 'Underscore\\.js '],
  backbone: ['backbone|backbone\\.js', 'Backbone\\.js '],
  moment: ['moment|moment\\.js|moment-with-locales', 'moment\\.js\\s+//!? ?version ?: '],
  handlebars: ['handlebars|handlebars\\.js', 'handlebars v'],
  mustache: ['mustache|mustache\\.js'],
  dompurify: ['dompurify|purify', 'DOMPurify '],
  knockout: ['knockout', 'Knockout JavaScript library v'],
  'chart.js': ['chart|chart\\.js|chartjs', 'Chart\\.js(?:\\s+\\*?\\s*https?:\\S+\\s+\\*?\\s*Version:)? v?'],
  select2: ['select2', 'Select2 '],
  axios: ['axios', 'axios v'],
  'highlight.js': ['highlight|highlight\\.js', 'highlight\\.js v?'],
  sweetalert2: ['sweetalert2|limonte-sweetalert2', 'sweetalert2 v'],
  toastr: ['toastr|toastr\\.js'],
  'datatables.net': ['datatables|jquery\\.datatables', 'DataTables '],
  tinymce: ['tinymce'],
  ckeditor4: ['ckeditor'],
  summernote: ['summernote', '(?:Summernote|Super simple wysiwyg editor) v'],
  quill: ['quill', 'Quill Editor v'],
  'froala-editor': ['froala-editor|froala_editor', 'froala_editor v'],
  trix: ['trix', 'Trix '],
  easymde: ['easymde', 'easymde v'],
  codemirror: ['codemirror'],
  d3: ['d3', 'https://d3js\\.org v'],
  c3: ['c3'],
  highcharts: ['highcharts', 'High(?:charts|maps|stock) JS v'],
  'plotly.js': ['plotly|plotly\\.js', 'plotly\\.js (?:\\([\\w -]+\\) )?v'],
  echarts: ['echarts'],
  three: ['three|three\\.js'],
  leaflet: ['leaflet', 'Leaflet '],
  'video.js': ['video|video\\.js', 'Video\\.js '],
  'socket.io-client': ['socket\\.io', 'Socket\\.IO v'],
  jszip: ['jszip', 'JSZip v'],
  jspdf: ['jspdf', 'jsPDF - PDF Document creation from JavaScript\\s+\\*?\\s*Version '],
  xlsx: ['xlsx'],
  'pdfjs-dist': ['pdf|pdf\\.js'],
  marked: ['marked'],
  'markdown-it': ['markdown-it', 'markdown-it '],
  showdown: ['showdown', 'showdown v '],
  mermaid: ['mermaid'],
  katex: ['katex'],
  mathjax: ['mathjax'],
  prismjs: ['prism'],
  swiper: ['swiper', 'Swiper '],
  fullcalendar: ['fullcalendar', 'FullCalendar v'],
  '@fancyapps/fancybox': ['fancybox|jquery\\.fancybox', 'fancyBox v'],
  'owl.carousel': ['owl\\.carousel|owlcarousel2?', '(?:jQuery )?Owl ?Carousel v'],
  jstree: ['jstree', 'jsTree (?:- v)?'],
  uikit: ['uikit', 'UIkit '],
  vuetify: ['vuetify', 'Vuetify v'],
  'crypto-js': ['crypto-js'],
  dropzone: ['dropzone'],
  'blueimp-file-upload': ['blueimp-file-upload|jquery\\.fileupload'],
  dojo: ['dojo'],
  'swagger-ui-dist': ['swagger-ui|swagger-ui-bundle|swagger-ui-dist'],
};

const entries = Object.entries(LIBRARIES);
const BY_NAME = entries.map(([npm, [names]]) => [npm, new RegExp(`^(?:${names})$`, 'i')]);
// "twitter-bootstrap" gives "bootstrap", the name to look up. Null for anything that is not well known.
export const npmName = (name) => BY_NAME.find(([, names]) => names.test(name))?.[0] ?? null;

// jquery-3.7.1.slim.min.js holds a name, perhaps a version, and what kind of file it is.
const KIND = 'min|slim|bundle|full|all|umd|global|prod|production|core|browser|pkgd|debug|src|pack|packed|complete|standalone|runtime|custom|dev|development|latest|lite|bs[345]|legacy|esm';
const FILE_NAME = new RegExp(`^(.+?)(?:[.-]?v?(\\d+\\.\\d+(?:\\.\\d+)?))?((?:[.-](?:${KIND}))*)(?:[.-]v?(\\d+\\.\\d+\\.\\d+))?\\.m?js$`, 'i');
// The library that a file is named after: { name, version }, or null.
export function libraryInName(path) {
  const file = path.slice(path.lastIndexOf('/') + 1);
  const m = file.length < 100 ? FILE_NAME.exec(file) : null;
  const name = m && npmName(m[1]);
  return name ? { name, version: m[2] ?? m[4] ?? null } : null;
}

// ---- What stands in the file ----

const COMMENT = /\/[*/][\s/*!;=_-]*/g;
const withHead = entries.filter(([, [, head]]) => head);
// WordPress closes the holes in its own copy ("1.12.4-wp"), and "+CommonJS" is one small part of jQuery UI.
const HEAD = new RegExp(`^(?:@(?:license|preserve)\\s+\\*?\\s*){0,3}(?:${withHead.map(([, [, head]]) => `(${head})`).join('|')})(\\d+\\.\\d+(?:\\.\\d+)?(?:-(?:alpha|beta|rc)[.\\d]*)?)(?![\\d.]*\\d|-wp\\b|\\+CommonJS)`, 'i');
// What has to follow. Plug-ins name the jQuery that they were made for, and the small parts of Lodash count their versions on their own.
const FOLLOWED_BY = {
  jquery: /^[^\n]{0,500}(?:(?:\(c\)|jquery\.(?:org|com))|\n\s*\*?\s*https?:\/\/jquery\.com)/i,
  bootstrap: /^\s*(?:\(http|\n|\*)/,
  lodash: /^(?![\s\S]{0,300}\bmodularize\b)/,
};
const REACT = /^\s*\*?\s*(react(?:-dom)?)\.(?:development|production|profiling)/;

// The library that a comment in a file belongs to: { name, version }, or null. `from` is where the words of the comment begin.
function readHead(text, from) {
  const m = HEAD.exec(text.slice(from, from + 160));
  if (!m) return null;
  const after = text.slice(from + m[0].length, from + m[0].length + 600);
  let name = withHead[withHead.findIndex((_, i) => m[i + 1])][0];
  if (FOLLOWED_BY[name] && !FOLLOWED_BY[name].test(after)) return null;
  if (name === 'react') { // react-dom.production.min.js says "React v16.8.6" too, and so do its small helpers.
    const file = /^\s*\*?\s*([\w-]+)\.(?:[\w-]+\.)*js\b/.exec(after);
    if (file) name = REACT.exec(after)?.[1] ?? null;
  }
  return name && { name, version: m.at(-1) };
}

// Whether a file begins the way such a library does, whatever its name is. "// Select2 4.0 for the list of cities" is somebody's own note.
export function beginsAsLibrary(text) {
  const start = /^[\s;]*\/[*/][\s/*!;=_-]*/.exec(text.slice(0, 400));
  return Boolean(start && readHead(text, start[0].length)) && /\(c\)|copyright|licen[cs]e|https?:\/\//i.test(text.slice(0, 800).split('*/')[0]);
}

// The libraries in one script: [{ name, version, index, isGuess }]. One file can hold many of them.
// isCopy: the file was not written by hand, so what its code says about a version is about the library.
export function librariesInFile(path, text, { isCopy = true } = {}) {
  const out = [];
  const add = (name, written, index, isGuess = false) => {
    // The very first jQuery 1.7 was called just that.
    const version = /^\d+\.\d+$/.test(written ?? '') && name.startsWith('jquery') ? `${written}.0` : written;
    if (semver.valid(version) && !out.some((x) => x.name === name && x.version === version)) out.push({ name, version, index, isGuess });
  };
  for (const start of text.matchAll(COMMENT)) {
    const found = readHead(text, start.index + start[0].length);
    if (found) add(found.name, found.version, start.index);
  }
  // The newer ones of Lodash write their version further down.
  const lodash = /lodash\.com\/(?:license|>)/i.exec(text);
  const version = lodash && /(?:\bVERSION\s*=\s*|[\w$]=)["'](\d\.\d+\.\d+)["']/.exec(text.slice(lodash.index, lodash.index + 15_000))?.[1];
  if (version) add('lodash', version, lodash.index);
  if (out.length) return out;
  const file = libraryInName(path);
  if (file?.version) add(file.name, file.version, 0, true);
  else if (file && isCopy) add(file.name, versionInside(file.name, text), 0, true);
  return out;
}

const INSIDE = {
  tinymce: /\bVersion: (\d+\.\d+\.\d+) \(|^\/\/ (\d+\.\d+\.\d+) \(\d{4}-/m,
  'pdfjs-dist': /\b(?:pdfjsVersion|apiVersion)\s*[=:]\s*["'](\d+\.\d+\.\d+)["']/,
  xlsx: /\bmake_xlsx_lib\(\w+\)\s*\{\s*\w+\.version\s*=\s*["'](\d+\.\d+\.\d+)["']/,
  mermaid: /"name":\s*"mermaid",\s*"version":\s*"(\d+\.\d+\.\d+)"/,
  'swagger-ui-dist': /\bPACKAGE_VERSION:\s*"(\d+\.\d+\.\d+)"/,
  three: /\bREVISION\s*[:=]\s*["'](\d{2,3})["']/,
};
// These hold other libraries with versions of their own, or none at all.
const NO_VERSION_INSIDE = new Set(['socket.io-client', 'codemirror', 'mathjax', 'blueimp-file-upload', 'dojo']);
// Three.js counts "r128" on the page and 0.128.0 on npm.
const fromRevision = (n) => n && (/^\d+$/.test(n) ? `0.${Number(n)}.0` : n);
// The version that the code of a library gives itself, when it names only one.
function versionInside(name, text) {
  if (NO_VERSION_INSIDE.has(name)) return null;
  if (INSIDE[name]) return fromRevision(INSIDE[name].exec(text)?.slice(1).find(Boolean)) ?? null;
  const only = (re) => {
    const all = new Set();
    for (const m of text.matchAll(re)) if (all.add(m[1]).size > 1) return null;
    return [...all][0] ?? null;
  };
  // Leaves out the version of core-js, which many tools add: { version: '3.6.0', mode: 'global' }
  const labelled = /\b(?:VERSION|version)["']?\s?[:=]\s?["']v?(\d+\.\d+\.\d+)["' ](?!,\s{0,20}mode\b)/g;
  return only(labelled) ?? (labelled.test(text) ? null : only(/[=:]\s?["'](\d+\.\d+\.\d+)["']/g));
}

// ---- Where a page loads it from ----

// Most public file hosts keep a file under /name/version/, the ones for npm under /name@version.
const HOSTS = 'cdnjs\\.cloudflare\\.com|ajax\\.googleapis\\.com|cdn\\.jsdelivr\\.net|(?:www\\.)?unpkg\\.com|esm\\.sh|(?:maxcdn|stackpath|netdna)\\.bootstrapcdn\\.com|code\\.jquery\\.com|ajax\\.aspnetcdn\\.com|code\\.highcharts\\.com|cdn\\.(?:datatables\\.net|ckeditor\\.com|socket\\.io|quilljs\\.com|plot\\.ly|staticfile\\.(?:org|net)|bootcss\\.com|bootcdn\\.net)|cdn\\.sheetjs\\.com|lib\\.baomitu\\.com|d3js\\.org';
const ADDRESS = new RegExp(`//(${HOSTS})/([\\w@.+/%,-]{1,300})`, 'gi');
const FIXED_NAME = { 'cdn.datatables.net': 'datatables.net', 'cdn.ckeditor.com': 'ckeditor4', 'cdn.socket.io': 'socket.io-client', 'cdn.quilljs.com': 'quill', 'code.highcharts.com': 'highcharts' };
// Addresses that sound like the newest version and are not. They stay what they were:
// https://blog.jquery.com/2014/07/03/dont-use-jquery-latest-js/ and https://github.com/plotly/plotly.js#load-via-script-tag
const FROZEN = [
  [/^code\.jquery\.com\/jquery-latest(?:\.min)?\.js$/i, 'jquery', '1.11.1'],
  [/^ajax\.googleapis\.com\/ajax\/libs\/jquery\/1\/jquery(?:\.min)?\.js$/i, 'jquery', '1.11.1'],
  [/^cdn\.plot\.ly\/plotly-latest(?:\.min)?\.js$/i, 'plotly.js', '1.58.5'],
];
export const HAS_ADDRESS = new RegExp(`//(?:${HOSTS})/`, 'i');

// All of them in a text: [{ name, version or range, index, address }]
export function librariesInAddresses(text) {
  const out = [];
  for (const m of text.matchAll(ADDRESS)) {
    const host = m[1].toLowerCase().replace(/^www\./, '');
    // cdn.jsdelivr.net/combine/npm/jquery@3.2.1,npm/bootstrap@3.3.7
    for (const path of m[2].replace(/^combine\//, '').split(',')) {
      const found = fromAddress(host, path);
      if (found) out.push({ ...found, index: m.index, address: `${host}/${path}`.slice(0, 120) });
    }
  }
  return out;
}

function fromAddress(host, path) {
  // Styles and pictures of a library do no harm.
  if (/\.(?:css|map|png|jpe?g|gif|svg|json|woff2?|ttf|eot)$/i.test(path)) return null;
  const frozen = FROZEN.find(([address]) => address.test(`${host}/${path}`));
  if (frozen) return { name: frozen[1], version: frozen[2] };
  if (/^(?:cdn\.jsdelivr\.net|unpkg\.com|esm\.sh)$/.test(host)) {
    const m = /^(?:npm\/)?((?:@[\w.-]+\/)?[\w.-]+)@v?(\d[\w.-]*)(?:[/+]|$)/.exec(path);
    if (m) {
      const name = m[1].toLowerCase();
      return semver.valid(m[2]) ? { name, version: m[2] } : semver.validRange(m[2]) ? { name, range: m[2] } : null;
    }
  }
  const inPath = /^(?:ajax\/)?(?:libs\/)?(?:([\w.-]+)\/)??(?:v?(\d+\.\d+\.\d+(?:-[\w.]+)?)|r(\d{2,3}))\//i.exec(path);
  if (inPath) {
    const name = FIXED_NAME[host] ?? (host === 'code.jquery.com' ? (inPath[1] === 'ui' ? 'jquery-ui' : null) : npmName(inPath[1] ?? ''));
    const version = inPath[2] ?? (name === 'three' ? fromRevision(inPath[3]) : null);
    return name && semver.valid(version) ? { name, version } : null;
  }
  const inName = libraryInName(path);
  return inName && semver.valid(inName.version) ? inName : null;
}
