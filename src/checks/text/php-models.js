// Which fields a whole form can fill in. A model of Laravel only takes what is in $fillable, and without any list it takes nothing.
import { withoutComments } from './reading.js';

const CLASS = /\bclass\s+(\w+)(?:\s+extends\s+\\?(?:\w+\\)*(\w+))?/g;
const IS_MODEL = /\$(?:fillable|guarded)\b|extends\s+\\?(?:\w+\\)*(?:Model|Authenticatable|Pivot)\b/;
const POWER = /^(?:is_?)?(?:admin|super_?admin|super_?user|staff|moderator)$|^(?:balance|credits?|wallet)$/i;
// What somebody may do. In a group or a role itself this is an ordinary field.
const RIGHTS = /^(?:user_?)?(?:roles?|role_?id|permissions?)$/i;
const PERSON = /user|account|member|customer|client|person|people|profile|admin|employee|student|teacher|author|player|patient|doctor/i;

// The names in protected $fillable = ['name', 'price'];
function listOf(name, body) {
  const value = new RegExp(`\\$${name}\\s*=\\s*([^;]{0,6000});`).exec(body)?.[1];
  return value === undefined ? null : [...value.matchAll(/['"]([^'"]+)['"]/g)].map((m) => m[1]);
}

// Name of the class → { parent, fields } with the fields that it takes, or { parent, open } with the few that it does not take
const modelsOf = (project) => project.ask('models of Laravel', () => {
  const models = new Map();
  for (const file of project.files) {
    if (file.lang !== 'php' || file.isTest || !IS_MODEL.test(file.text)) continue;
    const text = withoutComments(file.text, 'php');
    const classes = [...text.matchAll(CLASS)];
    classes.forEach((m, i) => {
      const body = text.slice(m.index, classes[i + 1]?.index);
      const fields = listOf('fillable', body);
      const kept = listOf('guarded', body);
      models.set(m[1], { parent: m[2], fields, open: !fields && kept && !kept.includes('*') ? kept : null });
    });
  }
  return models;
});

// The lists can also be in the class that a model is made from.
function modelNamed(name, models) {
  let model = models.get(name);
  for (let n = 0; n < 6 && model && !model.fields && !model.open && models.has(model.parent); n++) model = models.get(model.parent);
  return model;
}

const inCamelCase = (name) => name.replace(/(?:^|_)(\w)/g, (_, c) => c.toUpperCase());

// Item::create(…), $item->fill(…) after $item = new Item, and $request->user()->update(…)
function nameOf(call, before, earlier) {
  const own = /(?:^|\\)([A-Z]\w*)::/.exec(call) ?? /(?:^|[^\w\\])([A-Z]\w*)::(?:query|where\w*|find\w*|first\w*|latest|with|make)\([^;]*$/.exec(before);
  if (own) return own[1];
  if (/\buser\(\)\s*(?:->)?$/.test(before) || /\buser\(\)->\w+$/.test(call)) return 'User';
  const variable = /^\$(\w+)->\w+$/.exec(call)?.[1];
  // $this->items->update($item, …), $this->itemRepository->update(…)
  const store = /^\$this->(\w+?)(?:Repo|Repository|Service|Manager|Store|Model|s)?->\w+$/.exec(call)?.[1];
  if (store) return inCamelCase(store);
  if (!variable || variable === 'this') return null;
  const set = new RegExp(`\\$${variable}\\s*=\\s*(?:new\\s+)?\\\\?(?:\\w+\\\\)*([A-Z]\\w*)|\\\\?(?:\\w+\\\\)*([A-Z]\\w*)\\s+\\$${variable}\\b`, 'g');
  const found = [...earlier.matchAll(set)].at(-1);
  return found?.[1] ?? found?.[2] ?? inCamelCase(variable);
}

/**
 * What a whole form does in this call: null when the model only takes harmless fields, or { certainty, note }.
 * call: Item::create, before: the statement up to there, earlier: the statements before it
 */
export function wholeFormInto(project, call, before, earlier) {
  const whole = { certainty: 'likely', note: 'The whole request is passed on' };
  if (/(?:insert|force\w+)$/.test(call)) return whole; // They do not ask the model.
  const models = modelsOf(project);
  if (!models.size) return whole;
  const name = nameOf(call, before, earlier);
  const model = name && modelNamed(name, models);
  if (!model) return [...models.values()].some((m) => m.open) ? { ...whole, certainty: 'potential' } : null;
  if (model.open) return { ...whole, note: `${whole.note}, and ${name} takes every field${model.open.length ? ` but ${model.open.slice(0, 3).map((f) => `"${f}"`).join(', ')}` : ''}` };
  const power = model.fields?.find((f) => POWER.test(f) || (RIGHTS.test(f) && PERSON.test(name)));
  return power ? { ...whole, note: `${whole.note}, and "${power}" is in $fillable of ${name}` } : null;
}

const WHOLE = String.raw`\w*\([^;]{0,120}?(?:request(?:\(\))?->(?:all|input|post)\(\)|Input::all\(\)|Request::all\(\)|\$_POST\b(?!\[))`;

/** Whether the app puts whole forms into the model that this file holds: Item::create($request->all()), $item->fill($request->all()) */
export function passesWholeForms(project, code) {
  const name = /\bclass\s+(\w+)/.exec(code)?.[1];
  if (!name) return false;
  const variable = name[0].toLowerCase() + name.slice(1);
  return project.ask(`whole forms ${name}`, (text) => new RegExp(String.raw`(?:\b${name}::|\$${variable}->)(?:\w+\([^;]{0,60}?\)->)?(?:create|fill|update|make)${WHOLE}`, 'i').test(text));
}
