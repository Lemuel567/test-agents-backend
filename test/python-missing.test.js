// Python code that asks for something that is not there: names that nobody imports, things that another file does not have, and values from outside.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cases, line, look } from './pairs.js';

const flask = (rows, more = {}) => ({ 'requirements.txt': 'flask==3.1.0\n', 'app.py': line('from flask import Flask, request', 'app = Flask(__name__)', ...rows), ...more });
const helpers = line('import os', 'LIMIT = 5', 'def send(text):', '    print(text)', 'class Mail:', '    pass');

cases([
  {
    rule: 'undefined-name', about: 'a name in Python that nobody makes or imports',
    fine: [
      flask(['@app.get("/notes")', 'def notes():', '    return sorted(find(n) for n in request.args.getlist("n"))', 'def find(n):', '    return n.strip()']),
      { 'a.py': line('from tkinter import *', 'window = Tk()', 'Label(window, text="Hello").pack()', 'window.mainloop()') },
      { 'a.py': line('from b import *', 'send("Hello")', 'print(LIMIT)'), 'b.py': helpers },
      { 'a.py': line('try:', '    text = unicode', 'except NameError:', '    text = str', 'print(text(5))') },
      { 'a.py': line('import sys', 'if sys.version_info[0] < 3:', '    ask = raw_input', 'else:', '    ask = input', 'print(ask("Name? "))') },
      { 'a.py': line('def show(prices, rate=1.5):', '    total = sum(p * rate for p in prices if (whole := round(p)) and whole > 0)', '    print(f"{total:.2f} {rate!r:>{len(prices)}}")', '    return max(prices, key=lambda price: price - rate)', 'show([1, 2])') },
      { 'a.py': line('class Shape:', '    sides = 4', '    names = ["a"] * sides', '    def show(self):', '        return self.sides, __class__.__name__', 'print(Shape().show(), __file__)') },
      { 'a.py': line('import json as j, os.path', 'from pathlib import (', '    Path,', '    PurePath as Pure,  # both', ')', 'print(j, os, Path, Pure)') },
      { 'a.py': line('def ask(command):', '    match command.split():', '        case ["go", place]:', '            return place', '        case {"to": place, **more}:', '            return place, more', '        case _:', '            return None', 'print(ask("go home"))') },
      { 'a.py': line('from __future__ import annotations', 'class Tree:', '    def child(self) -> Tree:', '        return Tree()', '    def other(self, by: Tree) -> list[Tree]:', '        return [by]') },
      { 'a.py': line('ready = None', 'def start():', '    global ready, later', '    ready = True', '    later = 5', 'def show():', '    print(ready, later)', 'start()', 'show()') },
      { 'a.py': line('exec(open("settings.txt").read())', 'print(DEBUG)') },
      { 'a.py': line('def first[T](items: list[T]) -> T:', '    return items[0]', 'type Names = list[str]', 'def all_names() -> Names:', '    return ["a"]', 'print(first(all_names()))') },
    ],
    flawed: [
      flask(['@app.get("/notes")', 'def notes():', '    return jsonify(["Milk"])']),
      flask(['@app.get("/")', 'def home():', '    return render_template("home.html")'], { 'templates/home.html': '<!doctype html><html lang="en"><head><title>Home</title></head><body><h1>Hello</h1></body></html>' }),
      { 'a.py': line('def load():', '    with open("a.json") as f:', '        return json.load(f)', 'print(load())') },
      { 'a.py': line('prices = [1, 2]', 'print(sum(price))') },
      { 'a.py': line('class Shop:', '    LIMIT = 5', '    def is_full(self, items):', '        return len(items) >= LIMIT') },
      { 'a.py': line('class Shop:', '    def save(self):', '        return True', '    def close(self):', '        save()') },
      { 'a.py': line('try:', '    print(int("5"))', 'except ValueError as error:', '    print("No number")', 'print(error)') },
      { 'a.py': line('name = raw_input("Name? ")', 'print(f"Hello {name}", end="")') },
      { 'a.py': line('ready = true', 'print(ready)') },
      { 'a.py': line('app.run()', 'from flask import Flask', 'app = Flask(__name__)') },
      { 'a.py': line('from b import LIMIT', 'send(LIMIT)'), 'b.py': helpers },
      { 'a.py': line('class Note:', '    def show():', '        print(self.title)') },
    ],
  },
  {
    rule: 'undefined-name', about: 'a function in Python that changes a value from outside',
    fine: [
      { 'a.py': line('count = 0', 'def add():', '    global count', '    count += 1', 'add()', 'print(count)') },
      { 'a.py': line('names = []', 'def add(name):', '    names.append(name)', '    return len(names)', 'print(add("Ama"))') },
      { 'a.py': line('def counter():', '    count = 0', '    def add():', '        nonlocal count', '        count += 1', '        return count', '    return add', 'print(counter()())') },
      { 'a.py': line('def newest(items):', '    last = None', '    for item in items:', '        if last is None or item > last:', '            last = item', '    return last', 'print(newest([1, 2]))') },
      { 'a.py': line('def total(prices):', '    whole = sum(prices)', '    return whole', 'print(total([1, 2]))') },
    ],
    flawed: [
      { 'a.py': line('count = 0', 'def add():', '    count += 1', 'add()', 'print(count)') },
      { 'a.py': line('score = 10', 'def lose():', '    print(score)', '    score = score - 1', 'lose()') },
      { 'a.py': line('def total(prices):', '    sum = sum(prices)', '    return sum', 'print(total([1, 2]))') },
      { 'a.py': line('def counter():', '    count = 0', '    def add():', '        count += 1', '        return count', '    return add', 'print(counter()())') },
    ],
  },
  {
    rule: 'broken-import', about: 'a Python file that asks another one for something it does not have',
    fine: [
      { 'a.py': line('from b import LIMIT, Mail, os, send', 'print(LIMIT, Mail, os, send)'), 'b.py': helpers },
      { 'a.py': line('import b', 'b.send(b.LIMIT)'), 'b.py': helpers },
      { 'a.py': line('from shop import cart', 'from shop.cart import total', 'print(cart.total, total)'), 'shop/__init__.py': '', 'shop/cart.py': line('total = 5') },
      { 'a.py': line('try:', '    from b import fast', 'except ImportError:', '    fast = None', 'print(fast)'), 'b.py': helpers },
      { 'a.py': line('from b import anything', 'print(anything)'), 'b.py': line('def __getattr__(name):', '    return name') },
      { 'a.py': line('import b', 'print(b.started)'), 'b.py': helpers, 'c.py': line('import b', 'b.started = True') },
      { 'a.py': line('import requests', 'from flask import Flask', 'print(requests.get, Flask)') },
      { 'shop/__init__.py': line('from .cart import total', '__all__ = ["total"]'), 'shop/cart.py': line('total = 5'), 'a.py': line('from shop import total', 'print(total)') },
    ],
    flawed: [
      { 'a.py': line('from b import sent', 'sent("Hello")'), 'b.py': helpers },
      { 'a.py': line('import b', 'b.sent("Hello")'), 'b.py': helpers },
      { 'shop/__init__.py': '', 'shop/cart.py': line('from .prices import total', 'print(total)') },
      { 'shop/__init__.py': '', 'shop/cart.py': line('from . import prices', 'print(prices.total)'), 'shop/prices.py': line('sum_of = 5') },
    ],
  },
]);

test('undefined-name: the note says what is missing and how to get it', async () => {
  const noteOf = async (files) => { const h = (await look(files)).hits.find((x) => x.rule === 'undefined-name'); return `${h?.line}: ${h?.note} | ${h?.example ?? ''}`; };
  assert.equal(await noteOf(flask(['@app.get("/notes")', 'def notes():', '    return jsonify(["Milk"])'])), '5: "jsonify" is never imported | from flask import jsonify');
  assert.equal(await noteOf({ 'a.py': line('print(np.zeros(3))') }), '1: "np" is never imported | import numpy as np');
  assert.equal(await noteOf({ 'a.py': line('class Shop:', '    LIMIT = 5', '    def full(self):', '        return LIMIT') }), '4: "LIMIT" belongs to the class. Inside a method, it is called self.LIMIT | self.LIMIT');
  assert.equal(await noteOf({ 'a.py': line('prices = [1, 2]', 'print(', '    sum(', '        price))') }), '4: "price". There is "prices" | ');
  assert.equal(await noteOf({ 'a.py': line('from b import LIMIT', 'send(LIMIT)'), 'b.py': helpers }), '2: "send" is in b.py, but this file never imports it | from b import send');
  assert.equal(await noteOf({ 'a.py': line('count = 0', 'def add():', '    count += 1') }), '3: "count" belongs to the file, but this line changes it | count = 0\n\ndef add():\n    global count\n    count += 1');
});
