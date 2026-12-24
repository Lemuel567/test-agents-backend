// Languages, frameworks, databases and systems in a version that gets no more security updates.
import { bestOf, endOf, endOfRange, monthOf, pageAbout } from './ends.js';
import { placesOf } from './places.js';

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const inWords = (month) => `${MONTHS[Number(month.slice(5)) - 1]} ${month.slice(0, 4)}`;
const monthsBetween = (from, to) => (Number(to.slice(0, 4)) - Number(from.slice(0, 4))) * 12 + Number(to.slice(5)) - Number(from.slice(5));

const DATABASES = ['PostgreSQL', 'MySQL', 'MariaDB', 'MongoDB', 'Redis', 'Elasticsearch'];
// Harder to reach from outside than the language or the web server, or running in the visitor's own browser.
const NEVER_HIGH = new Set([...DATABASES, 'Debian', 'Ubuntu', 'Alpine Linux', 'CentOS', 'Angular', 'AngularJS', 'Vue', 'React Native']);
const NO_NEWER = {
  AngularJS: 'There is no newer AngularJS. Move the pages to Angular, React or Vue step by step.',
  CentOS: 'There is no newer CentOS Linux. Rocky Linux and AlmaLinux were made to take its place.',
};
// Docker images that nobody looks after any more, whatever version they hold.
const GIVEN_UP = {
  openjdk: { end: '2022-07', why: 'Security holes that were found in Java and in the system inside the image since then stay open.', fix: 'Use an image that is still looked after, such as eclipse-temurin or amazoncorretto, with the same Java version. Test the app afterwards.' },
  'mongo-express': { end: '2024-04', why: 'It gives full access to the database, so an open security hole in it is dangerous.', fix: 'Take it out and look at the data with MongoDB Compass, a program on your own computer.' },
};

export default {
  id: 'versions-without-updates',
  surface: 'Versions of languages, frameworks, databases and systems',
  fields: ['dependencies'],
  notApplicable: 'No file says which versions the app runs on.',
  applies: (project) => placesOf(project).length > 0,

  async run({ project, report, now }) {
    reportEnded(placesOf(project), report, now);
  },
};

// places: see places.js. Those of a live site have a url instead of a file, and can say themselves how to change it.
export function reportEnded(all, report, now = new Date()) {
  const month = monthOf(now);
  const answers = new Map(); // large apps name the same version in many places
  const endedOnce = (x) => {
    const key = [x.image ?? x.product, x.version, x.range].join('\n');
    return answers.has(key) ? answers.get(key) : answers.set(key, ended(x, month)).get(key);
  };
  const places = all.map((place) => ({ ...place, ended: place.holds.map(endedOnce).find(Boolean) }));
  // Tests often run on old versions on purpose. They only say something when none of them runs on a version that still gets updates.
  const isTested = new Set(places.filter((p) => p.inAutomation && !p.ended).flatMap((p) => p.holds.map((x) => x.product)));
  const groups = new Map();
  for (const place of places) {
    if (!place.ended || (place.inAutomation && isTested.has(place.ended.product))) continue;
    const { name } = place.ended;
    (groups.get(name) ?? groups.set(name, []).get(name)).push(place);
  }
  for (const [name, list] of groups) {
    const what = list[0].ended;
    // The code of a Go program holds parts of Go itself, so the version that builds it matters as much.
    const runs = list.some((p) => p.runs || (p.isBuild && what.product === 'Go'));
    const texts = { severity: severityOf(what, runs, month), cvss: null, ...(what.isImage ? textsForImage(name) : textsFor(name, what, runs, month, list.every((p) => p.how) ? list[0].how : null)) };
    for (const p of list) report({ rule: 'version-without-updates', group: name, ...texts, ...(p.url ? { url: p.url } : { file: p.file.path, line: p.line }), certainty: p.certainty, note: p.note });
  }
}

function ended({ product, version, range, image }, month) {
  if (image) return Object.hasOwn(GIVEN_UP, image) ? { product: image, name: image, end: GIVEN_UP[image].end, isImage: true } : null;
  const found = range ? endOfRange(product, range, month) : endOf(product, version, month);
  return found && { ...found, name: `${product}${product === '.NET' && Number(found.version) < 4 ? ' Core' : ''} ${found.version}` };
}

// The longer ago, the more holes are known.
function severityOf({ product, end, isImage }, runs, month) {
  const months = monthsBetween(end, month);
  if (!runs || months <= 6 || product === 'Bootstrap') return 'low';
  return months > 48 && !isImage && !NEVER_HIGH.has(product) ? 'high' : 'medium';
}

function textsFor(name, { product, end, isAtLeast }, runs, month, how) {
  const best = bestOf(product, month);
  const move = best ? `Move to a version that still gets updates, such as ${product} ${best.version}${best.end ? ` (until ${inWords(best.end)})` : ''}.` : NO_NEWER[product] ?? 'Move to something that still gets updates.';
  return {
    title: `${name} gets no more security updates`,
    why: `Its makers stopped closing security holes in it in ${inWords(end)}${isAtLeast ? ' or earlier' : ''}. New ones are still found and published, so attackers can look up how to get in.${runs ? '' : ' It is only used to build or test the app here, so it matters less.'}`,
    fix: `${move} ${DATABASES.includes(product) ? 'Make a copy of the data first, because a newer version may store it in another way.' : how ?? 'Change it in every place listed here.'} Test the app afterwards.`,
    links: [{ title: `Which versions of ${product} still get updates`, url: pageAbout(product) }],
  };
}

function textsForImage(name) {
  const { end, why, fix } = GIVEN_UP[name];
  return {
    title: `The Docker image "${name}" gets no more updates`, why: `Its makers stopped updating it in ${inWords(end)}. ${why}`, fix,
    links: [{ title: `About the image "${name}"`, url: `https://hub.docker.com/_/${name}` }],
  };
}
