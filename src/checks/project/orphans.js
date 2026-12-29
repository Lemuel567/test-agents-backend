// What stays behind when a record is deleted: the questions of a deleted exam, the orders of a deleted customer.
import { key, singular, tablesIn } from './tables.js';
import { queriesIn } from './queries.js';

const DELETES = /\b([A-Z]\w*)\.(findByIdAndDelete|findOneAndDelete|deleteOne|findByIdAndRemove)\(/g;
// What people leave behind on purpose, or what is only a note about the past
const KEPT = /log|history|audit|event|metric|stat|visit|view|session|token|archive|backup|payment|invoice|transaction|receipt/i;

export default {
  id: 'records',
  surface: 'What happens to other records when one is deleted',
  fields: ['reliability'],
  notApplicable: 'The app has no database models or tables that point to each other.',
  applies: (project) => /\bref\s*:\s*['"]/.test(project.codeText) || tablesIn(project).some((t) => t.isSql),

  async run({ project, report, cannot }) {
    if (project.incomplete) return cannot?.('The app is too large to read all of it');
    findMongoose(project, report);
    findSql(project, report);
  },
};

function findMongoose(project, report) {
  if (!/\bmongoose\b/.test(project.codeText)) return;
  const code = project.codeText;
  const models = new Map(); // name → { path, points: [{ to, field }] }
  for (const file of project.files) {
    if (file.isTest || file.isExample || !/^(?:javascript|typescript)$/.test(file.lang)) continue;
    const names = new Set([...file.text.matchAll(/\bmodel(?:<[^()\n]{1,120}>)?\(\s*['"](\w+)['"]\s*,/g)].map((m) => m[1]));
    if (names.size !== 1) continue; // Several models in one file: nobody knows which field belongs to which.
    const [name] = names;
    const points = [];
    for (const m of file.text.matchAll(/\b(\w+)\s*:\s*(\[?)\s*\{([^{}]*\bref\s*:\s*['"](\w+)['"][^{}]*)\}/g)) if (!m[2]) points.push({ field: m[1], to: m[4], isNeeded: /\brequired\s*:\s*(?:true|\[)/.test(m[3]) });
    models.set(name, { path: file.path, points });
  }
  if (models.size < 2) return;
  for (const [parent] of models) {
    const children = [...models].flatMap(([name, m]) => (name === parent || KEPT.test(name) ? [] : m.points.filter((p) => p.to === parent && p.isNeeded).map((p) => ({ name, field: p.field }))));
    if (!children.length) continue;
    // Somewhere the app thinks of them: a step before or after deleting, or a helper
    const hooked = new RegExp(`\\.(?:pre|post)\\(\\s*(?:\\[[^\\]]*)?['"/](?:\\^?find\\w*(?:Delete|Remove)|delete\\w*|remove)`).test(code);
    if (hooked) continue;
    const left = children.filter((c) => !new RegExp(`\\b${c.name}\\.(?:deleteMany|remove|updateMany|bulkWrite)\\(|\\b${c.name}\\.(?:exists|countDocuments|findOne|find)\\(\\s*\\{\\s*['"]?${c.field}\\b[^]{0,400}?(?:status\\(4\\d\\d|\\bthrow\\b)`).test(code));
    if (!left.length) continue;
    for (const file of project.files) {
      if (file.isTest || file.isExample || !/^(?:javascript|typescript)$/.test(file.lang)) continue;
      const m = [...file.text.matchAll(DELETES)].find((x) => x[1] === parent && !/^\s*(?:\/\/|\*)/.test(file.lines[file.lineAt(x.index) - 1] ?? '') && !asksMore(file.text.slice(x.index + x[0].length, x.index + x[0].length + 200)));
      if (!m) continue;
      const names = [...new Set(left.map((c) => c.name))];
      report({ rule: 'orphaned-data', file: file.path, line: file.lineAt(m.index), certainty: 'likely', note: `${names.slice(0, 3).map((n) => `"${n}"`).join(' and ')} still ${names.length === 1 ? 'points' : 'point'} to the deleted "${parent}"` });
      break;
    }
  }
}

// Book.findOneAndDelete({ _id: id, issued: 0 }) only deletes what nothing belongs to any more.
function asksMore(rest) {
  const filter = /^\s*\{([^{}]*)\}/.exec(rest)?.[1];
  return filter ? filter.split(',').some((p) => { const name = /^\s*['"]?(\w+)/.exec(p)?.[1]; return name && !/^_?id$|user|owner|author|creat|student|teacher|account|customer|slug/i.test(name); }) : false;
}

// Tables without a foreign key: DELETE FROM exams WHERE id = ?, while questions.exam_id stays
function findSql(project, report) {
  if (!project.files.some((f) => f.lang === 'php' && !f.isTest)) return;
  const tables = tablesIn(project).filter((t) => t.isSql && !t.isUnclear);
  if (tables.length < 2) return;
  const cleared = new Set();
  const deletes = [];
  for (const file of project.files) {
    if (file.isTest || file.isExample || file.lang !== 'php') continue;
    for (const { text, line } of queriesIn(file)) {
      const m = /^\s*delete\s+(?:\w+\s*(?:,\s*\w+\s*)*)?from\s+[`"]?(\w+)[`"]?\s+[^;]*?\bwhere\s+(?:\w+\.)?[`"]?(\w+)/i.exec(text) ?? /^\s*update\s+[`"]?(\w+)[`"]?\s+set\s+[^;]*?\bwhere\s+[`"]?(\w+)/i.exec(text);
      if (!m) continue;
      cleared.add(`${key(m[1])}.${key(m[2])}`);
      if (/^\s*delete/i.test(text)) deletes.push({ table: m[1], column: m[2], file: file.path, line });
    }
  }
  const told = new Set();
  for (const d of deletes) {
    const parent = tables.find((t) => key(t.name) === key(d.table));
    if (!parent || told.has(parent.name)) continue;
    const id = parent.columns.get(key(d.column));
    if (!id || !(id.unique || /^(?:id|\w+id)$/.test(key(id.name)))) continue;
    const left = [];
    for (const t of tables) {
      if (t === parent || KEPT.test(t.name)) continue;
      for (const c of t.columns.values()) {
        if (c.isBound || !new RegExp(`^${singular(parent.name)}s?_?id$`, 'i').test(c.name.replace(/_/g, '').replace(/id$/i, 'id'))) continue;
        if (!cleared.has(`${key(t.name)}.${key(c.name)}`)) left.push(`"${t.name}.${c.name}"`);
      }
    }
    if (!left.length) continue;
    told.add(parent.name);
    report({ rule: 'orphaned-data', file: d.file, line: d.line, certainty: 'likely', note: `${left.slice(0, 3).join(' and ')} still ${left.length === 1 ? 'points' : 'point'} to the deleted entry in "${parent.name}"`, example: 'ALTER TABLE questions\n  ADD FOREIGN KEY (exam_id) REFERENCES exams (id) ON DELETE CASCADE;' });
  }
}
