// Bootstrap needs the right script, and a checksum belongs to one file only.
import { shortened } from '../unfinished/words.js';

const PART = /^(?:collapse|dropdown|modal|tab|pill|tooltip|popover|offcanvas|list)$/i;
const versionIn = (source) => Number(/bootstrap(?:\.bundle)?(?:@|\/|-|\/v)v?(\d)\b/i.exec(source)?.[1] ?? /(?:twitter-bootstrap|\/bootstrap)\/v?(\d)\./i.exec(source)?.[1] ?? 0);
const isScript = (source) => /bootstrap[\w.-]*\.js\b/i.test(source);
const isDesign = (source) => /bootstrap[\w.-]*\.css\b/i.test(source);
const isJquery = (source) => /jquery(?!-?ui|[.-]?(?:validat|migrate|easing|dataTables|cookie))[\w.-]*\.js\b/i.test(source);
const OWN = /data-(?:bs-)?toggle|dataset\.(?:bsToggle|toggle)|\bcollapse\b[^\n]*toggle|classList\.toggle\(\s*["'](?:show|open|collapse)/;

/** pages: [{ file, page, scripts, isTemplate, isUnsure }] */
export function findMissingLibraries(project, pages, report) {
  const inPackages = project.packages.some((p) => Object.keys({ ...p.json?.dependencies, ...p.json?.devDependencies }).some((n) => /bootstrap|^mdb-|^admin-lte|^@coreui|^@tabler/.test(n)));
  const all = pages.map((p) => ({ ...p, sources: sourcesOf(p), uses: usesOf(p) }));
  const everywhere = all.flatMap((p) => p.sources);
  const isKnown = (p) => !p.isUnsure && p.page.isFull;
  // On a live site, Bootstrap may be packed into any of its scripts.
  const ownCode = (project.files.some((f) => f.isLive) ? project.all : project.files).some((f) => /^(?:javascript|typescript)$/.test(f.lang) && (f.url || !f.isPacked) && OWN.test(f.text));
  if (!inPackages && !ownCode) {
    const isPlain = !all.some((p) => p.isTemplate);
    for (const p of all) {
      if (!p.uses.length || (isPlain && !p.page.isFull)) continue;
      // A template is put together from several files, so all of them count.
      const sources = isPlain && isKnown(p) ? p.sources : everywhere;
      if (/\bdata-(?:bs-)?toggle\b/.test(p.scripts.filter((s) => s.isInline).map((s) => p.file.lines.slice(s.from - 1, s.to).join('\n')).join('\n'))) continue;
      const note = whatIsMissing(p.uses, sources);
      if (!note) continue;
      report({ rule: 'library-missing', file: p.file.path, line: p.uses[0].line, certainty: isPlain ? 'confirmed' : 'likely', note });
      if (!isPlain) break;
    }
  }

  // The same checksum for two files
  const told = new Set();
  for (const p of pages) {
    const known = new Map();
    for (const el of p.page.elements) {
      const sum = el.attrs.integrity?.trim();
      const source = el.attrs.src ?? el.attrs.href;
      if (!sum || !source || /\s/.test(sum)) continue;
      const name = nameOf(p.file.text, el, source);
      const other = known.get(sum);
      if (!other) known.set(sum, name);
      else if (other !== name && !told.has(sum)) {
        told.add(sum);
        report({ rule: 'wrong-checksum', file: p.file.path, line: el.line, certainty: 'confirmed', note: `"${shortened(name, 40)}" has the same checksum as "${shortened(other, 40)}"` });
      }
    }
  }
}

// The name of a file, also when a template puts the address together
function nameOf(text, el, source) {
  const { startOffset: from, endOffset: to } = el.node.sourceCodeLocation.startTag ?? el.node.sourceCodeLocation;
  const written = /([\w.-]+\.(?:js|mjs|css))\b/i.exec(text.slice(from, to))?.[1] ?? source.split(/[?#]/)[0].split('/').at(-1);
  return written.toLowerCase().replace(/[.-]min\b/, '').replace(/-?\d+(?:\.\d+)+/, '');
}

const sourcesOf = (p) => p.page.elements.flatMap((el) => (el.tag === 'script' && el.attrs.src ? [el.attrs.src] : el.tag === 'link' && el.attrs.href ? [el.attrs.href] : [])).concat(
  // <script src="{% static 'js/bootstrap.min.js' %}">, <?php echo base_url('…') ?>
  [...p.file.text.matchAll(/<(?:script|link)\b[^>]{0,400}?((?:jquery|bootstrap)[\w./@-]*\.(?:js|css))/gi)].map((m) => m[0]));
const usesOf = (p) => p.page.elements.flatMap((el) => ['data-bs-toggle', 'data-toggle'].filter((n) => PART.test(el.attrs[n] ?? '')).map((name) => ({ name, line: el.line })));

function whatIsMissing(uses, sources) {
  const scripts = sources.filter(isScript);
  const designs = sources.filter(isDesign);
  if (!scripts.length && !designs.length) return null; // Another library may use the same words.
  const isNew = uses.some((u) => u.name === 'data-bs-toggle');
  const isOld = uses.some((u) => u.name === 'data-toggle');
  if (!scripts.length) return 'The page loads the design of Bootstrap, but not its script';
  const versions = [...new Set((scripts.some(versionIn) ? scripts : designs).map(versionIn).filter(Boolean))];
  if (versions.length !== 1) return null;
  if (versions[0] >= 5 && isOld && !isNew) return 'The page loads Bootstrap 5, which only knows data-bs-toggle. It has data-toggle';
  if (versions[0] < 5 && isNew && !isOld) return `The page loads Bootstrap ${versions[0]}, which only knows data-toggle. It has data-bs-toggle`;
  if (versions[0] < 5 && !sources.some(isJquery)) return `The script of Bootstrap ${versions[0]} needs jQuery, which is not loaded`;
  return null;
}
