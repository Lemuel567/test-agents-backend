// The check for languages, frameworks, databases and systems that get no more security updates.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import versions from '../src/checks/packages/versions.js';
import { bestOf, endOf, endOfRange, pageAbout, PRODUCTS, versionsOf } from '../src/checks/packages/ends.js';
import { inImage } from '../src/checks/packages/images.js';
import { buildFindings } from '../src/engine/report.js';
import { makeProject, runCheck } from './helpers.js';

const TODAY = new Date('2026-12-24T12:00:00Z');
const SERVER = { 'server.js': "const express = require('express');\nconst app = express();\napp.listen(3000);\n" };

// The findings as short texts: "high confirmed Node.js 8"
async function found(files, { now = TODAY, pkg = null } = {}) {
  const project = makeProject(files, { pkg });
  const hits = await runCheck(versions, project, { now });
  return buildFindings(hits.map((h) => ({ ...h, check: versions.id })), project)
    .map((f) => `${f.severity} ${f.certainty} ${f.title.replace(/ gets no more (security )?updates$/, '')}`);
}

test('The table of end dates is complete and in order', () => {
  assert.ok(PRODUCTS.length > 30);
  for (const product of PRODUCTS) {
    const list = versionsOf(product);
    assert.equal(new Set(list).size, list.length, product);
    assert.match(pageAbout(product), /^https:\/\/[\w./#-]+$/, product);
    for (const v of list) {
      assert.match(v, /^\d+(\.\d+)?$/, `${product} ${v}`);
      const ended = endOf(product, v, '2099-01');
      if (ended) assert.match(ended.end, /^20[0-3]\d-(0[1-9]|1[0-2])$/, `${product} ${v}`);
    }
  }
});

test('Versions are compared with the table, also short, long and unknown ones', () => {
  const at = (product, version) => {
    const e = endOf(product, version, '2026-12');
    return e && `${e.version} ${e.end}${e.isAtLeast ? ' or earlier' : ''}`;
  };
  assert.equal(at('Node.js', 'v14.17.0'), '14 2023-04');
  assert.equal(at('Node.js', '3'), '3 2018-04 or earlier');
  assert.equal(at('Python', '2'), '2.7 2020-01');
  assert.equal(at('PHP', '7'), '7.4 2022-11'); // "7" means the newest of them
  assert.equal(at('MySQL', '5'), '5.7 2023-10');
  assert.equal(at('Redis', '4.0'), '4.0 2022-04 or earlier');
  assert.equal(at('CentOS', '7.9.2009'), '7 2024-06');
  assert.equal(at('.NET', '3.1.100'), '3.1 2022-12');
  assert.equal(at('Angular', '8.2.1'), '8 2021-08 or earlier');
  // Still looked after, newer than the table, or not a version at all
  for (const [product, version] of [['Node.js', '24'], ['Node.js', '99'], ['Python', '3'], ['Python', '3.13.1'], ['PHP', '8'], ['PHP', '8.2'], ['MySQL', '8'], ['MongoDB', '7'], ['Java', '1.8.0_212'], ['Java', '8u212'], ['Go', '1.99'], ['nginx', '1'],
    ['Alpine Linux', '3'], ['Node.js', ''], ['Node.js', 'newest'], ['Node.js', null], ['Python', undefined]]) assert.equal(at(product, version), null, `${product} ${version}`);
});

test('Ranges only count when nothing that they allow gets updates', () => {
  const at = (product, range) => endOfRange(product, range, '2026-12')?.version ?? null;
  assert.equal(at('Node.js', '14.x'), '14');
  assert.equal(at('Node.js', '>=12 <17'), '16');
  assert.equal(at('Node.js', '^14.0.0 || ^16.0.0'), '16');
  assert.equal(at('Python', '>=3.6,<3.10'), '3.9');
  assert.equal(at('Python', '~=3.8.0'), '3.8');
  assert.equal(at('Python', '^3.8,!=3.9.1'), null); // everything below 4
  assert.equal(at('Ruby', '~> 2.6.3'), '2.6');
  assert.equal(at('Ruby', '~> 2.6'), '2.7');
  assert.equal(at('PHP', '^7.1.3'), '7.4');
  assert.equal(at('PHP', '^7.3|^8.0'), null);
  assert.equal(at('PHP', '~7.2'), '7.4');
  assert.equal(at('PHP', '~7.2.0'), '7.2');
  assert.equal(at('Django', '>=1.11,<2.0'), '1.11');
  assert.equal(at('Laravel', '5.4.*'), '5.4');
  assert.equal(at('Laravel', '5.8.*'), '5.8');
  assert.equal(at('Java', '1.8'), null);
  for (const range of ['>=4', '>= 10.0.0', '*', '', 'latest', 'lts/*', '>=14 <99', 'x'.repeat(500)]) assert.equal(at('Node.js', range), null, range);
});

test('The version to move to is one that gets updates', () => {
  assert.equal(bestOf('Node.js', '2026-12').version, '26');
  assert.equal(bestOf('Go', '2026-12').version, '1.27');
  assert.equal(bestOf('CentOS', '2026-12'), null);
  assert.equal(bestOf('AngularJS', '2026-12'), null);
  for (const product of PRODUCTS) {
    const best = bestOf(product, '2026-12');
    if (best) assert.equal(endOf(product, best.version, '2026-12'), null, product);
  }
});

test('Names of Docker images are read the way Docker reads them', () => {
  const holds = (image) => inImage(image).map((x) => x.image ?? `${x.product} ${x.version}`).join(', ');
  assert.equal(holds('node:14-buster-slim'), 'Node.js 14, Debian 10');
  assert.equal(holds('node:carbon'), 'Node.js 8');
  assert.equal(holds('docker.io/library/python:3.7-alpine3.12'), 'Python 3.7, Alpine Linux 3.12');
  assert.equal(holds('cimg/node:12.22'), 'Node.js 12.22');
  assert.equal(holds('wordpress:5.4-php7.2-apache'), 'PHP 7.2');
  assert.equal(holds('composer:2'), '');
  assert.equal(holds('maven:3.6-jdk-14'), 'Java 14');
  assert.equal(holds('gradle:8.1-jdk17-focal'), 'Java 17, Ubuntu 20.04');
  assert.equal(holds('tomcat:8.5-jdk8-openjdk'), 'Tomcat 8.5, Java 8');
  assert.equal(holds('gcr.io/distroless/nodejs18-debian11'), 'Node.js 18, Debian 11');
  assert.equal(holds('gcr.io/distroless/static-debian12:nonroot'), 'Debian 12');
  assert.equal(holds('public.ecr.aws/lambda/python:3.7'), 'Python 3.7');
  assert.equal(holds('mcr.microsoft.com/dotnet/core/aspnet:3.1-buster-slim'), '.NET 3.1, Debian 10');
  assert.equal(holds('mcr.microsoft.com/dotnet/aspnet:10.0'), '.NET 10.0');
  assert.equal(holds('eclipse-temurin:25.0.5_1-jre@sha256:abcdef'), 'Java 25.0.5');
  assert.equal(holds('openjdk:11-jre-slim'), 'openjdk');
  // Other images with the same words, no version, or nothing at all
  for (const image of ['', 'scratch', 'node', 'node:latest', 'node:alpine', 'acme/node:14', 'registry.example.com/node:14', 'node-exporter:1.2', 'python-app:2.7', '$', ':', '@', ':::', 'constructor:1', '__proto__:14']) assert.equal(holds(image), '', image);
});

test('A Dockerfile with an old version is reported once per image', async () => {
  assert.deepEqual(await found({ ...SERVER, Dockerfile: 'FROM node:12-buster\nCMD ["node", "server.js"]\n' }), ['high confirmed Node.js 12']);
  assert.deepEqual(await found({ Dockerfile: 'FROM python:3.8-slim\n' }), ['medium confirmed Python 3.8']);
  assert.deepEqual(await found({ Dockerfile: 'FROM python:3.10\n' }), ['low confirmed Python 3.10']); // ended two months ago
  assert.deepEqual(await found({ Dockerfile: 'FROM python:3.13-buster\n' }), ['medium confirmed Debian 10']); // the main part is fine
  assert.deepEqual(await found({ Dockerfile: 'FROM ubuntu:14.04\n' }), ['medium confirmed Ubuntu 14.04']);
  assert.deepEqual(await found({ Dockerfile: 'FROM node:24-alpine\n' }), []);
  assert.deepEqual(await found({ Dockerfile: 'FROM debian:12\nRUN curl -fsSL https://deb.nodesource.com/setup_14.x | bash -\n' }), ['medium confirmed Node.js 14']);
});

test('An earlier part of a Dockerfile that only builds the app matters less, unless it is Go', async () => {
  assert.deepEqual(await found({ Dockerfile: 'FROM node:14 AS build\nRUN npm run build\nFROM nginx:1.31\nCOPY --from=build /app/dist /usr/share/nginx/html\n' }), ['low confirmed Node.js 14']);
  assert.deepEqual(await found({ Dockerfile: 'FROM golang:1.21 AS build\nRUN go build\nFROM scratch\nCOPY --from=build /app /app\n' }), ['medium confirmed Go 1.21']);
  assert.deepEqual(await found({ Dockerfile: 'FROM node:14 AS base\nFROM base AS build\nRUN npm run build\nFROM base\nCMD ["node", "."]\n' }), ['medium confirmed Node.js 14']);
  assert.deepEqual(await found({ 'Dockerfile.dev': 'FROM node:14\n', '.devcontainer/Dockerfile': 'FROM node:14\n' }), ['low confirmed Node.js 14']);
});

test('Versions in settings are filled in', async () => {
  assert.deepEqual(await found({ Dockerfile: 'ARG NODE_VERSION=14\nFROM node:${NODE_VERSION}-alpine\n' }), ['medium confirmed Node.js 14']);
  assert.deepEqual(await found({ Dockerfile: 'ARG NODE_VERSION\nFROM node:$NODE_VERSION\n', '.env': 'NODE_VERSION=14\n' }), ['medium likely Node.js 14']);
  assert.deepEqual(await found({ Dockerfile: 'ARG NODE_VERSION\nFROM node:$NODE_VERSION\n' }), []);
  assert.deepEqual(await found({ 'docker-compose.yml': 'services:\n  db:\n    image: "postgres:${POSTGRES_VERSION}"\n', '.env': "POSTGRES_VERSION='11'\n" }), ['medium likely PostgreSQL 11']);
  assert.deepEqual(await found({ 'docker-compose.yml': 'services:\n  db:\n    image: postgres:${POSTGRES_VERSION:-11}-alpine\n' }), ['medium likely PostgreSQL 11']);
});

test('Databases in Docker Compose and Kubernetes files are read', async () => {
  const compose = 'services:\n  db:\n    image: mysql:5.7\n  cache:\n    image: redis:7.4\n  other:\n    image: acme/thing:1\n';
  assert.deepEqual(await found({ 'docker-compose.yml': compose }), ['medium likely MySQL 5.7']);
  assert.deepEqual(await found({ 'docker-compose.dev.yml': compose }), ['low likely MySQL 5.7']);
  assert.deepEqual(await found({ 'k8s/db.yaml': 'apiVersion: apps/v1\nkind: StatefulSet\nspec:\n  template:\n    spec:\n      containers:\n        - image: mongo:4.4\n          name: db\n' }), ['medium likely MongoDB 4.4']);
  assert.deepEqual(await found({ 'data/menu.yml': 'image: mysql:5.7\n' }), []); // some other list with pictures
});

test('Automated tests only count when none of them runs on a version with updates', async () => {
  const job = (value) => ({ '.github/workflows/ci.yml': `jobs:\n  test:\n    strategy:\n      matrix:\n        node: [14, 16]\n    steps:\n      - uses: actions/setup-node@v4\n        with:\n          node-version: ${value}\n` });
  assert.deepEqual(await found(job('14')), ['low likely Node.js 14']);
  assert.deepEqual(await found(job('${{ matrix.node }}')), ['low likely Node.js 16']);
  assert.deepEqual(await found(job('\n            - 12\n            - 14 # old\n')), ['low likely Node.js 14']);
  assert.deepEqual(await found(job('[14, 24]')), []);
  assert.deepEqual(await found(job('lts/*')), []);
  assert.deepEqual(await found(job('${{ env.NODE }}')), []);
  assert.deepEqual(await found({ ...job('14'), '.github/workflows/new.yml': "steps:\n  - with:\n      node-version: '24.x'\n" }), []); // old ones are tested on purpose
  assert.deepEqual(await found({ '.gitlab-ci.yml': 'image: python:3.7\nservices:\n  - postgres:10\n' }), ['low likely PostgreSQL 10', 'low likely Python 3.7']);
});

test('Version files matter more when code in that language runs in the app', async () => {
  assert.deepEqual(await found({ ...SERVER, '.nvmrc': 'v14.17.0\n' }), ['medium likely Node.js 14']);
  assert.deepEqual(await found({ ...SERVER, '.nvmrc': 'lts/fermium\n' }), ['medium likely Node.js 14']);
  assert.deepEqual(await found({ ...SERVER, '.nvmrc': 'lts/*\n' }), []);
  assert.deepEqual(await found({ '.nvmrc': '14', 'index.html': '<p>Hello</p>', 'src/main.js': "document.querySelector('p').textContent = 'Hi';\n" }), ['low likely Node.js 14']);
  assert.deepEqual(await found({ 'ios/.ruby-version': '2.7.5\n', 'ios/Podfile': "platform :ios, '15.0'\n" }), ['low likely Ruby 2.7']);
  assert.deepEqual(await found({ '.ruby-version': '# comment\nruby-2.7.5\n', 'app/models/user.rb': 'class User\nend\n' }), ['medium likely Ruby 2.7']);
  assert.deepEqual(await found({ '.tool-versions': 'nodejs 14.17.0\npython 3.13.1\npoetry 1.1\n', ...SERVER }), ['medium likely Node.js 14']);
  assert.deepEqual(await found({ 'runtime.txt': 'python-3.7.12' }), ['medium confirmed Python 3.7']);
  assert.deepEqual(await found({ 'system.properties': 'java.runtime.version=14\n' }), ['high confirmed Java 14']);
  assert.deepEqual(await found({ 'system.properties': 'java.runtime.version=1.8\n' }), []);
});

test('Project files that settle the version are read', async () => {
  const py = { 'app.py': 'print("hi")\n' };
  assert.deepEqual(await found({ ...py, Pipfile: '[requires]\npython_version = "3.7"\n' }), ['medium likely Python 3.7']);
  assert.deepEqual(await found({ ...py, 'pyproject.toml': '[project]\nrequires-python = ">=3.7,<3.9"\n' }), ['medium likely Python 3.8']);
  assert.deepEqual(await found({ ...py, 'pyproject.toml': '[project]\nrequires-python = ">=3.7"\n' }), []);
  assert.deepEqual(await found({ 'app.rb': 'puts 1\n', Gemfile: "source 'https://rubygems.org'\nruby '~> 2.6.0'\ngem 'rails', '~> 5.2.3'\n" }), ['high likely Ruby 2.6', 'high likely Ruby on Rails 5.2']);
  assert.deepEqual(await found({ 'index.php': '<?php echo 1;\n', 'composer.json': '{"require": {"php": "^7.2", "laravel/framework": "^8.0"}}' }), ['high likely PHP 7.4', 'medium likely Laravel 8']);
  assert.deepEqual(await found({ 'index.php': '<?php echo 1;\n', 'composer.json': '{"require": {"php": ">=7.2"}, "config": {"platform": {"php": "7.4.3"}}}' }), ['high likely PHP 7.4']);
  assert.deepEqual(await found({ 'a.csproj': '<Project><PropertyGroup><TargetFramework>netcoreapp3.1</TargetFramework></PropertyGroup></Project>' }), ['medium confirmed .NET Core 3.1']);
  assert.deepEqual(await found({ 'a.csproj': '<TargetFramework>net10.0</TargetFramework>', 'b.csproj': '<TargetFrameworks>netstandard2.0;net6.0</TargetFrameworks>', 'c.csproj': '<TargetFrameworks>net6.0;net10.0</TargetFrameworks>', 'd.csproj': '<TargetFramework>net48</TargetFramework>' }), []);
  assert.deepEqual(await found({ ...SERVER, 'package.json': '{"engines": {"node": "14.x"}}' }), ['medium likely Node.js 14']);
  assert.deepEqual(await found({ ...SERVER, 'package.json': '{"engines": {"node": ">=14"}, "volta": {"node": "16.13.0"}}' }), ['medium likely Node.js 16']);
  assert.deepEqual(await found({ ...SERVER, 'package.json': '{"engines": {"node": 14}, "volta": "x"}' }), []);
});

test('Functions in the cloud name what they run on', async () => {
  assert.deepEqual(await found({ 'serverless.yml': 'provider:\n  name: aws\n  runtime: nodejs12.x\n' }), ['high confirmed Node.js 12']);
  assert.deepEqual(await found({ 'template.yaml': 'Resources:\n  A:\n    Properties:\n      Runtime: python3.7\n' }), ['medium confirmed Python 3.7']);
  assert.deepEqual(await found({ 'main.tf': 'resource "aws_lambda_function" "a" {\n  runtime = "dotnetcore2.1"\n}\n' }), ['high confirmed .NET Core 2.1']);
  assert.deepEqual(await found({ 'app.yaml': 'runtime: python37\n' }), ['medium confirmed Python 3.7']);
  assert.deepEqual(await found({ 'firebase.json': '{"functions": {"runtime": "nodejs16"}}' }), ['medium confirmed Node.js 16']);
  assert.deepEqual(await found({ 'stack.ts': 'new lambda.Function(this, "a", { runtime: lambda.Runtime.NODEJS_14_X, handler: "a.b" });\n' }), ['medium confirmed Node.js 14']);
  assert.deepEqual(await found({ 'stack.py': 'fn = _lambda.Function(self, "a", runtime=_lambda.Runtime.PYTHON_3_8)\n' }), ['medium confirmed Python 3.8']);
  assert.deepEqual(await found({ 'app/page.ts': "export const runtime = 'nodejs';\n", 'x.yml': 'runtime: nodejs24.x\n', 'y.yml': 'runtime: go1.x\nz: java25\n' }), []);
  assert.deepEqual(await found({ ...SERVER, 'netlify.toml': '[build.environment]\n  NODE_VERSION = "14"\n' }), ['medium likely Node.js 14']);
});

test('Frameworks on the package lists are read, with and without a lock file', async () => {
  const npm = (dependencies, devDependencies = {}) => ({ pkg: { dependencies, devDependencies } });
  assert.deepEqual(await found({}, npm({ '@angular/core': '~9.1.0', angular: '1.7.9', vue: '^2.6.10' })), ['medium confirmed AngularJS 1', 'medium likely Angular 9', 'medium likely Vue 2']);
  assert.deepEqual(await found({}, npm({ next: '12.3.4', bootstrap: '3.4.1', 'react-native': '0.72.4' }, { electron: '^11.0.0' })), ['high confirmed Next.js 12', 'high likely Electron 11', 'medium confirmed React Native 0.72', 'low confirmed Bootstrap 3']);
  assert.deepEqual(await found({}, npm({ next: '^16.0.0', vue: '^3.4.0', bootstrap: '5.3.3', electron: 'latest', nuxt: '*' })), []);
  assert.deepEqual(await found({ 'requirements.txt': 'Django==2.2.1\nrequests==2.0\n' }), ['high confirmed Django 2.2']);
  assert.deepEqual(await found({ 'requirements.txt': 'django>=3.2,<4.0  # until spring\n' }), ['medium likely Django 3.2']);
  assert.deepEqual(await found({ 'requirements.txt': 'django>=3.2\ndjango-filter==2.4\n' }), []);
  assert.deepEqual(await found({ 'composer.lock': '{"packages": [{"name": "laravel/framework", "version": "v5.5.45"}, {"name": "symfony/console", "version": "v3.4.1"}]}', 'composer.json': '{"require": {"laravel/framework": "5.5.*"}}' }), ['high confirmed Laravel 5.5']);
  assert.deepEqual(await found({ 'pom.xml': '<project><parent><groupId>org.springframework.boot</groupId><artifactId>spring-boot-starter-parent</artifactId><version>2.5.4</version></parent></project>' }), ['high confirmed Spring Boot 2.5']);
});

test('Docker images that were given up are reported whatever version they hold', async () => {
  assert.deepEqual(await found({ Dockerfile: 'FROM openjdk:17-jdk-slim\nCOPY app.jar .\n' }), ['medium confirmed The Docker image "openjdk"']);
  assert.deepEqual(await found({ Dockerfile: 'FROM openjdk:17 AS build\nFROM eclipse-temurin:25-jre\n' }), ['low confirmed The Docker image "openjdk"']);
  assert.deepEqual(await found({ 'docker-compose.yml': 'services:\n  ui:\n    image: mongo-express\n' }), ['medium likely The Docker image "mongo-express"']);
});

test('The same app gets other results at another time', async () => {
  const files = { Dockerfile: 'FROM node:14\n', 'docker-compose.yml': 'services:\n  db:\n    image: postgres:12\n' };
  assert.deepEqual(await found(files, { now: new Date('2022-01-01T00:00:00Z') }), []);
  assert.deepEqual(await found(files, { now: new Date('2023-06-15T00:00:00Z') }), ['low confirmed Node.js 14']);
  assert.deepEqual(await found(files, { now: new Date('2029-01-01T00:00:00Z') }), ['high confirmed Node.js 14', 'medium likely PostgreSQL 12']);
});

test('The texts name a version to move to and the page of the makers', async () => {
  const project = makeProject({ Dockerfile: 'FROM node:14 AS build\nFROM postgres:11\n' }, { pkg: null });
  const [db, node] = buildFindings((await runCheck(versions, project, { now: TODAY })).map((h) => ({ ...h, check: versions.id })), project);
  assert.equal(db.title, 'PostgreSQL 11 gets no more security updates');
  assert.match(db.why, /in November 2023\./);
  assert.match(db.fix, /such as PostgreSQL 19 \(until November 2031\)\. Make a copy of the data first/);
  assert.equal(db.links[0].url, 'https://www.postgresql.org/support/versioning/');
  assert.match(node.why, /only used to build or test the app here/);
  assert.equal(db.cwe, 'CWE-1104');
  assert.equal(db.cvss, null);
});

test('Tests, examples and apps without any version are left alone', async () => {
  assert.equal(versions.applies(makeProject(SERVER, { pkg: null })), false);
  assert.deepEqual(await found({ 'test/fixtures/Dockerfile': 'FROM node:8\n', 'examples/a/Dockerfile': 'FROM node:8\n' }), []);
});
