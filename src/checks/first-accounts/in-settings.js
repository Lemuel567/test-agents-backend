// Accounts that settings make: ADMIN_PASSWORD=admin in a Docker file, spring.security.user.password=admin, or a list of users in YAML
import { rankOf } from './easy.js';

const DATABASE = /MYSQL|MARIADB|MONGO|POSTGRES|PG_|REDIS|(?:^|_)DB_|DATABASE|ORACLE|MSSQL/i;
const SETTING = /(?<![\w$.-])((?:\w{1,40}_)?(?:SUPER_?USER|ADMIN)(?:_USER)?(?:_INITIAL|_DEFAULT)?_?PASS(?:WORD|WD)?|\w{1,30}_DEFAULT_PASS(?:WORD)?)["']?[ \t]*(?:[=:]|[ \t](?=[^\s=:]))[ \t]*["']?(?:\$\{\w+:?-)?([^\s"'${}#]{1,60})/gi;
const SPRING = /^[ \t]*spring\.security\.user\.password[ \t]*[=:][ \t]*(\S+)[ \t]*$/gm;

export function accountsInSettings(text, add) {
  for (const m of text.matchAll(SETTING)) if (!DATABASE.test(m[1])) add(m.index, [], m[2], true, `The setting "${m[1]}"`);
  const name = /^[ \t]*spring\.security\.user\.name[ \t]*[=:][ \t]*(\S+)/m.exec(text)?.[1] ?? 'user';
  for (const m of text.matchAll(SPRING)) add(m.index, [name], m[1].replace(/^\{noop\}/, ''), true);
}

const ENTRY = /^([ \t]*(?:-[ \t]+)*)["']?([\w.-]{1,40})["']?[ \t]*:(?:[ \t]+(?:"([^"]*)"|'([^']*)'|([^\s#"'{}[\]&*!|>][^#\n]*?))?[ \t]*(?:#.*)?)?$/;
const PASSWORD = /^(?:pass(?:word|wd)?|pwd)$/i;
const NAME = /^(?:user_?name|user|login|e?mail|name)$/i;
const FOR_OTHERS = /datasource|database|^db|sql|mongo|redis|rabbit|amqp|kafka|mail|smtp|ldap|proxy|registry|broker|elastic|influx|^url$|^uri$|host|^port$|driver|example|schema|propert(?:y|ies)$|component|parameter/i;

/** Users that are written down in YAML, such as the user of Spring Boot. */
export function accountsInYaml(text, add) {
  const lines = text.split('\n');
  let index = 0;
  const entries = lines.map((line) => {
    const m = line.length < 400 ? ENTRY.exec(line.replace(/\r$/, '')) : null;
    const at = index;
    index += line.length + 1;
    return m && { at, depth: m[1].length, isNew: m[1].includes('-'), key: m[2], value: (m[3] ?? m[4] ?? m[5])?.trim() };
  });
  entries.forEach((entry, i) => {
    if (!entry?.value || !PASSWORD.test(entry.key)) return;
    const siblings = [];
    // The entries next to it, up to the next item of the list or the end of the part
    for (let k = i - 1, isOver = entry.isNew; k >= 0 && k > i - 40 && !isOver; k--) {
      const e = entries[k];
      if (!e) continue;
      if (e.depth < entry.depth) break;
      if (e.depth === entry.depth) siblings.push(e);
      isOver = e.depth === entry.depth && e.isNew;
    }
    for (let k = i + 1; k < entries.length && k < i + 40; k++) {
      const e = entries[k];
      if (!e) continue;
      if (e.depth < entry.depth || (e.depth === entry.depth && e.isNew)) break;
      if (e.depth === entry.depth) siblings.push(e);
    }
    const parents = [];
    for (let k = i - 1, depth = entry.depth; k >= Math.max(0, i - 2000) && depth > 0; k--) {
      if (!entries[k] || entries[k].depth >= depth) continue;
      parents.push(entries[k].key);
      depth = entries[k].depth;
    }
    if ([...siblings.map((s) => s.key), ...parents].some((key) => FOR_OTHERS.test(key) && !/^e?mail$/i.test(key)) || parents.some((key) => /^e?mail$/i.test(key))) return;
    const names = siblings.filter((s) => s.value && NAME.test(s.key) && s.value.toLowerCase() !== s.key.toLowerCase()).sort((a, b) => rankOf(a.key) - rankOf(b.key)).map((s) => s.value);
    const role = siblings.some((s) => /^(?:roles?|authorities)$/i.test(s.key) && /admin|manager|owner/i.test(s.value ?? ''));
    if (names.length) add(entry.at, names, entry.value.replace(/^\{noop\}/, ''), role);
  });
}
