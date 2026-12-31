// What a page of Jinja or Django needs from the code that shows it: {{ user.name }}, {% for book in books %}
const PART = /\{\{-?([^]*?)-?\}\}|\{%[-+]?\s*(\w+)([^]*?)[-+]?%\}/g;
const WORDS = new Set('and or not in is if else elif true false none True False None loop forloop recursive self super caller varargs kwargs block only as by reversed with without context ignore missing'.split(' '));
// Tags that never put a new value into the page. Any other one may, unless it says "as".
const PLAIN_TAG = /^(?:end\w+|else|elif|elseif|empty|url|static|load|csrf_token|trans|translate|plural|cycle|resetcycle|firstof|now|lorem|spaceless|autoescape|filter|widthratio|ifchanged|templatetag|debug|do|break|continue|extends|include|crispy|bootstrap\w*|render_field|render_form|provider_login_url|get_static_prefix|get_media_prefix|verbatim|raw|comment|pluralize|trimmed|tailwind_css|django_htmx_script|vite_\w+|render_bundle|webpack_\w+|compress|cache|thumbnail|avatar\w*|language)$/;

// Texts stand for themselves. What is in them asks for nothing.
const quiet = (code) => code.replace(/"(?:[^"\\]|\\[^])*"|'(?:[^'\\]|\\[^])*'/g, (m) => `"${' '.repeat(m.length - 2)}"`);

// The names of an expression: [{ name, index, breaks }]. breaks: Jinja stops with an error when this name is missing, as in user.name
function namesIn(code) {
  const out = [];
  for (const m of quiet(code).matchAll(/(?<![\w.]|\|\s{0,4}|\bis\s{1,4}|\bis\s{1,4}not\s{1,4})[A-Za-z_]\w*/g)) {
    const after = code.slice(m.index + m[0].length);
    if (WORDS.has(m[0]) || /^\s*=(?!=)/.test(after)) continue;
    out.push({ name: m[0], index: m.index, breaks: /^\s*[.[(]/.test(after) });
  }
  return out;
}
// {{ name|default("you") }}, {{ name or "you" }}, {{ name if name else "you" }}, {{ name is defined }}: it knows that the name may be missing.
const isAsked = (code, name) => new RegExp(`(?<![\\w.])${name}\\b\\s*(?:\\|\\s*(?:default|default_if_none|d|safe\\s*\\|\\s*default)\\b|\\bor\\b|\\bis\\s+(?:not\\s+)?(?:defined|undefined|none|None)\\b)|\\bif\\s+[^]*(?<![\\w.])${name}\\b(?!\\s*[.[(])`).test(quiet(code));

/** What a plain value of Python or a template stands for: { value }, or null when only the running app knows it. Empty lists count as false, like an empty text. */
export function constant(code) {
  const c = code.trim();
  if (/^(?:\[\s*\]|\{\s*\}|\(\s*\))$/.test(c)) return { value: '' };
  const m = /^(?:(["'])([^"'\\]*)\1|(\d+(?:\.\d+)?)|([Tt]rue)|([Ff]alse)|([Nn]one))$/.exec(c);
  return m ? { value: m[2] ?? (m[3] ? Number(m[3]) : m[4] ? true : m[5] ? false : null) } : null;
}

// {% if not error %}, {% if mode == "new" and user %}: true, false, or null when only the running app knows it
function isTrue(test, valueOf) {
  const bare = quiet(test);
  for (const [word, wins] of [['or', true], ['and', false]]) {
    const cuts = [...bare.matchAll(new RegExp(`\\b${word}\\b`, 'g'))];
    if (!cuts.length) continue;
    if (/[()]/.test(bare)) return null;
    const answers = [0, ...cuts.map((c) => c.index + word.length)].map((from, i) => isTrue(test.slice(from, cuts[i]?.index), valueOf));
    return answers.includes(wins) ? wins : answers.includes(null) ? null : !wins;
  }
  const [all, not, name, sign, other] = /^\s*(not\s+)?(\w+)\s*(?:(==|!=|\bis\s+not\b|\bis\b)\s*(\S[^]*?))?\s*$/.exec(test) ?? [];
  const has = all ? constant(name) ?? valueOf(name) : null;
  const to = sign ? constant(other) : null;
  if (!has || (sign && !to)) return null;
  const answer = sign ? (has.value === to.value) !== /!|not/.test(sign) : Boolean(has.value);
  return not ? !answer : answer;
}

/** Whether the page gets as far as this need: true, false, or null when only the running app knows it. valueOf(name): { value } or null */
export function isReached({ name, when }, valueOf) {
  const asksForIt = new RegExp(`(?<![\\w.])${name}\\b`); // {% if post %}{{ post.title }}: this name is what is looked for.
  let answer = true;
  for (const { before, test } of when) {
    for (const [t, wanted] of [...before.map((b) => [b, false]), ...(test === null ? [] : [[test, true]])]) {
      const is = asksForIt.test(quiet(t)) ? null : isTrue(t, valueOf);
      if (is === !wanted) return false;
      if (is === null) answer = null;
    }
  }
  return answer;
}

/**
 * What one page needs. code: without its notes and without {% raw %}
 *   needs: [{ name, index, breaks, isList, isLink, blocks, when }] in the order of the page. isLink: in {% url %}. blocks: the {% block %}s around it
 *     when: the {% if %}s around it: [{ before, test }]. before: the questions whose answer was no. test: the one with the answer yes, or null for {% else %}
 *   made: names that the page makes itself, asked: names of which it knows that they may be missing
 *   blocks: Set of the blocks that it fills without keeping what was there, includes: [{ name, index, local, blocks, when }], parent, isOpen: a tag may bring values that nobody sees
 */
export function readNeeds(code, { isDjango = false } = {}) {
  const page = { needs: [], made: new Set(), asked: new Set(), blocks: new Set(), includes: [], parent: null, isOpen: false };
  const stack = [];
  const local = () => new Set(stack.flatMap((s) => [...s.names]));
  const open = (kind, names = [], more = {}) => stack.push({ kind, names, ...more });
  const close = (kind) => { const at = stack.findLastIndex((s) => s.kind === kind); if (at >= 0) stack.length = at; };
  const around = () => ({
    blocks: stack.filter((s) => s.kind === 'block').map((s) => s.block),
    when: stack.filter((s) => s.kind === 'if').map((s) => ({ before: s.isElse ? [...s.tests] : s.tests.slice(0, -1), test: s.isElse ? null : s.tests.at(-1) })),
  });
  const use = (text, index, { isList = false, isLink = false } = {}) => {
    const known = local();
    if (stack.some((s) => s.kind === 'macro')) return;
    for (const n of namesIn(text)) {
      if (known.has(n.name)) continue;
      if (isAsked(text, n.name)) page.asked.add(n.name);
      else page.needs.push({ ...n, index: index + n.index, isList, isLink, ...around() });
    }
  };
  for (const m of code.matchAll(PART)) {
    const index = m.index;
    if (m[1] !== undefined) {
      if (/\bsuper\s*\(|\bblock\.super\b/.test(m[1])) { const at = stack.findLast((s) => s.kind === 'block'); if (at) at.keeps = true; }
      use(m[1], index + m[0].indexOf(m[1]));
      continue;
    }
    const [all, , word, rest] = m;
    const at = index + all.indexOf(rest, all.indexOf(word) + word.length);
    const as = /\bas\s+(\w+)\s*$/.exec(rest)?.[1];
    if (word === 'for') {
      const [, names, list] = /^\s*([^]*?)\s+in\s+([^]*)$/.exec(rest) ?? [];
      if (!names) continue;
      use(list.replace(/\s+if\s[^]*$|\brecursive\s*$|\breversed\s*$/, ''), at + rest.indexOf(list, names.length), { isList: true });
      open('for', [...names.matchAll(/\w+/g)].map((x) => x[0]));
    } else if (word === 'endfor') close('for');
    else if (word === 'else') {
      if (stack.at(-1)?.kind === 'if') stack.at(-1).isElse = true;
    } else if (word === 'endif' || word === 'endifequal' || word === 'endifnotequal') close('if');
    else if (word === 'if' || word === 'elif' || word === 'ifequal' || word === 'ifnotequal') {
      const known = local();
      const last = word === 'elif' ? stack.findLast((s) => s.kind === 'if') : null;
      if (last) last.isElse = true; // Its question is only asked when the answer to those before was no.
      const at0 = around();
      const names = namesIn(rest);
      const bare = new Set(names.filter((n) => !n.breaks || isAsked(rest, n.name)).map((n) => n.name));
      // {% if user.is_admin %} is only a question about the user when the page is one of Django. Jinja stops there.
      for (const n of names) {
        if (known.has(n.name)) continue;
        if (isDjango || bare.has(n.name)) page.asked.add(n.name);
        const isNeeded = isDjango ? n.breaks : !bare.has(n.name);
        if (isNeeded && !stack.some((s) => s.kind === 'macro')) page.needs.push({ ...n, index: at + n.index, isList: false, isQuestion: true, ...at0 });
      }
      const test = /^(?:el)?if$/.test(word) && !names.some((n) => known.has(n.name)) ? rest : '?'; // "?" has no answer here.
      if (last) Object.assign(last, { isElse: false, tests: [...last.tests, test] });
      else open('if', [], { tests: [test], isElse: false });
    } else if (word === 'set') {
      const [, names, value] = /^\s*([\w\s,.]+?)\s*(?:=([^]*))?$/.exec(rest) ?? [];
      if (value) use(value, at + rest.indexOf(value));
      for (const x of (names ?? '').matchAll(/(?<![\w.])\w+/g)) page.made.add(x[0]);
    } else if (word === 'with' || word === 'blocktrans' || word === 'blocktranslate') {
      const names = [...quiet(rest).matchAll(/(?<![\w.])(\w+)\s*=(?!=)/g)].map((x) => x[1]);
      if (word === 'with') use(rest.replace(/\bas\s+\w+\s*$/, ''), at);
      open(word === 'with' ? 'with' : 'trans', [...names, ...(as ? [as] : []), ...(word === 'with' ? [] : ['count'])]);
    } else if (word === 'endwith') close('with');
    else if (word === 'endblocktrans' || word === 'endblocktranslate') close('trans');
    else if (word === 'macro') {
      page.made.add(/^\s*(\w+)/.exec(rest)?.[1] ?? '');
      open('macro');
    } else if (word === 'endmacro') close('macro');
    else if (word === 'call') {
      open('call', [...(/^\s*\(([^)]*)\)/.exec(rest)?.[1] ?? '').matchAll(/\w+/g)].map((x) => x[0]));
    } else if (word === 'endcall') close('call');
    else if (word === 'import' || word === 'from') {
      const [, names] = word === 'import' ? [null, as ?? ''] : /\bimport\s+([^]*)$/.exec(rest) ?? [];
      for (const part of (names ?? '').split(',')) page.made.add(/\bas\s+(\w+)/.exec(part)?.[1] ?? /\w+/.exec(part)?.[0] ?? '');
    } else if (word === 'block') open('block', [], { block: /\w+/.exec(rest)?.[0] });
    else if (word === 'endblock') {
      const own = stack.findLast((s) => s.kind === 'block');
      if (own && !own.keeps) page.blocks.add(own.block);
      close('block');
    } else if (word === 'extends') page.parent = /^\s*(["'])([^"'\n]+)\1\s*$/.exec(rest)?.[2] ?? '?';
    else if (word === 'include') {
      const name = /^\s*(["'])([^"'\n]+)\1/.exec(rest)?.[2];
      if (name && !/\b(?:without\s+context|only)\s*$/.test(rest)) page.includes.push({ name, index, local: new Set([...local(), ...[...quiet(rest).matchAll(/(\w+)\s*=(?!=)/g)].map((x) => x[1])]), ...around() });
    } else if (word === 'regroup') {
      if (as) page.made.add(as);
      use(/^\s*\S+/.exec(rest)?.[0] ?? '', at);
    } else if (word === 'url') { // {% url 'note' note.pk %}: Django finds no address for an empty value.
      if (!as) use(rest, at, { isLink: true });
      else page.made.add(as);
    } else if (as) page.made.add(as);
    else if (!PLAIN_TAG.test(word)) page.isOpen = true;
  }
  page.made.delete('');
  return page;
}
