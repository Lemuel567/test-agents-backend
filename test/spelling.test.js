// Spelling mistakes in the words that visitors read.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { misspelledIn } from '../src/checks/unfinished/spelling.js';
import { look } from './pairs.js';

const notes = async (files, pkg = null) => (await look(files, pkg)).hits.filter((h) => h.rule === 'misspelled-word').map((h) => `${h.file}:${h.line} ${h.note}`);

test('mistakes that people often make', () => {
  for (const [text, wrong, right] of [
    ['Recieve our news', 'Recieve', 'Receive'],
    ['Your order was succesfully placed', 'succesfully', 'successfully'],
    ['AVALIABLE NOW', 'AVALIABLE', 'AVAILABLE'],
    ['Destinatons', 'Destinatons', 'Destinations'],
    ['The best of the the best', 'the the', 'the'],
    ['SING IN', 'SING IN', 'sign in'],
  ]) assert.deepEqual(misspelledIn(text), [{ wrong, right }], text);
});

test('right words, names and other languages are left alone', () => {
  for (const text of [
    'Receive our news', 'Travelling and traveling', 'Favourite colours', 'He sings in the rain', 'Sing in the rain', 'Write to recieve@shop.example', 'See /img/recieve.png', 'recieveOrders', 'recieve_all', '#recieve',
    'Lieferadresse und Adresse', 'Votre adresse et vos adresses', 'Din adress', 'Su suscripción: suscribe aquí', 'Oficial', 'Wierd en galery', 'That that is, is',
  ]) assert.deepEqual(misspelledIn(text), [], text);
  // The same word is a mistake in an English text.
  assert.deepEqual(misspelledIn('Email adress', { inEnglish: true }), [{ wrong: 'adress', right: 'address' }]);
});

test('in pages, scripts, server messages and lists of texts', async () => {
  assert.deepEqual(await notes({ 'index.html': '<!DOCTYPE html>\n<html lang="en"><head><title>Tea</title></head><body>\n<h1>Tea for you</h1>\n<p>The best tea for your home and garden, now with free delivery from our shop.</p>\n<input type="email" placeholder="Email adress here">\n<a href="/in.html">SING IN</a>\n<p>Recieve it tomorrow.</p>\n</body></html>\n' }),
    ['index.html:5 "adress" should be "address"', 'index.html:6 "SING IN" should be "sign in"', 'index.html:7 "Recieve" should be "Receive"']);
  assert.deepEqual(await notes({ 'src/Shop.jsx': "const teas = [{ title: 'Avaliable tomorrow' }];\nexport default function Shop({ recieve }) {\n  if (recieve === 'recieve') return <input placeholder=\"Seach for tea\" />;\n  return <h1 className=\"recieve\">Our prodcuts {teas[0].title}</h1>;\n}\n" }, { react: '^19.0.0' }),
    ['src/Shop.jsx:1 "Avaliable" should be "Available"', 'src/Shop.jsx:3 "Seach" should be "Search"', 'src/Shop.jsx:4 "prodcuts" should be "products"']);
  assert.deepEqual(await notes({ 'app.py': "from flask import Flask, flash\n# We recieve it here\nprint('We recieve a request')\nrecieve = 1\nflash('You will recieve an email')\n" }), ['app.py:5 "recieve" should be "receive"']);
  assert.deepEqual(await notes({ 'src/locales/en.json': '{\n  "recieve": "You will recieve it",\n  "ok": "Fine"\n}\n', 'src/locales/fr.json': '{ "a": "Votre adresse et vos adresses sont la" }\n', 'src/App.jsx': 'export default () => <p>Hello</p>;\n' }, { react: '^19.0.0' }), ['src/locales/en.json:2 "recieve" should be "receive"']);
  assert.deepEqual(await notes({ 'app/src/main/AndroidManifest.xml': '<manifest/>', 'app/src/main/res/values/strings.xml': '<resources>\n  <string name="recieve">Recieve money</string>\n</resources>\n', 'app/src/main/java/A.java': 'class A {}\n' }), ['app/src/main/res/values/strings.xml:2 "Recieve" should be "Receive"']);
});

test('the same mistake counts once in a file', async () => {
  assert.equal((await notes({ 'src/A.jsx': 'export default () => (\n  <div>\n    <p>Recieve tea</p>\n    <p>Recieve cups</p>\n    <p>recieve all</p>\n  </div>\n);\n' }, { react: '^19.0.0' })).length, 1);
});
