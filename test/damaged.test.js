// Code that is half finished, broken or full of odd names. Every check has to get through it, and the rest is still checked.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CODE_CHECKS } from '../src/checks/index.js';
import { runChecks } from '../src/engine/scan.js';
import { makeProject } from './helpers.js';

// Runs every check. Gives the rules that were found, the notes, and what was printed because a check failed.
async function runAll(files, options = { pkg: null }) {
  const printed = [];
  const print = console.error;
  console.error = (...parts) => printed.push(parts.map((p) => p?.stack ?? p).join(' '));
  try {
    const project = makeProject(files, options);
    const { hits, notes } = await runChecks(CODE_CHECKS, project, { project, online: false });
    return { rules: new Set(hits.map((h) => h.rule)), notes, printed };
  } finally {
    console.error = print;
  }
}

test('Ruby that hands on all arguments with a star', async () => {
  const { rules, printed } = await runAll({ 'bin/setup': '#!/usr/bin/env ruby\ndef system!(*)\n  system(*, exception: true)\nend\n', 'run.rb': 'def run(params)\n  system("ls #{params[:dir]}")\nend\n' });
  assert.deepEqual(printed, []);
  assert.ok(rules.has('command-injection') || rules.has('command-string-building'));
});

test('Ruby with a condition behind a statement, inside a block that gives a value', async () => {
  const { rules, printed } = await runAll({ 'lib/client.rb': 'def get(params)\n  headers = params.map do |name, value|\n    value = "none" if value.nil?\n    [name, value]\n  end\n  size = begin\n    count = 1 unless headers.any?\n    headers.size\n  end\n  system("ls #{params[:dir]}")\nend\n' });
  assert.deepEqual(printed, []);
  assert.ok(rules.has('command-injection') || rules.has('command-string-building'));
});

test('when one rule cannot handle a file, the others still read it', async () => {
  const code = "export enum Language {\n  'zh-Hans' = 'Chinese',\n  en = 'English',\n}\nexport const run = (name: string) => eval(name);\n";
  const { rules, notes, printed } = await runAll({ 'src/language.ts': code });
  assert.deepEqual([printed, notes.filter((n) => /not checked completely/.test(n))], [[], []]);
  assert.ok(rules.has('code-from-text'));
  // A library prints a message about this one
  assert.deepEqual((await runAll({ 'src/Logo.jsx': "import React from 'react';\nexport const Logo = () => <img src=\"/a.png\" alt={import.meta.env.NAME} />;\n" })).printed, []);
});

test('names that every object in JavaScript has mean nothing special', async () => {
  const { rules, printed } = await runAll({
    '.tool-versions': 'toString 1.1\nconstructor 2.0\nnodejs 14.17.0\n',
    'server.js': "const app = require('express')();\napp.get('/a', (req, res) => res.send(`<p>${req.constructor}${req.toString()}</p>`));\n",
    Dockerfile: 'FROM constructor:1\nFROM __proto__\n',
  });
  assert.deepEqual(printed, []);
  assert.ok(rules.has('version-without-updates'));
  assert.ok(!rules.has('xss-from-input'));
});

const SAMPLES = {
  'app/run.rb': 'class RunsController < ApplicationController\n  def show\n    system("ls #{params[:dir]}")\n    @user = User.where("name = \'#{params[:name]}\'").first\n    send_file(params[:file])\n  end\nend\n',
  'src/Shop.java': '@RestController\npublic class Shop {\n  private String currentUser;\n  @GetMapping("/a/{id}")\n  public String show(@PathVariable String id, HttpServletResponse res) throws Exception {\n    Runtime.getRuntime().exec("ls " + id);\n    return db.query("SELECT * FROM a WHERE id = " + id).toString();\n  }\n}\n',
  'src/Shop.kt': '@RestController\nclass Shop(val db: JdbcTemplate) {\n  @PostMapping("/pay")\n  fun pay(@RequestBody order: Order): Any {\n    val otp = Random.nextInt(100000)\n    return db.queryForList("SELECT * FROM a WHERE id = ${order.id}")\n  }\n}\n',
  'Controllers/CartController.cs': 'public class CartController : Controller {\n  private static string currentUser;\n  [HttpGet("/cart")]\n  public IActionResult Show(string id) {\n    currentUser = id;\n    Process.Start("cmd", "/c " + id);\n    return Redirect(Request.Query["next"]);\n  }\n}\nbuilder.Services.AddSingleton<CartController>();\n',
  'main.go': 'package main\n\nfunc show(w http.ResponseWriter, r *http.Request) {\n\tid := r.URL.Query().Get("id")\n\trows, _ := db.Query("SELECT * FROM a WHERE id = " + id)\n\texec.Command("sh", "-c", id).Run()\n\tfmt.Fprintf(w, "<p>%s</p>", id)\n\t_ = rows\n}\n',
  'cart.php': '<?php\n$id = $_GET["id"];\n$row = mysqli_query($db, "SELECT * FROM a WHERE id = $id");\necho "<p>" . $_GET["name"] . "</p>";\nif ($_SESSION["role"] == "admin") { unlink($_POST["file"]); }\n',
  'app.py': 'from flask import Flask, request\napp = Flask(__name__)\n\n@app.route("/a/<id>", methods=["POST"])\ndef show(id):\n    os.system("ls " + request.args.get("dir"))\n    cur.execute(f"SELECT * FROM a WHERE id = {id}")\n    return str(request.form["name"])\n',
  'server.js': "const app = require('express')();\napp.post('/pay', async (req, res) => {\n  const total = req.body.price * req.body.count;\n  await db.query(`SELECT * FROM a WHERE id = ${req.params.id}`);\n  res.cookie('session', jwt.sign({ id: 1 }, 'secret'));\n  res.redirect(req.query.next);\n});\n",
  'src/Page.tsx': "import { useState } from 'react';\nexport function Page({ items }: { items: string[] }) {\n  const [open, setOpen] = useState(false);\n  return <ul onClick={() => setOpen(!open)}>{items.map((x, i) => <li key={i} dangerouslySetInnerHTML={{ __html: x }} />)}</ul>;\n}\n",
  '.tool-versions': 'nodejs 14.17.0\npython 3.7.1\n',
  Dockerfile: 'FROM node:14\nENV PASSWORD=letmein\nCOPY . .\nRUN npm install\nUSER root\nCMD ["node", "server.js"]\n',
  'package.json': '{ "name": "shop", "dependencies": { "express": "^4.0.0", "react": "*" } }',
};
const ODD = ['*', '**', '&', '$', '$a', '...', '(', ')', '[', ']', '{', '}', '', '', ',', ':', '=', '"', "'", '`', '\\', '|', '?', '+', '#', 'é', 'end', 'constructor', '__proto__', 'toString', '\n'];

test('code that is damaged at random stops no check', async () => {
  let seed = 20;
  const pick = (n) => {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    return Math.floor((seed / 2147483648) * n);
  };
  const odd = () => ODD[pick(ODD.length)];
  const damage = [
    (text) => text.slice(0, pick(text.length)), // Cut off
    (text) => text.split('\n').filter((_, i, all) => i !== pick(all.length)).join('\n'), // A line is missing
    (text) => text.replace(/\w+|[^\w\s]/g, (word) => (pick(30) ? word : odd())), // Some words are different
    (text) => text.replace(/\(([^()]*)\)/g, (part) => (pick(3) ? part : `(${odd()})`)), // Something odd between brackets
    (text) => { // One name is different, everywhere
      const names = [...new Set(text.match(/[A-Za-z]\w+/g) ?? ['a'])];
      return text.replaceAll(names[pick(names.length)], odd);
    },
  ];
  for (let round = 0; round < 60; round++) {
    const files = Object.fromEntries(Object.entries(SAMPLES).map(([name, text]) => [name, damage[pick(damage.length)](text)]));
    const { printed } = await runAll(files);
    assert.deepEqual(printed, [], JSON.stringify(files, null, 1));
  }
});
