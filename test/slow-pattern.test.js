import assert from 'node:assert/strict';
import { test } from 'node:test';
import { slowOnLongText, slowPart } from '../src/checks/slow-pattern.js';

const SLOW = [/^([0-9]+)+#/, /^(\w+\s?)*$/, /(a*)*b/, /^(.|\s)*?x/, /^(\w|\d)+$/, /^(([a-z])+.)+[A-Z]([a-z])+$/, /^\w+([.-]?\w+)*@\w+$/,
  /^(?:a+a+)+$/, /"((?:\\[\x00-\x7f]|[^\x00-\x08\x0a-\x1f\x7f"])*)"/, /^\b_((?:__|[\s\S])+?)_\b/, /(\d+)+\.(\d+)+x/, /^(?:x|xx)+$/, /^([^,]+,?)*;/i, /^(?:[a-m]|[A-M])*$/i, /^(\s|\n)*$/];
const FAST = [/^(\w+\s)*$/, /^[a-z]+(-[a-z]+)*$/, /(\w+)+/, /^(\w|-|\.)+$/, /^\s+|\s+$/g, /^(\d{1,3}\.){3}\d{1,3}$/, /^([\w.-]+)@([\da-z.-]+)\.([a-z.]{2,6})$/, /^(?:[^"\\]|\\.)*$/, /^(https?:\/\/)?([\w-]+\.)+[\w-]+(\/[\w-]*)*$/,
  /^(?:\w+\b\s*)*$/, /^(?:"[^"]*"|[^",])*$/, /^(?:(?!-->)[\s\S])*-->/, /^(?:[a-m]|[A-M])*$/, /^(?:\d{3},)*\d{3}$/, /^(?:a(?!b)|b)*$/, /^(?:\([^()]*\)|\((?=[^()]*\()(?:[^()]|\([^()]*\))*\))*$/, /^(?:<<[\w$.:-]{1,120}>>|(?!<<)[^\s/?#@:])*:/, /^(?:[a-z]+:)?[a-z]+$/];

test('patterns with a repeat inside a repeat are found, others are not', () => {
  for (const r of SLOW) assert.ok(slowPart(r.source, r.flags), `missed ${r}`);
  for (const r of FAST) assert.equal(slowPart(r.source, r.flags), null, `false alarm for ${r}`);
});

test('patterns that are only slow on very long text', () => {
  const LONG = [[/ *, */, 2], [/\s+$/, 2], [/.*[/\\]/, 2], [/^[^=;]+\s*=/, 2], [/<.*class="([^"]+)".*>/, 3], [/(\d+)\.(\d+).*XBLWP7/, 2], [/^(-|\+)?([1-9]+[0-9]*)$/, 2], [/^\s*(.*?)\s*$/, 3], [/^(\d+|(\d*\.\d*))?(E|e)?([-+])?(\d+)?$/, 2]];
  for (const [r, degree] of LONG) assert.equal(slowOnLongText(r.source, r.flags)?.degree, degree, String(r));
  const FINE = [/^\s+/, /^[a-z]+$/, /^\w+@\w+\.com$/, /^\d+-\d+$/, /[a-z]+/, /^(\w+)\s(\w+)$/, /,/, /^[^/]*\/[^/]*$/, /(?<=x)y/, /^ *, *$/, /\bshop\b/, /^#[0-9a-f]{3,6}$/i, /^(([^=;]+))\s{0,256}=\s*([^\n]*)/, /^[^=]*\s{0,90}=x$/];
  for (const r of FINE) assert.equal(slowOnLongText(r.source, r.flags), null, `false alarm for ${r}`);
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
  assert.equal(slowOnLongText('(a+'), null);
});

test('looking through a pattern is quick, however long it is', () => {
  const started = performance.now();
  for (const part of ['(?:\\w+\\s*|[a-z]+,?)*', '(a|b|c|d|e|f|g|h)+', '[\\s\\S]*?', '(?:x*y*z*)+', '\\w{1,19}']) for (let n = 1; n <= 200; n *= 2) {
    slowPart(`^${part.repeat(n)}$`);
    slowOnLongText(`${part.repeat(n)}!`);
  }
  assert.ok(performance.now() - started < 4000, `took ${Math.round(performance.now() - started)} ms`);
});
