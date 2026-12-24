// Java apps without Maven or Gradle keep their packages as files, such as WEB-INF/lib/log4j-1.2.17.jar. The name of the file says which package and which version it is.
import { isExamplePath, isTestPath } from '../../engine/files.js';

// Who makes them, followed by the names of their files. Only packages that have had security problems, or that nearly every app uses.
const MAKERS = `
log4j log4j
org.apache.logging.log4j log4j-core log4j-api log4j-web log4j-1.2-api log4j-slf4j-impl
ch.qos.logback logback-core logback-classic
commons-fileupload commons-fileupload
commons-io commons-io
commons-collections commons-collections
commons-beanutils commons-beanutils
commons-codec commons-codec
commons-lang commons-lang
commons-httpclient commons-httpclient
commons-net commons-net
commons-configuration commons-configuration
org.apache.commons commons-lang3 commons-text commons-compress commons-collections4 commons-configuration2 commons-email commons-csv commons-dbcp2 commons-pool2 commons-math3
org.apache.httpcomponents httpclient httpcore
org.apache.struts struts2-core struts-core struts2-spring-plugin struts2-rest-plugin struts2-json-plugin
org.apache.struts.xwork xwork-core
struts struts
org.springframework spring spring-core spring-beans spring-context spring-web spring-webmvc spring-webflux spring-websocket spring-messaging spring-aop spring-expression spring-jdbc spring-orm spring-tx spring-oxm spring-test
org.springframework.security spring-security-core spring-security-web spring-security-config spring-security-oauth2-client
org.springframework.boot spring-boot spring-boot-actuator spring-boot-autoconfigure
mysql mysql-connector-java
com.mysql mysql-connector-j
org.postgresql postgresql
com.microsoft.sqlserver mssql-jdbc
org.mariadb.jdbc mariadb-java-client
com.h2database h2
org.hsqldb hsqldb
org.apache.derby derby
org.xerial sqlite-jdbc
org.xerial.snappy snappy-java
org.mongodb mongo-java-driver
com.fasterxml.jackson.core jackson-databind jackson-core jackson-annotations
com.fasterxml.jackson.dataformat jackson-dataformat-xml jackson-dataformat-cbor
org.codehaus.jackson jackson-mapper-asl jackson-core-asl
com.google.code.gson gson
com.alibaba fastjson druid
org.json json
com.googlecode.json-simple json-simple
net.minidev json-smart
com.jayway.jsonpath json-path
net.sf.json-lib json-lib
com.thoughtworks.xstream xstream
dom4j dom4j
org.jdom jdom jdom2
xerces xercesImpl
xalan xalan
org.apache.santuario xmlsec
org.yaml snakeyaml
org.hibernate hibernate-core hibernate-entitymanager hibernate-validator
org.mybatis mybatis mybatis-spring
com.itextpdf itextpdf
org.apache.poi poi poi-ooxml poi-scratchpad
org.apache.pdfbox pdfbox
org.apache.tika tika-core tika-parsers
org.apache.velocity velocity velocity-engine-core velocity-tools
org.freemarker freemarker
org.thymeleaf thymeleaf
org.jsoup jsoup
com.google.guava guava
com.google.protobuf protobuf-java
io.netty netty netty-all netty-handler netty-codec-http
com.squareup.okhttp3 okhttp
com.squareup.okio okio
org.apache.shiro shiro-core shiro-web shiro-spring
org.quartz-scheduler quartz
com.mchange c3p0 mchange-commons-java
javax.servlet jstl
org.apache.taglibs taglibs-standard-impl
taglibs standard
org.apache.tomcat.embed tomcat-embed-core
org.eclipse.jetty jetty-server jetty-http jetty-util
io.undertow undertow-core
org.bouncycastle bcprov-jdk14 bcprov-jdk15 bcprov-jdk15on bcprov-jdk15to18 bcprov-jdk16 bcprov-jdk18on bcpkix-jdk15on bcpkix-jdk18on
com.auth0 java-jwt
io.jsonwebtoken jjwt
com.nimbusds nimbus-jose-jwt
org.owasp.esapi esapi
org.owasp.antisamy antisamy
org.apache.xmlgraphics batik-transcoder batik-all batik-bridge xmlgraphics-commons fop
org.apache.axis axis
axis axis
org.apache.cxf cxf-core
org.codehaus.groovy groovy groovy-all
org.beanshell bsh
org.primefaces primefaces
org.glassfish javax.faces
net.sf.jasperreports jasperreports
net.sf.ehcache ehcache
org.dom4j dom4j
org.apache.activemq activemq-client activemq-all
org.apache.kafka kafka-clients
org.apache.ant ant
org.python jython-standalone
org.lz4 lz4-java
com.zaxxer HikariCP
org.apache.wicket wicket-core
org.apache.mina mina-core
org.apache.thrift libthrift
com.rabbitmq amqp-client
cn.hutool hutool-all hutool-core
`;
// The same file name under two makers: the older one ends where the newer one begins.
const MOVED = { __proto__: null, dom4j: ['2.0.0', 'org.dom4j'], axis: ['1.4', 'org.apache.axis'], 'hibernate-validator': ['6.0.0', 'org.hibernate.validator'] };

const BY_NAME = new Map();
for (const line of MAKERS.trim().split('\n')) {
  const [maker, ...names] = line.split(' ');
  for (const name of names) if (!BY_NAME.has(name)) BY_NAME.set(name, maker);
}
const NAMES = [...BY_NAME.keys()].sort((a, b) => b.length - a.length);
const ADDED = /(?:-(?:bin|all|sources|javadoc|min|nodep|shaded|with-dependencies|jar-with-dependencies|production|\d{8}))+$/i;

const isFrom = (version, first) => {
  const [a, b] = [version, first].map((v) => v.split(/[^\d]+/).map(Number));
  for (let i = 0; i < b.length; i++) if ((a[i] ?? 0) !== b[i]) return (a[i] ?? 0) > b[i];
  return true;
};

// "log4j-1.2.17.jar" → { name: "log4j:log4j", version: "1.2.17" }. Null when it is not known.
export function readJarName(file) {
  const text = file.replace(/\.jar$/i, '');
  const name = NAMES.find((n) => text.startsWith(`${n}-`) && /\d/.test(text[n.length + 1] ?? ''));
  if (!name) return null;
  const version = text.slice(name.length + 1).replace(ADDED, '');
  const moved = MOVED[name];
  return { name: `${moved && isFrom(version, moved[0]) ? moved[1] : BY_NAME.get(name)}:${name}`, version };
}

// { packages, unknown }. unknown: files whose names say nothing that can be looked up.
export function jarsOf(project) {
  const packages = [];
  const unknown = [];
  for (const { path } of project.assets) {
    if (!/\.jar$/i.test(path) || /(^|\/)(?:gradle\/wrapper|\.mvn)\//.test(path) || isTestPath(path) || isExamplePath(path)) continue;
    const found = readJarName(path.slice(path.lastIndexOf('/') + 1));
    if (found) packages.push({ ecosystem: 'Maven', ...found, exact: true, direct: true, dev: false, via: found.name, file: path, copied: path });
    else unknown.push(path);
  }
  return { packages, unknown };
}
