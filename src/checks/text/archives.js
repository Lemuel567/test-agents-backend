// Files that are unpacked from an archive, in every language. Whoever made the archive chose the names inside it, and a name can lead to another folder.
import { createGuard } from '../guard.js';
import { functionAround } from './around.js';
import { callsIn, withoutComments } from './reading.js';

const CODE = /^(?:javascript|typescript|python|php|java|kotlin|csharp|go|ruby)$/;
// What shows that a file reads archives
const READS = {
  js: /(?:\bfrom\s*|\brequire\(\s*|\bimport\s*\(?\s*)['"][^'"\n]*(?:unzip|yauzl|adm-zip|jszip|node-stream-zip|decompress|tar-stream|tar-fs|fstream|unrar|\btar\b)[^'"\n]*['"]|\bzip\w*\.(?:getEntries|openReadStream)\(|on\(\s*['"]entry['"]/i,
  python: /\bimport\s+(?:tarfile|zipfile|rarfile|py7zr)\b|\bfrom\s+(?:tarfile|zipfile|rarfile|py7zr)\s+import\b/,
  php: /\bZipArchive\b|\bPharData\b|\bzip_(?:open|read|entry_name)\s*\(/,
  java: /\b(?:Zip|Tar|Jar|Ar|Archive|SevenZ|Cpio|Rar)\w*(?:Entry|InputStream|File|Header)\b|net\.lingala\.zip4j/,
  csharp: /System\.IO\.Compression|\bZipArchive\b|SharpZipLib|SharpCompress|\bTarReader\b/,
  go: /"archive\/(?:zip|tar)"/,
  ruby: /\bZip::|\bGem::Package::TarReader|\bArchive::|\brequire\s*\(?['"](?:zip|rubygems\/package|minitar)/,
};
// The name of a file inside an archive
const NAMES = {
  js: /\b(\w+)\.(?:path|fileName|entryName|filename|relativePath|name)\b(?!\s*\()/g,
  python: /\b(\w+)\.(?:filename|name)\b(?!\s*\()/g,
  php: /->getNameIndex\s*\(|->statIndex\s*\([^()]*\)\s*\[\s*["']name["']|\bzip_entry_name\s*\(/g,
  java: /\b(\w+)\s*\.\s*(?:getName\(\s*\)|getFileName\(\s*\)|name\b(?!\s*\())/g,
  csharp: /\b(\w+)\.(?:FullName|Key|Name)\b(?!\s*\()/g,
  go: /\b(\w+)\.Name\b(?!\s*\()/g,
  ruby: /\b(\w+)\.(?:name|full_name)\b(?!\s*\()/g,
};
// Where such a name becomes a path
const JOINS = /(?:path\.(?:join|resolve)|\bjoin|os\.path\.join|new\s+(?:java\.io\.)?File|\bFile|Paths?\.(?:get|of|Combine|Join)|\.resolve|filepath\.Join|path\.Join|File\.join|File\.expand_path)\s*\($/;
const WRITES = /createWriteStream|writeFile|outputFile|\bmkdir|makeDir|ensureDir|openSync|\bWriter\s*\(|FileOutputStream|Files\.(?:copy|write|newOutputStream|createDirector)|createDirector|mkdirs|outputStream\s*\(|FileUtils\.|copyInputStreamToFile|ExtractToFile|WriteEntryTo|File\.(?:Create|Open|Write|open|write|binwrite)|FileStream|CreateDirectory|os\.(?:Create|OpenFile|MkdirAll|WriteFile|makedirs|mkdir)|ioutil\.WriteFile|\bopen\s*\([^()\n]*(?:\([^()\n]*\)[^()\n]*)*,\s*["'][wax]|write_bytes|copyfileobj|file_put_contents|\bfopen\s*\(|\bcopy\s*\(|\.extract\s*\(/;
// The full path is worked out and compared, or only the last part of the name is used.
const CHECKED = /startsWith\s*\(|indexOf\s*\([^()]*\)\s*[!=]==?\s*0|StartsWith\s*\(|startswith\s*\(|start_with\?|HasPrefix\s*\(|str_starts_with|strpos\s*\(|IsLocal\s*\(|filepath\.Rel\s*\(|SecureJoin|path\.relative\s*\(|is_relative_to|commonpath|commonprefix|basename|GetFileName\s*\(|FilenameUtils\.getName|filepath\.Base\s*\(|path\.Base\s*\(|secure_filename|name_safe\?|["'`/\\](?:\.\.|\\\.\\\.)[\\/]{0,3}["'`/)]|getCanonical|canonicalPath|canonicalFile|toRealPath|realpath/;

export default {
  id: 'archives',
  surface: 'Files unpacked from archives',
  fields: ['security'],
  notApplicable: 'The code does not unpack ZIP or TAR files.',
  applies: (project) => project.files.some(reads),

  async run({ project, report, note }) {
    const guard = createGuard();
    for (const file of project.files.filter(reads)) guard.run(file.path, () => {
      for (const { index, text } of placesIn(withoutComments(file.text, file.lang), kindOf(file))) report({ rule: 'archive-path', file: file.path, line: file.lineAt(index), certainty: 'likely', note: text });
    });
    guard.tell(note);
  },
};

const kindOf = (file) => (/script$/.test(file.lang) ? 'js' : file.lang === 'kotlin' ? 'java' : file.lang);
const reads = (f) => CODE.test(f.lang) && !f.isTest && !f.isExample && f.text.length < 600_000 && READS[kindOf(f)].test(f.text);

function placesIn(code, kind) {
  const found = [];
  const seen = new Set(); // One finding for each function
  if (kind === 'python') for (const c of callsIn(code, /\.extractall$/)) {
    const { start, body } = functionAround(code, c.index);
    // zipfile looks at the names itself. tarfile only does since Python 3.14, or when it is told to.
    if (!/tarfile|\btar\b/.test(`${c.name} ${body}`) || /\b(?:filter|members)\s*=/.test(c.inside) || /extraction_filter/.test(code) || seen.has(start)) continue;
    seen.add(start);
    found.push({ index: c.index, text: 'extractall() without filter="data" writes to any place that the archive names' });
  }
  for (const m of code.matchAll(NAMES[kind])) {
    const { start, body } = functionAround(code, m.index);
    if (seen.has(start) || !WRITES.test(body) || CHECKED.test(body)) continue;
    const name = kind === 'php' ? nameAfter(code, m.index) : m[0];
    const at = kind === 'php' && !name ? null : pathWith(code, kind === 'php' ? m.index : m.index, name, m[1]);
    if (at === null || !isEntry(body, m[1], kind)) continue;
    seen.add(start);
    found.push({ index: at, text: `${name.replace(/\s+/g, '')} decides where the file is written` });
  }
  return found;
}

// $name = $zip->getNameIndex($i)
const nameAfter = (code, index) => /(\$\w+)\s*=\s*[^;=]*$/.exec(code.slice(Math.max(0, index - 80), index))?.[1] ?? null;

// Where the name is put behind a folder: path.join(folder, entry.path), folder + '/' + entry.path, `${folder}/${entry.path}`
function pathWith(code, index, name) {
  const places = name.startsWith('$') ? [...code.slice(index, index + 1500).matchAll(new RegExp(`\\${name}\\b`, 'g'))].map((m) => index + m.index) : [index];
  for (const at of places) {
    const before = code.slice(Math.max(0, at - 200), at);
    const open = before.replace(/\([^()]*\)/g, (m) => 'x'.repeat(m.length)).lastIndexOf('(');
    const isJoined = open >= 0 && JOINS.test(before.slice(0, open + 1)) && !/[;{}\n]\s*\w/.test(before.slice(open + 1).replace(/\$\{/g, ''));
    if (isJoined || /(?:["'`/]|\bseparator|\bsep|\w)\s*[+.]\s*$|\/\$\{$|\/#\{$|\/\{$/.test(before.replace(/[\w\])]\s*\.\s*$/, ''))) return at;
  }
  return null;
}

// Whether a name belongs to something inside an archive, and not to an upload or a folder.
function isEntry(body, name, kind) {
  if (kind === 'php') return true;
  if (kind === 'js') return /^(?:entry|header|zipEntry|zipObject|tarEntry|member)$/i.test(name) || new RegExp(`(?:getEntries\\(\\)|\\.files|entries)\\b[\\s\\S]{0,80}\\b${name}\\b`).test(body)
    || (/\b(?:await\s+|=\s*|return\s+)\w*(?:unzip|untar|decompress|extract)\w*\(/i.test(body) && new RegExp(`\\bfiles\\b[\\s\\S]{0,80}\\b${name}\\b`).test(body)); // files = await decompress(archive)
  if (kind === 'java') return new RegExp(`(?:Entry|Header)\\s+${name}\\b|\\b${name}\\s*:\\s*\\w*Entry\\b|\\b${name}\\s*->|getNextEntry|nextEntry|\\bentries\\b`).test(body);
  if (kind === 'csharp') return /entry|entries/i.test(name) || new RegExp(`\\b${name}\\s+in\\s+[\\w.]*Entries\\b`).test(body);
  if (kind === 'go') return new RegExp(`\\b${name}\\s*:?=\\s*range\\s+[\\w.]*File\\b|\\b${name}\\s*,\\s*\\w+\\s*:?=\\s*[\\w.]+\\.Next\\(|\\b${name}\\s+\\*?(?:zip\\.File|tar\\.Header)\\b`).test(body);
  if (kind === 'python') return new RegExp(`\\b${name}\\s+in\\s+[\\w.]*(?:infolist\\(|getmembers\\(|tar|zip|archive|\\bz\\b|\\bt\\b)|\\b${name}\\s*=\\s*[\\w.]+\\.(?:next|getinfo|getmember)\\(`, 'i').test(body);
  return /entry|header/i.test(name) || new RegExp(`\\|\\s*${name}\\s*\\|`).test(body); // Ruby
}
