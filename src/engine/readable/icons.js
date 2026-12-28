// Finds out which short names stand for icons. <button><SearchIcon/></button> says more than <button><_e/></button>.

const PIECE = '["\'`](?:path|circle|line|rect|polyline|polygon|ellipse|g)["\'`]';
const NAME = '(?<![\\w$])([\\w$]{1,40})'; // Pictures inside a script are one endless word. Without a limit, looking for names takes minutes there.
const CALL = '(?:Object\\([\\w$.]{1,60}\\)|\\(0,\\s*[\\w$.]{1,60}\\)|[\\w$.]{1,60})';
// Lucide: e("Search", [["path", { … }]]), and since 2025 first the list and then e("search", list)
const NAMED_LIST = new RegExp(`${NAME}\\s*=\\s*[\\w$]{1,40}\\(\\s*["'\`]([A-Za-z][\\w-]{1,40})["'\`]\\s*,\\s*\\[\\s*\\[\\s*${PIECE}`, 'g');
const LIST = new RegExp(`${NAME}\\s*=\\s*\\[\\s*\\[\\s*${PIECE}\\s*,\\s*\\{`, 'g');
const NAMED = new RegExp(`${NAME}\\s*=\\s*[\\w$]{1,40}\\(\\s*["'\`]([a-z][\\w-]{1,40})["'\`]\\s*,\\s*([\\w$]{1,40})\\s*\\)`, 'g');
// react-icons: function e(t) { return n({ tag: "svg", … })(t) }, and in newer versions n({ attr: { viewBox: … }, child: … })
const TREE = new RegExp(`(?:function\\s+${NAME}\\(\\s*\\w+\\s*\\)\\s*\\{\\s*return|${NAME}\\s*=\\s*(?:\\w{1,40}|\\(\\s*\\w+\\s*\\))\\s*=>)\\s*${CALL}\\(\\s*\\{\\s*["']?(?:tag["']?:\\s*["'\`]svg["'\`]|attr["']?:\\s*\\{[^{}]{0,300}?viewBox)`, 'g');
// Material: e(n("path", { … }), "Search")
const DRAWN = new RegExp(`${NAME}\\s*=\\s*${CALL}\\(\\s*\\[?\\s*${CALL}\\(\\s*${PIECE}[^;]{1,4000}?\\)\\s*\\]?\\s*,\\s*["'\`]([A-Z]\\w{1,40})["'\`]\\s*\\)`, 'g');
// Heroicons: function e({ title: t, titleId: n, … })
const TITLED = new RegExp(`function\\s+${NAME}\\(\\s*\\{\\s*title:\\s*[\\w$]{1,40}\\s*,\\s*titleId:`, 'g');
const WRAPPED = new RegExp(`${NAME}\\s*=\\s*(?:\\(0,\\s*)?[\\w$.]{1,60}?forwardRef\\)?\\(\\s*([\\w$]{1,40})\\s*\\)`, 'g');
// A drawing of the app itself: e = () => n("svg", { … })
const OWN = new RegExp(`(?:function\\s+${NAME}\\([^()]{0,60}\\)\\s*\\{\\s*return|${NAME}\\s*=\\s*(?:\\w{1,40}|\\([^()]{0,60}\\))\\s*=>)\\s*${CALL}\\(\\s*["'\`]svg["'\`]`, 'g');
// Font Awesome: e = { prefix: "fas", iconName: "cart-shopping", … }, shown by a component with the property icon
const DATA = new RegExp(`${NAME}\\s*=\\s*\\{\\s*prefix:\\s*["'\`]fa\\w*["'\`]\\s*,\\s*iconName:\\s*["'\`]([\\w-]{1,60})["'\`]`, 'g');

const nameFor = (text) => `${text.replace(/(?:^|[-_])(\w)/g, (_, c) => c.toUpperCase()).replace(/Icon$/, '')}Icon`;

// Returns { shown, data }: short name → name to show. data: those that are only the drawing
export function iconsIn(text) {
  const shown = new Map();
  const data = new Map();
  if (!/["'`](?:path|svg|line|circle)["'`]|iconName/.test(text)) return { shown, data };
  for (const [, short, name] of text.matchAll(NAMED_LIST)) shown.set(short, nameFor(name));
  const lists = new Set([...text.matchAll(LIST)].map((m) => m[1]));
  if (lists.size) for (const [, short, name, list] of text.matchAll(NAMED)) if (lists.has(list)) shown.set(short, nameFor(name));
  for (const [, a, b] of text.matchAll(TREE)) shown.set(a ?? b, 'SvgIcon');
  for (const [, short, name] of text.matchAll(DRAWN)) shown.set(short, nameFor(name));
  const titled = new Set([...text.matchAll(TITLED)].map((m) => m[1]));
  if (titled.size) for (const [, short, own] of text.matchAll(WRAPPED)) if (titled.has(own)) shown.set(short, 'SvgIcon');
  for (const [, a, b] of text.matchAll(OWN)) if (!shown.has(a ?? b)) shown.set(a ?? b, 'SvgIcon');
  for (const [, short, name] of text.matchAll(DATA)) data.set(short, nameFor(name));
  return { shown, data };
}
