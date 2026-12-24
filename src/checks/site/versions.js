// Versions that the live site shows by itself: those of the libraries on its pages and of the programs that answer. Nothing is tried out.
import semver from 'semver';
import { librariesInAddresses, libraryInName } from '../../engine/libraries.js';
import { isSameSite } from '../../engine/net.js';
import { reportProblems } from '../packages/findings.js';
import { npmRegistry } from '../packages/npm.js';
import { COMES_WITH } from '../packages/page-libraries.js';
import { FRAMEWORKS } from '../packages/places.js';
import { SERVICES } from '../packages/services.js';
import { reportEnded } from '../packages/versions.js';
import { parsePage } from '../web/examine.js';

// Runs inside the page, in the browser. Libraries tell their version to every script there.
export function readVersions() {
  const w = window;
  const $ = w.jQuery;
  const root = (selector) => document.querySelector(selector);
  const ways = {
    jquery: () => $.fn.jquery, 'jquery-ui': () => $.ui.version, 'jquery-migrate': () => $.migrateVersion, 'jquery-mobile': () => $.mobile.version,
    'datatables.net': () => $.fn.dataTable.version, '@fancyapps/fancybox': () => $.fancybox.version, summernote: () => $.summernote.version, jstree: () => $.jstree.version,
    bootstrap: () => w.bootstrap?.Tooltip?.VERSION ?? $.fn.tooltip.Constructor.VERSION,
    angular: () => w.angular.version.full, '@angular/core': () => root('[ng-version]').getAttribute('ng-version'),
    vue: () => w.Vue?.version ?? root('[data-v-app]').__vue_app__.version, react: () => w.React.version, 'react-dom': () => w.ReactDOM.version, next: () => w.next.version,
    // Both of them are called "_".
    lodash: () => w._.runInContext && w._.VERSION, underscore: () => !w._.runInContext && w._.VERSION, backbone: () => w.Backbone.VERSION,
    moment: () => w.moment.version, handlebars: () => w.Handlebars.VERSION, mustache: () => w.Mustache.version, dompurify: () => w.DOMPurify.version, knockout: () => w.ko.version,
    axios: () => w.axios.VERSION, 'chart.js': () => w.Chart.version, d3: () => w.d3.version, leaflet: () => w.L.version, 'video.js': () => w.videojs.VERSION, sweetalert2: () => w.Swal.version, toastr: () => w.toastr.version,
    tinymce: () => `${w.tinymce.majorVersion}.${w.tinymce.minorVersion}`, ckeditor4: () => w.CKEDITOR.version, quill: () => w.Quill.version, codemirror: () => w.CodeMirror.version, trix: () => w.Trix.VERSION,
    highcharts: () => w.Highcharts.version, 'plotly.js': () => w.Plotly.version, echarts: () => w.echarts.version, three: () => `0.${w.THREE.REVISION}.0`, katex: () => w.katex.version,
    jszip: () => w.JSZip.version, xlsx: () => w.XLSX.version, 'pdfjs-dist': () => w.pdfjsLib.version, jspdf: () => w.jspdf.jsPDF.version, dropzone: () => w.Dropzone.version, bootbox: () => w.bootbox.VERSION, uikit: () => w.UIkit.version,
    'swagger-ui-dist': () => w.versions.swaggerUi.version,
  };
  const found = {};
  for (const [name, read] of Object.entries(ways)) {
    try {
      const version = read();
      if (typeof version === 'string') found[name] = version.slice(0, 40);
    } catch { /* This one is not on the page. */ }
  }
  return found;
}

// These are installed as packages, and are updated that way.
const FROM_PACKAGES = new Set(['next', '@angular/core']);
// WordPress and Drupal bring these with them, and close the holes in them themselves.
const COMES_ALONG = new Set(['jquery', 'jquery-ui', 'jquery-migrate', 'underscore', 'backbone', 'lodash', 'moment', 'react', 'react-dom']);

// [{ name, version or range, use, url }], each library once for a page
function librariesOn(page, site) {
  const html = page.rendered ?? page.html;
  const { elements } = parsePage(html);
  const sources = elements.filter((e) => e.tag === 'script' && e.attrs.src).map((e) => e.attrs.src);
  const written = elements.filter((e) => e.tag === 'script' && !e.attrs.src).map((e) => e.node.childNodes?.[0]?.value ?? '');
  const out = [...sources, ...written].flatMap((text) => librariesInAddresses(text)).map((x) => ({ ...x, use: 'link' }));
  for (const src of sources) {
    const url = URL.parse(src, page.url);
    if (!url || !isSameSite(url, new URL(site.url)) || COMES_WITH.test(url.pathname)) continue;
    const found = libraryInName(url.pathname);
    if (found && semver.valid(found.version)) out.push({ ...found, use: 'copy', isGuess: true });
  }
  const bringsOwn = /\/wp-includes\/|\/core\/assets\/vendor\//.test(html);
  for (const [name, text] of Object.entries(page.libraries ?? {})) {
    const said = /^v?(\d+\.\d+(?:\.\d+)?)(-(?:alpha|beta|rc)[.\w]*)?/.exec(text);
    const version = said && semver.valid(`${said[1].split('.').length === 2 ? `${said[1]}.0` : said[1]}${said[2] ?? ''}`);
    if (!version) continue;
    const same = out.filter((x) => x.name === name && (x.range ? semver.satisfies(version, x.range) : x.version === version));
    if (same.length) for (const x of same) Object.assign(x, { version, range: undefined, isGuess: false }); // Now it is certain.
    else if (!bringsOwn || !COMES_ALONG.has(name)) out.push({ name, version, use: FROM_PACKAGES.has(name) ? undefined : 'live' });
  }
  return [...new Map(out.map((x) => [`${x.name} ${x.version ?? x.range}`, x])).values()].map((x) => ({ name: x.name, version: x.version ?? semver.minVersion(x.range).version, range: x.range, exact: !x.range, isGuess: Boolean(x.isGuess), use: x.use, url: page.url, via: x.name, direct: true, dev: false }));
}

const PROGRAMS = [['PHP', /\bPHP\/(\d+\.\d+)/i], ['nginx', /\bnginx\/(\d+\.\d+)/i], ['Apache HTTP Server', /\bApache\/(\d+\.\d+)/i], ['Tomcat', /\bTomcat\/(\d+\.\d+)/i], ['Python', /\bPython\/(\d+\.\d+)/i], ['Drupal', /\bDrupal (\d+)\b/i]];
// Systems that go on closing holes in old programs for some years
const SYSTEM = /\b(Ubuntu|Debian|CentOS|Red ?Hat|AlmaLinux|Rocky|Amazon)\b|[+~-](?:\d+)?(ubuntu|deb)\d|\.el\d/i;

// The programs that the server names in its answers, as places for the check of versions
function programsOf(site) {
  const { headers, html } = site.start;
  const said = ['server', 'x-powered-by', 'x-generator'].filter((name) => headers[name]).map((name) => [name, String(headers[name]).slice(0, 200)]);
  const generator = /<meta[^<>]{0,100}?name=["']?generator["']?[^<>]{0,100}?content=["']([^"'<>]{1,100})/i.exec(html ?? '')?.[1];
  if (generator) said.push(['generator', generator]);
  return said.flatMap(([name, value]) => PROGRAMS.flatMap(([product, pattern]) => {
    const version = pattern.exec(value)?.[1];
    if (!version) return [];
    const isKept = SYSTEM.test(value);
    return [{ holds: [{ product, version }], url: site.url, certainty: isKept ? 'potential' : 'likely', runs: true, how: product === 'Drupal' ? 'Make a copy of its files and its data first.' : 'If you rent the server, the hosting company can change it, often in its control panel.', note: `${name}: ${value.slice(0, 80)}${isKept ? '. The system it runs on may still close holes in it' : ''}` }];
  }));
}

const shown = (site) => (site?.start && !site.blocked ? { libraries: site.pages.filter((p) => p.html).flatMap((p) => librariesOn(p, site)), programs: programsOf(site) } : { libraries: [], programs: [] });

export default {
  id: 'site-versions',
  surface: 'Versions that the live site shows',
  fields: ['dependencies'],
  isExtra: true,
  notApplicable: 'The live site does not show which versions it uses.',
  applies: (site) => Object.values(shown(site)).some((list) => list.length > 0),

  async run({ site, project, report, note, signal, now, services = SERVICES, online = true }) {
    const { libraries, programs } = shown(site);
    const frameworks = libraries.filter((p) => Object.hasOwn(FRAMEWORKS.npm, p.name)).map((p) => ({
      holds: [{ product: FRAMEWORKS.npm[p.name], version: p.version }], url: p.url, certainty: p.exact && !p.isGuess ? 'confirmed' : 'likely', runs: true, note: `${p.name} ${p.version}`,
    }));
    reportEnded([...frameworks, ...programs], report, now);
    if (libraries.length) {
      if (!online) throw new Error('Online lookups are switched off.');
      const { problems, hasAnswer } = await npmRegistry({ services, signal }).problemsOf(libraries);
      if (!hasAnswer) throw new Error('The npm registry could not be reached, so the libraries on the live pages were not looked up.');
      reportProblems(problems, report);
    }
    if (!project) note('On a live site, only the versions that it shows can be looked up. Send the code too to have all packages checked.', { incomplete: true });
  },
};
