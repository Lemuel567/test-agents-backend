import { makeProject } from './helpers.js';
import { createPythonApp, readPython } from '../src/checks/text/python-app.js';
import { checkMissing } from '../src/checks/text/python-missing.js';
const files = { 'a.py': 'from b import *\nsend("Hello")\nprint(LIMIT)\n', 'b.py': 'import os\nLIMIT = 5\ndef send(text):\n    print(text)\n' };
for (const f of [files, { 'a.py': 'import json as j, os.path\nprint(j, os)\n' }, { 'a.py': 'count = 0\ndef add():\n    count += 1\n' }]) {
  const project = makeProject(f, {});
  const infos = new Map(project.files.map((x) => [x.path, readPython(x)]));
  const app = createPythonApp(project, infos);
  try { checkMissing({ project, app, files: [...infos.values()], report: (h) => console.log(h.rule, h.line, h.note) }, { isNew: true, isBroken: () => false }); } catch (e) { console.log(e.stack.split('\n').slice(0, 5).join('\n')); }
}
