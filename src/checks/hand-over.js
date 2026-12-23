// Values that the server puts into its pages: res.render('search', { q: req.query.q }) in one file, and {{ q|safe }} in another.
const bare = (path) => path.replace(/\\/g, '/').replace(/^[./]+/, '').replace(/(\/)?_?([^/.]+)(\.[^/]*)?$/, '$1$2').toLowerCase();

// views: the names the page may have, as the server wrote them.
// name: how the page calls the value. part: the one field of it that visitors fill, when that is known.
export function keepHandOver(project, { views, name, part = null, from, file, line }) {
  const list = project.handOvers ??= [];
  if (list.length < 5000 && views.length) list.push({ views: views.map(bare), name, part, from, file, line });
}

const shows = (views, path) => {
  const own = bare(path);
  return views.some((v) => own === v || own.endsWith(`/${v}`) || (v.includes('/') && v.endsWith(`/${own}`)));
};
const shared = (a, b) => {
  const x = a.split('/');
  const y = b.split('/');
  let n = 0;
  while (n < x.length - 1 && x[n] === y[n]) n++;
  return n;
};

// What visitors send that ends up in this value of a template, or null.
export function handedOver(project, file, value) {
  const [name, part] = namesIn(value);
  if (!name || !project.handOvers) return null;
  // Two apps in one folder can both have a search.html. The one nearest to the code is meant.
  const isNearest = (h) => !project.files.some((f) => f !== file && f.name.split('.')[0] === file.name.split('.')[0] && shows(h.views, f.path) && shared(f.path, h.file) > shared(file.path, h.file));
  return project.handOvers.find((h) => h.name === name && (!h.part || !part || h.part === part) && shows(h.views, file.path) && isNearest(h)) ?? null;
}

// The first two names in what a template shows: "post" and "title" in post.title, "Name" in ViewBag.Name or ViewData["Name"].
function namesIn(value) {
  const m = /^\s*(?:\$\{\s*|@\{?|\$|\*\{)?\s*(?:ViewBag\.(\w+)|ViewData\[\s*["'](\w+)["']\s*\]|(?:locals|self|this|Model|context)\.(\w+)|([A-Za-z_]\w*))(?:(?:\??\.|->|\[\s*["'])(\w+))?/.exec(value);
  return m ? [m[1] ?? m[2] ?? m[3] ?? m[4], m[5] ?? null] : [];
}
