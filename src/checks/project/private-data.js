// Card numbers, bank accounts and identity numbers that go into the database as plain text.
const FIELD = String.raw`(?:ssn|social_?security(?:_?(?:number|no|num))?|(?:credit_?|debit_?|bank_?)?card_?(?:number|no|num)|ccn|cvv2?|cvc2?|card_?(?:cvv|cvc)|passport_?(?:number|no|num)|national_?id(?:_?(?:number|no|num))?|ghana_?card(?:_?(?:number|no|num))?|bank_?acc(?:ount)?(?:_?(?:number|no|num))?|(?:bank_?)?account_?(?:number|no|num)|routing_?(?:number|no|num)|iban|tax_?id(?:_?(?:number|no|num))?|driver_?s?_?licen[cs]e(?:_?(?:number|no|num))?|atm_?pin|card_?pin)`;
const ENCRYPTS = /encrypt|cipher|pgcrypto|pgp_sym|fernet|\bkms\b|\bvault\b|tokeni[sz]e/i;

// How each kind of database code declares a field, or saves one.
const DECLARATIONS = [
  { langs: /^(javascript|typescript)$/, when: /\bSchema\(|\bsequelize\b|\bDataTypes\b|\bdefineModel\b|\b(pg|mysql|sqlite)Table\(/i, re: String.raw`^\s*['"]?(${FIELD})['"]?\s*:\s*(?:\{|\[?\s*(?:String|Number|DataTypes|Sequelize|Schema|Types)\b(?!\()|(?:text|varchar|char|integer|int|bigint|numeric|string)\()` },
  { langs: /^typescript$/, when: /@(Entity|Schema|Table)\(/, re: String.raw`^\s*(?:@\w+\([^)]*\)\s*)?(?:public\s+|private\s+)?(${FIELD})[?!]?\s*:\s*(?:string|number)\b` },
  { langs: /^(javascript|typescript)$/, when: /\$set\b|\binsert(One|Many)?\(|\bupdate(One)?\(|\.save\(/, re: String.raw`^\s*\w+\.(${FIELD})\s*=\s*(?:\w+|req\.body\.\w+)\s*;?\s*$` },
  { langs: /^schema$/, when: /\bmodel\s+\w+\s*\{/, re: String.raw`^\s*(${FIELD})\s+(?:String|Int|BigInt)\b` },
  { langs: /^python$/, when: /models\.Model|\bdb\.Model|declarative_base|DeclarativeBase|\bBase\b|SQLModel/, re: String.raw`^\s*(${FIELD})\s*(?::\s*[\w.\[\]]+\s*)?=\s*(?:\w+\.)*(?:CharField|TextField|IntegerField|BigIntegerField|Column|mapped_column|Field)\(` },
  { langs: /^php$/, when: /\bBlueprint\b/, re: String.raw`\$table->(?:string|text|char|integer|bigInteger|unsignedBigInteger)\(\s*['"](${FIELD})['"]` },
  { langs: /^ruby$/, when: /create_table|add_column|ActiveRecord/, re: String.raw`(?:\bt\.(?:string|text|integer|bigint)\s+|add_column\s+:\w+,\s*):(${FIELD})\b` },
  { langs: /^(java|kotlin)$/, when: /@(Entity|Document|Table)\b/, re: String.raw`\b(?:private|protected|public|var|val)\s+(?:(?:String|Long|long|Integer|int|BigInteger)\s+)?(${FIELD})\s*[;:=]` },
  { langs: /^./, when: /\bcreate\s+table\b/i, re: String.raw`^[\s"'(]*[\x60"\[]?(${FIELD})[\x60"\]]?\s+(?:var)?(?:char|text|int|bigint|numeric|decimal|nvarchar|string|character)\w*` },
].map((d) => ({ ...d, re: new RegExp(d.re, 'gim') }));

const withoutComments = (text, lang) => text.replace(/^python$|^ruby$/.test(lang) ? /^\s*#.*$/gm : /\/\*[\s\S]*?\*\/|^\s*(?:\/\/|--).*$/gm, (m) => m.replace(/[^\n]/g, ' '));

export default {
  id: 'private-data',
  surface: 'Personal data in the database',
  fields: ['privacy'],
  notApplicable: 'No database code was found.',
  applies: (project) => project.files.some((f) => f.isCode || /^(schema|sql)$/.test(f.lang)),

  async run({ project, report }) {
    for (const file of project.files) {
      if (file.isTest || (!file.isCode && !/^(schema|sql)$/.test(file.lang)) || /(^|\/)(seed(er)?s?|fixtures?)(\/|\.)/i.test(file.path)) continue;
      let text = null;
      const seen = new Set();
      for (const d of DECLARATIONS) {
        if (!d.langs.test(file.lang) || !d.when.test(file.text)) continue;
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
