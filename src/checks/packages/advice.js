// What to do about a package with known problems.
import semver from 'semver';

const INSTALL = {
  npm: (name, version) => `npm install ${name}@${version}`, PyPI: (name, version) => `pip install "${name}>=${version}"`,
  Packagist: (name, version) => `composer require ${name}:^${version}`, RubyGems: (name) => `bundle update ${name}`, Go: (name, version) => `go get ${name}@v${version}`,
  'crates.io': (name) => `cargo update -p ${name}`, NuGet: (name, version) => `dotnet add package ${name} --version ${version}`, Pub: (name) => `flutter pub upgrade ${name}`,
};
// How to get newer versions of the packages that this one brings in
const UPDATE_ALL = {
  npm: (name) => `Run "npm audit fix" to update the packages inside it. If some remain, install the newest version of ${name}: npm install ${name}@latest.`,
  RubyGems: (name) => `Update the packages it brings in: bundle update ${name}.`,
  Packagist: (name) => `Update the packages it brings in: composer update ${name} --with-all-dependencies.`,
  'crates.io': () => 'Update the packages it brings in: cargo update.',
};
// A name from someone's package list may hold anything. Only ordinary names go into a command that people copy.
const isOrdinary = (name) => name.length < 200 && /^@?\w[\w./:-]*$/.test(name);

// The first version in which all of the problems are closed: { version, after, partial }. after: only a version after this one is safe. partial: some have no fix.
export function fixFor(list) {
  const fixes = list.map((x) => x.fix).filter(Boolean);
  if (!fixes.length) return null;
  const [version] = fixes.map((f) => f.version).sort((a, b) => {
    const [x, y] = [semver.coerce(a, { includePrerelease: true }), semver.coerce(b, { includePrerelease: true })];
    return x && y ? semver.rcompare(x, y) : 0;
  });
  const has = (part) => fixes.find((f) => f.version === version && f[part])?.[part];
  return { version, after: has('after'), isNewest: has('isNewest'), partial: fixes.length < list.length };
}

// own: the entries of the package itself. One can name the version to go to, when the fixed one has other known problems.
function goalOf(own) {
  const fix = fixFor(own.flatMap((p) => p.list));
  const goTo = own.map((p) => p.goTo).find(Boolean);
  return fix && goTo ? { version: goTo, isNewest: true, partial: fix.partial } : fix;
}
const versionOf = (fix) => (fix.isNewest ? `${fix.version}, the newest version` : fix.after ? `a version after ${fix.version}` : `${fix.version} or later`);
const inWords = (name, fix) => (fix.after ? `a version of ${name} after ${fix.version}` : `${name} ${versionOf(fix)}`);
const NOT_ALL = 'Some of the problems have no fix yet.';

export function stepsFor({ ecosystem, name, own, inside, isAlone, advice }) {
  const test = 'Test the app afterwards.';
  if (advice) return [advice, test];
  const steps = [];
  const fix = own.length ? goalOf(own) : null;
  const command = fix && !fix.after && isOrdinary(name) && INSTALL[ecosystem]?.(name, fix.version);
  const decides = own.find((p) => p.package.comesWith)?.package.comesWith;
  if (fix && decides) steps.push(`${decides} decides this version. Update Spring Boot, or set the version of ${name} yourself: ${versionOf(fix)}.`);
  else if (fix) steps.push(`Update ${name} to ${versionOf(fix)}${command ? `: ${command}` : ''}.${fix.partial ? ` ${NOT_ALL}` : ''}`);
  else if (own.length) steps.push(`No fixed version of ${name} is listed. Look for a replacement, or check whether your app uses the affected part.`);
  if (isAlone) {
    const insideFix = fixFor(inside.flatMap((p) => p.list));
    steps.push(`Update the package that needs ${name}, or ${name} itself${insideFix ? ` to ${versionOf(insideFix)}` : ''}.`);
  } else if (inside.length) steps.push((isOrdinary(name) && UPDATE_ALL[ecosystem]?.(name)) || 'Update the packages listed below.');
  return [...steps, test];
}

// Away from a harmful version. A version to go to is only known when the package itself is fine.
export function stepsFromHarm({ ecosystem, name, list }) {
  const fix = fixFor(list.flatMap((p) => p.list));
  const isOwn = list.some((p) => p.package.direct && !p.package.use);
  const command = isOwn && fix && !fix.after && isOrdinary(name) && INSTALL[ecosystem]?.(name, fix.version);
  const steps = [fix ? `Move to ${inWords(name, fix)}${command ? `: ${command}` : ''}.` : 'Check the name letter by letter, because harmful packages often copy the name of a known one. If it is the wrong package, remove it now. If it is the right one, move to a version that is not listed.'];
  const through = [...new Set(list.filter((p) => !p.package.direct).map((p) => p.package.via))].filter((via) => via !== name);
  if (through.length > 1) steps.push(`It comes in through ${through.slice(0, 5).join(', ').replace(/, (?!.*, )/, ' and ')}${through.length > 5 ? ' and others' : ''}. Update those${ecosystem === 'npm' ? ': start with "npm audit fix"' : ''}.`);
  else if (through.length && ecosystem === 'npm') steps.push(`It comes in through ${through[0]}. Run "npm audit fix".${isOrdinary(through[0]) ? ` If that does not help, install the newest version of ${through[0]}: npm install ${through[0]}@latest.` : ''}`);
  else if (through.length) steps.push(`It comes in through ${through[0]}. ${(isOrdinary(through[0]) && UPDATE_ALL[ecosystem]?.(through[0])) || 'Update that package.'}`);
  return [...steps, 'The linked report says what this version does. Change every password and key that was on a computer where it was installed.'];
}

// A library or a system that lies in the app as a copy, without a list that names it.
export function stepsForCopied({ ecosystem, name, own }) {
  const fix = goalOf(own);
  const test = 'Test the app afterwards.';
  const { copied, isSystem, label } = own[0].package;
  if (!fix) return [`No fixed version of ${name} is listed. Look for a replacement, or check whether your app uses the affected part.`];
  if (isSystem) return [`Update ${label} to ${versionOf(fix)}. Its upgrade guide says which files and folders to replace.${fix.partial ? ` ${NOT_ALL}` : ''}`, 'Make a copy of the files and the database before you start.', test];
  const command = !fix.after && isOrdinary(name) && INSTALL[ecosystem]?.(name, fix.version);
  const places = [...new Set(own.map((p) => p.package.copied))];
  const where = places.length > 1 ? `the ${places.length} copies in your app` : ecosystem === 'Maven' ? `the file ${copied}` : copied === '.' ? 'the copy in your app' : `the folder ${copied}/`;
  const tool = ecosystem === 'Maven' ? 'Or let Maven or Gradle bring in the packages, so that one number in a list is all you have to change next time.'
    : command ? `Or install it with Composer and delete the copy, so that one command updates it next time: ${command}.` : null;
  return [`Replace ${where} with ${inWords(name, fix)}.${fix.partial ? ` ${NOT_ALL}` : ''}`, tool, test].filter(Boolean);
}

// A library that pages load by themselves is changed in the page, and not with a command.
export function stepsForPages(name, own) {
  const fix = goalOf(own);
  if (!fix) return [`No fixed version of ${name} is listed. Look for a replacement, or check whether your pages use the affected part.`];
  const goal = inWords(name, fix);
  const uses = new Set(own.map((p) => p.package.use));
  const steps = [];
  if (uses.has('link')) steps.push(`Change the address so that it loads ${goal}. If the tag has an integrity value, use the one that belongs to the new file.`);
  if (uses.has('copy')) steps.push(`Replace the file in your app with ${goal}.`);
  if (uses.has('live')) steps.push(`Let the pages load ${goal}.`);
  if (uses.has('part')) steps.push(`Where ${name} is part of a larger file, update it where that file is made: ${goal}. Then make the file again.`);
  if (uses.has('list')) steps.push(`Change the version in the list: ${goal}.`);
  const major = (v) => semver.coerce(v)?.major ?? 0;
  const next = major(fix.version);
  if (next > Math.min(...own.map((p) => major(p.package.version)))) steps.push(`Some things work differently in version ${next}, so read its upgrade guide first.${name === 'jquery' ? ' The plug-in jQuery Migrate shows what has to change in your code.' : ''}`);
  if (fix.partial) steps.push(NOT_ALL);
  return [...steps, 'Test the pages afterwards.'];
}
