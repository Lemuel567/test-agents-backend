// Lists of names that a Python text uses in a certain way, made in one go.
// A pattern of its own for every name would be simpler. But Node searches with all patterns much more slowly once a program has built thousands of them.

// Every word in a text
export const wordsIn = (text) => new Set(text.match(/\w+/g) ?? []);

const IN_LIST = /(?<!\bfor\s[\w\s,(]{0,80})(?<![\w.])(\w+)\s+(?:not\s+)?in\s+[\w[({]/g;
const FITS_PATTERN = /\.(?:match|fullmatch)\(([^)]*)/g;
const FITS_KIND = /(?<![\w.])(\w+)\.(?:isdigit|isalnum|isnumeric|isdecimal|isidentifier)\(/g;
const CHECKS = /\b(?!\w*invalid)\w*(?:valid|sanit|allowed|whitelist|is_safe)\w*\(([^)\n]*)/g;
const DECIDES = /\b(?:if|while|return|assert|and|or|not)\b[^\n:]*$|^[ \t]*(?:\w+\.)*$/; // What stands before the call in its line
const GIVEN = /(?<![\w."'])(\w+)\b(?!\.(?:file_?name|name|content_type|mimetype|size)\b)/g; // allowed_file(file.filename) says nothing about what is in the file.

// Names that are looked at before they are used: name in LIST, re.match(PATTERN, name), name.isdigit(), if is_valid(name)
export function checkedNames(text) {
  const names = new Set();
  for (const re of [IN_LIST, FITS_KIND]) for (const m of text.matchAll(re)) names.add(m[1]);
  for (const m of text.matchAll(FITS_PATTERN)) for (const [, name] of m[1].matchAll(/(?<![\w.])(\w+)/g)) names.add(name);
  for (const m of text.matchAll(CHECKS)) {
    if (!DECIDES.test(text.slice(text.lastIndexOf('\n', m.index - 1) + 1, m.index))) continue;
    for (const [, name] of m[1].matchAll(GIVEN)) names.add(name);
  }
  return names;
}

// data = {…}, data: list[str] = […], data = dict(…)
export const dataNames = (text) => new Set([...text.matchAll(/(?<![\w.])(\w+)\b(?=\s*(?::[^=\n]+)?=\s*(?:[{[]|(?:dict|list|OrderedDict|defaultdict)\())/g)].map((m) => m[1]));

// Names after "global": a function changes them.
export const globalNames = (text) => new Set([...text.matchAll(/\bglobal\s([^\n]*)/g)].flatMap((m) => m[1].match(/\w+/g) ?? []));

// self.count = 1, Shop.count += 1: "self.count", "Shop.count"
export const changedFields = (text) => new Set([...text.matchAll(/\b(\w+\.\w+)\s*[-+*/|]?=(?!=)/g)].map((m) => m[1]));

// repo = UserRepo(…), self.repo: UserRepo = …: name → [{ type, value, isCall }]
export function makersIn(text) {
  const makers = new Map();
  for (const [, name, type, value, call] of text.matchAll(/(?:^|[\s;])([\w.]+)(?=\s*(?::\s*([\w.]+)\s*)?=\s*([\w.]+)\s*(\()?)/gm)) {
    if (!makers.has(name)) makers.set(name, []);
    makers.get(name).push({ type, value, isCall: Boolean(call) });
  }
  return makers;
}
