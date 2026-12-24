// Spring Boot decides the versions of most packages in its apps, so they are in no list of the app itself.
// Its own list is public. This reads it, so that these packages can be looked up too.
import { getText, remember } from './services.js';

// Other scans may wait for the same answer, so stopping one scan does not stop the question.
const mavenText = remember(30, (url, copy) => getText(url, { tries: 1, seconds: 15 }).catch((err) => {
  if (!copy) throw err;
  return getText(copy, { tries: 1, seconds: 15 });
}));
async function fromMaven(path, { services, signal }) {
  signal?.throwIfAborted();
  return mavenText(`${services.maven}/${path}`, services.mavenCopy && `${services.mavenCopy}/${path}`);
}

const BOOT = 'org.springframework.boot';
const MAIN = `${BOOT}:spring-boot`;

// Packages whose version is in a list of their own. The setting with this name holds it.
const SETTINGS = [
  [/^org\.springframework:/, ['spring-framework.version', 'spring.version']],
  [/^org\.springframework\.security:/, ['spring-security.version']],
  [/^tools\.jackson\.core:/, ['jackson-bom.version']],
  [/^com\.fasterxml\.jackson\.core:/, ['jackson-2-bom.version', 'jackson-bom.version', 'jackson.version']],
  [/^io\.netty:/, ['netty.version']],
];

// What each starter brings along
const ALWAYS = ['org.springframework:spring-core', 'org.springframework:spring-beans', 'org.springframework:spring-context', 'org.springframework:spring-expression', 'org.yaml:snakeyaml', 'ch.qos.logback:logback-core', 'ch.qos.logback:logback-classic'];
const TOMCAT = ['org.apache.tomcat.embed:tomcat-embed-core', 'org.apache.tomcat.embed:tomcat-embed-websocket'];
// Spring Boot 4 brings Jackson 3, which has another name than Jackson 2.
const JSON_READER = ['com.fasterxml.jackson.core:jackson-databind', 'com.fasterxml.jackson.core:jackson-core', 'tools.jackson.core:jackson-databind', 'tools.jackson.core:jackson-core'];
const STARTERS = [
  [/^(?:web|webmvc|websocket|data-rest|hateoas|oauth2-authorization-server|web-services)$/, ['org.springframework:spring-web', 'org.springframework:spring-webmvc', ...JSON_READER, ...TOMCAT]],
  [/^(?:webflux|rsocket|reactor-netty)$/, ['org.springframework:spring-web', 'org.springframework:spring-webflux', ...JSON_READER, 'io.netty:netty-codec-http', 'io.netty:netty-codec-http2', 'io.netty:netty-handler', 'io.netty:netty-common']],
  [/^websocket$/, ['org.springframework:spring-websocket', 'org.springframework:spring-messaging']],
  [/^(?:security|oauth2-.*)$/, ['org.springframework.security:spring-security-core', 'org.springframework.security:spring-security-web', 'org.springframework.security:spring-security-config']],
  [/^oauth2-client$/, ['org.springframework.security:spring-security-oauth2-client']],
  [/^data-jpa$/, ['org.hibernate:hibernate-core', 'org.hibernate.orm:hibernate-core']],
  [/^thymeleaf$/, ['org.thymeleaf:thymeleaf', 'org.thymeleaf:thymeleaf-spring5', 'org.thymeleaf:thymeleaf-spring6']],
  [/^freemarker$/, ['org.freemarker:freemarker']],
  [/^validation$/, ['org.hibernate.validator:hibernate-validator']],
  [/^actuator$/, [`${BOOT}:spring-boot-actuator`, `${BOOT}:spring-boot-actuator-autoconfigure`]],
  [/^amqp$/, ['org.springframework.amqp:spring-amqp', 'com.rabbitmq:amqp-client']],
  [/^jetty$/, ['org.eclipse.jetty:jetty-server', 'org.eclipse.jetty:jetty-http']],
  [/^undertow$/, ['io.undertow:undertow-core']],
];

function broughtIn(starters, version) {
  const names = new Set(ALWAYS);
  for (const [which, packages] of STARTERS) if (starters.some((s) => which.test(s))) for (const p of packages) names.add(p);
  if (starters.some((s) => /^(?:jetty|undertow)$/.test(s))) for (const p of TOMCAT) names.delete(p);
  const other = parseInt(version, 10) >= 4 ? 'com.fasterxml.jackson' : 'tools.jackson';
  return [...names].filter((n) => !n.startsWith(other));
}

// From the name of a package to the version that this Spring Boot uses. `own` holds the settings that the app changed.
function versionsIn(list, own) {
  const settings = new Map([...list.matchAll(/<([\w.-]+\.version)>([^<>]{1,80})<\/\1>/g)].map((m) => [m[1], own.get(m[1]) ?? m[2].trim()]));
  const versions = new Map();
  for (const part of list.split('<dependency>').slice(1)) {
    const m = /<groupId>([^<]+)<\/groupId>\s*<artifactId>([^<]+)<\/artifactId>\s*<version>([^<]+)<\/version>/.exec(part.slice(0, 1000));
    if (m) versions.set(`${m[1]}:${m[2]}`, m[3].replace(/^\$\{([^}]+)\}$/, (_, k) => settings.get(k) ?? ''));
  }
  return (name) => versions.get(name) || SETTINGS.find(([which]) => which.test(name))?.[1].map((s) => settings.get(s)).find(Boolean) || null;
}

// The versions to update to: the newest one, and the newest with the same first number.
async function newerThan(version, options) {
  const text = await fromMaven('org/springframework/boot/spring-boot/maven-metadata.xml', options).catch(() => null);
  const all = [...(text ?? '').matchAll(/<version>(\d+(?:\.\d+)+)(?:\.RELEASE)?<\/version>/g)].map((m) => m[1]);
  if (!all.length) return null;
  const order = (v) => v.split('.').reduce((n, part) => n * 1000 + Number(part), 0);
  const newest = (list) => list.reduce((a, b) => (order(b) > order(a) ? b : a), '0.0.0');
  return { newest: newest(all), near: newest(all.filter((v) => v.split('.')[0] === version.split('.')[0])) };
}

// Gives { packages, open }: what Spring Boot adds to the lists, and what still has no version.
export async function fromSpringBoot({ springBoot, open, packages }, { services, signal, failed }) {
  const added = [];
  const left = new Set(open);
  const apps = springBoot.slice(0, 40);
  const isIn = (app, p) => p.ecosystem === 'Maven' && (!app.dir || p.file.startsWith(`${app.dir}/`));
  const ofApp = new Map(apps.map((app) => [app, []]));
  for (const p of [...open, ...packages]) ofApp.get(apps.find((app) => isIn(app, p)))?.push(p);
  for (const app of apps) {
    const mine = ofApp.get(app);
    const list = await fromMaven(`org/springframework/boot/spring-boot-dependencies/${app.version}/spring-boot-dependencies-${app.version}.pom`, { services, signal }).catch(() => {
      failed.add('Maven Central');
      return null;
    });
    const versionOf = versionsIn(list ?? '', app.own);
    const have = new Set(mine.filter((p) => !left.has(p)).map((p) => p.name));
    const bring = (name, version) => {
      if (!version || have.has(name)) return;
      have.add(name);
      added.push({ ecosystem: 'Maven', name, version, exact: true, dev: false, direct: name === MAIN, via: MAIN, file: app.file, line: app.line, boot: app });
    };
    bring(MAIN, app.version);
    for (const p of mine.filter((x) => left.has(x))) {
      const isBoot = p.name.startsWith(`${BOOT}:`);
      const version = isBoot ? app.version : versionOf(p.name);
      if (!version) continue;
      left.delete(p);
      if (isBoot && !p.dev) bring(p.name, version);
      else if (!isBoot) {
        have.add(p.name);
        added.push({ ...p, version, comesWith: `Spring Boot ${app.version}` });
      }
    }
    const starters = mine.filter((p) => !p.dev && p.name.startsWith(`${BOOT}:spring-boot-starter-`)).map((p) => p.name.slice(BOOT.length + 21));
    for (const name of broughtIn(starters, app.version)) bring(name, name.startsWith(BOOT) ? app.version : versionOf(name));
  }
  return { packages: added, open: [...left] };
}

// What to do about the packages that come with Spring Boot
export async function springBootAdvice(app, options) {
  const to = await newerThan(app.version, options);
  const current = app.version.replace(/\.RELEASE$/, '');
  const newer = 'It brings newer versions of these packages with it.';
  if (to?.newest === current) return `${current} is the newest Spring Boot. Check for a new one regularly, or set newer versions of these packages yourself.`;
  if (!to) return `Update Spring Boot. ${newer}`;
  return `Update Spring Boot${to.near !== current && to.near !== to.newest ? ` to ${to.near} first, which needs few changes, and then` : ''} to ${to.newest}. ${newer}`;
}
