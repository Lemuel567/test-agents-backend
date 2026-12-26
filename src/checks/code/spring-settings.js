// Lists of addresses that a Spring app keeps in its settings: secure.ignored.urls → ['/login', '/css/**']
import { parseAllDocuments } from 'yaml';
import { settingsOf } from '../project/framework-settings.js';
import { noteText } from './notes.js';

const isSettings = (f) => /^application([-.][\w-]+)?\.(?:properties|ya?ml)$/i.test(f.name) && !f.isTest;
const plain = (key) => key.toLowerCase().replace(/[-_]/g, '');
const parts = (text) => String(text).split(',').map((x) => x.trim()).filter(Boolean);

function fromYaml(text, names) {
  let docs = [];
  try {
    docs = parseAllDocuments(text).map((d) => d.toJS({ maxAliasCount: 20 }));
  } catch { /* A file with a mistake holds no list. */ }
  // In YAML, a name can also stand for several steps: "secure.ignored": { urls: […] }
  const at = (value, rest) => {
    if (!rest.length) return value;
    if (!value || typeof value !== 'object') return undefined;
    for (const [key, next] of Object.entries(value)) {
      const own = plain(key).split('.');
      const found = own.every((x, i) => x === rest[i]) ? at(next, rest.slice(own.length)) : undefined;
      if (found !== undefined) return found;
    }
    return undefined;
  };
  return docs.map((d) => at(d, names)).filter((v) => v !== undefined && v !== null).flatMap((v) => (Array.isArray(v) ? v.flatMap(parts) : typeof v === 'object' ? Object.values(v).flat().flatMap(parts) : parts(v)));
}

/** The texts of a list in the settings, or null when no file has it. */
export function listInSettings(project, key, isOwn = () => true) {
  const name = plain(key);
  const out = [];
  for (const f of project.all.filter((x) => isSettings(x) && isOwn(x.path))) {
    if (/\.properties$/i.test(f.name)) out.push(...settingsOf(f).filter((s) => plain(s.key).replace(/\[\d+\]$/, '') === name).flatMap((s) => parts(s.value)));
    else out.push(...fromYaml(f.text, name.split('.')));
  }
  return out.length ? out : null;
}

// What the code calls it → the list in the settings. code: the text of openUrls.getUrls(), of openPages, or of a name in for (String url : …)
export function settingsList(app, project, info, s, code, isOwn) {
  let expr = code.trim();
  const fn = info.functions.find((f) => s.index >= f.from && s.index < f.to);
  if (/^\w+$/.test(expr)) {
    const around = info.text.slice(info.statements[fn?.from ?? 0]?.start ?? 0, s.end);
    const loop = [...around.matchAll(new RegExp(`(?:\\bfor\\s*\\([^:;(){}]{0,80}\\b${expr}\\s*:\\s*|\\b${expr}\\s*=\\s*)([^;{}]{1,200}?)(?:\\)\\s*\\{|\\)\\s*\\n|;)`, 'g'))].at(-1);
    if (loop) expr = loop[1].trim();
  }
  const own = /^(?:this\.)?(\w+)$/.exec(expr)?.[1];
  const getter = /\b(?:get|is)?([A-Z]\w*|\w+)\s*(?:\(\s*\))?(?:\s*\.\s*(?:toArray|stream)\b.*)?$/s.exec(expr.replace(/\s*\.\s*(?:toArray|stream)\s*\(.*$/s, ''))?.[1];
  const names = [own, getter && getter[0].toLowerCase() + getter.slice(1)].filter(Boolean);
  for (const i of app.infos) for (const cls of i.classes) {
    const note = cls.notes.find((n) => n.name === 'ConfigurationProperties');
    if (!note && i !== info) continue;
    for (const name of names) {
      const field = cls.fields.get(name);
      if (!field) continue;
      const value = field.notes.find((n) => n.name === 'Value');
      const key = value ? /\$\{([\w.-]+)/.exec(noteText(value))?.[1] : note ? `${/['"]([\w.-]+)['"]/.exec(noteText(note))?.[1] ?? ''}.${name}`.replace(/^\./, '') : null;
      const list = key && listInSettings(project, key, isOwn);
      if (list) return list;
    }
  }
  return null;
}
