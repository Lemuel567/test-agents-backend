// Which parts of a page get the hand that means "you can click here".
import { posix } from 'node:path';
import { closer, replaceComments } from '../text/reading.js';
import { parseSelector } from './selectors.js';

const CLICKABLE = /^(?:a|button|input|select|label|summary|option|textarea|body|html)$/;
const known = new WeakMap();

function sheetsOf(file) {
  if (file.lang === 'css') return [file.text];
  if (!/^(?:html|vue|svelte|astro|template|php)$/.test(file.lang) || !file.text.includes('cursor')) return [];
  const next = closer(file.text, /<\/style>/gi);
  return [...file.text.matchAll(/<style\b[^<>]*>/gi)].map((m) => file.text.slice(m.index + m[0].length, next(m.index + m[0].length)?.index ?? file.text.length));
}

// Styles that only count for one file: those of an Angular component, of a page, and <style scoped>. Returns the start of its path, or null for styles that count everywhere.
function reachOf(file) {
  if (/\.component\.(?:css|scss|sass|less)$/.test(file.path)) return file.path.replace(/\.\w+$/, '.');
  if (/\.module\.(?:css|scss|sass|less)$/.test(file.path)) return posix.dirname(file.path);
  return file.lang === 'css' ? null : file.path;
}

const headBefore = (css, open) => css.slice(Math.max(css.lastIndexOf('{', open - 1), css.lastIndexOf('}', open), css.lastIndexOf(';', open)) + 1, open).trim();

// The bracket that the one at this place stands in, or -1
function openAround(css, at) {
  let depth = 0;
  for (let i = at - 1; i >= 0 && at - i < 20_000; i--) {
    if (css[i] === '}') depth++;
    else if (css[i] === '{' && depth-- === 0) return i;
  }
  return -1;
}

// Every selector whose rule says "cursor: pointer".
export function pointersIn(css) {
  if (!/cursor\s*:\s*pointer/.test(css)) return [];
  const clean = replaceComments(css, /(?<![:\w"'(/])\/\/[^\n]*/g, (m) => m.replace(/[^\n]/g, ' '));
  const out = [];
  for (const m of clean.matchAll(/cursor\s*:\s*pointer/g)) {
    const open = clean.lastIndexOf('{', m.index);
    if (open < 0 || clean.lastIndexOf('}', m.index) > open) continue;
    let selector = headBefore(clean, open);
    // .menu { li { cursor: pointer } }, as SCSS and LESS write it
    for (let up = openAround(clean, open), i = 0; up >= 0 && i < 8; up = openAround(clean, up), i++) {
      const outer = headBefore(clean, up);
      if (/^@(?:media|supports|layer|include|container|if|else|each|for)/.test(outer)) continue;
      if (/,/.test(outer) && /,/.test(selector)) break;
      selector = selector.split(',').map((s) => (s.includes('&') ? s.replace(/&/g, outer) : `${outer} ${s.trim()}`)).join(', ');
    }
    out.push(selector);
  }
  return out;
}

export function pointers(project) {
  if (!known.has(project)) {
    const classes = new Set();
    const selectors = [];
    for (const file of project.files) {
      if (file.isTest) continue;
      for (const css of sheetsOf(file)) {
        for (const selector of pointersIn(css)) {
          if (/&|@|\$|#\{|:host|::ng-deep/.test(selector)) continue;
          const parsed = parseSelector(selector);
          if (!parsed) continue;
          selectors.push({ parsed, reach: reachOf(file) });
          for (const parts of parsed) {
            const last = parts.at(-1);
            if (!/\.component\.\w+$/.test(file.path) && parts.length === 1 && last.classes.length === 1 && !last.attributes.length && !CLICKABLE.test(last.tag ?? '')) classes.add(last.classes[0]);
          }
        }
      }
    }
    known.set(project, { selectors, classesIn: (list) => list.split(/\s+/).filter((c) => classes.has(c)) });
  }
  return known.get(project);
}
