// Questions to a directory of users (LDAP), to XML files (XPath) and to MongoDB that are put together from text, in every language.
import { FLOW_LANGS } from '../code/read.js';
import { brief, withoutComments } from './reading.js';

const CODE = /^(javascript|typescript|python|php|java|kotlin|scala|csharp|go|ruby)$/;
export const LDAP = /ldap|DirectorySearcher|javax\.naming\.directory|InitialDirContext|\bSearchControls\b/i;
export const XPATH = /xpath|SelectSingleNode|SelectNodes|selectNodes|\b(?:xml|html)query\b/i;
// MongoDB runs the text behind $where as code.
const WHERE = /["'`]?\$where["'`]?\s*(?:=>|:|,)\s*[@$fr]{0,2}$/;
// Scripts that click through pages or collect them also use XPath, but nobody's input is at stake there.
export const ROBOT = /selenium|webdriver|playwright|puppeteer|cypress|scrapy|appium|document\.evaluate/i;
const CLEANS_LDAP = /escape_?filter|ldap_escape|EscapeFilter|filterEncode|encodeForLDAP|escape_?ldap|ldap-escape|LdapFilterEncode|ldapEscape|Filter\.escape\(/i;
const CLEANS_XPATH = /escape_?xpath|xpath_?escape|encodeForXPath|XPathVariable|setXPathVariableResolver|quote_?xpath|XsltArgumentList/i;

const FROM_REQUEST = /\breq(?:uest)?\.(?:body|query|params|args|form|json|values|GET|POST)\b|\$_(?:GET|POST|REQUEST|COOKIE)\b|\bparams\[|getParameter\(|Request\.(?:Query|Form)|\br\.(?:FormValue|URL)/;
export const TYPED = /user|name|login|mail|uid|account|query|search|input|filter|term|pass|group|\bq\b/i;
const FIXED = /^(?:"[^"]*"|'[^']*')$|^[A-Z][A-Z0-9_.]+$|^\d+$|config|settings|environ|process\.env|base_?dn|_dn\b|domain/;

// "(uid=" and "(&(objectClass=user)(sAMAccountName=": text that ends just where a value belongs.
export const LDAP_SPOT = /\(\s*[\w;.-]+\s*[~<>]?=\s*\*?$/;
export const LDAP_TEXT = /^\s*\(\s*(?:[&|!]\s*\(\s*)*[\w;.-]+\s*[~<>]?=/;
export const XPATH_SPOT = /(?:=|,)\s*(?:\\?["'])?$/;
export const XPATH_TEXT = /\/{1,2}[\w*:@.-]+(?:\/[\w*:@.-]+)*\s*\[/;

export default {
  id: 'lookups',
  surface: 'Lookups in directories (LDAP), XML files and MongoDB scripts',
  fields: ['security'],
  notApplicable: 'The app does not look things up in a directory (LDAP), with XPath or with a MongoDB script.',
  applies: (project) => project.files.some((f) => usable(f) && (LDAP.test(f.text) || XPATH.test(f.text) || f.text.includes('$where'))),

  async run({ project, report }) {
    for (const file of project.files) {
      if (!usable(file)) continue;
      const look = FLOW_LANGS.includes(file.lang) || file.lang === 'python' ? [] : [ // For those see code/sinks.js
        [LDAP.test(file.text) && !CLEANS_LDAP.test(file.text), LDAP_TEXT, LDAP_SPOT, 'ldap-injection'],
        [XPATH.test(file.text) && !CLEANS_XPATH.test(file.text) && !ROBOT.test(file.text), XPATH_TEXT, XPATH_SPOT, 'xpath-injection'],
      ].filter(([isUsed]) => isUsed);
      if (file.lang === 'ruby' && LDAP.test(file.text)) findRubyFilters(file, report);
      const runsScripts = !/script$/.test(file.lang) && file.text.includes('$where'); // JavaScript has its own check for this.
      if (!look.length && !runsScripts) continue;
      for (const { text, holes, index } of textsWithHoles(file)) {
        if (runsScripts && WHERE.test(file.text.slice(Math.max(0, index - 40), index))) {
          const from = holes.find((h) => FROM_REQUEST.test(h.expression)) ?? holes.find((h) => TYPED.test(h.expression));
          if (from) report({ rule: 'nosql-injection', file: file.path, line: file.lineAt(index), certainty: 'likely', note: `${brief(from.expression)} becomes part of the script behind $where` });
          continue;
        }
        for (const [, shape, spot, rule] of look) {
          if (!shape.test(text)) continue;
          const bad = holes.filter((h) => spot.test(h.before) && !FIXED.test(h.expression) && !/\b(?:int|Number|parseInt|intval|Integer\.parseInt|strconv\.\w+)\s*\(/.test(h.expression));
          const worst = bad.find((h) => FROM_REQUEST.test(h.expression)) ?? bad.find((h) => TYPED.test(h.expression)) ?? bad[0];
          if (worst) report({ rule, file: file.path, line: file.lineAt(index), certainty: FROM_REQUEST.test(worst.expression) || TYPED.test(worst.expression) ? 'likely' : 'potential', note: `${brief(worst.expression)} becomes part of the question` });
        }
      }
    }
  },
};

const usable = (f) => !f.isTest && CODE.test(f.lang);

// Net::LDAP::Filter.eq('uid', params[:name]) takes signs such as * as they are. Filter.equals cleans them.
function findRubyFilters(file, report) {
  for (const m of withoutComments(file.text, 'ruby').matchAll(/\bFilter\.(?:eq|ge|le)\(\s*[^,()\n]{1,80},\s*((?:[^()\n]|\([^()\n]*\)){1,200})\)/g)) {
    const value = m[1].trim();
    if (FIXED.test(value) || !(FROM_REQUEST.test(value) || TYPED.test(value))) continue;
    report({ rule: 'ldap-injection', file: file.path, line: file.lineAt(m.index), certainty: 'likely', note: `${brief(value)} becomes part of the question. Filter.equals() cleans it` });
  }
}

// Texts with something put into them: { text, holes: [{ expression, before }], index }. The parts of a joined text count as one.
export function textsWithHoles(file) {
  const { lang } = file;
  const code = withoutComments(file.text, lang);
  const out = [];
  const pattern = lang === 'python' ? /(?<!\w)([rbuf]{0,2})("""[\s\S]*?"""|'''[\s\S]*?'''|"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*')/gi : /(\$?@?)("(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|`(?:\\.|[^`\\])*`)/g;
  let last = null;
  for (const m of code.matchAll(pattern)) {
    const text = m[2].replace(/^("""|'''|["'`])([\s\S]*)\1$/, '$2');
    const end = m.index + m[0].length;
    const inside = holesInside(lang, m[1], m[2][0], text);
    // "a" + b + "c": carry on with the text before it.
    const between = last ? code.slice(last.end, m.index) : '';
    const joined = last && between.length < 160 && (lang === 'php' ? /^\s*\.\s*([^;,]*?)\s*\.\s*$/ : /^\s*\+\s*([^;,{}]*?)\s*\+\s*$/).exec(between);
    if (joined) {
      last.holes.push({ expression: joined[1].trim(), before: last.text }, ...inside.map((h) => ({ expression: h.expression, before: last.text + h.before })));
      last.text += text;
      last.end = end;
      continue;
    }
    last = { text, holes: inside, index: m.index, end };
    out.push(last);
    const after = code.slice(end, end + 240);
    const percent = lang === 'python' && /^\s*%\s*(\([^)]*\)|[\w.]+(?:\[[^\]]*\])?)/.exec(after);
    const format = /^\s*\.format\(([^\n]*?)\)/.exec(after);
    const sprintf = /(?:Sprintf|String\.format|string\.Format|sprintf)\(\s*$/.test(code.slice(Math.max(0, m.index - 24), m.index)) && /^\s*,\s*([^;\n]+?)\)/.exec(after);
    const given = percent ? percent[1].replace(/^\(|\)$/g, '') : format ? format[1] : sprintf ? sprintf[1] : null;
    if (given) {
      const spots = [...text.matchAll(/%\(?\w*\)?[sdvq]|\{\w*\}/g)].map((s) => text.slice(0, s.index));
      given.split(',').forEach((e, i) => { if (spots[i] !== undefined) last.holes.push({ expression: e.replace(/^\s*\w+\s*=(?!=)/, '').trim(), before: spots[i] }); });
    }
  }
  // "a" + b at the very end of a text.
  for (const t of out) {
    const tail = (lang === 'php' ? /^\s*\.\s*(\$\w+(?:\[[^\]]*\]|->\w+)*)/ : /^\s*\+\s*([\w$.]+(?:\[[^\]]*\]|\([^()]*\))?)/).exec(code.slice(t.end, t.end + 160));
    if (tail) t.holes.push({ expression: tail[1], before: t.text });
  }
  return out.filter((t) => t.holes.length);
}

function holesInside(lang, prefix, quote, text) {
  const find = (pattern) => [...text.matchAll(pattern)].map((h) => ({ expression: h[1] ?? h[0], before: text.slice(0, h.index) }));
  if (/^(javascript|typescript)$/.test(lang)) return quote === '`' ? find(/\$\{([^{}]+)\}/g) : [];
  if (lang === 'python') return /f/i.test(prefix) ? find(/\{([^{}]+)\}/g) : [];
  if (lang === 'php') return quote === '"' ? find(/\{?(\$\w+(?:\[[^\]]*\]|->\w+)*)\}?/g) : [];
  if (lang === 'csharp') return prefix.includes('$') ? find(/\{([^{}]+)\}/g) : [];
  if (/^(kotlin|scala)$/.test(lang)) return find(/\$\{?([\w.]+)\}?/g);
  if (lang === 'ruby') return quote === '"' ? find(/#\{([^{}]+)\}/g) : [];
  return [];
}
