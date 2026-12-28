// Pictures that the code names, but that do not exist, or that the browser cannot find where the code says they are.
import { keyName, propName, unwrap } from '../js/ast.js';
import { shortened } from './words.js';

const PICTURE = /\.(?:png|jpe?g|gif|webp|avif|svg|ico|bmp)$/i;
const SHOWN_BY = /^(?:img|source|image|Image|video|Avatar|CardMedia|Card\.Img|CardImg|LazyLoadImage|motion\.img|v-img)$/;
const NAME = /^(?:src|img|image|images|picture|photo|poster|thumbnail|thumb|cover|avatar|logo|icon|banner|background|bg|url|imgSrc|imageSrc|imageUrl|image_url|imgUrl|img_url|coverImage|profileImage)$/i;
const TOOLS = /(?:^|\/)(?:vite|next|vue|nuxt|webpack|svelte|astro|gatsby)[.-]config\.\w+$/;

export function pictureRules({ facts, side, file }) {
  if (side === 'server' || file.isBuilt) return {};
  facts.pictures = [];
  const add = (value, node, how) => {
    const [path] = value.trim().split(/[?#]/);
    if (!PICTURE.test(path) || /^(?:[a-z][a-z\d+.-]*:|\/\/|[@~#$%{])/i.test(path) || /[{}$<>%*|\\]/.test(path) || facts.pictures.length > 400) return;
    facts.pictures.push({ value: path, line: node.loc.start.line, how });
  };
  return {
    'Literal'(node) {
      if (typeof node.value !== 'string' || node.value.length > 300 || !/\.\w{3,4}(?:$|[?#])/.test(node.value)) return;
      let p = node.parent;
      if (p.type === 'JSXExpressionContainer') p = p.parent;
      if (p.type === 'JSXAttribute') {
        const tag = p.parent.name;
        const name = tag.type === 'JSXMemberExpression' ? `${tag.object.name}.${tag.property.name}` : tag.name;
        if (/^(?:src|image|img|poster)$/.test(p.name.name) && (SHOWN_BY.test(name) || /^[A-Z]/.test(name ?? ''))) add(node.value, node, SHOWN_BY.test(name) ? 'shown' : 'handed on');
      } else if (p.type === 'Property' && p.value === node && NAME.test(keyName(p) ?? '')) {
        const list = p.parent.parent;
        // Only lists that the pages are made from: [{ name: 'Tea', image: '/images/tea.png' }]
        if (list.type === 'ArrayExpression' || /Declarator$/.test(list.type)) add(node.value, node, 'listed');
      } else if (p.type === 'AssignmentExpression' && p.right === node && propName(unwrap(p.left)) === 'src') add(node.value, node, 'shown');
    },
  };
}

const folderOf = (path) => (path.includes('/') ? path.slice(0, path.lastIndexOf('/') + 1) : '');
function joined(folder, path) {
  const out = folder.split('/').filter(Boolean);
  for (const part of path.split('/')) {
    if (part === '..') out.pop();
    else if (part && part !== '.') out.push(part);
  }
  return out.join('/');
}

// The folder of the app that a file belongs to: the closest one with a package.json
export function findMissingPictures(project, report) {
  if (project.incomplete || !project.assets.length) return;
  const paths = [...project.paths];
  const pictures = paths.filter((p) => PICTURE.test(p));
  if (!pictures.length) return; // They were probably left out on purpose.
  const lower = new Map(paths.map((p) => [p.toLowerCase(), p]));
  const packages = paths.filter((p) => /(?:^|\/)package\.json$/.test(p)).map(folderOf).sort((a, b) => b.length - a.length);
  for (const file of project.files) {
    const found = project.facts?.get(file.path)?.pictures;
    if (!found?.length || file.isTest || file.isExample) continue;
    const app = packages.find((f) => file.path.startsWith(f)) ?? '';
    // A build tool puts the pages together, so a path beside the code means nothing to the browser.
    const isMade = paths.some((p) => p.startsWith(app) && TOOLS.test(p)) || project.hasPackage('react-scripts', 'vite', 'next', 'parcel', '@vue/cli-service');
    for (const { value, line, how } of found) {
      const isAbsolute = value.startsWith('/');
      const clean = decoded(value).replace(/^\/+/, '');
      const name = clean.replace(/^(?:\.\.?\/)+/, '');
      const places = [`${app}public/${name}`, `${app}static/${name}`, `${app}${name}`, `public/${name}`, `static/${name}`];
      if (places.some((p) => project.paths.has(p))) continue;
      const beside = isAbsolute ? null : joined(folderOf(file.path), clean);
      const certainty = how === 'shown' ? 'likely' : 'potential';
      const other = [...places, beside].filter(Boolean).map((p) => lower.get(p.toLowerCase())).find(Boolean);
      const shown = shortened(value, 70);
      if (beside && project.paths.has(beside)) {
        if (isMade) report({ rule: 'missing-image', file: file.path, line, certainty, note: `"${shown}" is the way through the folders of the code. Visitors do not have those: import the picture at the top of this file, or move it into the folder "public"` });
        continue;
      }
      if (other) report({ rule: 'wrong-case-import', file: file.path, line, certainty, note: `It says "${shown}", but the file is "${other.split('/').at(-1)}"` });
      else if (!pictures.some((p) => p.endsWith(`/${name}`))) report({ rule: 'missing-image', file: file.path, line, certainty, note: `"${shown}" is not in the project` });
    }
  }
}

function decoded(text) {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
}
