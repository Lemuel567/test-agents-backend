// Card numbers, bank accounts and identity numbers that go into the database as plain text, and copies of databases among the code.
import { isExamplePath, isSampleData, isTestPath } from '../../engine/files.js';
import { replaceComments } from '../text/reading.js';
import { reportStuckAccounts } from './leaving.js';
import { reportLostPasswords } from './lost-passwords.js';

const FIELD = String.raw`(?:ssn|social_?security(?:_?(?:number|no|num))?|(?:credit_?|debit_?|bank_?)?card_?(?:number|no|num)|ccn|cvv2?|cvc2?|card_?(?:cvv|cvc)|passport_?(?:number|no|num)|national_?id(?:_?(?:number|no|num))?|ghana_?card(?:_?(?:number|no|num))?|bank_?acc(?:ount)?(?:_?(?:number|no|num))?|(?:bank_?)?account_?(?:number|no|num)|routing_?(?:number|no|num)|iban|tax_?id(?:_?(?:number|no|num))?|driver_?s?_?licen[cs]e(?:_?(?:number|no|num))?|atm_?pin|card_?pin)`;
const ENCRYPTS = /encrypt|cipher|pgcrypto|pgp_sym|fernet|\bkms\b|\bvault\b|tokeni[sz]e/i;

// How each kind of database code declares a field, or saves one.
const DECLARATIONS = [
  { langs: /^(javascript|typescript)$/, when: /\bSchema\(|\bsequelize\b|\bDataTypes\b|\bdefineModel\b|\b(pg|mysql|sqlite)Table\(/i, re: String.raw`^[ \t]*['"]?(${FIELD})['"]?\s*:\s*(?:\{|\[?\s*(?:String|Number|DataTypes|Sequelize|Schema|Types)\b(?!\()|(?:text|varchar|char|integer|int|bigint|numeric|string)\()` },
  { langs: /^typescript$/, when: /@(Entity|Schema|Table)\(/, re: String.raw`^[ \t]*(?:@\w+\([^)]*\)\s*)?(?:public\s+|private\s+)?(${FIELD})[?!]?\s*:\s*(?:string|number)\b` },
  { langs: /^(javascript|typescript)$/, when: /\$set\b|\binsert(One|Many)?\(|\bupdate(One)?\(|\.save\(/, re: String.raw`^[ \t]*\w+\.(${FIELD})\s*=\s*(?:\w+|req\.body\.\w+)\s*;?\s*$` },
  { langs: /^schema$/, when: /\bmodel\s+\w+\s*\{/, re: String.raw`^[ \t]*(${FIELD})\s+(?:String|Int|BigInt)\b` },
  { langs: /^python$/, when: /models\.Model|\bdb\.Model|declarative_base|DeclarativeBase|\bBase\b|SQLModel/, re: String.raw`^[ \t]*(${FIELD})\s*(?::\s*[\w.\[\]]+\s*)?=\s*(?:\w+\.)*(?:CharField|TextField|IntegerField|BigIntegerField|Column|mapped_column|Field)\(` },
  { langs: /^php$/, when: /\bBlueprint\b/, re: String.raw`\$table->(?:string|text|char|integer|bigInteger|unsignedBigInteger)\(\s*['"](${FIELD})['"]` },
  { langs: /^ruby$/, when: /create_table|add_column|ActiveRecord/, re: String.raw`(?:\bt\.(?:string|text|integer|bigint)\s+|add_column\s+[:'"]\w+['"]?,\s*)[:'"](${FIELD})\b` },
  { langs: /^(java|kotlin)$/, when: /@(Entity|Document|Table)\b/, re: String.raw`\b(?:private|protected|public|var|val)\s+(?:(?:String|Long|long|Integer|int|BigInteger)\s+)?(${FIELD})\s*[;:=]` },
  { langs: /^csharp$/, when: (text, project) => /\[Table\(|\bDbSet</.test(text) || [...text.matchAll(/\bclass\s+(\w+)/g)].some((m) => entitiesOf(project).has(m[1])), re: String.raw`\bpublic\s+(?:virtual\s+|required\s+)*(?:string|long|int)\??\s+(${FIELD})\s*\{` },
  { langs: /^go$/, when: /gorm\.Model|`[^`\n]*\b(?:gorm|db|bson):"/, re: String.raw`^[ \t]*(${FIELD})\s+\*?(?:string|u?int(?:32|64)?|sql\.Null\w+)\b` },
  { langs: /^./, when: /\bcreate\s+table\b/i, re: String.raw`^[\s"'(]*[\x60"\[]?(${FIELD})[\x60"\]]?\s+(?:var)?(?:char|text|int|bigint|numeric|decimal|nvarchar|string|character)\w*` },
].map((d) => ({ ...d, re: new RegExp(d.re, 'gim') }));

// DbSet<Customer> Customers: the classes that Entity Framework keeps in tables
const entitiesOf = (project) => project.ask('dotnet tables', (text) => new Set([...text.matchAll(/\bDbSet<\s*(?:[\w.]+\.)?(\w+)\s*>/g)].map((m) => m[1])));

const blank = (m) => m.replace(/[^\n]/g, ' ');
const withoutComments = (text, lang) => (/^python$|^ruby$/.test(lang) ? text.replace(/^[ \t]*#.*$/gm, blank) : replaceComments(text, /^[ \t]*(?:\/\/|--).*$/gm, blank));

// Databases, copies of databases and lists of people that ended up between the code.
const DATABASE_FILE = /\.(?:sqlite3?|db3?|mdb|accdb|rdb|dump|dmp|bak)$|\.sql\.(?:gz|zip|bz2|xz)$|(?:^|\/)(?:db|database)?[-_]?(?:dump|backup)[^/]*\.(?:gz|zip|tar)$/i;
const DATA_TEXT = /\.(?:sql|csv|tsv|json|jsonl|ndjson|xml|ldif|vcf|dump|bak)$/i;
const OWN_ADDRESS = /\b[\w.+-]{2,40}@(?:gmail|googlemail|yahoo|ymail|hotmail|outlook|live|icloud|aol|gmx|web|proton|protonmail|qq|163)\.[a-z]{2,3}(?:\.[a-z]{2})?\b/gi;
const PEOPLE = 5;
// These name the people who wrote a package, not the people who use the app.
const AUTHORS_FILE = /(^|\/)(?:package(?:-lock)?|composer|installed|bower|contributors?|authors?|build|pom|ivy|plugin|phpunit|phpcs)(?:\.dist)?\.(?:json|xml)/i;
const inTests = (path) => isTestPath(path) || isExamplePath(path);

function findCopies(project) {
  const found = [];
  for (const { path, size, kind } of project.assets) {
    if (inTests(path) || size < 4096) continue;
    if (kind === 'large' && /\.sql$/i.test(path)) found.push({ file: path, certainty: 'likely', note: 'So much SQL is usually a copy of a whole database' });
    else if (kind === 'binary' && DATABASE_FILE.test(path)) found.push({ file: path, certainty: 'potential', note: `A database of ${Math.ceil(size / 1024).toLocaleString('en-US')} KB. SENTINEL does not look inside` });
  }
  for (const f of project.all) {
    if (!DATA_TEXT.test(f.path) || f.isTest || inTests(f.path) || f.lang === 'lock' || AUTHORS_FILE.test(f.path)) continue;
    const people = new Set((f.text.match(OWN_ADDRESS) ?? []).map((a) => a.toLowerCase()));
    if (people.size >= PEOPLE) found.push({ file: f.path, certainty: isSampleData(f.path) ? 'potential' : 'likely', note: `${people.size.toLocaleString('en-US')} e-mail addresses that look like those of real people` });
  }
  return found;
}

export default {
  id: 'private-data',
  surface: 'Personal data in the database',
  fields: ['privacy', 'completeness'],
  notApplicable: 'No database code was found.',
  applies: (project) => project.files.some((f) => f.isCode || /^(schema|sql)$/.test(f.lang)) || findCopies(project).length > 0,

  async run({ project, report }) {
    for (const copy of findCopies(project)) report({ rule: 'database-copy-included', ...copy });
    reportStuckAccounts(project, report);
    reportLostPasswords(project, report);
    for (const file of project.files) {
      if (file.isTest || (!file.isCode && !/^(schema|sql)$/.test(file.lang)) || /(^|\/)(seed(er)?s?|fixtures?)(\/|\.)/i.test(file.path)) continue;
      let text = null;
      const seen = new Set();
      for (const d of DECLARATIONS) {
        if (!d.langs.test(file.lang) || !(typeof d.when === 'function' ? d.when(file.text, project) : d.when.test(file.text))) continue;
        text ??= withoutComments(file.text, file.lang);
        if (ENCRYPTS.test(text)) break;
        for (const m of text.matchAll(d.re)) {
          const name = m[1];
          if (seen.has(name)) continue;
          seen.add(name);
          const isCode = /cvv|cvc/i.test(name);
          report({
            rule: 'sensitive-data-plain', file: file.path, line: file.lineAt(m.index + m[0].indexOf(name)),
            certainty: /account|acc|routing|iban|tax/i.test(name) ? 'potential' : 'likely',
            note: `"${name}"${isCode ? '. The security code of a card must never be stored, not even encrypted' : ''}`,
          });
        }
      }
    }
  },
};
