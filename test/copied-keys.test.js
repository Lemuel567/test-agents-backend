// Functions that copy or set properties by any name, also a name that belongs to every object.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import js from '../src/checks/js/index.js';
import { makeProject, runCheck } from './helpers.js';

const found = async (code, path = 'src/lib/objects.js') => (await runCheck(js, makeProject({ [path]: code }))).filter((h) => h.rule === 'prototype-pollution').map((h) => `${h.line} ${h.certainty}`);

// what it is, flawed code, line of the write, correct code
const CASES = [
  ['every part of a tree is changed and put back',
    'export function rebuild(target, source) {\n  for (const key of Object.keys(source)) {\n    const value = source[key];\n    if (typeof value === "object") target[key] = rebuild(target[key], value);\n    else target[key] = value;\n  }\n  return target;\n}\n', 4,
    'export function rebuild(node, change) {\n  for (const key of Object.keys(node)) {\n    const value = node[key];\n    if (typeof value === "object") node[key] = rebuild(value, change);\n  }\n  return change(node);\n}\n'],
  ['a loop that calls itself',
    'function merge(target, source) {\n  for (const key in source) {\n    if (isObject(source[key]) && isObject(target[key])) merge(target[key], source[key]);\n    else target[key] = source[key];\n  }\n  return target;\n}\nmodule.exports = merge;\n', 4,
    "function merge(target, source) {\n  for (const key in source) {\n    if (key === '__proto__' || key === 'constructor') continue;\n    if (isObject(source[key]) && isObject(target[key])) merge(target[key], source[key]);\n    else target[key] = source[key];\n  }\n  return target;\n}\nmodule.exports = merge;\n"],
  ['the old value in a variable',
    'module.exports = function extend(deep, target, source) {\n  Object.keys(source).forEach((name) => {\n    const before = target[name];\n    const base = isPlain(before) ? before : {};\n    target[name] = isPlain(source[name]) ? extend(deep, base, source[name]) : source[name];\n  });\n  return target;\n};\n', 5,
    'module.exports = function extend(deep, target, source) {\n  Object.keys(source).filter(isSafeKey).forEach((name) => {\n    const before = target[name];\n    const base = isPlain(before) ? before : {};\n    target[name] = isPlain(source[name]) ? extend(deep, base, source[name]) : source[name];\n  });\n  return target;\n};\n'],
  ['a helper for one key',
    'function mixin(target, value, key) {\n  const before = target[key];\n  if (isObject(value) && isObject(before)) mixinDeep(before, value);\n  else target[key] = value;\n}\nfunction mixinDeep(target, ...sources) {\n  for (const source of sources) forIn(source, (value, key) => mixin(target, value, key));\n  return target;\n}\nmodule.exports = mixinDeep;\n', 4,
    'const isValidKey = (key) => key !== "__proto__" && key !== "constructor" && key !== "prototype";\nfunction mixin(target, value, key) {\n  if (!isValidKey(key)) return;\n  const before = target[key];\n  if (isObject(value) && isObject(before)) mixinDeep(before, value);\n  else target[key] = value;\n}\nfunction mixinDeep(target, ...sources) {\n  for (const source of sources) forIn(source, (value, key) => mixin(target, value, key));\n  return target;\n}\nmodule.exports = mixinDeep;\n'],
  ['a helper that works on this',
    'function copy(value, key) {\n  const before = this[key];\n  if (isObject(value) && isObject(before)) mixinDeep(before, value);\n  else this[key] = value;\n}\nexports.copy = copy;\n', 4,
    'function copy(value, key) {\n  if (forbidden.includes(key)) return;\n  const before = this[key];\n  if (isObject(value) && isObject(before)) mixinDeep(before, value);\n  else this[key] = value;\n}\nexports.copy = copy;\n'],
  ['reduce with a function that was handed over',
    'module.exports = function reduceObject(target, source, merge) {\n  return Object.keys(source).reduce((all, key) => {\n    all[key] = merge(all[key], source[key]);\n    return all;\n  }, target);\n};\n', 3,
    'module.exports = function reduceObject(target, source, merge) {\n  return Object.keys(source).reduce((all, key) => {\n    if (Object.hasOwn(all, key)) all[key] = merge(all[key], source[key]);\n    return all;\n  }, target);\n};\n'],
  ['a path, step by step',
    "exports.set = (object, path, value) => {\n  const parts = path.split('.');\n  const last = parts.pop();\n  let current = object;\n  for (const part of parts) {\n    if (!current[part]) current[part] = {};\n    current = current[part];\n  }\n  current[last] = value;\n  return object;\n};\n", 9,
    "exports.set = (object, path, value) => {\n  const parts = path.split('.');\n  if (parts.some((part) => part === '__proto__' || part === 'constructor')) throw new Error('Not allowed');\n  const last = parts.pop();\n  let current = object;\n  for (const part of parts) {\n    if (!current[part]) current[part] = {};\n    current = current[part];\n  }\n  current[last] = value;\n  return object;\n};\n"],
  ['a path with a counter',
    'exports.setPath = function (object, keys, value) {\n  let i = 0;\n  while (i < keys.length) {\n    const next = keys[i++];\n    if (i === keys.length) {\n      object[next] = value;\n    } else {\n      if (!(next in object)) object[next] = {};\n      object = object[next];\n    }\n  }\n};\n', 6,
    'exports.setPath = function (object, keys, value) {\n  let i = 0;\n  while (i < keys.length) {\n    const next = keys[i++];\n    if (isPrototypeKey(next)) return;\n    if (i === keys.length) {\n      object[next] = value;\n    } else {\n      if (!(next in object)) object[next] = {};\n      object = object[next];\n    }\n  }\n};\n'],
  ['a path, by calling itself',
    'function set(object, path, value) {\n  const [first, ...rest] = path;\n  if (!rest.length) {\n    object[first] = value;\n    return object;\n  }\n  object[first] = object[first] || {};\n  return set(object[first], rest, value);\n}\nmodule.exports = { set };\n', 4,
    'function set(object, path, value) {\n  const [first, ...rest] = path;\n  if (!rest.length) {\n    object[first] = value;\n    return object;\n  }\n  object[first] = object[first] || Object.create(null);\n  return set(object[first], rest, value);\n}\nmodule.exports = { set };\n'],
  ['a path with reduce',
    "exports.setIn = (object, path, value) => {\n  const keys = path.split('.');\n  const last = keys.pop();\n  const holder = keys.reduce((all, key) => (all[key] ??= {}), object);\n  holder[last] = value;\n};\n", 5,
    "exports.setIn = (object, path, value) => {\n  const keys = path.split('.').filter((key) => !['__proto__', 'constructor'].includes(key));\n  const last = keys.pop();\n  const holder = keys.reduce((all, key) => (all[key] ??= {}), object);\n  holder[last] = value;\n};\n"],
];

for (const [about, flawed, line, clean] of CASES) test(`prototype-pollution: ${about}`, async () => {
  assert.deepEqual(await found(flawed), [`${line} potential`], 'missed, or more than one finding for one function');
  assert.deepEqual(await found(clean), [], 'false alarm');
});

test('a helper that only gets names that were looked at', async () => {
  const code = (check) => `const isUsable = (key) => key !== '__proto__' && key !== 'constructor';\nfunction mixin(target, value, key) {\n  const before = target[key];\n  if (isObject(value) && isObject(before)) mixinDeep(before, value);\n  else target[key] = value;\n}\nfunction mixinDeep(target, source) {\n  for (const key in source) if (${check}) mixin(target, source[key], key);\n  return target;\n}\nmodule.exports = mixinDeep;\n`;
  assert.deepEqual(await found(code('isUsable(key)')), []);
  assert.deepEqual(await found(code('source[key]')), ['5 potential']);
});

test('only half of the names are left out', async () => {
  const code = (isObject, check = "key === '__proto__'") => `const isObject = (value) => ${isObject};\nmodule.exports = function merge(target, source) {\n  for (const key in source) {\n    if (${check}) continue;\n    if (isObject(source[key]) && isObject(target[key])) merge(target[key], source[key]);\n    else target[key] = source[key];\n  }\n  return target;\n};\n`;
  assert.deepEqual(await found(code("typeof value === 'object' && value !== null")), [], 'a function is not followed, so nothing happens');
  assert.deepEqual(await found(code("value && (typeof value === 'object' || typeof value === 'function')")), ['6 potential']);
  assert.deepEqual(await found(code("value && (typeof value === 'object' || typeof value === 'function')", "key === '__proto__' || key === 'constructor'")), []);
});

test('names of functions that only look like a check', async () => {
  assert.deepEqual(await found("function getShallowValue(object, key) { return object[key]; }\nfunction set(object, path, value) {\n  const args = Array.prototype.slice.call(arguments, 1);\n  const first = path[0];\n  const before = getShallowValue(object, first);\n  if (path.length === 1) {\n    object[first] = value;\n    return before;\n  }\n  return set(object[first], path.slice(1), value, args);\n}\nmodule.exports = set;\n"), ['7 potential']);
  assert.deepEqual(await found("exports.squash = (changes, more) => {\n  for (const [id, next] of Object.entries(more)) {\n    const before = changes[id];\n    changes[id] = before ? Delta.merge(before, next) : next;\n  }\n};\n"), [], 'makes a new object');
});

test('what a visitor sent goes into such a function', async () => {
  const code = (call) => `const express = require('express');\nconst app = express();\nconst settings = {};\nfunction merge(target, source) {\n  for (const key in source) {\n    if (isObject(target[key])) merge(target[key], source[key]);\n    else target[key] = source[key];\n  }\n}\nfunction set(object, path, value) {\n  let current = object;\n  const parts = path.split('.');\n  while (parts.length > 1) current = current[parts.shift()];\n  current[parts[0]] = value;\n}\napp.post('/settings', isAdmin, (req, res) => {\n  ${call}\n  res.end();\n});\n`;
  assert.deepEqual(await found(code('merge(settings, req.body);'), 'src/server.js'), ['7 likely', '14 potential']);
  assert.deepEqual(await found(code('set(settings, req.body.path, req.body.value);'), 'src/server.js'), ['7 potential', '14 likely']);
});

test('a helper with such a name that only reads', async () => {
  const code = (helper) => `const mergeNames = (before, after) => {\n  ${helper}\n};\nexport function squash(all, next) {\n  for (const [id, item] of Object.entries(next)) {\n    const before = all[id];\n    all[id] = before ? mergeNames(before, item) : item;\n  }\n}\n`;
  assert.deepEqual(await found(code('return { name: `${before.name} ${after.name}` };')), []);
  assert.deepEqual(await found(code('before.name = after.name; return before;')), ['7 potential']);
  assert.deepEqual(await found(code('return Object.assign(before, after);')), ['7 potential']);
});

test('copies and lists that are fine', async () => {
  assert.deepEqual(await found('exports.copy = (source) => {\n  const target = {};\n  for (const key in source) target[key] = source[key];\n  return target;\n};\n'), [], 'only one level');
  assert.deepEqual(await found('function clone(source) {\n  const target = {};\n  for (const key of Object.keys(source)) target[key] = isObject(source[key]) ? clone(source[key]) : source[key];\n  return target;\n}\nmodule.exports = clone;\n'), [], 'a new object');
  assert.deepEqual(await found('exports.group = (list, field) => {\n  const groups = {};\n  for (const item of list) {\n    const key = item[field];\n    groups[key] = groups[key] || [];\n    groups[key].push(item);\n  }\n  return groups;\n};\n'), []);
  assert.deepEqual(await found('exports.count = (words) => words.reduce((all, word) => {\n  all[word] = (all[word] ?? 0) + 1;\n  return all;\n}, {});\n'), []);
  assert.deepEqual(await found('exports.fill = (grid, value) => {\n  for (let y = 0; y < grid.length; y++) {\n    const row = grid[y];\n    for (let x = 0; x < row.length; x++) row[x] = value;\n  }\n};\n'), []);
  assert.deepEqual(await found('exports.add = (tree, word, value) => {\n  let node = tree;\n  for (const letter of word) {\n    node[letter] = node[letter] || {};\n    node = node[letter];\n  }\n  node.end = value;\n};\n'), [], 'single letters');
  assert.deepEqual(await found('exports.last = (list, value) => {\n  let node = list;\n  while (node.next) node = node.next;\n  node.next = value;\n};\n'), []);
  assert.deepEqual(await found('const names = ["shop", "colors"];\nexports.save = (state, value) => {\n  let part = state;\n  for (const name of names) part = part[name];\n  part[names[1]] = value;\n};\n'), [], 'fixed names');
});

test('a form in the browser that keeps its own values', async () => {
  const code = "export function setValue(values, path, value) {\n  const parts = path.split('.');\n  const last = parts.pop();\n  let current = values;\n  for (const part of parts) current = current[part];\n  current[last] = value;\n  window.scrollTo(0, 0);\n}\n";
  assert.deepEqual(await found(code, 'src/components/form.jsx'), []);
});
