// How a report says that a page does not get a value that it uses. kind: 'jinja', 'django' or 'ejs'
import { closest } from './text/python-lookups.js';
import { brief } from './text/reading.js';

const STOPS = {
  jinja: 'The template asks this value for something, such as post.title. When nobody hands it over, the page stops with "… is undefined", and visitors only see an error page.',
  django: 'The page makes a link with this value. Without it, Django finds no address for the link and stops with "NoReverseMatch", so visitors only see an error page.',
  ejs: 'EJS stops with "… is not defined" as soon as a page uses a name that nobody hands over. Visitors only see an error page.',
};
const EXAMPLE = {
  jinja: 'return render_template("edit.html", note=note, error="The title is missing")',
  django: "return render(request, 'notes/edit.html', {'note': note, 'error': 'The title is missing'})",
  ejs: "res.render('login', { error: null })\n\n// or in the page\n<% if (locals.error) { %><p><%= error %></p><% } %>",
};
const FOR_ALL = {
  jinja: '@app.context_processor\ndef for_all_pages():\n    return {"categories": load_categories()}',
  django: "# shop/context_processors.py, and its name in TEMPLATES in settings.py\ndef categories(request):\n    return {'categories': Category.objects.all()}",
  ejs: 'app.use((req, res, next) => {\n  res.locals.user = req.session.user ?? null;\n  next();\n});',
};

const quoted = (names) => `${names.slice(0, 3).map((n) => `"${n}"`).join(names.length === 2 ? ' and ' : ', ')}${names.length > 3 ? ` and ${names.length - 3} more` : ''}`;
const inside = (path, name) => `"${brief(path === name || path.endsWith(`/${name}`) ? name : path, 60)}"`;

/**
 * One call hands too little over. at: { file, line } of the call, page: the name of the page as the call writes it
 * places: [{ name, path, line }] where the page uses the names. given: Map or Set with all names that the call hands over. stops: the page ends with an error
 */
export function tellLeftOut(report, { kind, at, page, places, given, stops, isSure = false }) {
  const missing = places.map((x) => x.name);
  const near = closest(missing[0], [...given.keys()].filter((g) => !missing.includes(g)));
  report({
    rule: 'value-not-handed', ...at, certainty: isSure || near ? 'confirmed' : 'likely', severity: stops ? 'high' : 'medium', example: EXAMPLE[kind],
    note: `${inside(places[0].path, page)} uses ${quoted(missing)} (line ${places[0].line}), but this call does not hand ${missing.length === 1 ? 'it' : 'them'} over${near ? `. It hands over "${near}"` : ''}`,
    ...(stops && { title: 'A page stops with an error, because a value is missing', why: STOPS[kind], ...(kind === 'ejs' && { fix: 'Hand the value over in this call, too, as null when there is none.' }) }),
  });
}

/** A part that many pages share only gets its value on some of them. at: where the part uses it. gives, lacks: names of pages */
export function tellAround(report, { kind, at, name, gives, lacks, stops }) {
  const [first] = lacks;
  const some = `${brief(gives.slice(0, 2).join(' and '), 70)}${gives.length > 2 ? ` and ${gives.length - 2} more` : ''}`;
  const others = lacks.length === 1 ? `${brief(first, 50)} ${stops ? 'stops with an error' : 'shows nothing here'}` : `${lacks.length} other pages, such as ${brief(first, 50)}, ${stops ? 'stop with an error' : 'show nothing here'}`;
  report({
    rule: 'value-not-handed', ...at, certainty: 'confirmed', severity: stops ? 'high' : 'medium',
    title: 'A part of many pages only works on some of them', note: `"${name}" is only handed over for ${some}. ${others}`,
    why: stops ? `Many pages share this template, but only some of them hand the value over. ${STOPS[kind]}` : 'Many pages share this template, but only some of them hand the value over. On all others this part stays empty, for example a menu.',
    fix: 'Let one function hand the value to every page.', example: FOR_ALL[kind],
  });
}
