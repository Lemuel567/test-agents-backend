import assert from 'node:assert/strict';
import { test } from 'node:test';
import { slowPart } from '../src/checks/slow-pattern.js';

const SLOW = [/^([0-9]+)+#/, /^(\w+\s?)*$/, /(a*)*b/, /^(.|\s)*?x/, /^(\w|\d)+$/, /^(([a-z])+.)+[A-Z]([a-z])+$/, /^\w+([.-]?\w+)*@\w+$/];
const FAST = [/^(\w+\s)*$/, /^[a-z]+(-[a-z]+)*$/, /(\w+)+/, /^(\w|-|\.)+$/, /^\s+|\s+$/g, /^(\d{1,3}\.){3}\d{1,3}$/, /^([\w.-]+)@([\da-z.-]+)\.([a-z.]{2,6})$/, /^(?:[^"\\]|\\.)*$/, /^(https?:\/\/)?([\w-]+\.)+[\w-]+(\/[\w-./?%&=]*)?$/];

test('patterns with a repeat inside a repeat are found, others are not', () => {
  for (const r of SLOW) assert.ok(slowPart(r.source, r.flags), `missed ${r}`);
  for (const r of FAST) assert.equal(slowPart(r.source, r.flags), null, `false alarm for ${r}`);
});

test('what is reported really gets slower with every character', () => {
  const time = (n) => {
    const from = performance.now();
    /^(\w|\d)+$/.test(`${'1'.repeat(n)}!`);
    return performance.now() - from;
  };
  time(12);
  assert.ok(time(22) > time(12) * 5);
});

test('text that is not a valid pattern is ignored', () => {
  assert.equal(slowPart('(a+'), null);
  assert.equal(slowPart('(?<n>a+)+(?<n>b)'), null);
});
