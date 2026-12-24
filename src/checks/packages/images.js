// What a Docker image holds: "node:22-bookworm" is Node.js 22 on Debian 12.
export const NODE_NAMES = { __proto__: null, argon: '4', boron: '6', carbon: '8', dubnium: '10', erbium: '12', fermium: '14', gallium: '16', hydrogen: '18', iron: '20', jod: '22', krypton: '24' };
const FROM_WHERE = /^(?:(?:docker\.io|registry\.hub\.docker\.com|mirror\.gcr\.io|public\.ecr\.aws\/docker)\/)?(?:(?:library|cimg|circleci|bitnami|bitnamilegacy|amd64|arm64v8|arm32v7|i386)\/)?/;
const IMAGES = {
  __proto__: null,
  node: 'Node.js', nodejs: 'Node.js', python: 'Python', php: 'PHP', 'php-fpm': 'PHP', ruby: 'Ruby', golang: 'Go', go: 'Go',
  'eclipse-temurin': 'Java', amazoncorretto: 'Java', ibmjava: 'Java', sapmachine: 'Java', 'azul/zulu-openjdk': 'Java', 'azul/zulu-openjdk-alpine': 'Java',
  tomcat: 'Tomcat', nginx: 'nginx', 'nginxinc/nginx-unprivileged': 'nginx', httpd: 'Apache HTTP Server',
  debian: 'Debian', ubuntu: 'Ubuntu', alpine: 'Alpine Linux', centos: 'CentOS',
  postgres: 'PostgreSQL', postgresql: 'PostgreSQL', 'postgis/postgis': 'PostgreSQL', mysql: 'MySQL', 'mysql/mysql-server': 'MySQL', mariadb: 'MariaDB', mongo: 'MongoDB', mongodb: 'MongoDB',
  redis: 'Redis', elasticsearch: 'Elasticsearch', 'docker.elastic.co/elasticsearch/elasticsearch': 'Elasticsearch', drupal: 'Drupal',
};
const SYSTEM_NAMES = {
  __proto__: null,
  wheezy: ['Debian', '7'], jessie: ['Debian', '8'], stretch: ['Debian', '9'], buster: ['Debian', '10'], bullseye: ['Debian', '11'], bookworm: ['Debian', '12'], trixie: ['Debian', '13'],
  trusty: ['Ubuntu', '14.04'], xenial: ['Ubuntu', '16.04'], bionic: ['Ubuntu', '18.04'], focal: ['Ubuntu', '20.04'], jammy: ['Ubuntu', '22.04'], noble: ['Ubuntu', '24.04'],
};
const CLOUD = { nodejs: 'Node.js', python: 'Python', ruby: 'Ruby', java: 'Java', dotnet: '.NET' };

function partsOf(image) {
  const [, name = '', tag = ''] = /^([^@:\s]+)(?::([\w.-]{1,128}))?/.exec(image.slice(0, 400).replace(FROM_WHERE, '')) ?? [];
  return { name, tag };
}

// [{ product, version }] or [{ image }] for one that was given up, the most important one first
export function inImage(image) {
  const { name, tag } = partsOf(image);
  if (name === 'openjdk' || name === 'mongo-express') return [{ image: name }];
  const out = [];
  const add = (product, version) => version && !out.some((x) => x.product === product) && out.push({ product, version: String(version) });
  const first = /^v?(\d+(?:\.\d+)*)/.exec(tag)?.[1];
  const cloud = /^(?:amazon\/aws-lambda-|public\.ecr\.aws\/lambda\/)(nodejs|python|ruby|java|dotnet)$/.exec(name);
  const slim = /^gcr\.io\/distroless\/(?:(nodejs|java|python)(\d*)|[a-z]+)(?:-debian(\d+))?$/.exec(name);
  if (cloud) add(CLOUD[cloud[1]], first);
  else if (/^(?:mcr\.microsoft\.com\/dotnet\/(?:core\/)?(?:aspnet|runtime|runtime-deps|sdk)|microsoft\/(?:dotnet|aspnetcore|aspnetcore-build))$/.test(name)) add('.NET', first);
  else if (slim) {
    // Java 8 and later, Node.js 10 and later. "python3" has no exact version.
    if (slim[1] === 'nodejs' || slim[1] === 'java') add(CLOUD[slim[1]], slim[2] || first);
    add('Debian', slim[3]);
  } else if (Object.hasOwn(IMAGES, name)) add(IMAGES[name], first ?? (IMAGES[name] === 'Node.js' ? NODE_NAMES[tag.split('-')[0]] : null));
  add('PHP', /(?:^|-)php-?(\d\.\d)/.exec(tag)?.[1]);
  if (!Object.hasOwn(IMAGES, name) || IMAGES[name] === 'Tomcat') add('Java', /(?:^|-)(?:jdk|jre|openjdk|java|temurin|corretto|adoptopenjdk)-?(\d{1,2})(?!\d)/.exec(tag)?.[1]);
  const system = tag.split(/[-_.]/).map((part) => Object.hasOwn(SYSTEM_NAMES, part) && SYSTEM_NAMES[part]).find(Boolean);
  if (system) add(...system);
  add('Alpine Linux', /(?:^|-)alpine-?(\d\.\d+)/.exec(tag)?.[1]);
  return out;
}
