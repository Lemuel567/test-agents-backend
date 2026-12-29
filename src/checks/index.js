// Every check, in the order they run. Later checks use what earlier ones found out about the app.
import js from './js/index.js';
import python from './text/python.js';
import php from './text/php.js';
import others from './text/others.js';
import archives from './text/archives.js';
import filters from './text/filters.js';
import patterns from './text/patterns.js';
import lookups from './text/lookups.js';
import unread from './text/unread.js';
import phone from './phone/index.js';
import phpExact from './text/php-exact.js';
import queries from './project/queries.js';
import records from './project/orphans.js';
import running from './project/first-start.js';
import structure from './project/structure.js';
import api from './project/api.js';
import fitting from './project/fitting.js';
import graphql from './project/graphql.js';
import accounts from './project/accounts.js';
import decisions from './decisions/index.js';
import encryption from './encryption/index.js';
import ai from './project/ai.js';
import secrets from './project/secrets.js';
import containers from './project/containers.js';
import serverSettings from './project/server-settings.js';
import tables from './project/tables.js';
import upkeep from './project/upkeep.js';
import tests from './project/tests.js';
import docs from './project/docs.js';
import privateData from './project/private-data.js';
import packageLists from './packages/lists.js';
import packageProblems from './packages/problems.js';
import versions from './packages/versions.js';
import pages from './web/pages.js';
import texts from './unfinished/texts.js';
import siteConnection from './site/connection.js';
import siteHeaders from './site/headers.js';
import siteCode from './site/code.js';
import siteBrowser from './site/browser.js';
import sitePages from './site/pages.js';
import siteLinks from './site/links.js';
import sitePictures from './site/pictures.js';
import siteSpeed from './site/speed.js';
import siteVersions from './site/versions.js';

// `step` is shown while the check runs. `share` is roughly how much of the time it takes.
// `shares`: these hand each other what they found out about the code. That is too large to keep, so when it is gone, all of them have to run again.
export const CODE_CHECKS = [
  { check: js, step: 'Reading the JavaScript and TypeScript', share: 30, shares: true },
  { check: python, step: 'Reading the Python', share: 4, shares: true },
  { check: php, step: 'Reading the PHP', share: 4, shares: true },
  { check: others, step: 'Reading the other program code', share: 3, shares: true },
  { check: unread, step: 'Counting the code', share: 1, shares: true },
  { check: lookups, step: 'Reading the lookups in directories and XML files', share: 1, shares: true },
  { check: archives, step: 'Looking at how archives are unpacked', share: 1 },
  { check: filters, step: 'Looking at how dangerous text is filtered', share: 1 },
  { check: patterns, step: 'Looking for patterns that can freeze the app', share: 1 },
  { check: phone, step: 'Reading the phone app', share: 2, shares: true },
  { check: structure, step: 'Following how the files fit together', share: 3, shares: true },
  { check: api, step: 'Mapping the server addresses', share: 3, shares: true },
  { check: fitting, step: 'Comparing the parts of the app with each other', share: 1, shares: true },
  { check: graphql, step: 'Looking at the GraphQL server', share: 1, shares: true },
  { check: accounts, step: 'Looking at password reset and sign-in', share: 1, shares: true },
  { check: decisions, step: 'Looking at who decides what', share: 3, shares: true },
  { check: encryption, step: 'Looking at how data is encrypted', share: 1, shares: true },
  { check: ai, step: 'Looking at how the app uses AI', share: 1, shares: true },
  { check: phpExact, step: 'Looking for PHP code that cannot run', share: 3 },
  { check: secrets, step: 'Looking for passwords and keys', share: 5 },
  { check: privateData, step: 'Looking at what personal data is stored', share: 1 },
  { check: containers, step: 'Reading the Docker and automation files', share: 1 },
  { check: serverSettings, step: 'Reading the server and cloud settings', share: 1 },
  { check: tables, step: 'Reading the database tables', share: 1 },
  { check: queries, step: 'Comparing the queries with the tables', share: 1 },
  { check: records, step: 'Looking at what is deleted together', share: 1 },
  { check: running, step: 'Looking at what the app needs on another computer', share: 1 },
  { check: pages, step: 'Checking the pages and styles', share: 6 },
  { check: texts, step: 'Reading the messages of the app', share: 1 },
  { check: upkeep, step: 'Looking for copies and leftovers', share: 4 },
  { check: tests, step: 'Looking at the tests', share: 2 },
  { check: docs, step: 'Checking the docs and setup', share: 2 },
  { check: packageLists, step: 'Reading the package lists', share: 1 },
  { check: versions, step: 'Looking for versions without security updates', share: 1 },
  { check: packageProblems, step: 'Looking up known problems in the packages', share: 12 },
];

export const SITE_CHECKS = [
  { check: siteConnection, step: 'Checking the secure connection', share: 2 },
  { check: siteHeaders, step: 'Checking the safety headers and cookies', share: 2 },
  { check: siteCode, step: 'Reading the pages, scripts and styles', share: 40 },
  { check: siteBrowser, step: 'Opening the pages in a browser', share: 40 },
  { check: sitePages, step: 'Reading the live pages', share: 8 },
  { check: siteLinks, step: 'Following the links', share: 20 },
  { check: sitePictures, step: 'Looking for missing pictures', share: 8 },
  { check: siteSpeed, step: 'Checking the speed', share: 12 },
  { check: siteVersions, step: 'Looking up the versions that the site shows', share: 4 },
];
