// Flaws in code that runs on a server.
import { createHtml } from './html.js';
import { keepHandOver } from '../hand-over.js';
import { isEnough, isHalfway } from './signs.js';
import { isTool } from './common.js';
import { ancestor, calleeName, enclosingFunction, getProp, hasSpread, heldAt, isFalse, isFunction, isTrue, keyName, pathOf, propName, receiverOf, shorten, staticString, unwrap, walk } from './ast.js';

const SQL = /^\s*\(?\s*(?:select\b[\s\S]*?\bfrom\b|insert\s+(?:ignore\s+)?into\b|update\b[\s\S]*?\bset\b|delete\s+from\b|replace\s+into\b|(?:create|drop|alter|truncate)\s+(?:table|database|user|index|view)\b|with\s+\w+\s+as\s*\()/i;
const SQL_CASE = /\b(?:SELECT|INSERT|UPDATE|DELETE|CREATE|DROP|ALTER|REPLACE|TRUNCATE|WITH)\b|=|\bwhere\b|\bvalues\s*\(|\*/;
const RAW_SQL = /^(whereRaw|orderByRaw|havingRaw|groupByRaw|joinRaw|fromRaw|raw|literal|\$queryRawUnsafe|\$executeRawUnsafe)$/;
const FRAGMENT = /^(placeholders?|columns?|cols|fields?|set(clause|s|str)?|where\w*|conditions?|clauses?|order\w*|sort\w*|direction|dir|limit|offset|table\w*|schema|joins?|filters?|sql|query|updates?|keys|prefix|suffix)$/i;
const FILE_CALLS = /^(open|openSync|opendir|opendirSync|mkdir|mkdirSync|mkdirp|mkdirpSync|ensureDir|ensureDirSync|ensureFile|ensureFileSync|cp|cpSync|copy|copySync|move|moveSync|symlink|symlinkSync|link|linkSync|truncate|truncateSync|chmod|chmodSync|rmdir|rmdirSync|outputFileSync|outputJson|outputJSON|writeJson|writeJSON|readJsonSync|removeSync|emptyDir|readFile|readFileSync|createReadStream|writeFile|writeFileSync|createWriteStream|appendFile|appendFileSync|unlink|unlinkSync|rm|rmSync|readdir|readdirSync|copyFile|copyFileSync|rename|renameSync|remove|outputFile|readJson|readJSON)$/;
const HTTP_CLIENTS = /^(axios|got|request|node-fetch|needle|superagent|undici|http|https|cross-fetch|ky|phin|follow-redirects)$/;
const ONLY_TAKEN = {
  severity: 'medium',
  title: 'A check for existing entries takes more than plain text',
  why: 'Someone can send a search instruction where you expect plain text, and learn from the answers what stands in the database, such as who has an account.',
};
const MONGO_CALLS = /^(find|findOne|findOneAndUpdate|findOneAndDelete|findOneAndReplace|updateOne|updateMany|deleteOne|deleteMany|count|countDocuments|exists|replaceOne|where)$/;
const WRITE_CALLS = /^(create|insertMany|insert|insertOne|update|updateOne|updateMany|findByIdAndUpdate|findOneAndUpdate|upsert|build|bulkCreate|save|merge)$/;
// new PgClient(settings), MailFactory.create(data): nothing goes into a table. A Client alone can be a customer.
const PLAIN = /^\*$/;
// Modules that open an address themselves, and the function that does it. * is the module as a function.
const OPENS = {
  wkhtmltopdf: PLAIN, download: PLAIN, 'open-graph-scraper': PLAIN, ws: /^(?:\*|WebSocket)$/, 'socket.io-client': /^(?:\*|io|connect)$/, jimp: /^read$/, canvas: /^loadImage$/, soap: /^createClient(?:Async)?$/,
  'link-preview-js': /^getLinkPreview$/, 'html-pdf-node': /^generatePdfs?$/, 'http-proxy-middleware': /^(?:\*|createProxyMiddleware)$/, 'website-scraper': PLAIN,
};
const NOT_SAVED = /\w(?:Client|Connection|Factory|Builder|Provider|Adapter|Driver|Validator|Parser|Handler|Helper|Utils?|Email|Mail|Mailer|Exception|Command|Query|Response|Request|Strategy|Renderer|Dto|DTO)$/;
const PASSWORD = /^(user_?|new_?|plain_?|raw_?)?(password|passwd|pwd|pass)$/i;
const LOGIN_COOKIE = /(^|[_.-])(token|jwt|sess(ion)?(id)?|sid|auth|access|refresh|login|remember)/i;
const SECRET_NAME = /^(password|passwd|pwd|pass|passphrase|token|accesstoken|refreshtoken|authtoken|idtoken|secret|otp|pin|cvv|cvc|cardnumber|creditcard|ssn|apikey|privatekey|jwt|secretkey)$/i;
const PEOPLE = /^(users?|accounts?|members?|customers?|admins?|students?|employees?|patients?|profiles?|clients?|staff)$/i;
const BLOCKING = /^(readFileSync|writeFileSync|appendFileSync|execSync|execFileSync|spawnSync|hashSync|compareSync|genSaltSync|pbkdf2Sync|scryptSync|gzipSync|gunzipSync|brotliCompressSync|deflateSync|copyFileSync|readdirSync)$/;
const ERROR_NAME = /^(e|err|error|ex|exception)$/i;

const MAKES_LIST = /^(?:split|map|filter|flatMap|flat|sort|reverse|splice|toSorted|toReversed)$/;

export function serverRules({ src, taint, hit, file, project, text }) {
  const { taintOf, isFixed, isChecked, isClean, wordsOf, pieces, importOf, findVariable, isRequest, named } = taint;
  const html = createHtml(taint);
  const textBefore = (parts, i) => parts.slice(0, i).map((p) => p.text ?? 'x').join('');
  const usesMongo = project.hasPackage('mongoose', 'mongodb', 'monk', '@nestjs/mongoose', 'mongojs') || /require\(['"](mongoose|mongodb)|from ['"](mongoose|mongodb)/.test(text);
  const queryIsText = (project.majorVersion('express', file.path) ?? 4) >= 5;
  const cleansMongo = project.hasPackage('express-mongo-sanitize', 'mongo-sanitize');
  const bodyIsText = project.ask('forms that only send texts', () => {
    const code = project.codeText;
    const forms = [...code.matchAll(/\burlencoded\(([^()]{0,120})/g)];
    if (!forms.length || /\b(?:express|body_?parser)\w*\.json\(|(?<![.\w])json\(\s*[{)]|\b(?:multer|formidable|busboy|express-fileupload|fastify|koa|hono)\b/i.test(code)) return false;
    return forms.every((m) => /extended\s*:\s*false/.test(m[1]) || (queryIsText && !/extended/.test(m[1])));
  });

  // The object behind a node, following one variable and either side of a ? : choice.
  // output = { … }, for a variable that was never declared
  function assignedObject(node) {
    if (node.type !== 'Identifier' || findVariable(node)?.defs.length) return null;
    let found = null;
    const fn = enclosingFunction(node);
    if (fn) walk(fn.body, (n) => {
      if (n.type === 'AssignmentExpression' && n.left.type === 'Identifier' && n.left.name === node.name && n.right.type === 'ObjectExpression' && n.range[0] < node.range[0]) found = n.right;
      return true;
    });
    return found;
  }

  function objectOf(node, depth = 0) {
    const n = unwrap(node);
    if (!n || depth > 3) return null;
    if (n.type === 'ObjectExpression') return n;
    if (n.type === 'ConditionalExpression') {
      const sides = [objectOf(n.consequent, depth + 1), objectOf(n.alternate, depth + 1)].filter(Boolean);
      return sides.sort((a, b) => b.properties.length - a.properties.length)[0] ?? null;
    }
    if (n.type !== 'Identifier') return null;
    const def = findVariable(n)?.defs[0];
    return def?.type === 'Variable' && def.node.id.type === 'Identifier' ? objectOf(def.node.init, depth + 1) : null;
  }

  function isResponse(node) {
    let n = unwrap(node);
    while (n?.type === 'CallExpression') n = receiverOf(n);
    return n?.type === 'Identifier' && /^_?(res|response|reply)$/.test(n.name);
  }

  function handler(node) {
    let fn = enclosingFunction(node);
    while (fn) {
      if (fn.params.some((p) => p.type === 'Identifier' && /^_?(req|request|ctx)$/.test(p.name))) return fn;
      fn = enclosingFunction(fn);
    }
    return null;
  }

  // --- Databases ---
  function reportSql(node, parts) {
    let weak = null;
    for (let i = 0; i < parts.length; i++) {
      const p = parts[i];
      if (!p.node || isFixed(p.node)) continue;
      const before = parts[i - 1]?.text ?? '';
      const after = parts[i + 1]?.text ?? '';
      if (/[$:@]$/.test(before)) continue; // Numbered placeholders such as $1.
      const words = wordsOf(p.node);
      if (isEnough(words, 'query', before)) continue;
      const t = taintOf(p.node);
      if (t && !isChecked(p.node)) {
        const isHalf = isHalfway(words, before);
        hit('sql-injection', node, isHalf ? 'potential' : 'likely', `${named(t)} goes into the query${isHalf ? '. Its quotes are made harmless by hand, and that is not enough in every database' : ''}`);
        return;
      }
      const last = pathOf(p.node)?.at(-1) ?? calleeName(p.node) ?? '';
      const quoted = /['"]\s*%?$/.test(before) && /^%?\s*['"]/.test(after);
      const isValue = quoted || /(?:=|<|>|\blike|\bin\s*\(|\bvalues\s*\(|\bbetween|\band)\s*$/i.test(before);
      if (isValue && !FRAGMENT.test(last) && !t) weak ??= { quoted, name: shorten(src.getText(p.node), 40) };
    }
    if (weak) hit('sql-string-building', node, weak.quoted ? 'likely' : 'potential', `${weak.name} is joined into the query`);
  }

  function checkSql(node) {
    const p = node.parent;
    if (p.type === 'TaggedTemplateExpression') return;
    if ((p.type === 'BinaryExpression' && p.operator === '+') || (p.type === 'TemplateLiteral' && node.type !== 'BinaryExpression')) return;
    const parts = pieces(node);
    if (!parts.some((x) => x.node)) return;
    const joined = parts.map((x) => x.text ?? '\u0001').join('');
    const call = p.type === 'CallExpression' && p.arguments[0] === node ? p : null;
    const raw = call && RAW_SQL.test(calleeName(call) ?? '');
    const where = call && /^(where|andWhere|orWhere|having)$/.test(calleeName(call) ?? '') && /=|\blike\b/i.test(joined);
    if (raw || where || (SQL.test(joined) && SQL_CASE.test(joined))) reportSql(node, parts);
  }

  function checkSqlAppend(node) {
    if (node.operator !== '+=' || node.left.type !== 'Identifier') return;
    const v = findVariable(node.left);
    const starts = [v?.defs[0]?.node?.init, ...(v?.references ?? []).map((r) => r.writeExpr)].filter(Boolean);
    if (!starts.some((s) => SQL.test(pieces(s).map((x) => x.text ?? '\u0001').join('')))) return;
    const parts = pieces(node.right);
    if (parts.some((x) => x.node)) reportSql(node, parts);
  }

  function checkMongo(call, name) {
    if (!usesMongo || cleansMongo || !MONGO_CALLS.test(name)) return;
    const on = receiverOf(call);
    if (!on || isResponse(on) || on.type === 'ArrayExpression') return;
    if (name === 'where' && (/\bknex\b/i.test(src.getText(on).slice(0, 200)) || (on.type === 'CallExpression' && on.callee.type === 'Identifier' && staticString(on.arguments[0]) !== null))) return; // knex('users').where({ name })
    const bad = (t) => t && !t.clean.includes('nosql') && ((t.kind === 'body' && !bodyIsText) || t.kind === 'message' || (t.kind === 'query' && !queryIsText));
    const filter = objectOf(call.arguments[0]);
    if (!filter) {
      const t = taintOf(call.arguments[0]);
      if (bad(t) && !isFunction(call.arguments[0])) hit('nosql-injection', call, 'likely', `${named(t)} is used as the whole search`);
      return;
    }
    const look = (object, depth = 0) => {
      for (const p of object.properties) {
        if (p.type !== 'Property') {
          const spread = objectOf(p.argument);
          const t = spread ? null : taintOf(p.argument);
          if (bad(t)) return { t, node: p.argument };
          const inner = spread && depth < 2 ? look(spread, depth + 1) : null;
          if (inner) return inner;
          continue;
        }
        const value = unwrap(p.value);
        const key = keyName(p) ?? '';
        if (value.type === 'ObjectExpression' && depth < 2) {
          const inner = look(value, depth + 1);
          if (inner) return inner;
        } else if (/^\$(eq|in|nin|all|regex|options|where|text|search)$/.test(key)) continue;
        else {
          const t = taintOf(value);
          if (bad(t) && !isChecked(value, 'nosql')) return { t, node: value };
        }
      }
      return null;
    };
    const found = look(filter);
    if (!found) return;
    if (onlySaysTaken(call, name) && !filter.properties.some((p) => /pass|pwd|token|code|otp|secret|key/i.test(keyName(p) ?? ''))) hit('nosql-injection', call, 'likely', `${named(found.t)} goes into the search unchecked. Only "yes" or "no" comes out of it`, undefined, ONLY_TAKEN);
    else hit('nosql-injection', call, 'likely', `${named(found.t)} goes into the search unchecked`);
  }

  // const taken = await User.findOne({ email }); if (taken) return res.sendStatus(400);
  function onlySaysTaken(call, name) {
    if (!/^(?:findOne|exists|count|countDocuments)$/.test(name)) return false;
    let at = call;
    while (/^(?:AwaitExpression|ChainExpression|TSAsExpression|TSNonNullExpression)$/.test(at.parent.type) || (at.parent.type === 'MemberExpression' && at.parent.object === at && /^(?:lean|exec|select)$/.test(propName(at.parent) ?? '') && at.parent.parent.type === 'CallExpression')) at = at.parent.type === 'MemberExpression' ? at.parent.parent : at.parent;
    const holder = at.parent;
    if (holder.type !== 'VariableDeclarator') return refuses(at);
    const uses = holder.id.type === 'Identifier' ? (findVariable(holder.id)?.references ?? []).filter((r) => r.identifier !== holder.id) : [];
    return uses.length > 0 && uses.every((r) => refuses(r.identifier));
  }
  // if (taken) { return …; }, if (taken !== null) throw …
  function refuses(node) {
    let at = node;
    if (at.parent.type === 'BinaryExpression' && /^(?:!==?|>)$/.test(at.parent.operator) && /^(?:null|undefined|0)$/.test(src.getText(at.parent.right))) at = at.parent;
    const asks = at.parent;
    if (asks.type !== 'IfStatement' || asks.test !== at) return false;
    const rows = asks.consequent.type === 'BlockStatement' ? asks.consequent.body : [asks.consequent];
    let isBusy = false; // It changes something first.
    walk(asks.consequent, (n) => { isBusy ||= n.type === 'AwaitExpression'; });
    return !isBusy && /^(?:ReturnStatement|ThrowStatement)$/.test(rows.at(-1)?.type ?? '');
  }

  // Whether the app stops looking at who is on the other side of an encrypted connection.
  function checkCertificates(key, value, node) {
    if (/^(?:rejectUnauthorized|strictSSL)$/.test(key ?? '') && isFalse(value)) return void hit('tls-check-off', node, 'confirmed');
    const fn = key === 'checkServerIdentity' ? unwrap(value) : null;
    if (!isFunction(fn)) return;
    const answers = fn.body.type === 'BlockStatement' ? fn.body.body : [fn.body];
    const isEmpty = (n) => n.type === 'Literal' || n.name === 'undefined' || (n.type === 'UnaryExpression' && n.operator === 'void') || (n.type === 'ReturnStatement' && (!n.argument || isEmpty(n.argument)));
    if (answers.every(isEmpty)) hit('tls-check-off', node, 'confirmed', 'The name in the certificate is not compared');
  }

  // req.body or req.query itself, not one of its fields, even one that is called "body".
  function isWholeRequest(node) {
    const t = node ? taintOf(node) : null;
    return t && /^(?:\w+\.)?(?:req\.|request\.)?(?:body|query)$/.test(t.from) ? t.from : null;
  }

  function isWholeBody(node) {
    const t = taintOf(node);
    return t && t.kind === 'body' && !t.clean.includes('mass') && /^(?:\w+\.)?(?:req\.|request\.)?body$|\.(?:json|parseBody|formData)\(\)$/.test(t.from) ? t : null;
  }

  function checkMassAssignment(node, args, name) {
    for (const arg of args) {
      const n = unwrap(arg);
      if (!n) continue;
      const inside = n.type === 'ObjectExpression'
        ? n.properties.map((p) => (p.type === 'SpreadElement' ? p.argument : /^(\$set|data|create|update|defaults)$/.test(keyName(p) ?? '') ? p.value : null)).filter(Boolean)
        : [n];
      for (const part of inside) {
        const candidates = unwrap(part).type === 'ObjectExpression' ? unwrap(part).properties.filter((p) => p.type === 'SpreadElement').map((p) => p.argument) : [part];
        for (const c of candidates) {
          const t = isWholeBody(c);
          if (!t) continue;
          hit('mass-assignment', node, project.hasPowerFields ? 'likely' : 'potential', `${named(t)} is passed to ${name}() as a whole`);
          return;
        }
      }
    }
  }

  // --- Passwords ---
  function lastName(node) {
    return pathOf(node)?.at(-1) ?? '';
  }

  function isHashed(node) {
    const n = unwrap(node);
    if (n?.type !== 'Identifier') return false;
    const v = findVariable(n);
    return Boolean(v && v.references.some((r) => r.isWrite() && r.writeExpr && /hash|md5|sha\d|digest|encrypt|bcrypt|argon|scrypt/i.test(src.getText(r.writeExpr))));
  }

  function checkPasswordQuery(call, name) {
    if (!/^(findOne|find|findFirst|findUnique|findOneBy|where|countDocuments|exists)$/.test(name)) return;
    let filter = objectOf(call.arguments[0]);
    const inner = filter && getProp(filter, 'where');
    if (inner) filter = objectOf(inner.value);
    const p = filter?.properties.find((q) => q.type === 'Property' && PASSWORD.test(keyName(q) ?? ''));
    if (!p || unwrap(p.value).type === 'ObjectExpression' || isHashed(p.value)) return;
    if (PASSWORD.test(lastName(p.value))) hit('plain-text-password', p, 'likely', 'The password from the form is compared directly in the database');
  }

  // Passwords saved the way they were typed, in an app that never hashes any.
  function checkStoredPassword(node, args) {
    if (project.hashesSomehow) return;
    for (const arg of args) {
      const o = objectOf(arg);
      const data = objectOf(getProp(o, 'data')?.value) ?? o;
      const p = data?.properties.find((q) => q.type === 'Property' && PASSWORD.test(keyName(q) ?? ''));
      if (p && PASSWORD.test(lastName(p.value)) && !isHashed(p.value)) return void hit('plain-text-password', p, 'likely', 'The password is saved as it was typed, and nothing in the app hashes passwords');
    }
  }

  function checkHash(call, name) {
    const from = importOf(call.callee);
    const subject = (node) => node && /passw|passphrase|\bpwd\b|\bpass\b/i.test(src.getText(node));
    // Logging in to another server with HTTP Digest: that way of logging in prescribes MD5.
    const around = enclosingFunction(call);
    const isDigest = (t) => /\brealm\b/.test(t) && /nonce/i.test(t);
    if (isDigest(around ? src.getText(around) : '') || (name === 'createHash' && isDigest(text) && !subject(around))) return;
    if (name === 'update' && calleeName(receiverOf(call)) === 'createHash' && subject(call.arguments[0])) {
      hit('fast-password-hash', call, 'likely', `Uses ${staticString(receiverOf(call).arguments[0]) ?? 'a fast hash'}`);
      return;
    }
    const direct = /^(md5|sha1|sha256|sha512|MD5|SHA1|SHA256|SHA512|SHA3)$/.test(name) && (from || pathOf(call.callee)?.[0] === 'CryptoJS');
    if (direct && subject(call.arguments[0])) hit('fast-password-hash', call, 'likely', `Uses ${name.toLowerCase()}`);
    else if (name === 'createHash' && /^(md5|sha1|md4)$/i.test(staticString(call.arguments[0]) ?? '')) {
      const fn = enclosingFunction(call);
      const area = fn ? src.getText(fn) : src.getText(ancestor(call, (n) => /Statement|Declaration/.test(n.type)) ?? call);
      if (!/passw|etag|cache|checksum|gravatar|fingerprint|filename|integrity|paystack|payfast/i.test(area)) hit('weak-hash', call, 'potential', `Uses ${staticString(call.arguments[0])}`);
    }
  }

  // --- Logins, sessions and cookies ---
  function checkJwt(call, name) {
    const from = importOf(call.callee);
    const isJwt = from ? from.module === 'jsonwebtoken' || (from.module === 'jose' && name === 'decodeJwt') : pathOf(call.callee)?.[0] === 'jwt';
    if (!isJwt) return;
    const [payload, , options] = call.arguments;
    if (name === 'sign') {
      const o = objectOf(options);
      const p = objectOf(payload);
      if ((options && !o) || hasSpread(o) || getProp(o, 'expiresIn') || getProp(p, 'exp') || hasSpread(p)) return;
      hit('jwt-no-expiry', call, 'confirmed', 'No expiresIn is set');
    } else if (name === 'verify') {
      const o = objectOf(options);
      const algorithms = getProp(o, 'algorithms');
      if (algorithms && /['"]none['"]/i.test(src.getText(algorithms.value))) hit('jwt-not-verified', call, 'confirmed', 'Tokens without a signature are accepted');
      if (isTrue(getProp(o, 'ignoreExpiration')?.value)) hit('jwt-no-expiry', call, 'confirmed', 'Expired tokens are accepted');
    } else if (/^(decode|decodeJwt)$/.test(name) && !/\.verify\(|jwtVerify\(|verifyIdToken/.test(text) && handler(call)) {
      hit('jwt-not-verified', call, 'likely', 'The token is read, but its signature is never checked in this file');
    }
  }

  function checkCookie(call, name) {
    const cookieName = staticString(call.arguments[0]) ?? '';
    if (name !== 'cookie' || !isResponse(receiverOf(call))) return;
    if (staticString(call.arguments[1]) === '') return; // The cookie is taken away.
    const given = call.arguments[2];
    const o = objectOf(given);
    if (!LOGIN_COOKIE.test(cookieName) || /csrf|xsrf/i.test(cookieName)) {
      if (isFalse(getProp(o, 'secure')?.value)) hit('cookie-not-secure', call, 'confirmed', cookieName ? `The "${cookieName}" cookie` : undefined);
      return;
    }
    if ((given && !o) || hasSpread(o)) return;
    const missing = [];
    if (!getProp(o, 'httpOnly') || isFalse(getProp(o, 'httpOnly').value)) missing.push('httpOnly');
    if (!getProp(o, 'secure') || isFalse(getProp(o, 'secure').value)) missing.push('secure');
    if (missing.length && !getProp(o, 'sameSite')) missing.push('sameSite');
    if (missing.length) hit('weak-login-cookie', call, 'confirmed', `The "${cookieName}" cookie has no ${missing.join(', ')}`);
  }

  function checkSession(call) {
    const from = importOf(call.callee);
    if (from?.module !== 'express-session') return;
    const o = objectOf(call.arguments[0]);
    if (!o || hasSpread(o)) return;
    if (!getProp(o, 'store')) hit('session-memory-store', call, 'confirmed');
    const cookie = getProp(o, 'cookie');
    const settings = objectOf(cookie?.value);
    if (isFalse(getProp(settings, 'httpOnly')?.value)) hit('weak-login-cookie', cookie, 'confirmed', 'httpOnly is switched off');
    else if ((!cookie || settings) && (!getProp(settings, 'secure') || isFalse(getProp(settings, 'secure').value))) hit('weak-login-cookie', cookie ?? call, 'potential', 'secure is not switched on');
  }

  // --- Which files visitors can open ---
  function checkServedFolder(call, name) {
    const from = importOf(call.callee);
    const isStatic = (from?.module === 'express' && name === 'static') || /^(serve-static|koa-static)$/.test(from?.module ?? '');
    const settings = name === 'register' && /static/i.test(call.arguments[0] ? src.getText(call.arguments[0]) : '') ? objectOf(call.arguments[1]) : null;
    const folder = unwrap(isStatic ? call.arguments[0] : getProp(settings, 'root')?.value);
    if (!folder) return;
    const text = src.getText(folder).replace(/\s+/g, '');
    if (/^(['"`])\.{0,2}\/?\1$|^(__dirname|process\.cwd\(\)|import\.meta\.dirname)$|^(path\.)?(join|resolve)\((__dirname|process\.cwd\(\)|import\.meta\.dirname)?(,?(?<quote>['"`])\.{0,2}\/?\k<quote>)*\)$/.test(text)) hit('whole-folder-served', call, /__dirname|dirname/.test(text) && file.dir ? 'likely' : 'confirmed', `The folder is ${text.slice(0, 60)}`);
  }

  // Whether this only runs on a developer's own computer: if (isProduction) { … } else { here }
  function inDevelopment(node) {
    for (let n = node; n.parent; n = n.parent) {
      const p = n.parent;
      if ((p.type !== 'IfStatement' && p.type !== 'ConditionalExpression') || n === p.test) continue;
      const test = src.getText(p.test);
      const notLive = /!==?\s*['"`]prod|(?<![=!])!\s*[\w.]*prod/i.test(test);
      const notDev = /!==?\s*['"`]dev|(?<![=!])!\s*[\w.]*dev/i.test(test);
      const forLive = (/prod/i.test(test) && !notLive) || notDev;
      const forDev = !forLive && (notLive || /(?:\b|_|is)dev(?:elopment)?\b/i.test(test));
      if (n === p.alternate ? forLive : forDev) return true;
    }
    return false;
  }

  // --- Which websites may connect ---
  function checkCors(call, name) {
    const from = importOf(call.callee);
    if (from?.module === 'cors' || (name === 'enableCors' && receiverOf(call))) {
      const given = call.arguments[0];
      const o = objectOf(given);
      if (given && !o) return;
      const origin = unwrap(getProp(o, 'origin')?.value);
      if (inDevelopment(call)) return;
      const withLogin = isTrue(getProp(o, 'credentials')?.value);
      const allowAll = isTrue(origin) || (isFunction(origin) && /(?:callback|cb|done)\(\s*null\s*,\s*true\s*\)/.test(src.getText(origin)) && !/if\s*\(|\?|includes|indexOf|test\(/.test(src.getText(origin)));
      if (withLogin && allowAll) hit('cors-any-site-login', call, 'confirmed');
      else if (allowAll || !origin || staticString(origin) === '*') {
        if (!hasSpread(o)) hit('cors-any-site', call, 'confirmed', origin ? undefined : 'cors() without settings allows every website');
      }
      return;
    }
    if (/^(setHeader|header|set|append)$/.test(name) && /^access-control-allow-origin$/i.test(staticString(call.arguments[0]) ?? '')) {
      const value = call.arguments[1];
      if (staticString(value) === '*') hit('cors-any-site', call, 'confirmed');
      else if (/origin/i.test(taintOf(value)?.from ?? '') || /headers\.origin|get\(['"]origin/i.test(value ? src.getText(value) : '')) {
        if (!isChecked(value)) hit(/access-control-allow-credentials/i.test(text) ? 'cors-any-site-login' : 'cors-any-site', call, 'likely', 'The address of the asking website is copied back without a check');
      }
    }
  }

  // --- Files, addresses and pages ---
  function checkFileAccess(call, name) {
    const from = importOf(call.callee);
    const isFs = from && /^(fs|fs\/promises|fs-extra|graceful-fs)$/.test(from.module) && FILE_CALLS.test(name);
    const sends = /^(sendFile|download|sendfile)$/.test(name) && isResponse(receiverOf(call));
    const isSend = from?.module === 'send' && /^(?:\*|default)$/.test(from.name); // send(req, path, { root })
    if (!isFs && !sends && !isSend) return;
    if ((sends || isSend) && getProp(call.arguments[isSend ? 2 : 1], 'root')) return;
    const file = call.arguments[isSend ? 1 : 0];
    const t = taintOf(file);
    if (t && !isClean(file, 'path') && !isChecked(file, 'path')) hit('path-traversal', call, t.by ? 'potential' : 'likely', `${named(t)} is part of the file path`);
  }

  function checkOutgoing(call, name) {
    const from = importOf(call.callee);
    const connects = from?.module === 'net' || from?.module === 'tls' ? /^(?:connect|createConnection)$/.test(name) : name === 'connect' && isSocket(receiverOf(call));
    const visits = /^(?:goto|navigate)$/.test(name) && /page/i.test(lastName(receiverOf(call)));
    const opens = name === 'parseURL' || (from && OPENS[from.module]?.test(/^(?:\*|default)$/.test(from.name) ? '*' : name));
    const passesOn = /^(?:web|ws)$/.test(name) && objectOf(call.arguments.at(-1)) && getProp(objectOf(call.arguments.at(-1)), 'target'); // proxy.web(req, res, { target })
    const isClient = (name === 'fetch' && !receiverOf(call)) || (from && HTTP_CLIENTS.test(from.module)) || visits || connects || opens || passesOn;
    if (!isClient) return;
    const second = (connects && call.arguments.length > 1 && !objectOf(call.arguments[0])) || (from?.module === 'needle' && /^(?:get|head|post|put|patch|delete)$/i.test(staticString(call.arguments[0]) ?? '')); // connect(port, host), needle('get', url)
    let address = unwrap(passesOn ? call.arguments.at(-1) : call.arguments[second ? 1 : 0]);
    const options = objectOf(address);
    if (options) address = ['url', 'uri', 'hostname', 'host', 'target'].map((k) => getProp(options, k)?.value).find((v) => v && taintOf(v)) ?? null;
    if (!address) return;
    const parts = pieces(address);
    const at = parts.findIndex((p) => p.node && taintOf(p.node));
    if (at < 0) return;
    const before = parts.slice(0, at);
    if (before.some((p) => p.node) || /^https?:\/\/[^/]+\/|^\//.test(before.map((p) => p.text).join(''))) return;
    const t = taintOf(parts[at].node);
    if (!t.clean.includes('url') && !isChecked(parts[at].node, 'url')) hit('ssrf', call, t.by ? 'potential' : 'likely', `${named(t)} decides which address is opened`);
  }

  // const socket = new net.Socket()
  function isSocket(node) {
    const n = unwrap(node);
    const made = n?.type === 'Identifier' ? unwrap(findVariable(n)?.defs[0]?.node?.init) : n;
    return made?.type === 'NewExpression' && /^(?:TLS)?Socket$/.test(propName(made.callee) ?? made.callee.name ?? '') && /^(?:net|tls)$/.test(importOf(made.callee)?.module ?? '');
  }

  function checkRedirect(call, name) {
    const from = importOf(call.callee);
    const onAnswer = isResponse(receiverOf(call));
    const isHeader = onAnswer && (name === 'location' || (/^(set|setHeader|header|append)$/.test(name) && /^location$/i.test(staticString(call.arguments[0]) ?? '')));
    if (!isHeader && (name !== 'redirect' || !(onAnswer || /^ctx$/.test(lastName(receiverOf(call))) || from?.module === 'next/navigation' || lastName(receiverOf(call)) === 'NextResponse'))) return;
    let address = isHeader ? unwrap(call.arguments.at(-1)) : unwrap(call.arguments.find((a) => typeof unwrap(a)?.value !== 'number'));
    if (address?.type === 'NewExpression' && address.callee.name === 'URL') address = address.arguments[0];
    if (!address) return;
    const parts = pieces(address);
    const at = parts.findIndex((p) => p.node && taintOf(p.node));
    if (at < 0) return;
    const before = parts.slice(0, at);
    if (before.some((p) => p.node) || /^https?:\/\/[^/]+\/|^\/[^/]/.test(before.map((p) => p.text).join(''))) return;
    const t = taintOf(parts[at].node);
    if (t.kind === 'url' || t.kind === 'header' || t.clean.includes('url') || isChecked(parts[at].node, 'redirect')) return;
    hit('open-redirect', call, 'likely', `${named(t)} decides where visitors are sent`);
  }

  // What the server answers with, when that is a page: res.send(page), reply.send(page), c.html(page), ctx.body = page, new Response(page, { headers: … })
  function pageIn(node, name) {
    if (node.type === 'AssignmentExpression') return /^(?:ctx|context)\.(?:response\.)?body$/.test(pathOf(node.left)?.join('.') ?? '') ? node.right : null;
    if (node.type === 'NewExpression') return name === 'Response' && /text\/html/i.test(node.arguments[1] ? src.getText(node.arguments[1]) : '') ? node.arguments[0] : null;
    if (name === 'html' && /^(?:c|ctx|context)$/.test(receiverOf(node)?.name ?? '')) return node.arguments[0];
    return /^(?:send|write|end)$/.test(name) && isResponse(receiverOf(node)) ? node.arguments[0] : null;
  }

  // A list or an object goes out as JSON, and browsers do not show that as a page.
  function isList(node, depth = 0) {
    const n = unwrap(node);
    if (/^(?:Array|Object)Expression$/.test(n?.type)) return true;
    if (n?.type === 'CallExpression') return MAKES_LIST.test(propName(n.callee) ?? '') || /^(?:Object\.(?:keys|values|entries)|Array\.from)$/.test(pathOf(n.callee)?.join('.') ?? '');
    return n?.type === 'Identifier' && depth < 4 && isList(heldAt(n, findVariable(n)), depth + 1);
  }

  function checkHtmlAnswer(node, name) {
    const page = unwrap(pageIn(node, name));
    if (!page || isList(page)) return;
    const fn = enclosingFunction(node);
    if (fn && /text\/plain|application\/json|\.type\(['"](?:text|txt|json)/i.test(src.getText(fn))) return;
    const { changing, isAware, isHtml } = html.valuesIn(page);
    for (const value of changing) {
      const t = taintOf(value);
      if (!t || t.kind === 'message' || isChecked(value)) continue;
      if (!isHtml && changing.length === 1 && (t.kind === 'body' || /(^|\.)(query|params|headers|cookies)$/.test(t.from))) continue; // Sent back as data
      hit('xss-from-input', node, /^(cookie|header)$/.test(t.kind) ? 'potential' : 'likely', `${named(t)} is written into the page`); // Others cannot set someone's cookies or headers.
      return;
    }
    const typed = isHtml ? changing.filter(html.isTyped) : [];
    if (!typed.length) return;
    const stored = typed.find((value) => html.isStored(value));
    const shown = shorten(src.getText(stored ?? typed[0]), 40);
    hit('html-from-variable', node, stored && !isAware ? 'likely' : 'potential', `${shown} is written into the page${isAware ? ', next to values that are cleaned' : ''}`);
  }

  // const showLogin = (res, status, error) => …, which this file only calls with own words
  function onlyOwnWords(def) {
    const fn = def.type === 'Parameter' ? def.node : null;
    const own = fn?.type === 'FunctionDeclaration' ? fn.id : fn?.parent?.type === 'VariableDeclarator' ? fn.parent.id : null;
    const param = fn?.params[def.index];
    if (own?.type !== 'Identifier' || (param?.left ?? param) !== def.name) return false;
    const uses = (findVariable(own)?.references ?? []).filter((r) => !r.init).map((r) => r.identifier);
    return uses.length > 0 && uses.every((i) => i.parent.type === 'CallExpression' && i.parent.callee === i && (!i.parent.arguments[def.index] || isFixed(i.parent.arguments[def.index])));
  }

  function checkErrorDetails(call, name) {
    if (!/^(send|json|end|write|render|jsonp)$/.test(name) || !isResponse(receiverOf(call))) return;
    const answer = src.getText(call);
    let best = null;
    for (const arg of call.arguments) {
      walk(arg, (n) => {
        if (isFunction(n) || best?.level === 3) return false;
        if (n.type === 'ConditionalExpression' && /NODE_ENV|isDev|isProd|debug|development/i.test(src.getText(n.test))) return false;
        if (n.type === 'LogicalExpression' && /NODE_ENV|isDev|debug|development/i.test(src.getText(n.left))) return false;
        if (n.type === 'BinaryExpression' && /^(?:instanceof|in|[!=]==?)$/.test(n.operator)) return false; // Only asks what kind of error it is.
        if (n.type !== 'Identifier' || !ERROR_NAME.test(n.name) || (n.parent.type === 'Property' && n.parent.key === n && n.parent.value !== n) || (n.parent.type === 'MemberExpression' && n.parent.property === n && !n.parent.computed)) return true;
        const def = findVariable(n)?.defs[0];
        if ((def?.type !== 'CatchClause' && def?.type !== 'Parameter') || onlyOwnWords(def)) return true;
        const member = n.parent.type === 'MemberExpression' && n.parent.object === n ? propName(n.parent) : null;
        if (member === 'stack') best = { level: 3, note: `${n.name}.stack is sent, which shows file paths and code` };
        else if (!member && n.parent.type !== 'CallExpression' && (best?.level ?? 0) < 2) best = { level: 2, note: `The whole error (${n.name}) is sent` };
        else if (!member && n.parent === call) best = { level: 2, note: `The whole error (${n.name}) is sent` };
        else if ((member === 'message' || member === 'toString' || member === 'sqlMessage') && !best && !/status\(4\d\d\)|statusCode|\.status\b(?!\()/.test(answer)) best = { level: 1, note: `${n.name}.${member} is sent, and it can hold database or file details` };
        return true;
      });
    }
    if (best) hit('error-details-leak', call, ['', 'potential', 'likely', 'confirmed'][best.level], best.note);
  }

  function removesPassword(call) {
    const fn = enclosingFunction(call);
    return Boolean(fn) && /\.password\s*=\s*(undefined|null|['"])|delete\s+\w+(?:\._doc)?\.password|\.toObject\(|omit\(|\{[^{}]*\bpassword\b[^{}]*\.\.\.\w+[^{}]*\}\s*=/.test(src.getText(fn));
  }

  // const user = new User({ email, password: hash }), or what its save() gives back: the name of the model, or null
  function newPerson(node, depth = 0) {
    const n = unwrap(node);
    if (n?.type === 'CallExpression' && calleeName(n) === 'save' && depth < 2) {
      const on = receiverOf(n);
      return newPerson(on?.type === 'Identifier' ? findVariable(on)?.defs[0]?.node?.init : on, depth + 1);
    }
    if (n?.type !== 'NewExpression' || n.callee.type !== 'Identifier' || !PEOPLE.test(n.callee.name)) return null;
    const given = unwrap(n.arguments[0]);
    if (given?.type === 'Identifier' || (given && taintOf(given))) return n.callee.name; // new User(req.body)
    const hasPassword = given?.type === 'ObjectExpression' && given.properties.some((p) => (p.type === 'Property' ? /^(?:hashed_?)?(?:password|passwd|pwd|pass)(?:_?hash)?$/i.test(keyName(p) ?? '') : Boolean(taintOf(p.argument))));
    return hasPassword ? n.callee.name : null;
  }

  function checkWholeUser(call, name) {
    if (!/^(json|send)$/.test(name) || !isResponse(receiverOf(call)) || project.hidesPasswords) return;
    const arg = unwrap(call.arguments[0]);
    const values = arg?.type === 'ObjectExpression' ? arg.properties.map((p) => unwrap(p.value ?? p.argument)) : [arg];
    for (let v of values) {
      // user._doc, user.toObject()
      if (v?.type === 'CallExpression' && /^(?:toObject|toJSON|get)$/.test(calleeName(v) ?? '') && !v.arguments.length) v = receiverOf(v);
      if (v?.type === 'MemberExpression' && /^(?:_doc|dataValues)$/.test(propName(v) ?? '')) v = unwrap(v.object);
      if (v?.type !== 'Identifier') continue;
      const def = findVariable(v)?.defs[0];
      let init = unwrap(def?.node?.init);
      if (init?.type === 'AwaitExpression') init = unwrap(init.argument);
      // User.findAll().then((users) => res.json(users))
      if (def?.type === 'Parameter' && calleeName(def.node.parent) === 'then') init = receiverOf(def.node.parent);
      const person = newPerson(init);
      if (person && !removesPassword(call)) return void hit('whole-user-sent', call, 'likely', `${v.name} is the whole new ${person}, with every field`);
      if (init?.type !== 'CallExpression') continue;
      const code = src.getText(init);
      const model = /^(?:this\.)?(?:prisma|db|models?)\.(\w+)\.(?:find|create|update)|^(\w+)\.(?:find|create|update)/.exec(code);
      const table = model?.[1] ?? model?.[2];
      if (!table || !PEOPLE.test(table) || /\.select\(|select:|attributes:|projection|exclude/.test(code)) continue;
      if (/\.find(?:One|ById)?\(\s*(?:\{[^{}]*\}|[\w.]+)\s*,\s*(?:(['"])(?!\s*\+)(?![^'"]*pass)[^'"]+\1|\[|\{[^{}]*:\s*[01]\b)/i.test(code)) continue; // User.find({}, 'name email')
      if (removesPassword(call)) continue;
      hit('whole-user-sent', call, 'likely', `${v.name} comes straight from ${table}, with every field`);
      return;
    }
  }

  function checkLoops(call, name) {
    if (/seed|migrat|import|script|fixture|datacreator/i.test(file.path)) return;
    const on = receiverOf(call);
    const p = pathOf(call.callee) ?? [];
    const isModel = on?.type === 'Identifier' && /^[A-Z][a-zA-Z]+$/.test(on.name) && /^(find|findOne|findById|count|countDocuments|exists|findByPk|findAll|create)/.test(name) && !/^(Array|Object|Math|Promise|Number|String|Set|Map)$/.test(on.name);
    const isPrisma = p[0] === 'prisma' && p.length === 3;
    const isQuery = /^(query|execute)$/.test(name) && /^(db|pool|conn|connection|client|sequelize|knex|mysql|pg)$/i.test(p.at(-2) ?? '');
    const isFetch = (name === 'fetch' && !on) || (p[0] === 'axios' && p.length <= 2);
    if (!isModel && !isPrisma && !isQuery && !isFetch) return;
    let waits = call.parent;
    while (waits && /^(MemberExpression|CallExpression|ChainExpression)$/.test(waits.type) && waits.type !== 'AwaitExpression') waits = waits.parent;
    if (waits?.type !== 'AwaitExpression') return;
    let child = call;
    for (let n = call.parent; n; child = n, n = n.parent) {
      const c = isFunction(n) ? n.parent : null;
      const loops = (n.type === 'ForOfStatement' && n.body === child && !n.await)
        || (n.type === 'ForStatement' && n.body === child && /\.length/.test(n.test ? src.getText(n.test) : ''))
        || (c?.type === 'CallExpression' && /^(map|forEach)$/.test(calleeName(c) ?? '') && c.arguments[0] === n && !isFetch);
      if (loops && isQuery && isOtherQuery(call.arguments[0], c ? n : n.left ?? n.init)) return;
      if (loops) hit('query-in-loop', call, handler(call) ? 'likely' : 'potential', `${shorten(src.getText(call.callee), 40)}() runs once for every item`);
      if (loops || isFunction(n)) return;
    }
  }

  // for (const [sql, ...values] of steps) await client.query(sql, values) runs a different statement each time.
  function isOtherQuery(sql, loop) {
    if (!sql || !loop || /["'`]/.test(src.getText(sql))) return false;
    return src.getDeclaredVariables(loop).some((v) => v.references.some(({ identifier: i }) => i.range[0] >= sql.range[0] && i.range[1] <= sql.range[1]));
  }

  function checkLoadAll(call, name) {
    if (!/^(find|findAll|findMany)$/.test(name) || !handler(call)) return;
    const on = receiverOf(call);
    const p = pathOf(call.callee) ?? [];
    const isModel = on?.type === 'Identifier' && /^[A-Z][a-zA-Z]+$/.test(on.name) && on.name !== 'Array';
    if (!isModel && p[0] !== 'prisma') return;
    const filter = objectOf(call.arguments[0]);
    if (call.arguments.length && (!filter || (name === 'find' && filter.properties.length))) return;
    if (filter && ['where', 'take', 'limit', 'first'].some((k) => getProp(filter, k))) return;
    const whole = ancestor(call, (n) => /Statement$|Declaration$/.test(n.type)) ?? call;
    if (/\.(limit|skip|paginate|slice|cursor|countDocuments)\(/.test(src.getText(whole))) return;
    hit('load-everything', call, 'likely', `${shorten(src.getText(call.callee), 40)}() has no limit`);
  }

  return {
    // Code kept as text, such as "libxml.parseXml(data, { noent: true })" for a sandbox.
    'Literal'(node) {
      if (typeof node.value === 'string' && /pars\w*\([^)]{0,300}\bnoent\s*:\s*true/i.test(node.value)) hit('xxe', node, 'likely', 'noent: true makes the reader follow links inside the file');
    },
    'TemplateLiteral': checkSql,
    'BinaryExpression[operator="+"]': checkSql,
    'AssignmentExpression'(node) {
      checkSqlAppend(node);
      checkHtmlAnswer(node, '');
      const left = unwrap(node.left);
      if (pathOf(left)?.join('.') === 'process.env.NODE_TLS_REJECT_UNAUTHORIZED' && /^['"]?0/.test(src.getText(node.right))) hit('tls-check-off', node, 'confirmed', 'Switched off for the whole app');
      if (left.type === 'MemberExpression') checkCertificates(propName(left), node.right, node);
      // req.session[req.body.name] = …
      if (left.type === 'MemberExpression' && left.computed && !propName(left) && /^(?:req|request|ctx|c)\.session$/.test(pathOf(left.object)?.join('.') ?? '')) {
        const t = taintOf(left.property);
        if (t && !isChecked(left.property)) hit('session-entry-from-input', node, 'likely', `${named(t)} decides which entry is written`);
      }
    },
    'Property'(node) {
      const key = keyName(node);
      checkCertificates(key, node.value, node);
      if (key === '$regex') {
        const t = taintOf(node.value);
        if (t && !t.clean.includes('pattern') && !isChecked(node.value)) hit('regex-from-input', node, 'likely', `${named(t)} is used as the pattern`);
      }
      if (key === '$where' && !isFixed(node.value) && !isFunction(unwrap(node.value))) {
        const inQuotes = pieces(node.value).some((p, i, all) => p.node && !isFixed(p.node) && /['"]\s*$/.test(all[i - 1]?.text ?? ''));
        hit('nosql-injection', node, taintOf(node.value) || inQuotes ? 'likely' : 'potential', '$where runs its text as JavaScript in the database');
      }
      if ((key === 'autoescape' && isFalse(node.value)) || (key === 'noEscape' && isTrue(node.value))) hit('html-from-variable', node, 'confirmed', 'Templates no longer clean the values they show');
      if (/^access-control-allow-origin$/i.test(key ?? '') && staticString(node.value) === '*') hit('cors-any-site', node, 'confirmed');
      if (key === 'cors' && isTrue(node.value) && calleeName(node.parent.parent) === 'create') hit('cors-any-site', node, 'confirmed');
    },
    'NewExpression'(node) {
      const name = node.callee.name ?? propName(node.callee);
      checkHtmlAnswer(node, name);
      if (name === 'RegExp') {
        const t = taintOf(node.arguments[0]);
        if (t && !t.clean.includes('pattern') && !isChecked(node.arguments[0])) hit('regex-from-input', node, 'likely', `${named(t)} is used as the pattern`);
      } else if (name === 'SAXParser' || name === 'DOMParser') return;
      else if (importOf(node.callee)?.module === 'ws') checkOutgoing(node, name);
      else if (/^[A-Z]/.test(name ?? '') && !/^(URL|URLSearchParams|FormData|Response|Request|NextResponse|Headers|Blob|Buffer|Error|\w*Error|Date|Set|Map|Promise|Array|Object|Function|String|Number)$/.test(name)) {
        if (!NOT_SAVED.test(name)) checkMassAssignment(node, node.arguments.slice(0, 1), `new ${name}`);
        checkStoredPassword(node, node.arguments.slice(0, 1));
      }
    },
    'CallExpression'(node) {
      const name = calleeName(node);
      if (!name) return;
      const from = importOf(node.callee);
      const module = from?.module;
      const on = receiverOf(node);

      if (on && /^(query|execute|raw|unsafe|exec|all|prepare|\$(?:query|execute)RawUnsafe)$/.test(name) && /db|pool|client|conn|sql|prisma|knex|sequelize|database/i.test(lastName(on))) {
        const t = /^(Identifier|MemberExpression)$/.test(unwrap(node.arguments[0])?.type) ? taintOf(node.arguments[0]) : null;
        if (t?.by) hit('ai-answer-run', node, 'potential', `${named(t)} is run as a database query. Give it an account that can only read`);
      }
      if (module === 'child_process' || module === 'shelljs' || module === 'execa') {
        const shell = /^(exec|execSync|command|execaCommand|execCommand)$/.test(name) || isTrue(getProp(node.arguments.at(-1), 'shell')?.value) || pathOf(node.callee)?.at(-1) === 'execAsync';
        const usesShell = shell || (from.name === 'exec' && module === 'child_process');
        const parts = pieces(node.arguments[0]);
        const list = unwrap(node.arguments[1]);
        const all = usesShell && list?.type === 'ArrayExpression' ? [...parts, ...list.elements.map((e) => ({ node: e }))] : parts;
        const isHarmless = (p) => isFixed(p.node) || isClean(p.node, 'command', textBefore(all, all.indexOf(p)));
        const bad = all.find((p) => p.node && taintOf(p.node) && !isChecked(p.node) && !isHarmless(p));
        const open = all.find((p) => p.node && !isHarmless(p));
        const input = bad ? taintOf(bad.node) : null;
        if (input?.by && all.length === 1) hit('ai-can-run-code', node, 'likely', `${named(input)} is run as a command`);
        else if (input) hit('command-injection', node, 'likely', `${named(input)} goes into the command`);
        else if (usesShell && open) hit('command-string-building', node, 'potential', `${shorten(src.getText(open.node), 40)} is joined into the command`);
      }
      if (module === 'vm' && /^(runInNewContext|runInThisContext|runInContext|Script|compileFunction)$/.test(name) && !isFixed(node.arguments[0])) {
        const t = taintOf(node.arguments[0]);
        hit(t?.by ? 'ai-can-run-code' : t ? 'code-from-input' : 'code-from-text', node, t ? 'likely' : 'potential', t ? `${named(t)} is run as code` : undefined);
      }
      if ((module === 'ejs' && /^(render|compile)$/.test(name)) || (/^(pug|jade|handlebars|nunjucks|dot|lodash|underscore|velocityjs)$/.test(module ?? '') && /^(render|compile|renderString|template)$/.test(name))) {
        const t = taintOf(node.arguments[0]);
        if (t) hit('template-injection', node, 'likely', `${named(t)} becomes part of the template`);
      }
      if (module === 'mathjs' && /^(eval|evaluate)$/.test(name)) {
        const t = taintOf(node.arguments[0]);
        if (t) hit('code-from-input', node, 'potential', `mathjs works out what ${named(t)} says. Old versions could be made to run any code, so keep it up to date`);
      }
      if (name === 'render' && isResponse(on)) {
        const values = unwrap(node.arguments[1]);
        const whole = [values, ...(values?.type === 'ObjectExpression' ? values.properties.filter((p) => p.type === 'SpreadElement').map((p) => p.argument) : [])].map(isWholeRequest).find(Boolean);
        if (whole) hit('template-settings-from-input', node, 'likely', `${whole} is passed to the template as a whole`);
        const view = staticString(node.arguments[0]);
        for (const p of (view && values?.type === 'ObjectExpression' && values.properties) || []) {
          if (p.type !== 'Property' || !keyName(p)) continue;
          // const output = { products, term: req.query.q }: only "term" comes from the visitor.
          const parts = (objectOf(p.value) ?? assignedObject(p.value))?.properties.filter((x) => x.type === 'Property') ?? [];
          for (const x of parts.length ? parts : [p]) {
            const t = taintOf(x.value);
            if (t && !isChecked(x.value)) keepHandOver(project, { views: [view], name: keyName(p), part: x === p ? null : keyName(x), from: named(t), file: file.path, line: x.loc.start.line });
          }
        }
      }
      if (/^libxmljs2?$/.test(module ?? '') && isTrue(getProp(objectOf(node.arguments[1]), 'noent')?.value)) hit('xxe', node, 'likely', 'noent: true makes the reader follow links inside the file');
      if (module === 'node-serialize' && name === 'unserialize') hit('unsafe-deserialization', node, 'confirmed', 'node-serialize runs functions hidden in the data');
      if (module === 'js-yaml' && name === 'load' && (project.majorVersion('js-yaml', file.path) ?? 4) < 4) hit('unsafe-deserialization', node, 'likely', 'js-yaml 3 can create functions from the file. Use safeLoad() or version 4');
      if (module === 'multer' && from.name !== '*.memoryStorage' && (node.callee.type === 'Identifier')) {
        const o = objectOf(node.arguments[0]);
        if (!node.arguments.length || (o && !hasSpread(o))) {
          const missing = [!getProp(o, 'fileFilter') && 'file type check (fileFilter)', !getProp(o, 'limits') && 'size limit (limits)'].filter(Boolean);
          if (missing.length && !/fileFilter|mimetype/.test(text.replace(src.getText(node), ''))) hit('upload-unrestricted', node, 'likely', `There is no ${missing.join(' and no ')}`);
        }
      }
      if (module === 'express-fileupload' && !getProp(objectOf(node.arguments[0]), 'limits')) {
        const checksSize = /\.size\s*[<>]|[<>]=?\s*\w+(?:\.\w+)*\.size\b/.test(project.codeText);
        hit('upload-unrestricted', node, checksSize ? 'potential' : 'likely', checksSize ? 'There is no size limit (limits). The code looks at the size only after the whole file has arrived' : 'There is no size limit (limits)');
      }

      checkMongo(node, name);
      checkPasswordQuery(node, name);
      checkHash(node, name);
      checkJwt(node, name);
      checkCookie(node, name);
      checkSession(node);
      checkServedFolder(node, name);
      checkCors(node, name);
      checkFileAccess(node, name);
      checkOutgoing(node, name);
      checkRedirect(node, name);
      checkHtmlAnswer(node, name);
      checkErrorDetails(node, name);
      checkWholeUser(node, name);
      checkLoops(node, name);
      checkLoadAll(node, name);

      if (/^(create|insert|insertOne|save|add|build|push)$/.test(name) && on) checkStoredPassword(node, node.arguments);
      if (WRITE_CALLS.test(name) && on && !NOT_SAVED.test(lastName(on)) && (/^[A-Z]/.test(lastName(on)) || /prisma|db|knex|model|repo|collection/i.test(src.getText(on).slice(0, 60)))) checkMassAssignment(node, node.arguments, name);
      if (name === 'assign' && on?.name === 'Object' && unwrap(node.arguments[0])?.type === 'Identifier' && isWholeBody(node.arguments[1])) hit('mass-assignment', node, project.hasPowerFields ? 'likely' : 'potential', 'Every field of the request is copied over');

      if (BLOCKING.test(name) && handler(node) && !isTool(file.path)) hit('blocking-call', node, 'confirmed', `${name}() runs while a request is being answered`);
      if (name === 'listen' && unwrap(node.arguments[0])?.value > 0 && typeof unwrap(node.arguments[0]).value === 'number' && /app|server|http|fastify/i.test(lastName(on) || 'app') && !file.isTest) hit('hardcoded-port', node, 'confirmed', `Port ${node.arguments[0].value}`);

      if (/^(log|info|debug|warn|error|trace)$/.test(name) && /^(console|logger|log|winston|pino)$/i.test(lastName(on))) {
        for (const arg of node.arguments) {
          const found = pieces(arg).find((p) => p.node && (SECRET_NAME.test(lastName(p.node).replace(/[_-]/g, '')) || isRequestBody(p.node)));
          if (!found) continue;
          const whole = isRequestBody(found.node);
          if (whole && !/passw|token|card/i.test(text)) continue;
          hit('personal-data-in-logs', node, whole ? 'potential' : 'confirmed', whole ? 'The whole request is logged, and it can hold passwords' : `${shorten(src.getText(found.node), 40)} is logged`);
          break;
        }
      }
    },
  };

  function isRequestBody(node) {
    const n = unwrap(node);
    return n?.type === 'MemberExpression' && propName(n) === 'body' && isRequest(n.object);
  }
}
