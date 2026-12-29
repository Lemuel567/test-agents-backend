// How a PHP app signs in to its database. The user and the password often stand in variables, constants or fields of a class: $user = 'root'; $pass = '';
import { isSamplePassword } from '../secret-shapes.js';
import { lineOf } from './php-tree.js';
import { lastSet, valueOf } from './php-values.js';

// Which of its values are the server, the user and the password
const CONNECTS = { mysqli_connect: [0, 1, 2], mysql_connect: [0, 1, 2], mysqli: [0, 1, 2], pdo: [0, 1, 2], mysqli_real_connect: [1, 2, 3] };

/** facts: what readScopes() gave for this file. world: createPhpWorld() */
export function checkPhpConnections({ info, facts, world }, hit) {
  for (const c of facts.calls) {
    const places = c.isMethod ? null : CONNECTS[c.name?.replace(/^\\/, '').toLowerCase()];
    if (!places || c.isLoose || !c.node.arguments[places[2]]) continue;
    const [host, user, password] = places.map((at) => textOf(c.node.arguments[at], c));
    // The other check sees what stands in the call itself.
    if (!user || !password || (user.isHere && password.isHere)) continue;
    if (password.text === '') {
      if (user.text.toLowerCase() === 'root') hit('db-no-password', c.line, 'confirmed', password.name ? `${password.name} is empty` : undefined);
    } else if (!isFiller(password.text, host?.text)) {
      hit('hardcoded-secret', password.line ?? c.line, 'confirmed', 'The database password is written out', { secrets: [password.text] });
    }
  }

  /** { text, line, name, isHere } for 'root', $user, DB_USER, self::USER and $this->user, as long as the code shows one value for it */
  function textOf(node, c) {
    const value = valueOf(node);
    if (value && 'text' in value) return known(value.text, { line: lineOf(node), isHere: true });
    if (node.kind === 'name') return fixed(world.fixedTexts.get(node.name.replace(/^\\/, '')), node.name, info.file.path);
    if (node.kind === 'staticlookup' && node.offset?.kind === 'identifier') return fixed(world.fixedTexts.get(`::${node.offset.name}`), node.offset.name, info.file.path);
    if (value?.var) {
      const sure = lastSet(c.scope, value.var, c);
      if (sure) return sure.how === 'set' && sure.value && 'text' in sure.value ? known(sure.value.text, { line: sure.line, name: `$${value.var}` }) : null;
      return c.scope.sets.has(value.var) || c.scope.kind !== 'page' ? null : only(world.pageValues(value.var, info), `$${value.var}`);
    }
    const cls = info.classes.find((x) => x.name === (c.cls ?? c.scope.cls)?.name);
    if (value?.prop && cls) return only(world.propValues(cls, value.prop), `$this->${value.prop}`);
    return null;
  }
}

const known = (text, more) => (text.includes('\u0000') ? null : { text, ...more });
const fixed = (found, name, path) => (found?.length === 1 ? known(found[0].text, { name, line: found[0].file === path ? found[0].line : null }) : null);
const only = (found, name) => (found?.length === 1 && found[0]?.value && 'text' in found[0].value ? known(found[0].value.text, { name }) : null);

const isFiller = (password, host = '') => password.length < 3 || /^[*x.]+$/i.test(password) || isSamplePassword(password, /^(?:localhost|127\.0\.0\.1)$/i.test(host) ? '' : host);
