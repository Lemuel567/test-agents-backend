// Files that are unpacked from an archive: a name inside it may lead to another folder.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import archives from '../src/checks/text/archives.js';
import { makeProject, runCheck } from './helpers.js';

const java = (body) => `package a;\nimport java.util.zip.*;\npublic class Unpack {\n  public void unpack(InputStream in, File folder) throws IOException {\n    ZipInputStream zip = new ZipInputStream(in);\n    ZipEntry entry;\n    while ((entry = zip.getNextEntry()) != null) {\n      ${body}\n    }\n  }\n}\n`;
const go = (body) => `package a\n\nimport (\n\t"archive/zip"\n\t"io"\n\t"os"\n\t"path/filepath"\n\t"strings"\n)\n\nfunc unpack(r *zip.Reader, dst string) error {\n\tfor _, f := range r.File {\n\t\t${body}\n\t}\n\treturn nil\n}\n`;

// language, file, flawed code, correct code
const CASES = [
  ['JavaScript with unzipper', 'a.js',
    "const unzipper = require('unzipper');\nfs.createReadStream(file).pipe(unzipper.Parse()).on('entry', (entry) => {\n  entry.pipe(fs.createWriteStream(path.join(folder, entry.path)));\n});\n",
    "const unzipper = require('unzipper');\nfs.createReadStream(file).pipe(unzipper.Parse()).on('entry', (entry) => {\n  const full = path.resolve(folder, entry.path);\n  if (!full.startsWith(folder + path.sep)) return entry.autodrain();\n  entry.pipe(fs.createWriteStream(full));\n});\n"],
  ['JavaScript with yauzl', 'a.ts',
    "import yauzl from 'yauzl';\nzip.on('entry', (entry) => {\n  const to = `${folder}/${entry.fileName}`;\n  zip.openReadStream(entry, (err, stream) => stream.pipe(fs.createWriteStream(to)));\n});\n",
    "import yauzl from 'yauzl';\nzip.on('entry', (entry) => {\n  const to = path.join(folder, path.basename(entry.fileName));\n  zip.openReadStream(entry, (err, stream) => stream.pipe(fs.createWriteStream(to)));\n});\n"],
  ['JavaScript with adm-zip', 'a.js',
    "const AdmZip = require('adm-zip');\nfor (const entry of new AdmZip(file).getEntries()) {\n  fs.writeFileSync(path.join('uploads', entry.entryName), entry.getData());\n}\n",
    "const AdmZip = require('adm-zip');\nfor (const entry of new AdmZip(file).getEntries()) {\n  if (entry.entryName.includes('..')) continue;\n  fs.writeFileSync(path.join('uploads', entry.entryName), entry.getData());\n}\n"],
  ['JavaScript, with indexOf', 'unpack.js', "const unzipper = require('unzipper');\nfs.createReadStream(file).pipe(unzipper.Parse()).on('entry', (entry) => {\n  const full = path.join(folder, entry.path);\n  entry.pipe(fs.createWriteStream(full));\n});\n",
    "const unzipper = require('unzipper');\nfs.createReadStream(file).pipe(unzipper.Parse()).on('entry', (entry) => {\n  const full = path.join(folder, entry.path);\n  if (full.indexOf(folder) !== 0) return;\n  entry.pipe(fs.createWriteStream(full));\n});\n"],
  ['Java', 'src/Unpack.java', java('File file = new File(folder, entry.getName());\n      Files.copy(zip, file.toPath());'), java('File file = new File(folder, entry.getName());\n      if (!file.getCanonicalPath().startsWith(folder.getCanonicalPath() + File.separator)) throw new IOException("outside");\n      Files.copy(zip, file.toPath());')],
  ['Java with a path', 'src/Unpack.java', java('Path to = folder.toPath().resolve(entry.getName());\n      Files.copy(zip, to);'), java('Path to = folder.toPath().resolve(entry.getName()).normalize();\n      if (!to.startsWith(folder.toPath())) continue;\n      Files.copy(zip, to);')],
  ['Kotlin', 'src/Unpack.kt', "import java.util.zip.ZipInputStream\nfun unpack(zip: ZipInputStream, folder: File) {\n  generateSequence { zip.nextEntry }.forEach { entry ->\n    val file = File(folder, entry.name)\n    file.outputStream().use { zip.copyTo(it) }\n  }\n}\n", "import java.util.zip.ZipInputStream\nfun unpack(zip: ZipInputStream, folder: File) {\n  generateSequence { zip.nextEntry }.forEach { entry ->\n    val file = File(folder, entry.name)\n    require(file.canonicalPath.startsWith(folder.canonicalPath + File.separator))\n    file.outputStream().use { zip.copyTo(it) }\n  }\n}\n"],
  ['C#', 'Unpack.cs', 'using System.IO.Compression;\npublic class Unpack {\n  public void Run(string file, string folder) {\n    using var zip = ZipFile.OpenRead(file);\n    foreach (var entry in zip.Entries) {\n      entry.ExtractToFile(Path.Combine(folder, entry.FullName));\n    }\n  }\n}\n', 'using System.IO.Compression;\npublic class Unpack {\n  public void Run(string file, string folder) {\n    using var zip = ZipFile.OpenRead(file);\n    foreach (var entry in zip.Entries) {\n      var full = Path.GetFullPath(Path.Combine(folder, entry.FullName));\n      if (!full.StartsWith(folder)) throw new IOException();\n      entry.ExtractToFile(full);\n    }\n  }\n}\n'],
  ['Go', 'unpack.go', go('out, _ := os.Create(filepath.Join(dst, f.Name))\n\t\tin, _ := f.Open()\n\t\tio.Copy(out, in)'), go('if !filepath.IsLocal(f.Name) {\n\t\t\treturn os.ErrPermission\n\t\t}\n\t\tout, _ := os.Create(filepath.Join(dst, f.Name))\n\t\tin, _ := f.Open()\n\t\tio.Copy(out, in)')],
  ['Python with tarfile', 'unpack.py', 'import tarfile\n\ndef unpack(file, folder):\n    with tarfile.open(file) as tar:\n        tar.extractall(folder)\n', "import tarfile\n\ndef unpack(file, folder):\n    with tarfile.open(file) as tar:\n        tar.extractall(folder, filter='data')\n"],
  ['Python by hand', 'unpack.py', "import zipfile\n\ndef unpack(file, folder):\n    with zipfile.ZipFile(file) as z:\n        for info in z.infolist():\n            with open(os.path.join(folder, info.filename), 'wb') as out:\n                out.write(z.read(info))\n", "import zipfile\n\ndef unpack(file, folder):\n    with zipfile.ZipFile(file) as z:\n        for info in z.infolist():\n            to = os.path.realpath(os.path.join(folder, info.filename))\n            if not to.startswith(folder + os.sep):\n                raise ValueError('outside')\n            with open(to, 'wb') as out:\n                out.write(z.read(info))\n"],
  ['Ruby', 'unpack.rb', "require 'zip'\ndef unpack(file, folder)\n  Zip::File.open(file) do |zip|\n    zip.each { |entry| entry.extract(File.join(folder, entry.name)) }\n  end\nend\n", "require 'zip'\ndef unpack(file, folder)\n  Zip::File.open(file) do |zip|\n    zip.each do |entry|\n      to = File.expand_path(File.join(folder, entry.name))\n      next unless to.start_with?(folder)\n      entry.extract(to)\n    end\n  end\nend\n"],
  ['PHP', 'unpack.php', "<?php\nfunction unpack_all($file, $folder) {\n  $zip = new ZipArchive();\n  $zip->open($file);\n  for ($i = 0; $i < $zip->numFiles; $i++) {\n    $name = $zip->getNameIndex($i);\n    file_put_contents($folder . '/' . $name, $zip->getFromIndex($i));\n  }\n}\n", "<?php\nfunction unpack_all($file, $folder) {\n  $zip = new ZipArchive();\n  $zip->open($file);\n  $zip->extractTo($folder);\n}\n"],
];

const found = async (path, code) => (await runCheck(archives, makeProject({ [path]: code }, { pkg: null }))).map((h) => `${h.rule} ${h.certainty}`);
for (const [about, path, flawed, clean] of CASES) test(`archive-path: ${about}`, async () => {
  assert.deepEqual(await found(path, flawed), ['archive-path likely'], 'missed, or more than one finding for one place');
  assert.deepEqual(await found(path, clean), [], 'false alarm');
});

test('other files with names, and packages that look at the names themselves', async () => {
  assert.deepEqual(await found('a.js', "const extract = require('extract-zip');\nawait extract(file, { dir: folder });\n"), []);
  assert.deepEqual(await found('a.js', "import JSZip from 'jszip';\nfor (const file of files) zip.file(`docs/${file.name}`, file.data);\nzip.generateNodeStream().pipe(fs.createWriteStream('out.zip'));\n"), [], 'packing is not unpacking');
  assert.deepEqual(await found('a.js', "import JSZip from 'jszip';\nconst zip = await JSZip.loadAsync(file);\nzip.forEach((name, entry) => names.push(entry.name));\n"), [], 'nothing is written');
  assert.deepEqual(await found('a.py', "import zipfile\n\ndef unpack(file, folder):\n    zipfile.ZipFile(file).extractall(folder)\n"), [], 'zipfile looks at the names itself');
  assert.deepEqual(await found('a.py', "import tarfile\n\ndef unpack(file, folder):\n    with tarfile.open(file) as tar:\n        tar.extractall(folder, members=safe_members(tar))\n"), []);
  assert.deepEqual(await found('A.java', 'public class A {\n  void save(MultipartFile entry, File folder) throws IOException {\n    entry.transferTo(new File(folder, entry.getName()));\n  }\n}\n'), [], 'an upload, not an archive');
});
