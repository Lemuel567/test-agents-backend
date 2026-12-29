// Database models in Python, and code that asks them for a field they do not have: Note(titel="…"), Note.objects.filter(name="…").
import { plain } from './python-code.js';
import { closest } from './python-lookups.js';
import { isFlask } from './python-names.js';
import { brief, callsIn, splitArguments } from './reading.js';

const PERSON = 'username first_name last_name email is_staff is_active date_joined password last_login is_superuser groups user_permissions is_authenticated is_anonymous';
const KNOWN = { // What the usual base classes bring along
  'models.Model': '', 'db.Model': '', 'object': '', 'UserMixin': 'is_authenticated is_active is_anonymous get_id', 'AbstractUser': PERSON, 'PermissionsMixin': 'is_superuser groups user_permissions', 'AbstractBaseUser': 'password last_login is_active is_authenticated is_anonymous',
  'DeclarativeBase': '', 'AsyncAttrs': 'awaitable_attrs', 'ABC': '', 'TextChoices': '',
};

/** Everything the app says about its models: modelNamed(info, name) → { name, kind, names, fields, init, hasManager, line, info } or null. */
export function readModels(app, files) {
  const everywhere = new Set(); // Names that a relation puts on the other side
  const known = new Map();
  for (const info of files) for (const l of info.lines) {
    for (const m of l.code.matchAll(/\b(?:backref|related_name|related_query_name|back_populates)\s*=\s*(?:(?:\w+\.)?backref\(\s*)?["']([\w%()]+)["']/g)) everywhere.add(m[1]);
    const made = /^class\s+(\w+)\s*\([^)]*\bModel\b/.exec(l.code)?.[1];
    if (made) everywhere.add(made.toLowerCase()).add(`${made.toLowerCase()}_set`);
  }
  function read(info, cls, seen = new Set()) {
    if (known.has(cls)) return known.get(cls);
    if (seen.has(cls)) return null;
    seen.add(cls);
    const out = { name: cls.name, info, line: cls.line, kind: null, names: new Set(), fields: [], init: null, hasManager: false, isOpen: false };
    for (const written of cls.bases) {
      const base = written.trim();
      if (/^(?:metaclass|table)\s*=/.test(base)) continue;
      const up = app.classNamed(info, base);
      if (up && up.cls !== cls) {
        const more = read(up.info, up.cls, seen);
        if (!more) return null;
        out.kind ??= more.kind;
        out.init ??= more.init;
        out.hasManager ||= more.hasManager;
        out.isOpen ||= more.isOpen;
        for (const n of more.names) out.names.add(n);
        out.fields.push(...more.fields);
        continue;
      }
      const last = base.split('.').at(-1);
      const ready = KNOWN[base] ?? KNOWN[last];
      if (/^(?:models\.Model|AbstractUser|AbstractBaseUser)$/.test(base) || (last === 'Model' && /\bfrom\s+django\.db\.models\s+import\b/.test(info.file.text))) out.kind = 'django';
      else if (/(?:^|\.)Model$/.test(base) || last === 'DeclarativeBase' || isMadeBase(info, base)) out.kind ??= 'alchemy';
      else if (ready === undefined) out.isOpen = true; // From a package: nobody here knows its fields.
      for (const n of ready?.split(' ') ?? []) if (n) out.names.add(n);
    }
    const inner = info.lines[cls.start + 1]?.indent;
    for (const l of info.lines.slice(cls.start + 1, cls.end)) {
      if (l.indent !== inner) continue;
      const m = /^\s*(\w+)\s*(?::\s*([^=]+))?(?:=\s*([\s\S]*))?$/.exec(l.code);
      const name = m && (m[2] || m[3]) ? m[1] : null;
      if (name) {
        out.names.add(name);
        if (/(?:Column|mapped_column|\w*Field|ForeignKey|OneToOneField|relationship)\(/.test(m[3] ?? '') || /\bMapped\[/.test(m[2] ?? '')) out.fields.push(name);
        if (/(?:ForeignKey|OneToOneField)\(/.test(m[3] ?? '')) out.names.add(`${name}_id`);
        if (/Manager\b|\.as_manager\(/.test(m[3] ?? '')) out.hasManager = true;
        if (/^(?:__mapper_args__|query_class)$/.test(name)) out.isOpen = true;
      } else if (/^\s*(?:for|if|with|exec|locals|vars|setattr)\b/.test(l.code)) out.isOpen = true;
    }
    for (const name of cls.methods.keys()) out.names.add(name);
    if (cls.methods.has('__init__')) out.init = cls.methods.get('__init__');
    if (/^(?:__getattr__|__getattribute__|__setattr__)$/m.test([...cls.methods.keys()].join('\n')) || new RegExp(`\\bsetattr\\(\\s*${plain(cls.name)}\\b`).test(info.file.text)) out.isOpen = true;
    if (out.kind) for (const n of ['id', ...(out.kind === 'django' ? ['pk'] : [])]) out.names.add(n);
    known.set(cls, out);
    return out;
  }
  // Base = declarative_base(), Base = automap_base() knows its tables only at runtime
  const isMadeBase = (info, name, depth = 0) => {
    if (!/^[\w.]+$/.test(name) || depth > 4) return false;
    const to = info.imports.get(name);
    if (to) return app.files.has(to.path) && isMadeBase(app.files.get(to.path), to.name ?? name.split('.').at(-1), depth + 1);
    return new RegExp(`^${plain(name)}[ \\t]*(?::[^=\\n]+)?=[ \\t]*(?:\\w+\\.)*declarative_base\\([ \\t]*(?:metadata[ \\t]*=[^()]*(?:\\([^()]*\\))?[^()]*)?\\)`, 'm').test(info.file.text);
  };
  return {
    everywhere,
    modelNamed(info, name) {
      const found = app.classNamed(info, name);
      const model = found && read(found.info, found.cls);
      return model?.kind ? model : null;
    },
  };
}

const NO_FIELD = {
  title: 'The code asks for a field that the database entry does not have', severity: 'high',
  why: 'The model does not know this name. The app stops here with an error, every time.',
  fix: 'Use the name that stands in the model, or add the field there.', example: 'class Note(db.Model):\n    title = db.Column(db.String(100))\n\nNote(title="Milk")',
};
const DJANGO_MANAGER = /^([\w.]+)\.objects\.(create|get|filter|exclude|get_or_create|update_or_create|update|create_user|order_by|values|values_list|only|defer)$/;

export function checkModels({ files, app, report }) {
  const models = readModels(app, files);
  for (const info of files) {
    const told = new Set();
    const tell = (model, name, line, more = {}) => {
      if (told.has(`${model.name} ${name}`)) return;
      told.add(`${model.name} ${name}`);
      const near = closest(name, model.fields);
      const fields = [...new Set(model.fields)];
      report({ rule: 'will-crash', file: info.path, line, certainty: 'confirmed', note: `${model.name} has no field "${brief(name)}"${near ? `. There is "${near}"` : fields.length ? `. It has ${fields.slice(0, 5).map((f) => `"${f}"`).join(', ')}${fields.length > 5 ? ' and others' : ''}` : ''}`, ...NO_FIELD, ...more });
    };
    // Whether the model knows the name. With inFilter, the names of relations and "title__icontains" count as well.
    const knows = (model, name, inFilter = false) => model.names.has(name) || models.everywhere.has(name) || (inFilter && name.includes('__') && !name.startsWith('__') && knows(model, name.split('__')[0]));
    for (const l of info.lines) {
      if (/^\s*(?:class|def|async|from|import|@)\b/.test(l.code)) continue;
      for (const c of callsIn(l.code, /./)) {
        const keys = c.args.map((a) => /^(\w+)\s*=(?!=)/.exec(a)?.[1]).filter(Boolean);
        const strings = c.args.map((a) => /^["']-?([a-zA-Z_]\w*)["']$/.exec(a)?.[1]).filter(Boolean);
        const manager = DJANGO_MANAGER.exec(c.name);
        const byQuery = /^([\w.]+)\.query\.filter_by$/.exec(c.name)?.[1];
        const target = manager?.[1] ?? byQuery ?? (/\.query$|(?:^|\.)select$/.test(c.name) && c.args.length === 1 ? c.args[0] : /^get_(?:object|list)_or_404$/.test(c.name) ? c.args[0] : c.name);
        if (!/^[A-Z][\w.]*$|\.[A-Z]\w*$/.test(target)) continue;
        const model = models.modelNamed(info, target);
        if (!model || model.isOpen) continue;
        if (manager || /_or_404$/.test(c.name)) {
          if (model.kind !== 'django' || model.hasManager) continue;
          const how = manager?.[2] ?? 'get';
          const asked = (/^(?:order_by|values|values_list|only|defer)$/.test(how) ? strings : keys).filter((n) => !/^(?:defaults|create_defaults|flat|named)$/.test(n));
          const wrong = asked.find((n) => !knows(model, n, !/^(?:create|update|create_user)$/.test(how)));
          if (wrong) tell(model, wrong.split('__')[0], l.line);
        } else if (target !== c.name) { // db.session.query(Note).filter_by(…), Note.query.filter_by(…)
          const next = byQuery ? c : /^\s*\.filter_by\(/.test(l.code.slice(c.end)) ? callsIn(l.code.slice(c.end), /filter_by$/)[0] : null;
          const wrong = next?.args.map((a) => /^(\w+)\s*=(?!=)/.exec(a)?.[1]).find((n) => n && !knows(model, n));
          if (wrong && model.kind === 'alchemy') tell(model, wrong, l.line);
        } else if (c.name === target) {
          const own = model.init ? model.init.params.map((p) => /^\*{0,2}(\w+)/.exec(p)?.[1]) : null;
          if (model.init?.params.some((p) => p.startsWith('**'))) continue;
          const wrong = keys.find((n) => (own ? !own.includes(n) : !knows(model, n)));
          if (wrong) tell(model, wrong, l.line, own && model.names.has(wrong) ? { why: `${model.name} has its own __init__(), and that does not take this name. The app stops here with an error, every time.` } : {});
        }
      }
    }
    checkMeta(info, models, tell, knows, app);
  }
}

// class NoteForm(ModelForm): class Meta: model = Note, fields = ["titel"], and the same in ready-made views
function checkMeta(info, { modelNamed }, tell, knows, app) {
  if (!/\bdjango\b/.test(info.file.text)) return;
  for (const cls of info.classes) {
    const inner = info.lines[cls.start + 1]?.indent;
    const body = info.lines.slice(cls.start + 1, cls.end).filter((l) => l.indent === inner);
    const value = (key) => body.map((l) => ({ line: l.line, m: new RegExp(`^\\s*${key}\\s*=\\s*([\\s\\S]+)$`).exec(l.code)?.[1].trim() })).find((x) => x.m);
    const listed = value('fields');
    const model = value('model') && modelNamed(info, value('model').m);
    if (!listed || !model || model.isOpen || model.kind !== 'django' || !/^[[(]/.test(listed.m)) continue;
    const outer = cls.name === 'Meta' ? info.classes.find((c) => c.start < cls.start && c.end >= cls.end && c !== cls) : cls;
    if (!outer) continue;
    const isForm = outer.bases.some((b) => /ModelForm$/.test(b)) || (cls !== outer ? false : outer.bases.some((b) => /(?:CreateView|UpdateView)$/.test(b)));
    if (!isForm || outer.bases.some((b) => app.classNamed(info, b))) continue; // A serializer may add fields of its own.
    const own = new Set(info.lines.slice(outer.start + 1, outer.end).map((l) => /^\s*(\w+)\s*=/.exec(l.code)?.[1]).filter(Boolean));
    const wrong = splitArguments(listed.m.slice(1, -1)).map((x) => /^\s*["'](\w+)["']\s*$/.exec(x)?.[1]).find((n) => n && !own.has(n) && !knows(model, n));
    if (wrong) tell(model, wrong, listed.line);
  }
}

// ---- session["cart"] = …, although the app has no secret key
const HAS_KEY = /secret_?key/i;
export function checkSession({ project, files, report }) {
  const flask = files.filter(isFlask);
  if (!flask.some((i) => /=\s*(?:\w+\.)?(?:Flask|Quart)\(/.test(i.file.text)) || project.incomplete) return;
  if (project.all.some((f) => !f.isTest && f.text.length < 400_000 && !/^(?:html|css|docs|lock)$/.test(f.lang) && HAS_KEY.test(f.text))) return;
  if (project.ask('gets its settings from outside', (code) => /\bfrom_(?:envvar|prefixed_env)\(|\bflask_session\b|\bdynaconf\b|\bsession_interface\b/i.test(code))) return;
  for (const info of flask) for (const l of info.lines) {
    const m = /(?<![\w.])session\[[^\]]*\]\s*(?:[-+]?=)(?!=)|(?<![\w.])(flash|login_user)\(/.exec(l.bare);
    if (!m || /^\s*(?:def|from|import)\b/.test(l.bare)) continue;
    return void report({
      rule: 'will-crash', file: info.path, line: l.line, certainty: 'confirmed', note: `${m[1] ? `${m[1]}()` : 'session'} needs a secret key, and the app sets none`,
      title: 'The session does not work without a secret key', severity: 'high', why: 'Flask signs what it keeps in the session, and needs a key for that. Without one, it stops with "The session is unavailable because no secret key was set".',
      fix: 'Set a long random key. Keep it out of the code.', example: 'app.config["SECRET_KEY"] = os.environ["SECRET_KEY"]',
    });
  }
}
