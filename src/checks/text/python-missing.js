// Python code that asks for something that is not there: names nobody made or imported, things another file does not have, and fields that an object never gets.
import { plain } from './python-code.js';
import { closest } from './python-lookups.js';
import { isFlask } from './python-names.js';
import { readScopes } from './python-scope.js';
import { brief } from './reading.js';

// Where well-known names come from. What stands in front counts for apps that use it.
const COMES_FROM = [
  [/\bflask\b/i, { flask: 'Flask render_template request redirect url_for session flash jsonify abort g make_response send_file send_from_directory Blueprint current_app render_template_string', flask_login: 'login_required login_user logout_user current_user LoginManager UserMixin', flask_sqlalchemy: 'SQLAlchemy', flask_wtf: 'FlaskForm', flask_cors: 'CORS' }],
  [/\bdjango\b/i, {
    'django.shortcuts': 'render redirect get_object_or_404 get_list_or_404', 'django.http': 'HttpResponse JsonResponse Http404 HttpResponseRedirect HttpResponseForbidden HttpResponseBadRequest HttpResponseNotAllowed FileResponse', 'django.contrib': 'messages admin',
    'django.utils': 'timezone', 'django.urls': 'path include re_path reverse reverse_lazy', 'django.db': 'models transaction', django: 'forms', 'django.contrib.auth': 'authenticate login logout get_user_model', 'django.contrib.auth.models': 'User Group', 'django.contrib.auth.decorators': 'login_required permission_required user_passes_test',
    'django.db.models': 'Q F Count Sum Avg', 'django.conf': 'settings', 'django.core.mail': 'send_mail', 'django.core.exceptions': 'ValidationError PermissionDenied ObjectDoesNotExist', 'django.views.decorators.http': 'require_POST require_GET require_http_methods', 'rest_framework.response': 'Response', 'rest_framework.decorators': 'api_view permission_classes action', rest_framework: 'status serializers viewsets generics permissions',
  }],
  [/\bfastapi\b/i, { fastapi: 'FastAPI HTTPException Depends Request Form File UploadFile Query Body Header Cookie status APIRouter Response BackgroundTasks', 'fastapi.responses': 'HTMLResponse JSONResponse RedirectResponse FileResponse', pydantic: 'BaseModel Field EmailStr' }],
  [/./, {
    'werkzeug.security': 'generate_password_hash check_password_hash', 'werkzeug.utils': 'secure_filename', datetime: 'datetime timedelta date', pathlib: 'Path', collections: 'defaultdict Counter OrderedDict deque namedtuple', typing: 'List Dict Optional Any Tuple Union Callable Literal', dataclasses: 'dataclass field', functools: 'wraps lru_cache partial reduce',
    random: 'randint choice shuffle', time: 'sleep', decimal: 'Decimal', enum: 'Enum', abc: 'ABC abstractmethod', dotenv: 'load_dotenv', bs4: 'BeautifulSoup', PIL: 'Image', contextlib: 'contextmanager', urllib: 'parse',
  }],
];
const MODULES = new Set('os sys re json time math random csv uuid logging hashlib hmac secrets subprocess shutil sqlite3 requests base64 string collections itertools functools threading asyncio io glob socket smtplib traceback platform pickle copy html urllib bcrypt jwt'.split(' '));
const SHORT = { np: 'import numpy as np', pd: 'import pandas as pd', plt: 'import matplotlib.pyplot as plt', tk: 'import tkinter as tk', dt: 'import datetime as dt', sa: 'import sqlalchemy as sa', st: 'import streamlit as st', tf: 'import tensorflow as tf' };
const OLD = { raw_input: 'input', xrange: 'range', unicode: 'str', basestring: 'str', long: 'int', unichr: 'chr', file: 'open', reload: 'importlib.reload', execfile: 'exec(open(…).read())', cmp: 'a key', reduce: 'functools.reduce', apply: 'a normal call', buffer: 'memoryview', intern: 'sys.intern' };
const NOT_THERE = { title: 'A file asks another one for something that it does not have', why: 'The app stops with an ImportError as soon as Python reads this line.', fix: 'Correct the spelling, or write what is missing in the other file.' };

export function checkMissing({ project, app, files, report }, { isNew, isBroken }) {
  for (const info of files) info.scopes = isBroken(info) ? null : readScopes(info);
  const injected = project.ask('names for every file', (code) => /\bbuiltins\.\w+\s*=|\bsetattr\(\s*builtins\b|gettext\.install\(/.test(code));
  for (const info of files) {
    if (!info.scopes) continue;
    if (!injected) checkNames(info);
    checkEarly(info);
    checkImports(info);
    checkAsked(info);
  }

  // The line in which the name really stands: a statement may take several.
  function lineOf(info, line, name) {
    const end = info.lines.find((l) => l.line > line)?.line ?? info.file.lines.length + 1;
    const word = new RegExp(`(?<![\\w.])${plain(name)}\\b`);
    for (let k = line; k < Math.min(end, line + 80); k++) if (word.test(info.file.lines[k - 1] ?? '')) return k;
    return line;
  }
  // Everything that another file can import from this one, or null when that cannot be told.
  function namesOf(info, seen = new Set()) {
    if (!info?.scopes || seen.has(info.path) || info.scopes.isOpen || /^[ \t]*def[ \t]+__getattr__\b/m.test(info.file.text)) return null;
    seen.add(info.path);
    const names = new Set(info.scopes.names.keys());
    for (const module of info.scopes.stars) {
      const more = namesOf(app.files.get(app.find(info.file, module)?.path), seen);
      if (!more) return null;
      for (const n of more) names.add(n);
    }
    return names;
  }

  function checkNames(info) {
    const { scopes, file } = info;
    if (!scopes.missing.length || scopes.isOpen) return;
    const known = new Set();
    for (const module of scopes.stars) {
      const names = namesOf(app.files.get(app.find(file, module)?.path));
      if (!names) return; // from tkinter import *
      for (const n of names) known.add(n);
    }
    const told = new Set();
    for (const m of scopes.missing) {
      if (told.has(m.name) || known.has(m.name) || m.isGuarded) continue;
      const home = scopeOf(m.scope);
      const later = home?.names.get(m.name);
      // Only the first round of a loop comes here without a value.
      if (later && later.loops.some((l) => m.loops.includes(l))) continue;
      told.add(m.name);
      const isOld = Object.hasOwn(OLD, m.name);
      const line = lineOf(info, m.line, m.name);
      const more = later && later.line > m.line ? { note: `"${m.name}" only gets its value in line ${later.line}` } : hintFor(m, info, home);
      report({ rule: 'undefined-name', file: info.path, line, certainty: isOld && !isNew ? 'likely' : 'confirmed', why: 'The app stops with a NameError when it gets here.', ...more });
    }
  }
  function scopeOf(scope) {
    let s = scope;
    while (s && /^(?:group|lambda)$/.test(s.kind)) s = s.parent;
    return s;
  }

  function hintFor({ name, isInClass, attribute }, info, home) {
    const quoted = `"${brief(name)}"`;
    if (isInClass) return { note: `${quoted} belongs to the class. Inside a method, it is called self.${brief(name)}`, title: 'A method forgets "self."', fix: `Write "self." in front of it.`, example: `self.${name}` };
    if (Object.hasOwn(OLD, name)) return { note: `Python 3 has no ${quoted}. It has ${OLD[name]}`, title: 'Code uses a name that only Python 2 had', fix: 'Use the name that Python 3 has.' };
    const write = (line) => ({ note: `${quoted} is never imported`, title: 'Code uses something that it never imports', fix: 'Import it at the top of the file.', example: line });
    const owners = files.filter((i) => i !== info && i.scopes?.names.has(name) && /^(?:class|function|value)$/.test(i.scopes.names.get(name).kind) && !i.scopes.names.get(name).isPromised && !/(?:^|\/)(?:settings|migrations)\b/.test(i.path));
    if (owners.length === 1 && (name.length > 3 || owners[0].scopes.names.get(name).kind !== 'value')) {
      const [there] = owners;
      const module = there.path.replace(/(?:\/__init__)?\.py$/, '').split('/').at(-1);
      const isNear = there.file.dir === info.file.dir;
      const how = isNear && /\bdjango\b/.test(info.file.text + there.file.text) ? `from .${module} import ${name}` : `from ${module} import ${name}`;
      return { ...write(how), note: `${quoted} is in ${brief(there.path, 60)}, but this file never imports it` };
    }
    if (Object.hasOwn(SHORT, name)) return write(SHORT[name]);
    for (const [isUsed, from] of COMES_FROM) {
      if (!isUsed.test(info.file.text) && !(isUsed.source !== '.' && project.ask(`uses ${isUsed.source}`, (code) => isUsed.test(code)) && !files.some((i) => isFlask(i) && !isUsed.test('flask')))) continue;
      const module = Object.keys(from).find((k) => from[k].split(' ').includes(name));
      if (module && !(attribute && MODULES.has(name))) return write(`from ${module} import ${name}`);
    }
    if (name === 'datetime' && attribute) return write(/^(?:datetime|date|timedelta)$/.test(attribute) ? 'import datetime' : 'from datetime import datetime');
    if (MODULES.has(name)) return write(`import ${name}`);
    const near = closest(name, [...(home?.names.keys() ?? []), ...info.scopes.names.keys(), 'print', 'input', 'range', 'len', 'str', 'int', 'float', 'list', 'dict', 'open', 'sorted', 'enumerate', 'isinstance', 'True', 'False', 'None', 'self']);
    if (/^(?:true|false|null|undefined|none)$/i.test(name)) return { note: `Python writes it ${/^(?:true|false)$/i.test(name) ? name[0].toUpperCase() + name.slice(1).toLowerCase() : 'None'}`, fix: 'Correct the spelling.' };
    if (name === 'this' || name === 'self') return { note: name === 'this' ? 'In Python, the object is called "self"' : '"self" is missing in the brackets of this function', fix: name === 'this' ? 'Write self instead of this.' : 'Add self as the first value in the brackets.', example: 'def save(self):\n    self.ready = True' };
    return { note: `${quoted}${near && near !== name ? `. There is "${near}"` : ''}` };
  }

  // ---- count = 0 at the top, and  count += 1  in a function
  function checkEarly(info) {
    const told = new Set();
    for (const { name, line, made, from, fn, isAdded } of info.scopes.early) {
      if (!from || told.has(`${fn} ${name}`)) continue;
      told.add(`${fn} ${name}`);
      const at = lineOf(info, line, name);
      const word = from === 'function' ? 'nonlocal' : 'global';
      report({
        rule: 'undefined-name', file: info.path, line: at, certainty: 'confirmed',
        ...(from === 'builtin' ? {
          note: `Line ${made} gives "${name}" a new meaning, so ${name}() does not work in ${fn}() any more`, title: 'A function gives a name of Python a new meaning and then still needs the old one',
          why: 'As soon as a function gives a name a value, the name belongs to the function, in every line of it. Before the first value, it is empty, and the app stops with an UnboundLocalError.', fix: 'Choose another name for your value.', example: 'total = sum(prices)',
        } : {
          note: `"${name}" belongs to ${from === 'function' ? 'the function around it' : 'the file'}, but ${isAdded ? 'this line' : `line ${made}`} changes it`, title: 'A function changes a value from outside without saying so',
          why: `Without "${word}", Python makes a new, empty "${name}" for this function. It has no value yet, so the app stops with an UnboundLocalError.`, fix: `Write "${word} ${name}" at the top of the function. Better: hand the value in, and give the new one back.`,
          example: `count = 0\n\ndef add():\n    ${word} count\n    count += 1`,
        }),
      });
    }
  }

  // ---- from models import Usr, where models.py has no such name
  function hasName(path, name) {
    const names = namesOf(app.files.get(path));
    if (!names) return true; // Nobody can tell.
    if (names.has(name) || /^__\w+__$/.test(name)) return true;
    const folder = path.endsWith('/__init__.py') ? path.slice(0, -'__init__.py'.length) : null;
    return folder !== null && [...project.paths].some((p) => p.startsWith(`${folder}${name}.`) || p.startsWith(`${folder}${name}/`));
  }
  // Another file of the same name may be the one that is meant.
  function isElsewhere(path, name) {
    const last = path.endsWith('/__init__.py') ? path.split('/').slice(-2).join('/') : path.split('/').at(-1);
    return files.some((i) => i.path !== path && (i.path === last || i.path.endsWith(`/${last}`)) && hasName(i.path, name));
  }
  // "import regex" means the library of that name, and not the file documents/regex.py of a package.
  function isOutside(module, path) {
    return /^\w+$/.test(module) && path.split('/').at(-1) === `${module}.py` && project.paths.has(path.replace(/[^/]*$/, '__init__.py'));
  }
  function checkImports(info) {
    const told = new Set();
    for (const { module, name, line, isOptional } of info.scopes.from) {
      if (isOptional || told.has(`${module} ${name}`)) continue;
      told.add(`${module} ${name}`);
      const to = app.find(info.file, module, name);
      if (to && isOutside(module, to.path)) continue;
      if (to) {
        if (!to.name || to.path === info.path || hasName(to.path, name) || isElsewhere(to.path, name)) continue;
        const near = closest(name, namesOf(app.files.get(to.path)));
        report({ rule: 'broken-import', file: info.path, line: lineOf(info, line, name), certainty: 'confirmed', note: `${brief(to.path, 60)} has no "${brief(name)}"${near ? `. There is "${near}"` : ''}`, ...NOT_THERE });
        continue;
      }
      // from .forms import NoteForm, without a forms.py
      const parts = module.replace(/^\.+/, '').split('.').filter(Boolean);
      if (project.incomplete || !/^\.\w/.test(module) || /version|pb2|generated|_build|local/i.test(module)) continue;
      const path = [info.file.dir, ...parts].filter(Boolean).join('/');
      if ([...project.paths].some((p) => p.startsWith(`${path}.`) || p.startsWith(`${path}/`)) || project.isIgnored(`${path}.py`)) continue;
      if (told.has(module)) continue;
      told.add(module);
      report({ rule: 'broken-import', file: info.path, line, certainty: 'confirmed', note: `${brief(path, 60)}.py does not exist`, why: 'The app stops with a ModuleNotFoundError as soon as Python reads this line.' });
    }
  }

  // ---- helpers.send(), where helpers.py has no such function
  function checkAsked(info) {
    const told = new Set();
    for (const { name, attribute, line, to } of info.scopes.asked) {
      const key = `${name}.${attribute}`;
      if (told.has(key)) continue;
      told.add(key);
      const there = app.find(info.file, to.module, to.kind === 'import' ? to.name : null);
      if (!there || isOutside(to.module, there.path) || there.name || there.path === info.path || hasName(there.path, attribute) || isElsewhere(there.path, attribute)) continue;
      // import notes.models makes both "notes" and "notes.models" known.
      if (project.ask(`sets ${attribute}`, (code) => new RegExp(`\\.${plain(attribute)}[ \\t]*=(?!=)|["']${plain(attribute)}["']`).test(code))) continue;
      const near = closest(attribute, namesOf(app.files.get(there.path)));
      report({ rule: 'broken-import', file: info.path, line: lineOf(info, line, name), certainty: 'confirmed', note: `${brief(there.path, 60)} has no "${brief(attribute)}"${near ? `. There is "${near}"` : ''}`, ...NOT_THERE, why: 'The app stops with an AttributeError when it gets here.' });
    }
  }
}
