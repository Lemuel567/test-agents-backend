import semver from 'semver';

// Until when each version gets security updates, taken from the pages of its makers in December 2026. No month: no end is known yet.
// A version that is newer than this list is never reported, so an old copy of SENTINEL misses some, but claims nothing wrong.
const DATA = {
  'Node.js': ['https://nodejs.org/en/about/previous-releases', `4 2018-04, 5 2016-06, 6 2019-04, 7 2017-06, 8 2019-12, 9 2018-06, 10 2021-04, 11 2019-06, 12 2022-04, 13 2020-06, 14 2023-04, 15 2021-06, 16 2023-09,
    17 2022-06, 18 2025-04, 19 2023-06, 20 2026-04, 21 2024-06, 22 2027-04, 23 2025-06, 24 2028-04, 25 2026-06, 26 2029-04`],
  Python: ['https://devguide.python.org/versions/', `2.6 2013-10, 2.7 2020-01, 3.2 2016-02, 3.3 2017-09, 3.4 2019-03, 3.5 2020-09, 3.6 2021-12, 3.7 2023-06, 3.8 2024-10, 3.9 2025-10, 3.10 2026-10,
    3.11 2027-10, 3.12 2028-10, 3.13 2029-10, 3.14 2030-10, 3.15 2031-10`],
  PHP: ['https://www.php.net/supported-versions.php', `5.2 2011-01, 5.3 2014-08, 5.4 2015-09, 5.5 2016-07, 5.6 2018-12, 7.0 2019-01, 7.1 2019-12, 7.2 2020-11, 7.3 2021-12, 7.4 2022-11, 8.0 2023-11,
    8.1 2025-12, 8.2 2026-12, 8.3 2027-12, 8.4 2028-12, 8.5 2029-12, 8.6 2030-12`],
  Ruby: ['https://www.ruby-lang.org/en/downloads/branches/', `1.8 2013-06, 1.9 2015-02, 2.0 2016-02, 2.1 2017-03, 2.2 2018-03, 2.3 2019-03, 2.4 2020-03, 2.5 2021-04, 2.6 2022-04, 2.7 2023-03, 3.0 2024-04,
    3.1 2025-03, 3.2 2026-04, 3.3 2027-03, 3.4 2028-03, 4.0 2029-03`],
  Go: ['https://go.dev/doc/devel/release#policy', `1.8 2018-02, 1.9 2018-08, 1.10 2019-02, 1.11 2019-09, 1.12 2020-02, 1.13 2020-08, 1.14 2021-02, 1.15 2021-08, 1.16 2022-03, 1.17 2022-08, 1.18 2023-02,
    1.19 2023-09, 1.20 2024-02, 1.21 2024-08, 1.22 2025-02, 1.23 2025-08, 1.24 2026-02, 1.25 2026-08, 1.26, 1.27`],
  Java: ['https://adoptium.net/support/', `6 2018-12, 7 2022-07, 8 2032-12, 9 2018-03, 10 2018-09, 11 2032-01, 12 2019-09, 13 2020-03, 14 2020-09, 15 2021-03, 16 2021-09, 17 2029-01, 18 2022-09,
    19 2023-03, 20 2023-09, 21 2031-09, 22 2024-09, 23 2025-03, 24 2025-09, 25 2033-09, 26 2026-09, 27 2027-03`],
  '.NET': ['https://dotnet.microsoft.com/platform/support/policy/dotnet-core', `1.0 2019-06, 1.1 2019-06, 2.0 2018-10, 2.1 2021-08, 2.2 2019-12, 3.0 2020-03, 3.1 2022-12, 5.0 2022-05, 6.0 2024-11, 7.0 2024-05, 8.0 2026-11,
    9.0 2026-11, 10.0 2028-11, 11.0 2028-11`],
  Debian: ['https://wiki.debian.org/DebianReleases', '6 2016-02, 7 2018-05, 8 2020-06, 9 2022-07, 10 2024-06, 11 2026-08, 12 2028-06, 13 2030-06'],
  Ubuntu: ['https://ubuntu.com/about/release-cycle', `14.04 2019-04, 14.10 2015-07, 15.04 2016-02, 15.10 2016-07, 16.04 2021-04, 16.10 2017-07, 17.04 2018-01, 17.10 2018-07, 18.04 2023-05, 18.10 2019-07,
    19.04 2020-01, 19.10 2020-07, 20.04 2025-05, 20.10 2021-07, 21.04 2022-01, 21.10 2022-07, 22.04 2027-06, 22.10 2023-07, 23.04 2024-01, 23.10 2024-07,
    24.04 2029-05, 24.10 2025-07, 25.04 2026-01, 25.10 2026-07, 26.04 2031-05, 26.10 2027-07`],
  'Alpine Linux': ['https://alpinelinux.org/releases/', `3.5 2018-11, 3.6 2019-05, 3.7 2019-11, 3.8 2020-05, 3.9 2020-11, 3.10 2021-05, 3.11 2021-11, 3.12 2022-05, 3.13 2022-11, 3.14 2023-05, 3.15 2023-11,
    3.16 2024-05, 3.17 2024-11, 3.18 2025-05, 3.19 2025-11, 3.20 2026-04, 3.21 2026-11, 3.22 2027-05, 3.23 2027-11, 3.24 2028-06, 3.25 2028-11`],
  CentOS: ['https://endoflife.date/centos', '5 2017-03, 6 2020-11, 7 2024-06, 8 2021-12'],
  PostgreSQL: ['https://www.postgresql.org/support/versioning/', `8.4 2014-07, 9.0 2015-10, 9.1 2016-10, 9.2 2017-11, 9.3 2018-11, 9.4 2020-02, 9.5 2021-02, 9.6 2021-11, 10 2022-11, 11 2023-11, 12 2024-11, 13 2025-11,
    14 2026-11, 15 2027-11, 16 2028-11, 17 2029-11, 18 2030-11, 19 2031-11`],
  MySQL: ['https://endoflife.date/mysql', `5.0 2011-12, 5.1 2013-12, 5.5 2018-12, 5.6 2021-02, 5.7 2023-10, 8.0 2026-04, 8.1 2023-10, 8.2 2024-01, 8.3 2024-04, 8.4 2032-04, 9.0 2024-10,
    9.1 2025-01, 9.2 2025-04, 9.3 2025-07, 9.4 2025-10, 9.5 2026-01, 9.6 2026-04, 9.7 2034-04`],
  MariaDB: ['https://mariadb.org/about/#maintenance-policy', `5.1 2015-02, 5.2 2015-11, 5.3 2017-03, 5.5 2020-04, 10.0 2019-03, 10.1 2020-10, 10.2 2022-05, 10.3 2023-05, 10.4 2024-06, 10.5 2025-06, 10.6 2026-07,
    10.7 2023-02, 10.8 2023-05, 10.9 2023-08, 10.10 2023-11, 10.11 2028-02, 11.0 2024-06, 11.1 2024-08, 11.2 2024-11, 11.3 2024-05, 11.4 2029-05,
    11.5 2024-11, 11.6 2025-02, 11.7 2025-05, 11.8 2028-06, 12.0 2025-11, 12.1 2026-02, 12.2 2026-05, 12.3 2029-06, 13.0 2026-12, 13.1 2027-03`],
  MongoDB: ['https://www.mongodb.com/legal/support-policy/lifecycles', `2.6 2016-10, 3.0 2018-02, 3.2 2018-09, 3.4 2020-01, 3.6 2021-04, 4.0 2022-04, 4.2 2023-04, 4.4 2024-02, 5.0 2024-10, 5.1 2022-01, 5.2 2022-03,
    5.3 2022-07, 6.0 2025-07, 6.1 2023-02, 6.2 2023-04, 6.3 2023-08, 7.0 2027-08, 7.1 2024-01, 7.2 2024-03, 7.3 2024-10, 8.0 2029-10, 8.1 2025-09,
    8.2 2026-07, 8.3 2029-10, 9.0 2031-10`],
  Redis: ['https://endoflife.date/redis', '5.0 2022-04, 6.0 2022-05, 6.2 2027-04, 7.0 2024-07, 7.2 2029-12, 7.4 2029-12, 8'],
  Elasticsearch: ['https://endoflife.date/elasticsearch', '6 2022-02, 7 2026-01, 8 2027-07, 9'],
  nginx: ['https://nginx.org/en/download.html', `1.10 2017-04, 1.11 2017-04, 1.12 2018-04, 1.13 2018-06, 1.14 2019-04, 1.15 2019-05, 1.16 2020-04, 1.17 2020-05, 1.18 2021-04, 1.19 2021-05, 1.20 2022-05,
    1.21 2022-06, 1.22 2023-04, 1.23 2023-05, 1.24 2024-04, 1.25 2024-05, 1.26 2025-04, 1.27 2025-06, 1.28 2026-04, 1.29 2026-05, 1.30, 1.31`],
  'Apache HTTP Server': ['https://httpd.apache.org/dev/release.html', '1.3 2010-02, 2.0 2013-07, 2.2 2017-07, 2.4'],
  Tomcat: ['https://tomcat.apache.org/whichversion.html', '4 2009-06, 5 2012-09, 6 2016-12, 7 2021-03, 8.0 2018-06, 8.5 2024-03, 9.0 2027-03, 10.0 2022-10, 10.1, 11.0'],
  Angular: ['https://angular.dev/reference/releases', `9 2021-08, 10 2021-12, 11 2022-05, 12 2022-11, 13 2023-05, 14 2023-11, 15 2024-05, 16 2024-11, 17 2025-05, 18 2025-11, 19 2026-05, 20 2026-11,
    21 2027-06, 22 2028-06`],
  AngularJS: ['https://docs.angularjs.org/misc/version-support-status', '1 2021-12'],
  Vue: ['https://vuejs.org/about/releases.html', '2 2023-12, 3'],
  Nuxt: ['https://endoflife.date/nuxt', '1 2019-09, 2 2024-06, 3 2026-07, 4'],
  'Next.js': ['https://nextjs.org/support-policy', '9 2020-10, 10 2021-06, 11 2022-01, 12 2022-11, 13 2024-12, 14 2025-10, 15 2027-01, 16 2027-10'],
  'React Native': ['https://github.com/reactwg/react-native-releases/blob/main/docs/support.md', `0.60 2020-07, 0.61 2021-03, 0.62 2021-08, 0.63 2021-10, 0.64 2022-01, 0.65 2022-03, 0.66 2022-06, 0.67 2022-11, 0.68 2023-01, 0.69 2023-06, 0.70 2023-12,
    0.71 2024-04, 0.72 2024-08, 0.73 2024-10, 0.74 2025-01, 0.75 2025-02, 0.76 2025-04, 0.77 2025-06, 0.78 2025-08, 0.79 2025-10, 0.80 2025-12, 0.81 2026-02,
    0.82 2026-04, 0.83 2026-06, 0.84 2026-08, 0.85 2026-10, 0.86 2026-12, 0.87, 0.88, 0.89`],
  Bootstrap: ['https://github.com/twbs/release', '2 2013-08, 3 2019-07, 4 2023-01, 5'],
  Electron: ['https://www.electronjs.org/docs/latest/tutorial/electron-timelines', `11 2021-08, 12 2021-11, 13 2022-02, 14 2022-03, 15 2022-05, 16 2022-05, 17 2022-08, 18 2022-09, 19 2022-11, 20 2023-02, 21 2023-04, 22 2023-10,
    23 2023-08, 24 2023-10, 25 2023-12, 26 2024-02, 27 2024-04, 28 2024-06, 29 2024-08, 30 2024-10, 31 2025-01, 32 2025-03, 33 2025-04, 34 2025-06,
    35 2025-09, 36 2025-10, 37 2026-01, 38 2026-03, 39 2026-05, 40 2026-07, 41 2026-08, 42 2026-10, 43 2027-01, 44 2027-03, 45 2027-04`],
  Django: ['https://www.djangoproject.com/download/#supported-versions', `1.3 2013-02, 1.4 2015-10, 1.5 2014-09, 1.6 2015-04, 1.7 2015-12, 1.8 2018-04, 1.9 2017-04, 1.10 2017-12, 1.11 2020-04, 2.0 2019-04, 2.1 2019-12,
    2.2 2022-04, 3.0 2021-04, 3.1 2021-12, 3.2 2024-04, 4.0 2023-04, 4.1 2023-12, 4.2 2026-04, 5.0 2025-04, 5.1 2025-12, 5.2 2028-04, 6.0 2027-04,
    6.1 2027-12`],
  Laravel: ['https://laravel.com/docs/releases#support-policy', '5.5 2020-08, 5.8 2020-02, 6 2022-09, 7 2021-03, 8 2023-01, 9 2024-02, 10 2025-02, 11 2026-03, 12 2027-02, 13 2028-03'],
  Symfony: ['https://symfony.com/releases', `2.7 2019-05, 2.8 2019-11, 3.0 2017-01, 3.1 2017-07, 3.2 2018-01, 3.3 2018-07, 3.4 2021-11, 4.0 2019-01, 4.1 2019-07, 4.2 2020-01, 4.3 2020-07,
    4.4 2023-11, 5.0 2020-07, 5.1 2021-01, 5.2 2021-07, 5.3 2022-01, 5.4 2029-02, 6.0 2023-01, 6.1 2023-01, 6.2 2023-07, 6.3 2024-01, 6.4 2027-11,
    7.0 2024-07, 7.1 2025-01, 7.2 2025-07, 7.3 2026-01, 7.4 2029-11, 8.0 2026-07, 8.1 2027-01, 8.2 2027-07`],
  WordPress: ['https://wordpress.org/news/2025/06/dropping-security-updates-for-wordpress-versions-4-1-through-4-6/', `3.6 2013-10, 3.7 2022-12, 3.8 2022-12, 3.9 2022-12, 4.0 2022-12, 4.1 2025-07, 4.2 2025-07, 4.3 2025-07, 4.4 2025-07,
    4.5 2025-07, 4.6 2025-07, 4.7`],
  'Ruby on Rails': ['https://rubyonrails.org/maintenance', '4.2 2017-04, 5.0 2018-04, 5.1 2019-08, 5.2 2022-06, 6.0 2023-06, 6.1 2024-10, 7.0 2025-04, 7.1 2025-10, 7.2 2026-08, 8.0 2027-01, 8.1 2027-10'],
  'Spring Boot': ['https://spring.io/projects/spring-boot#support', `1.5 2019-08, 2.0 2019-03, 2.1 2019-10, 2.2 2020-10, 2.3 2021-05, 2.4 2021-11, 2.5 2022-05, 2.6 2022-11, 2.7 2023-06, 3.0 2023-12, 3.1 2024-06,
    3.2 2024-12, 3.3 2025-06, 3.4 2025-12, 3.5 2026-06, 4.0 2026-12, 4.1 2027-07, 4.2 2027-12`],
  Drupal: ['https://www.drupal.org/about/core/policies/core-release-cycles/schedule', `7 2025-01, 8.8 2020-12, 8.9 2021-11, 9.0 2021-06, 9.1 2021-12, 9.2 2022-06, 9.3 2022-12, 9.4 2023-06, 9.5 2023-11, 10.0 2023-12, 10.1 2024-06,
    10.2 2024-12, 10.3 2025-06, 10.4 2025-12, 10.5 2026-07, 10.6 2026-12, 11.0 2025-06, 11.1 2025-12, 11.2 2026-07, 11.3 2026-12, 11.4 2027-04, 11.5 2027-08,
    12.0 2027-08`],
};

const numbers = (version) => version.split('.').map(Number);
const compare = (a, b) => {
  const [x, y] = [numbers(a), numbers(b)];
  return x[0] - y[0] || (x[1] ?? 0) - (y[1] ?? 0);
};

const TABLE = new Map(Object.entries(DATA).map(([product, [link, text]]) => {
  const ends = text.split(/,\s+/).map((e) => e.split(' ')).map(([version, end]) => ({ version, end: end ?? null }));
  return [product, { link, ends: ends.sort((a, b) => compare(a.version, b.version)) }];
}));
const later = (a, b) => (!a.end || (b.end && a.end > b.end) ? a : b);

export const PRODUCTS = [...TABLE.keys()];
export const monthOf = (date) => date.toISOString().slice(0, 7);
export const pageAbout = (product) => TABLE.get(product).link;
export const versionsOf = (product) => TABLE.get(product).ends.map((e) => e.version);

// { product, version, end } when a written version, such as "14.17.0", gets no more updates. Else null.
// isAtLeast: the version itself is not in the list, but a newer one has ended already.
export function endOf(product, written, now) {
  const { ends } = TABLE.get(product);
  const [, major, minor] = /^v?(\d{1,4})(?:\.(\d{1,4}))?/.exec(normal(product, String(written ?? '').trim())) ?? [];
  if (!major) return null;
  const find = (version) => ends.find((e) => e.version === version);
  let known = (minor && find(`${major}.${minor}`)) || find(major);
  // Only the first number: the one of them that lasts longest, because "php:7" means the newest version 7.
  if (!known && !minor) known = ends.filter((e) => e.version.startsWith(`${major}.`)).reduce((a, b) => (a ? later(a, b) : b), null);
  if (known) return known.end && known.end < now ? { product, version: known.version, end: known.end } : null;
  const next = ends.find((e) => compare(e.version, minor ? `${major}.${minor}` : major) > 0);
  return next?.end && next.end < now ? { product, version: minor && next.version.includes('.') ? `${major}.${minor}` : major, end: next.end, isAtLeast: true } : null;
}

// The version to move to: the one that gets updates for the longest time.
export function bestOf(product, now) {
  const alive = TABLE.get(product).ends.filter((e) => !e.end || e.end > now);
  const open = alive.filter((e) => !e.end);
  return open.at(-1) ?? alive.reduce((a, b) => (a && a.end >= b.end ? a : b), null);
}

// Java 8 was called 1.8 for a long time.
const normal = (product, text) => (product === 'Java' ? text.replace(/^1\.(?=\d)/, '') : text);

// Every language writes ranges in its own way. This turns them into the way of npm.
function rangeOf(product, text) {
  const above = (all, a, b) => `>=${a}.${b} <${Number(a) + 1}`;
  let range = text.replace(/@\w+/g, '').replace(/!=\s*[\w.*]+/g, '').replace(/,/g, ' ').replace(/\s*\|{1,2}\s*/g, ' || ');
  if (product === 'Java') range = range.replace(/\b1\.(?=\d)/g, '');
  // Composer: "~7.1" allows every 7 from 7.1 on. Python and Ruby write that as "~=3.8" and "~> 2.6".
  if (/^(PHP|Laravel|Symfony|Drupal)$/.test(product)) range = range.replace(/~\s*(\d+)\.(\d+)(?![\d.])/g, above);
  range = range.replace(/~[>=]\s*(\d+)\.(\d+)(?![\d.])/g, above).replace(/~[>=]\s*/g, '~').replace(/={2,3}\s*/g, '');
  return semver.validRange(range);
}

// The newest version that a range allows, when none of those that it allows gets updates. Else null.
export function endOfRange(product, text, now) {
  if (text.length > 200) return null;
  const range = rangeOf(product, text);
  if (!range || range === '*') return null;
  const allowed = versionsOf(product).filter((v) => semver.intersects(range, `${v}.x`));
  if (!allowed.length) {
    const first = semver.minVersion(range);
    return first && endOf(product, `${first.major}.${first.minor}`, now);
  }
  // Versions that are newer than the list may be allowed too.
  if (semver.intersects(range, `>${versionsOf(product).at(-1)}.x`)) return null;
  const ended = allowed.map((v) => endOf(product, v, now));
  return ended.every(Boolean) ? ended.at(-1) : null;
}
