// Values of forms in Python: form.cleaned_data["name"], serializer.validated_data["name"], form.name.data.
// A visitor typed them. What the field lets through decides whether they can do harm: a number cannot, a text can.
import { plain } from '../text/python-code.js';
import { plainOf } from './words.js';

const HOLDS_NO_TEXT = /^(?:(?:Positive|Negative|Small|Big|Typed|Null|Split)*(?:Integer|Float|Decimal|Boolean|Auto|Date|DateTime|DateTimeLocal|Time|Month|Week|Duration|Choice|MultipleChoice|UUID|Slug|IPAddress|GenericIPAddress|Radio|Select|SelectMultiple|Submit|QuerySelect|QuerySelectMultiple|QuerySelectMultipleCheckbox|IntegerRange|DecimalRange)Field|Model(?:Multiple)?ChoiceField|\w*Related(?:Only)?Field|ForeignKey|ManyToManyField|OneToOneField|RegexField|IPAddressField)$/;
const NAMES_NO_TEXT = /(?:^|_)(?:id|ids|pk|uuid|count|number|amount|price|total|quantity|page|size|limit|year|month|day|date|time|at|from_date|to_date|age|order|weight|is|has|active|enabled|user|owner|space|created_by|project|group|category)$|^(?:is|has|can|show|use|allow|enable|num|max|min)_/;
const LIMITED = /\bchoices\s*=|\b(?:Regexp?|RegexValidator|AnyOf|validate_slug|validate_unicode_slug|FileExtensionValidator|UUID|IPAddress|MacAddress|NumberRange)\b\s*(?:\(|,|\])/;

const VALUES = /^(?:cleaned_data|validated_data|data)$/;

// app: { classNamed, classesBehind } of text/python-app.js.
// Returns formAt(fn, v, steps): the form behind the first steps of a value, as { field, isHarmless(field) }. field: null for all of its values. Null when it is no form.
export function createForms({ classNamed, classesBehind }) {
  const known = new Map(); // Class → field → its type and what else stands there
  return (fn, v, steps) => {
    const own = [v, ...v.steps.slice(0, steps)];
    const at = own.findIndex((x) => VALUES.test(x.name ?? ''));
    if (at < 0) return null;
    const isAlone = own[at].name === 'data' && at > 1; // WTForms: form.name.data
    const holder = own.slice(0, isAlone ? at - 1 : at).map((x) => x.name).join('.');
    const info = fn.own ? fn.info.own : null;
    const classes = !info ? [] : !holder || holder === 'self' ? [fn.own.owner && { info, cls: fn.own.owner }].filter(Boolean) : classesBehind(info, fn.own, holder);
    return {
      field: isAlone ? own[at - 1].name : nameIn(own[at + 1]),
      isHarmless(field) {
        const fields = classes.map((c) => fieldOf(c.info, c.cls, field, 0)).filter(Boolean);
        if (!fields.length) return NAMES_NO_TEXT.test(field);
        return fields.every((f) => HOLDS_NO_TEXT.test(f.type) || LIMITED.test(f.more));
      },
    };
  };

  // name = forms.CharField(max_length=40), in this class, in the ones that it builds on, or in its model
  function fieldOf(info, cls, name, depth) {
    if (!known.has(cls)) known.set(cls, new Map());
    const fields = known.get(cls);
    if (fields.has(name)) return fields.get(name);
    fields.set(name, null);
    const text = info.lines.slice(cls.start + 1, cls.end).map((l) => l.code).join('\n');
    const m = new RegExp(`^[ \\t]*${plain(name)}[ \\t]*(?::[^=\\n]+)?=[ \\t]*(?:\\w+\\.)*(\\w+)[ \\t]*\\(([\\s\\S]{0,400})`, 'm').exec(text);
    let found = m ? { type: m[1], more: m[2].split(/\n[ \t]*\w+[ \t]*(?::[^=\n]+)?=[ \t]*[\w.]+\(/)[0] } : null;
    const model = found || depth > 3 ? null : /^[ \t]*model[ \t]*=[ \t]*([\w.]+)/m.exec(text)?.[1];
    for (const base of found || depth > 3 ? [] : [...cls.bases, model]) {
      const next = base && classNamed(info, base);
      found ??= next && next.cls !== cls ? fieldOf(next.info, next.cls, name, depth + 1) : null;
    }
    fields.set(name, found);
    return found;
  }
}
// ["name"], .get("name"), .pop("name", None)
export function nameIn(step) {
  const arg = (step?.index ?? step?.args)?.[0];
  return arg?.length === 1 && arg[0].kind === 'text' && arg[0].word ? plainOf(arg[0].word) : null;
}
