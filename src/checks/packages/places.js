// Where an app says which versions it runs on: Dockerfiles, version files, settings of clouds, tests and packages.
import { sideOf } from '../js/side.js';
import { fillIn, imagesIn, isCompose, isWorkflow } from '../project/containers.js';
import { inImage, NODE_NAMES } from './images.js';
import { otherLists } from './others.js';
import { pageLibraries } from './page-libraries.js';
import { json } from './basics.js';
import { pythonPackages } from './python.js';
import { npmPackages } from './read.js';

const LANGUAGES = { __proto__: null, node: 'Node.js', nodejs: 'Node.js', python: 'Python', ruby: 'Ruby', php: 'PHP', java: 'Java', go: 'Go', golang: 'Go', dotnet: '.NET', dotnetcore: '.NET', 'dotnet-core': '.NET' };
const VERSION_FILES = { __proto__: null, '.nvmrc': 'Node.js', '.node-version': 'Node.js', '.python-version': 'Python', '.ruby-version': 'Ruby', '.php-version': 'PHP', '.java-version': 'Java', '.go-version': 'Go' };
export const FRAMEWORKS = {
  npm: { '@angular/core': 'Angular', angular: 'AngularJS', vue: 'Vue', nuxt: 'Nuxt', next: 'Next.js', electron: 'Electron', bootstrap: 'Bootstrap', 'react-native': 'React Native' },
  PyPI: { django: 'Django' },
  Packagist: { 'laravel/framework': 'Laravel', 'symfony/framework-bundle': 'Symfony', 'symfony/symfony': 'Symfony', 'drupal/core': 'Drupal', 'drupal/core-recommended': 'Drupal' },
  RubyGems: { rails: 'Ruby on Rails' },
};
// Code in these languages runs as part of the app, unless it only helps to build it.
const CODE = { 'Node.js': /^(javascript|typescript)$/, Python: /^python$/, Ruby: /^ruby$/, PHP: /^php$/, Java: /^(java|kotlin|scala)$/, Go: /^go$/, '.NET': /^csharp$/ };
const FOR_BUILDING = /(^|\/)(scripts?|tools?|fastlane|ios|android|macos)\/|(^|\/)((Rake|Gem|Pod|Fast|Gulp|Grunt)file(\.\w+)?|[\w.-]+\.(config|mix)\.[cm]?[jt]s|setup\.py)$/i;

const isAutomation = (f) => isWorkflow(f) || /(^|\/)(\.gitlab-ci|bitbucket-pipelines|azure-pipelines|buildspec|cloudbuild|\.drone)[\w.-]*\.ya?ml$|(^|\/)\.circleci\//.test(f.path);
const isForWork = (f) => /(^|[./_-])(dev|devel|development|devcontainer|local|test|tests|testing|ci|debug|override)([./_-]|$)/i.test(f.path);
const isServer = (f) => isCompose(f) || /^kind:[ \t]*["']?(?:Deployment|StatefulSet|DaemonSet|Pod|Job|CronJob|ReplicaSet)\b/m.test(f.text);

const known = new WeakMap();
// All of them: { holds, file, line, note, certainty, runs, isBuild, inAutomation }. holds: [{ product, version or range }], the most important one first.
// runs: the app itself runs on it, or needs it while it runs. isBuild: it is only there while the app is built.
export function placesOf(project) {
  if (!known.has(project)) known.set(project, [...findPlaces(project)].filter((p) => p.holds.length));
  return known.get(project);
}

function* findPlaces(project) {
  for (const file of project.all) {
    if (file.isTest || file.isExample) continue;
    if (file.lang === 'docker') yield* fromDockerfile(file, project);
    else if (file.lang === 'yaml') yield* fromYaml(file, project);
    if (VERSION_FILES[file.name]) yield* fromVersionFile(file, project);
    else yield* fromSettings(file, project);
    if (/^(yaml|terraform|json|typescript|javascript|python)$/.test(file.lang)) yield* fromCloud(file);
  }
  for (const { file, json: pkg } of project.packages) {
    if (file.isTest || file.isExample) continue;
    for (const [key, value, line] of [['engines.node', pkg.engines?.node, '"node"'], ['volta.node', pkg.volta?.node, '"volta"']]) {
      if (typeof value === 'string') yield { ...written(project, file, file.lines.findIndex((l) => l.includes(line)) + 1, `${key}: ${value.slice(0, 40)}`, 'Node.js'), holds: [{ product: 'Node.js', range: value }] };
    }
  }
  yield* fromPackages(project);
}

// A place that names the version of a language. What only builds or tests the app matters less.
const written = (project, file, line, note, product, version) => ({ holds: [{ product, version }], file, line, note, certainty: 'likely', runs: runsHere(project, product) });
const runsHere = (project, product) => !CODE[product] || project.ask(`runs ${product}`, () => {
  if (product === 'Node.js' && project.hasPackage('next', 'nuxt', '@sveltejs/kit', 'electron')) return true;
  return project.files.some((f) => CODE[product].test(f.lang) && !f.isTest && !FOR_BUILDING.test(f.path) && (product !== 'Node.js' || sideOf(f, project) !== 'browser'));
});

// ---- Docker and other files that name images ----

// Versions are often kept in a file with settings next to it: POSTGRES_VERSION=17
function settingsNear(project, file) {
  const near = project.all.filter((f) => f.lang === 'env' && (f.dir === '' || f.dir === file.dir || file.dir.startsWith(`${f.dir}/`))).sort((a, b) => b.dir.length - a.dir.length);
  const out = new Map();
  for (const f of near) for (const m of f.text.matchAll(/^[ \t]*(\w+)[ \t]*=[ \t]*["']?([\w.:/-]+)["']?[ \t]*$/gm)) if (/VERSION|TAG|IMAGE/i.test(m[1]) && !out.has(m[1])) out.set(m[1], m[2]);
  return out;
}

function* fromDockerfile(file, project) {
  const settings = settingsNear(project, file);
  const images = imagesIn(file, undefined, settings);
  // Only what the last part builds on is there when the app runs.
  let last = images.at(-1);
  while (last?.base) last = last.base;
  for (const x of images) {
    if (x.base || x.image.includes('$')) continue;
    const isHere = !isForWork(file);
    yield { holds: inImage(x.image), file, line: x.line, note: x.image, certainty: x.isGuess ? 'likely' : 'confirmed', runs: x === last && isHere, isBuild: isHere };
  }
  for (const [i, l] of file.lines.entries()) {
    const m = /nodesource\.com\/setup_(\d+)\.x/.exec(l);
    if (m) yield { holds: [{ product: 'Node.js', version: m[1] }], file, line: i + 1, note: m[0], certainty: 'confirmed', runs: !isForWork(file) };
  }
}

function* fromYaml(file, project) {
  const inAutomation = isAutomation(file);
  if (!inAutomation && !isServer(file)) return;
  const settings = settingsNear(project, file);
  const how = { file, certainty: 'likely', runs: !inAutomation && !isForWork(file), inAutomation };
  let lists; // the first line of each name in the file
  for (const [i, l] of file.lines.entries()) {
    const image = /^\s*(?:-\s+)?["']?image["']?\s*:\s*["']?([^\s"'#]+)/.exec(l)?.[1] ?? (inAutomation && /^\s*-\s+["']?((?:node|python|php|ruby|golang|postgres|mysql|mariadb|mongo|redis|elasticsearch):[\w.-]+)["']?\s*$/.exec(l)?.[1]);
    const filled = image && fillIn(image, (name) => settings.get(name));
    if (filled && !filled.includes('$')) yield { ...how, holds: inImage(filled), line: i + 1, note: filled };
    const setup = inAutomation && /^\s*(?:-\s+)?["']?(node|python|ruby|php|java|go|dotnet)-versions?["']?\s*:\s*(.*)$/.exec(l);
    if (!setup) continue;
    lists ??= new Map(file.lines.map((line, at) => [/^\s*(?:-\s+)?([\w-]+)\s*:/.exec(line)?.[1], at]).reverse());
    const versions = versionsAt(file, i, setup[2], lists);
    if (versions.length) yield { ...how, holds: [{ product: LANGUAGES[setup[1]], range: versions.join(' || ') }], line: i + 1, note: `${setup[1]}-version: ${versions.join(', ').slice(0, 60)}` };
    else if (/\b(lts|latest|stable|current)\b/i.test(setup[2])) yield { ...how, holds: [{ product: LANGUAGES[setup[1]], version: 'newest' }], line: i + 1, note: setup[2] };
  }
}

// 22 or [20, 22] or a list below. The line may also only name a value written elsewhere: ${{ matrix.node }}
function versionsAt(file, index, value, lists) {
  const name = /\$\{\{\s*(?:matrix|env)\.([\w-]+)\s*\}\}/.exec(value)?.[1];
  if (name) {
    const at = lists.get(name);
    // Not when that line only names another one again.
    return at === undefined || file.lines[at].includes('${{') ? [] : versionsAt(file, at, file.lines[at].slice(file.lines[at].indexOf(':') + 1), lists);
  }
  const here = value.replace(/#.*$/, '').trim();
  const texts = here ? [here] : [];
  if (!here) for (const l of file.lines.slice(index + 1, index + 20)) if (/^\s*-\s*["']?[\d.x]+["']?\s*(?:#.*)?$/.test(l)) texts.push(l); else break;
  return texts.flatMap((t) => [...t.matchAll(/(?<![\w.$])(\d+(?:\.\d+)*)(?:\.x)?(?!\w)/g)].map((m) => m[1].split('.').slice(0, 2).join('.')));
}

// ---- Files that name the version of a language ----

function* fromVersionFile(file, project) {
  const line = file.lines.findIndex((l) => l.trim() && !/^\s*#/.test(l));
  const text = file.lines[line]?.trim().toLowerCase() ?? '';
  const version = text.startsWith('lts/') ? NODE_NAMES[text.slice(4)] : text.replace(/^[a-z]+-/, '');
  if (version) yield written(project, file, line + 1, text.slice(0, 40), VERSION_FILES[file.name], version);
}

const one = (file, pattern) => pattern.exec(file.text);

function* fromSettings(file, project) {
  const say = (product, version, line, note) => written(project, file, line, String(note).trim().slice(0, 60), product, version);
  const inRange = (product, range, line, note) => ({ ...say(product, null, line, note), holds: [{ product, range }] });
  const isLocked = (name) => project.paths.has(file.dir ? `${file.dir}/${name}` : name);
  if (file.name === '.tool-versions') {
    for (const [i, l] of file.lines.entries()) {
      const m = /^\s*(\w+)\s+(?:[a-z]+-)?(\d[\w.]*)/.exec(l);
      if (m && LANGUAGES[m[1]]) yield say(LANGUAGES[m[1]], m[2], i + 1, l);
    }
  } else if (file.name === 'runtime.txt') {
    const m = /^python-(\d[\d.]*)/.exec(file.text.trim());
    if (m) yield { ...say('Python', m[1], 1, m[0]), certainty: 'confirmed', runs: true };
  } else if (file.name === 'system.properties') {
    const m = one(file, /^java\.runtime\.version[ \t]*=[ \t]*(\d[\d.]*)/m);
    if (m) yield { ...say('Java', m[1], file.lineAt(m.index), m[0]), certainty: 'confirmed', runs: true };
  } else if (file.name === 'Pipfile') {
    const m = one(file, /^python_(?:full_)?version[ \t]*=[ \t]*["'](\d[\d.]*)/m);
    if (m) yield say('Python', m[1], file.lineAt(m.index), `${m[0]}"`);
  } else if (file.name === 'pyproject.toml') {
    const m = one(file, /^(?:requires-python|python)[ \t]*=[ \t]*["']([^"'\n]{1,60})["']/m);
    if (m) yield inRange('Python', m[1], file.lineAt(m.index), m[0]);
  } else if (file.name === 'Gemfile') {
    const m = one(file, /^[ \t]*ruby[ \t(]+['"]([^'"\n]{1,40})['"]/m);
    if (m) yield inRange('Ruby', m[1], file.lineAt(m.index), m[0]);
    const rails = !isLocked('Gemfile.lock') && one(file, /^[ \t]*gem[ \t(]+['"]rails['"][ \t]*,[ \t]*['"]([^'"\n]{1,40})['"]/m);
    if (rails) yield { ...inRange('Ruby on Rails', rails[1], file.lineAt(rails.index), rails[0]), runs: true };
  } else if (file.name === 'composer.json') {
    const all = json(file);
    const lineOf = (text) => file.lines.findIndex((l) => l.includes(`"${text}"`)) + 1;
    if (typeof all.config?.platform?.php === 'string') yield say('PHP', all.config.platform.php, lineOf('platform'), `config.platform.php: ${all.config.platform.php}`);
    else if (typeof all.require?.php === 'string') yield inRange('PHP', all.require.php, lineOf('php'), `php: ${all.require.php}`);
    if (!isLocked('composer.lock')) for (const [name, product] of Object.entries(FRAMEWORKS.Packagist)) if (typeof all.require?.[name] === 'string') yield { ...inRange(product, all.require[name], lineOf(name), `${name} ${all.require[name]}`), runs: true };
  } else if (/\.(?:cs|fs|vb)proj$|(^|\/)Directory\.Build\.props$/.test(file.path)) {
    const m = one(file, /<TargetFrameworks?>([^<]{1,200})<\/TargetFrameworks?>/);
    const targets = (m?.[1] ?? '').split(';').map((t) => t.trim()).filter(Boolean);
    const versions = targets.map((t) => /^(?:netcoreapp|net)(\d+\.\d)(?:-[\w.]+)?$/.exec(t)?.[1]);
    // A library that supports other targets too leaves the choice to the app that uses it.
    if (versions.length && versions.every(Boolean)) yield { ...inRange('.NET', versions.join(' || '), file.lineAt(m.index), targets.join(', ')), certainty: 'confirmed', runs: true };
  } else if (/^(netlify\.toml|render\.ya?ml)$/.test(file.name)) {
    for (const m of file.text.matchAll(/\b(NODE|PYTHON|PHP|RUBY|GO)_VERSION\b["']?[ \t]*(?:[:=]|\n[ \t]*value:)[ \t]*["']?v?(\d[\d.]*)/g)) yield say(LANGUAGES[m[1].toLowerCase()], m[2], file.lineAt(m.index), `${m[1]}_VERSION: ${m[2]}`);
  }
}

// Functions in the cloud name the language they run on: "nodejs22.x", "python313" or Runtime.PYTHON_3_13
function* fromCloud(file) {
  if (!/runtime/i.test(file.text)) return;
  const place = (m, product, version) => ({ holds: [{ product, version }], file, line: file.lineAt(m.index), note: m[1], certainty: 'confirmed', runs: true });
  for (const m of file.text.matchAll(/\bruntime["']?[ \t]*[:=][ \t]*["']?((nodejs|python|ruby|dotnetcore|dotnet|java|go|php)(\d[\d.]{0,8})x?)\b/gi)) {
    const digits = m[3].replace(/\.$/, '');
    const isShort = /^(?:python|ruby|php|go)$/i.test(m[2]) && /^\d{2,3}$/.test(digits); // python313 means 3.13
    yield place(m, LANGUAGES[m[2].toLowerCase()], isShort ? `${digits[0]}.${digits.slice(1)}` : digits);
  }
  for (const m of file.text.matchAll(/\b(Runtime\.(NODEJS|PYTHON|RUBY|JAVA|DOTNET_CORE|DOTNET)_(\d+)(?:_(\d+))?)/g)) yield place(m, LANGUAGES[m[2].toLowerCase().replace('_', '')], m[4] ? `${m[3]}.${m[4]}` : m[3]);
}

// ---- Frameworks on the package lists ----

function* fromPackages(project) {
  const from = (ecosystem, p) => {
    const product = Object.hasOwn(FRAMEWORKS[ecosystem] ?? {}, p.name.toLowerCase()) && FRAMEWORKS[ecosystem][p.name.toLowerCase()];
    const range = p.range && !(p.version && p.exact) ? p.range : null;
    // Electron is listed under the tools, but it becomes part of the app.
    if (!product || p.direct === false || (p.dev && product !== 'Electron') || !(range || p.version)) return [];
    return [{ holds: [range ? { product, range } : { product, version: p.version }], file: project.fileAt(p.file), line: p.line, note: `${p.name} ${range ?? p.version}`, certainty: range || p.isGuess ? 'likely' : 'confirmed', runs: true }];
  };
  for (const p of [...npmPackages(project), ...pageLibraries(project).packages]) yield* from('npm', p);
  for (const p of pythonPackages(project)) yield* from('PyPI', p);
  const { packages, springBoot } = otherLists(project);
  for (const p of packages) yield* from(p.ecosystem, p);
  for (const c of project.copied) if (c.product && c.version) yield { holds: [{ product: c.product, version: c.version }], file: project.fileAt(c.file), line: c.line, note: `${c.label} ${c.version}`, certainty: 'confirmed', runs: true };
  for (const b of springBoot) yield { holds: [{ product: 'Spring Boot', version: b.version }], file: project.byPath.get(b.file), line: b.line, note: `Spring Boot ${b.version}`, certainty: 'confirmed', runs: true };
}
