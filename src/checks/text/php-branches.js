// The ways that PHP code can take: "if … else", "switch", loops and functions without a name.
// What a variable holds afterwards can come from each of them, and a check counts for the value that was there, not for its name.
import { assignmentIn, leadOf, listIn } from './php-code.js';
import { checksIn, onlyOthersIn } from './php-sources.js';
import { callsIn, closing } from './reading.js';

const LEAVES = /\s*(?:(break|continue)\b|(?:return|exit|die|throw|goto)\b|(?:redirect|abort|show_404|show_error|wp_die|wp_send_json\w*)\s*\()/iy;

/** Whether nothing more happens on this way after a statement: "break", "exit", … or null */
export function leavesBy(s) {
  LEAVES.lastIndex = leadOf(s).at;
  const m = LEAVES.exec(s.bare);
  return m && (m[1]?.toLowerCase() ?? 'leave');
}

/**
 * Follows the ways through the statements of one function or file. save() gives a copy of what is known, load(copy) goes back to it,
 * and join([copies]) puts together what can be true after each of the ways. Call before() and after() for every statement.
 */
export function createBranches(list, { save, load, join }) {
  const open = [];
  let hasLeft = false;

  const begin = (kind, s, i, more) => {
    open.push({ kind, level: s.level, at: i, before: save(), ends: [], hadLeft: hasLeft, hasElse: false, isColon: false, isSingle: false, ...more });
    hasLeft = false;
  };
  const goesOn = (block, i) => {
    if (block.kind !== 'if') return false;
    let k = i + 1;
    while (list[k]?.bare === ';') k++;
    return list[k]?.level === block.level && /^else/.test(leadOf(list[k]).word ?? '');
  };
  // One way of the innermost block is over. The next one begins with what was known before the block.
  const end = (i) => {
    const block = open.at(-1);
    if (!hasLeft) block.ends.push(save());
    if (goesOn(block, i)) {
      load(block.before);
      hasLeft = false;
      return;
    }
    open.pop();
    const ways = block.hasElse || (block.kind === 'catch' && block.hadLeft) ? block.ends : [...block.ends, block.before];
    if (block.kind === 'closure' || !ways.length) load(block.before);
    else load(ways.length > 1 ? join(ways) : ways[0]);
    hasLeft = block.kind === 'closure' ? block.hadLeft : !ways.length || (block.hadLeft && block.kind !== 'catch');
  };

  return {
    before(s, i, isClosure) {
      const top = open.at(-1);
      const isMine = top?.level === s.level;
      if (s.code === '}') {
        if (isMine && !top.isColon) end(i);
        return;
      }
      const lead = leadOf(s);
      if (lead.isLabel) {
        const block = open.findLast((b) => b.kind === 'switch');
        if (block) {
          load(hasLeft ? block.before : join([save(), block.before]));
          hasLeft = false;
          block.hasElse ||= lead.isDefault;
        }
      }
      const { word, isColon } = lead;
      if (!word) {
        if (isClosure) begin('closure', s, i);
        return;
      }
      if (word.startsWith('end')) {
        if (isMine && top.isColon) end(i);
        return;
      }
      const isSingle = !isColon && s.end !== '{';
      if (!word.startsWith('else')) {
        begin(word === 'if' || word === 'switch' || word === 'catch' ? word : 'loop', s, i, { isColon, isSingle });
        return;
      }
      if (!isMine || top.kind !== 'if') begin('if', s, i, { isColon, isSingle }); // Its "if" was not seen.
      else {
        if (top.isColon) {
          if (!hasLeft) top.ends.push(save());
          load(top.before);
          hasLeft = false;
        }
        Object.assign(top, { at: i, isColon, isSingle });
      }
      if (word === 'else') open.at(-1).hasElse = true;
    },
    after(s, i) {
      const by = s.code === '}' ? null : leavesBy(s);
      if (by) {
        const around = by === 'leave' || hasLeft ? null : open.findLast((b) => b.kind === 'switch' || b.kind === 'loop');
        around?.ends.push(save());
        hasLeft = true;
      }
      const top = open.at(-1);
      if (top?.isSingle && top.at === i) end(i);
    },
  };
}

const QUICK = /in_array|array_key_exists|is_numeric|is_int|ctype_|str_starts_with|parse_url|preg_match|filter_var|switch|isset|empty|(?:is|has)_?(?:Absolute|Relative|Local|Safe|Allowed|Valid|Internal|Same)|!==?/i;

// if ($sort !== 'asc' && $sort !== 'desc') { $sort = 'asc'; }: afterwards it can only be one of these words.
function whatIsReplaced(list, i) {
  const s = list[i];
  const name = onlyOthersIn(s.code);
  if (!name) return null;
  const root = /^\$(\w+)/.exec(name)?.[1];
  const isOver = (x) => assignmentIn(x)?.name === root || Boolean(leavesBy(x));
  if (s.end !== '{') return isOver(s) ? name : null;
  for (let k = i + 1; k < Math.min(list.length, i + 30) && !(list[k].code === '}' && list[k].level === s.level); k++) if (isOver(list[k])) return name;
  return null;
}

/**
 * Which values of a file are compared with a list or a pattern, before or after they are used.
 * givenTo(name): the places of the values that a function of the app checks itself, for a call of this name.
 * → { of(at, name): the names under which the value that $name got in statement `at` is checked (made: only through a value that was made of it), input(scopes): the input that these functions check }
 */
export function checkedValues(info, givenTo) {
  const { list, functions, closures } = info;
  const checks = new Map();
  const inputs = new Map();
  let fn = null;
  let held = new Map(); // Name → the statements that its value can come from
  let scopes = [null];
  let branches;
  const outer = [];
  const ways = {
    save: () => new Map(held),
    load: (copy) => { held = new Map(copy); },
    join: (copies) => {
      const all = new Map();
      for (const copy of copies) for (const [name, from] of copy) all.set(name, all.has(name) && all.get(name) !== from ? new Set([...all.get(name), ...from]) : from);
      // A name that one of the ways does not know keeps what came from outside.
      for (const [name, from] of all) if (copies.some((copy) => !copy.has(name))) all.set(name, new Set([...from, fn?.start ?? -1]));
      return all;
    },
  };
  branches = createBranches(list, ways);
  const made = new Map(); // "<statement> <name>" → the values that this one was made of
  const markAt = (at, root, name, isMade = false) => {
    const key = `${at} ${root}`;
    const known = checks.get(key) ?? checks.set(key, Object.assign(new Set(), { made: new Set() })).get(key);
    if (known.has(name)) return void (isMade || known.made.delete(name));
    known.add(name);
    if (isMade) known.made.add(name);
    // $plain = str_replace('\\', '/', $url): when $plain is checked, so is $url.
    if (name === `$${root}`) for (const [from, places] of made.get(key) ?? []) for (const place of places) markAt(place, from, `$${from}`, true);
  };
  const mark = (name) => {
    const root = /^\$(?!_)(\w+)(?:\[|$)/.exec(name)?.[1];
    inputs.set(scopes[0], (inputs.get(scopes[0]) ?? new Set()).add(name));
    for (const at of root ? held.get(root) ?? [fn?.start ?? -1] : []) markAt(at, root, name);
  };
  for (let i = 0; i < list.length; i++) {
    const s = list[i];
    const next = functions.get(i);
    if (next) {
      outer.push({ fn, held, scopes, branches });
      fn = next;
      held = new Map();
      scopes = [next, ...scopes];
      branches = createBranches(list, ways);
    }
    if (outer.length && fn?.end === i) ({ fn, held, scopes, branches } = outer.pop());
    while (scopes[0]?.closes === i) scopes = scopes.slice(1);
    branches.before(s, i, closures.has(i));
    if (QUICK.test(s.code)) {
      for (const c of checksIn(s.code)) c.names.forEach(mark);
      const word = whatIsReplaced(list, i);
      if (word) mark(word);
    }
    // if (!is_name_ok($name)) and validateName($name); are checks as well, when the function looks at what it gets.
    if (givenTo && s.bare.includes('(') && !assignmentIn(s)) {
      const { at } = leadOf(s);
      const open = at && s.bare.indexOf('(');
      const part = open > 0 && open < at ? s.code.slice(open, Math.max(open, closing(s.bare, open)) + 1) : /^\s*(?:return|echo|print)\b/.test(s.bare) ? '' : s.code;
      for (const c of callsIn(part, /./)) for (const place of givenTo(c.name, fn)) {
        const name = /^\s*(\$\w+(?:\[\s*(['"])\w+\2\s*\])?)\s*$/.exec(c.args[place] ?? '')?.[1];
        if (name) mark(name.replace(/\s+/g, '').replace(/"/g, "'"));
      }
    }
    const set = (name, adds) => held.set(name, adds ? new Set([...(held.get(name) ?? [fn?.start ?? -1]), i]) : new Set([i]));
    const closure = closures.get(i);
    if (closure) {
      scopes = [Object.assign(closure, { closes: closure.closes ?? endOf(list, i) }), ...scopes];
      for (const name of closure.params) set(name);
    }
    const a = assignmentIn(s);
    if (a && !a.field) made.set(`${i} ${a.name}`, [...new Set(a.value.match(/\$(?!_|this\b)\w+/g))].map((x) => [x.slice(1), held.get(x.slice(1)) ?? [fn?.start ?? -1]]));
    if (a) set(a.name, a.operator !== '=' || a.field);
    for (const name of listIn(s)?.names ?? []) set(name);
    const each = /^\s*foreach\s*\([\s\S]*?\s+as\s+(?:\$(\w+)\s*=>\s*)?&?\$(\w+)/.exec(s.bare);
    for (const name of each?.slice(1).filter(Boolean) ?? []) set(name);
    branches.after(s, i);
  }
  const every = new Set([...inputs.values()].flatMap((names) => [...names]));
  return {
    of: (at, name) => checks.get(`${at} ${name}`),
    // Code outside of functions may call any of them before it uses the input.
    input: (name, around) => (around.some(Boolean) ? around.some((scope) => inputs.get(scope)?.has(name)) || Boolean(inputs.get(null)?.has(name)) : every.has(name)),
  };
}

const endOf = (list, i) => {
  const k = list.findIndex((s, at) => at > i && s.code === '}' && s.level === list[i].level);
  return k < 0 ? list.length : k;
};
