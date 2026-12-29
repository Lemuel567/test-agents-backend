// Pages of Next.js: the name of the folder that a page asks for, pictures in its settings, and one address that all pages claim to be.
import { keyName, propName, unwrap, walk } from '../js/ast.js';
import { shortened } from '../unfinished/words.js';

const PAGE = /(?:^|\/)app\/(?:(.*)\/)?(page|layout|default|template)\.[jt]sx?$/;
const PICTURE = /\.(?:png|jpe?g|gif|webp|avif|svg|ico)$/i;
const FROM_NAVIGATION = /\bfrom\s+['"]next\/navigation['"]/;

// What each file says is kept by the JavaScript check, because the parsed code is gone afterwards.
export function nextRules({ src, facts, file, text }) {
  if (!PAGE.test(file.path) && !FROM_NAVIGATION.test(text)) return {};
  const next = { asks: [], pictures: [], canonical: null };
  facts.next = next;
  const ask = (pattern, from) => {
    if (pattern?.type !== 'ObjectPattern') return;
    for (const p of pattern.properties) if (p.type === 'Property' && keyName(p)) next.asks.push({ name: keyName(p), line: p.loc.start.line, from });
  };
  const readUses = (id, scope) => walk(scope, (m) => { if (m.type === 'MemberExpression' && !m.computed && m.object.type === 'Identifier' && m.object.name === id.name) next.asks.push({ name: propName(m), line: m.loc.start.line, from: 'params' }); });
  return {
    'Program:exit'(program) {
      if (PAGE.test(file.path)) for (const n of program.body) {
        const d = n.type === 'ExportNamedDeclaration' || n.type === 'ExportDefaultDeclaration' ? n.declaration : null;
        if (!d) continue;
        const fn = /Function/.test(d.type) ? d : d.type === 'VariableDeclaration' && /Function/.test(unwrap(d.declarations[0]?.init)?.type ?? '') ? unwrap(d.declarations[0].init) : null;
        if (fn) readPage(fn);
        const settings = d.type === 'VariableDeclaration' && d.declarations[0]?.id.name === 'metadata' ? unwrap(d.declarations[0].init) : null;
        if (settings?.type === 'ObjectExpression') readSettings(settings);
      }
    },
    'CallExpression'(node) {
      if (node.callee.name !== 'useParams' || !FROM_NAVIGATION.test(text) || node.parent.type !== 'VariableDeclarator') return;
      const { id } = node.parent;
      if (id.type === 'ObjectPattern') ask(id, 'hook');
      else if (id.type === 'Identifier') readUses(id, src.ast);
    },
  };

  // export default async function Page({ params }) { const { slug } = await params }
  function readPage(fn) {
    const given = fn.params[0]?.type === 'ObjectPattern' ? fn.params[0].properties.find((p) => p.type === 'Property' && keyName(p) === 'params') : null;
    const value = given && (given.value.type === 'AssignmentPattern' ? given.value.left : given.value);
    if (!value) return;
    if (value.type === 'ObjectPattern') return ask(value, 'params');
    if (value.type !== 'Identifier') return;
    readUses(value, fn.body);
    walk(fn.body, (n) => {
      if (n.type !== 'VariableDeclarator' || !n.init) return;
      let from = unwrap(n.init);
      if (from.type === 'AwaitExpression') from = unwrap(from.argument);
      if (from.type === 'CallExpression' && /^(?:use|React\.use)$/.test(src.getText(from.callee))) from = unwrap(from.arguments[0]);
      if (from?.type !== 'Identifier' || from.name !== value.name) return;
      if (n.id.type === 'ObjectPattern') ask(n.id, 'params');
      else if (n.id.type === 'Identifier') readUses(n.id, fn.body);
    });
  }

  function readSettings(settings) {
    const value = (object, name) => unwrap(object?.type === 'ObjectExpression' ? object.properties.find((p) => p.type === 'Property' && keyName(p) === name)?.value : null);
    for (const name of ['openGraph', 'twitter', 'icons']) walk(value(settings, name) ?? { type: 'Empty' }, (n) => { if (n.type === 'Literal' && typeof n.value === 'string' && PICTURE.test(n.value)) next.pictures.push({ value: n.value, line: n.loc.start.line }); });
    const canonical = value(value(settings, 'alternates'), 'canonical');
    if (canonical) next.canonical = { value: canonical.type === 'Literal' ? String(canonical.value) : null, line: canonical.loc.start.line };
  }
}

export function findNextSlips(project, report) {
  if (!project.hasPackage('next') || project.incomplete) return;
  const pages = [...project.paths].map((path) => ({ path, m: PAGE.exec(path) })).filter((p) => p.m);
  if (!pages.length) return;
  const namesIn = (folders) => [...(folders ?? '').matchAll(/\[(?:\.{3}|\[\.{3})?(\w[\w-]*)\]/g)].map((m) => m[1]);
  const all = new Set(pages.flatMap((p) => namesIn(p.m[1])));
  const files = [...project.paths];
  const folderOf = (path) => (/^(.*?)(?:src\/)?app\//.exec(path)?.[1] ?? '');

  for (const [path, facts] of project.facts ?? []) {
    const { next } = facts;
    const file = project.byPath.get(path);
    if (!next || !file || file.isTest || file.isExample) continue;
    const m = PAGE.exec(path);
    // A layout also gets names of folders below it from useParams().
    const own = m ? new Set(m[2] === 'page' ? namesIn(m[1]) : all) : all;
    const wrong = next.asks.find((a) => (a.from === 'params' && m && m[2] === 'layout' ? !namesIn(m[1]).includes(a.name) && !all.has(a.name) : !own.has(a.name)) && /^\w+$/.test(a.name) && !/^(?:then|catch|toString)$/.test(a.name));
    if (wrong && (m || !all.has(wrong.name))) {
      const names = [...own];
      report({
        rule: 'wrong-param', file: path, line: wrong.line, certainty: 'confirmed',
        note: names.length ? `It asks for "${wrong.name}", but the folder is called ${names.slice(0, 3).map((n) => `"[${n}]"`).join(', ')}` : `It asks for "${wrong.name}", but no folder above the page has a name in square brackets`,
        example: '// app/posts/[id]/page.jsx\nexport default async function Page({ params }) {\n  const { id } = await params\n}',
      });
    }
    const app = folderOf(path);
    for (const { value, line } of next.pictures) {
      if (/^(?:[a-z]+:|\/\/)/i.test(value) || !files.some((p) => p.startsWith(`${app}public/`))) continue;
      const name = value.split(/[?#]/)[0].replace(/^\.?\//, '');
      if (project.paths.has(`${app}public/${name}`) || files.some((p) => p.toLowerCase() === `${app}public/${name}`.toLowerCase())) continue;
      // app/icon.png and app/opengraph-image.png are found by themselves.
      if (files.some((p) => p.startsWith(app) && p.endsWith(`app/${name}`))) continue;
      report({ rule: 'missing-image', file: path, line, certainty: 'confirmed', note: `"${shortened(value, 60)}" is not in the folder "public"`, why: 'Phones and other websites show this picture for your site. It does not exist, so they show nothing or a grey box.' });
      break;
    }
    if (m?.[2] === 'layout' && next.canonical?.value && !/^\.\/?$/.test(next.canonical.value)) {
      const below = pages.filter((p) => p.m[2] === 'page' && (!m[1] || p.path.startsWith(path.slice(0, path.lastIndexOf('/') + 1))));
      const say = (p) => { const x = project.facts.get(p)?.next?.canonical; return Boolean(x) || /\bcanonical\b/.test(project.byPath.get(p)?.text ?? ''); };
      const silent = below.filter((p) => !say(p.path) && !isStart(p.m[1]));
      if (silent.length) report({ rule: 'same-canonical', file: path, line: next.canonical.line, certainty: 'confirmed', note: `${silent.length} ${silent.length === 1 ? 'page says' : 'pages say'} that ${silent.length === 1 ? 'it is' : 'they are'} a copy of "${shortened(next.canonical.value, 50)}"` });
    }
  }
}
const isStart = (folders) => !(folders ?? '').split('/').some((f) => f && !/^\(.*\)$/.test(f) && !/^\[(?:locale|lang|lng)\]$/.test(f));
