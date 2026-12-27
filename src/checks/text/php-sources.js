// What visitors send, in PHP and in the words of its frameworks, and which of these values an app checks before it uses them.
import { callsIn } from './reading.js';

// Laravel $request->input('x'), Symfony $request->query->get('x'), CodeIgniter $this->input->post('x') and $this->request->getPost('x'),
// Slim $request->getQueryParams()['x'], CakePHP $this->request->getData('x'), Yii, FuelPHP and Laminas
const REQUEST = String.raw`(?:\$(?:this->|app->)?req(?:uest)?|\brequest\(\)|\$this->getRequest\(\))`;
const READS = [
  String.raw`${REQUEST}->(?:input|get|query|post|all|cookie|string|str|json|segment|only|except|route(?=\(\s*['"])|get(?:Post|Get|Var|PostGet|GetPost|Cookie|JSON|JsonVar|RawInput|RawInputVar|Query|QueryParams?|ParsedBody|ParsedBodyParam|Params?|CookieParams|HeaderLine|Data|Content))`,
  String.raw`${REQUEST}->getAttribute(?!\(\s*['"]\w*(?:user|token|jwt|sess|auth|role|csrf|route|account|client|claim|payload|decoded))`,
  String.raw`${REQUEST}->(?:query|request|cookies|headers|getPayload\(\))->(?:get|getString|all)`,
  String.raw`\$(?:this|CI|ci|_ci|obj|instance)->input->(?:post|get|get_post|post_get|cookie|input_stream)`,
  String.raw`\$\w+->(?:request->)?uri->(?:r?segment|getSegment)`,
  String.raw`\bInput::(?:get|post|all|param|json|cookie)`,
  String.raw`\$this->params\(\)->from(?:Query|Post|Route)`,
].join('|');
export const SOURCE = new RegExp(String.raw`\$_(?:GET|POST|REQUEST|COOKIE|FILES)\b(?:\s*\[\s*(?:['"]?[\w-]+['"]?|\$\w+)\s*\])*|\$_SERVER\s*\[\s*['"](?:PHP_SELF|REQUEST_URI|QUERY_STRING|HTTP_\w+|PATH_INFO)['"]\s*\]|(?:${READS})\(\s*(?:['"][\w.[\]-]*['"]|\d+)?(?:\s*,[^()]{0,80})?\s*\)?(?:\[\s*['"]?[\w-]+['"]?\s*\])*|php:\/\/input`);
// The same in code without its texts: $_GET[      ]
export const BLANK_SOURCE = new RegExp(String.raw`\$_(?:GET|POST|REQUEST|COOKIE|FILES)\b|\$_SERVER\b|(?:${READS})\(|php:\/\/input`, 'g');
// getPost('id', FILTER_SANITIZE_NUMBER_INT) is a number. getPost('name', FILTER_SANITIZE_SPECIAL_CHARS) and post('name', TRUE) are safe in a page.
export const TO_NUMBER = /FILTER_(?:VALIDATE|SANITIZE)_(?:NUMBER_)?(?:INT|FLOAT|BOOL\w*)/;
export const TO_TEXT = /FILTER_SANITIZE_(?:\w*SPECIAL_CHARS|STRING)|->input->\w+\([^()]*,\s*true\b/i;
// Without a filter, or with one that changes nothing, filter_input(INPUT_GET, 'name') is $_GET['name'].
export const RAW_INPUT = /^\s*INPUT_(GET|POST|COOKIE|SERVER)\s*,\s*(['"])([\w.-]+)\2\s*(?:,\s*(?:FILTER_DEFAULT|FILTER_UNSAFE_RAW)\s*)?$/;

const VALUES = new RegExp(String.raw`${SOURCE.source}|\$(?!this\b|_[A-Z]|req(?:uest)?\b)\w+(?:\[\s*['"]\w+['"]\s*\])?`, 'g');

/** The values in a piece of code: "$_GET['sort']", "$request->query->get('sort'" (up to the name), "$row['id']", "$name" → [{ name, at, length }] */
export function valuesIn(code) {
  return [...code.matchAll(VALUES)].map((m) => {
    const upToName = /^(?:\$_|[^'"]*\()/.test(m[0]) ? /^[^'"]*['"][^'"]*['"](?:\s*\])?/.exec(m[0])?.[0] : null;
    return { name: (upToName ?? m[0]).replace(/\s+/g, '').replace(/"/g, "'"), at: m.index, length: m[0].length };
  });
}

// $sort !== 'asc' && $sort !== 'desc'
const OTHERS = /^\s*(?:else\s*)?if\s*\(\s*\(?\s*(\$\w+(?:\[\s*['"]\w+['"]\s*\])?)\s*!==?\s*(?:(['"])[^'"]+\2|\d+)(?:\s*(?:&&|\band\b)\s*\1\s*!==?\s*(?:(['"])[^'"]+\3|\d+))*\s*\)?\s*\)/i;
// $sort === 'asc' || $sort === 'desc'
const ONE_OF = /(\$\w+(?:\[\s*['"]\w+['"]\s*\])?)\s*===?\s*(?:(['"])[^'"]+\2|\d+)(?:\s*(?:\|\||\bor\b)\s*\1\s*===?\s*(?:(['"])[^'"]+\3|\d+))*/gi;
const nameOf = (written) => written.replace(/\s+/g, '').replace(/"/g, "'");

/** The value that is none of some fixed texts when this "if" is true, or null */
export const onlyOthersIn = (code) => (OTHERS.exec(code)?.[1] ? nameOf(OTHERS.exec(code)[1]) : null);

/** The values that can only be one of some fixed texts when this condition is true: "$sort === 'asc' || $sort === 'desc'" */
export function oneOfIn(condition) {
  if (!/==/.test(condition)) return [];
  const rest = condition.replace(ONE_OF, (m, name) => `\u0001${nameOf(name)}\u0001`);
  return /\|\||\bor\b|!\s*\(/i.test(rest) ? [] : [...rest.matchAll(/(!\s*)?\u0001([^\u0001]+)\u0001/g)].filter((m) => !m[1]).map((m) => m[2]);
}

const CHECKS = /^(?:in_array|array_key_exists|is_numeric|is_int|ctype_\w+|str_starts_with|parse_url|preg_match|filter_var|switch|isset|empty)$|(?:^|->|::)\w{0,40}?(?:is|has)_?(?:Absolute|Relative|Local|Safe|Allowed|Valid|Internal|Same)\w*$/i;

/**
 * The places where code compares values with a list or a pattern: in_array($sort, ['name', 'price']), !preg_match('/^\w+$/', $name)
 * → [{ names, isFine }]. isFine: the values are fine when this part of a condition is true, or not fine, or it says nothing (null).
 */
export function checksIn(code) {
  const out = [];
  for (const c of callsIn(code, CHECKS)) {
    let what = c.args[0] ?? '';
    let isFine = true;
    if (c.name === 'preg_match') {
      const pattern = /^(["'])\W([\s\S]*)\1$/.exec(what)?.[2];
      // Without ^ the pattern may stand anywhere in a longer text. [^a-z] looks for signs that should not be there.
      if (pattern?.startsWith('[^')) isFine = false;
      else if (pattern && !/^\(?(?:\^|\\A)/.test(pattern)) continue;
      what = c.args[1] ?? '';
    } else if (c.name === 'filter_var') {
      if (!/_(?:INT|FLOAT|BOOL\w*|IP|DOMAIN)\b/.test(c.args[1] ?? '')) continue;
    } else if (c.name === 'isset' || c.name === 'empty') {
      // isset($pages[$page]): the value is one of the names in a list.
      what = /^\s*\$(?!_)\w+(?:->\w+)*\s*\[\s*(\$[\s\S]+)\]\s*$/.exec(what)?.[1] ?? '';
      isFine = c.name === 'isset';
    } else if (c.name === 'switch') isFine = null;
    else if (/^\W*$|(?:->|::)/.test(c.name) || !/^[a-z_]+$/.test(c.name)) what = c.inside;
    if (isFine !== null && /!\s*$/.test(code.slice(Math.max(0, c.index - 5), c.index)) !== /^\s*={2,3}\s*(?:0|false)\b/i.test(code.slice(c.end, c.end + 20))) isFine = !isFine;
    const names = valuesIn(what).map((v) => v.name);
    if (names.length) out.push({ names, isFine });
  }
  return out;
}
