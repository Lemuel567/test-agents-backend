// Parts of an app that are there, but do nothing yet: buttons, forms, links, filler text and empty pages.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cases, line, look } from './pairs.js';

const page = (body, head = '') => `<!DOCTYPE html>
<html lang="en">
<head><meta charset="utf-8"><title>Corner shop</title>${head}</head>
<body>
${body}
</body>
</html>
`;
const react = { react: '^19.0.0', 'react-dom': '^19.0.0' };
const part = (body, before = '', inside = '') => `import { useState } from 'react';
${before}
export default function Shop({ onSave }) {
  ${inside}
  return (
    <section>
      ${body}
    </section>
  );
}
`;

cases([
  {
    rule: 'dead-button', about: 'a button in a page that nothing listens to',
    fine: [
      { 'index.html': page('<button onclick="add()">Add</button>\n<script>let n = 0;\nfunction add() { n += 1; document.title = `${n} things`; }</script>') },
      { 'index.html': page('<button id="add">Add</button>\n<script>document.getElementById("add").addEventListener("click", () => { document.body.classList.toggle("dark"); });</script>') },
      { 'index.html': page('<button class="add big">Add</button>\n<script src="shop.js"></script>'), 'shop.js': 'document.querySelectorAll(".add").forEach((b) => b.addEventListener("click", () => { document.body.append("one more"); }));\n' },
      { 'index.html': page('<button class="add">Add</button>\n<script>document.addEventListener("click", (e) => { if (e.target.closest(".add")) document.body.append("one more"); });</script>') },
      { 'index.html': page('<div class="list"><button>Add</button></div>\n<script>const list = document.querySelector(".list");\nlist.addEventListener("click", (e) => { document.body.append(e.target.textContent); });</script>') },
      { 'index.html': page('<button class="add">Add</button>\n<script src="https://code.jquery.com/jquery-3.7.1.min.js"></script><script>$(function () { $(".add").click(function () { $("body").append("one more"); }); });</script>') },
      { 'index.html': page('<form action="/search"><input name="q" aria-label="Words"><button>Search</button><button type="reset">Clear</button></form>') },
      { 'index.html': page('<button type="button" data-bs-toggle="collapse" data-bs-target="#menu">Menu</button><div id="menu">Menu</div>') },
      { 'index.html': page('<button popovertarget="more">More</button><div id="more" popover>More text</div>') },
      { 'index.html': page('<button form="order">Order</button><form id="order" action="/order" method="post"><input name="amount" aria-label="Amount"></form>') },
      { 'index.html': page('<button disabled>Sold out</button>') },
      { 'index.html': page('<a href="shop.html"><button type="button">Shop</button></a>'), 'shop.html': page('<h1>Shop</h1>') },
      { 'index.html': page('<button hx-post="/add">Add</button>') },
      { 'index.html': page('<table><form action="/delete" method="post"><tr><td><input type="hidden" name="id" value="3"><button type="submit">Delete</button></td></tr></form></table>') },
      { 'index.html': page('<button class="swiper-button-next">Next</button><script src="https://cdn.jsdelivr.net/npm/swiper@11/swiper-bundle.min.js"></script>') },
      { 'views/shop.blade.php': '<button wire:click="add">Add</button>\n<button @click="open = true">Open</button>\n<button x-on:click="open = true">Open</button>\n' },
      { 'src/shop.component.html': '<button (click)="add()">Add</button>\n<button type="button" [routerLink]="[\'/\']">Home</button>\n' },
      { 'src/Shop.vue': '<template>\n  <button @click="add">Add</button>\n  <form @submit.prevent="add"><button>Send</button></form>\n</template>\n<script setup>\nimport { ref } from "vue";\nconst n = ref(0);\nconst add = () => { n.value++; };\n</script>\n' },
    ],
    flawed: [
      { 'index.html': page('<button>Buy now</button>') },
      { 'index.html': page('<input type="button" value="Buy now">') },
      { 'index.html': page('<button class="buy">Buy now</button>\n<script src="shop.js"></script>'), 'shop.js': 'document.querySelector(".menu").addEventListener("click", () => { document.body.classList.toggle("open"); });\n' },
      { 'index.html': page('<button onclick="">Buy now</button>') },
      { 'index.html': page('<button onclick="alert(\'Coming soon!\')">Buy now</button>') },
      { 'index.html': page('<button onclick="buy()">Buy now</button>\n<script>function sell() { document.title = "Sold"; }</script>') },
      { 'index.html': page('<button id="buy">Buy now</button>\n<script>document.getElementById("buy").addEventListener("click", () => { console.log("bought"); });</script>') },
      { 'src/Shop.vue': '<template>\n  <button class="buy">Buy now</button>\n</template>\n<script setup>\nconst price = 5;\nconsole.log(price);\n</script>\n' },
    ],
  },
  {
    rule: 'dead-button', about: 'a button in a React app', pkg: react,
    fine: [
      { 'src/Shop.jsx': part('<button onClick={() => setN(n + 1)}>{n}</button>', '', 'const [n, setN] = useState(0);') },
      { 'src/Shop.jsx': part('<button onClick={onSave}>Save</button>') },
      { 'src/Shop.jsx': part('<button {...rest}>Save</button>', 'const rest = { onClick: () => window.print() };') },
      { 'src/Shop.jsx': part('<form onSubmit={onSave}><button>Save</button><input type="submit" value="Go" /></form>') },
      { 'src/Shop.jsx': part('<div onClick={onSave}><button>Save</button></div>') },
      { 'src/Shop.jsx': part('<DialogTrigger asChild><button>Open</button></DialogTrigger>', "import { DialogTrigger } from '@radix-ui/react-dialog';") },
      { 'src/Shop.jsx': part('<Link to="/cart"><button type="button">Cart</button></Link>', "import { Link } from 'react-router-dom';") },
      { 'src/Shop.jsx': part('<button disabled>Sold out</button>') },
      { 'src/Shop.jsx': part('<button type="submit" form="order">Order</button>') },
      { 'src/Shop.jsx': part('<button data-bs-toggle="modal" data-bs-target="#cart">Cart</button>') },
      { 'src/Shop.jsx': part('<button onMouseDown={onSave}>Hold</button>') },
      { 'src/Button.jsx': "export default function Button({ children, ...props }) {\n  return <button className=\"big\" {...props}>{children}</button>;\n}\n" },
      { 'src/Button.jsx': "export default function Button({ children, type }) {\n  return <button type={type}>{children}</button>;\n}\n" },
    ],
    flawed: [
      { 'src/Shop.jsx': part('<button className="buy">Buy now</button>') },
      { 'src/Shop.jsx': part('<button onClick={() => {}}>Buy now</button>') },
      { 'src/Shop.jsx': part('<button onClick={buy}>Buy now</button>', '', 'const buy = () => {\n    // TODO: open the payment page\n  };') },
      { 'src/Shop.jsx': part("<button onClick={() => console.log('buy')}>Buy now</button>") },
      { 'src/Shop.jsx': part("<button onClick={() => alert('This feature is coming soon')}>Buy now</button>") },
      { 'src/Shop.jsx': part('<Button variant="primary">Buy now</Button>', "import Button from 'react-bootstrap/Button';") },
      { 'src/Shop.tsx': part('<button className="buy">Buy now</button>') },
    ],
  },
  {
    rule: 'dead-form', about: 'a form that goes nowhere',
    fine: [
      { 'index.html': page('<form action="https://formspree.io/f/abc" method="post"><label>Email <input type="email" name="email"></label><button>Send</button></form>') },
      { 'index.html': page('<form id="contact"><label>Email <input type="email" name="email"></label><button>Send</button></form>\n<script>document.getElementById("contact").addEventListener("submit", async (e) => { e.preventDefault(); await fetch("/api/contact", { method: "POST", body: new FormData(e.target) }); });</script>') },
      { 'index.html': page('<form onsubmit="return send(this)"><label>Email <input type="email" name="email"></label><button>Send</button></form>\n<script>function send(form) { fetch("/api/contact", { method: "POST", body: new FormData(form) }); return false; }</script>') },
      { 'index.html': page('<form><label>Email <input id="email" type="email"></label><button id="send" type="button">Send</button></form>\n<script>const send = document.querySelector("#send");\nsend.onclick = () => fetch("/api/contact", { method: "POST", body: document.querySelector("#email").value });</script>') },
      { 'contact.php': '<?php if ($_POST) { save($_POST["email"]); } ?>\n' + page('<form method="post"><label>Email <input type="email" name="email"></label><button>Send</button></form>') },
      { 'index.html': page('<form data-netlify="true" name="contact"><label>Email <input type="email" name="email"></label><button>Send</button></form>') },
      { 'index.html': page('<form id="sum"><label>Price <input id="price" type="number"></label><button>Count</button><output id="total"></output></form>\n<script>document.querySelector("#sum").addEventListener("submit", (e) => { e.preventDefault(); document.querySelector("#total").textContent = document.querySelector("#price").value * 1.2; });</script>') },
      { 'index.html': page('<form><label>Size <select><option>Small</option></select></label></form>') },
    ],
    flawed: [
      { 'index.html': page('<form><label>Email <input type="email"></label><textarea aria-label="Message"></textarea><input type="button" value="Send"></form>') },
      { 'index.html': page('<form><label>Email <input type="email" name="email"></label><button type="submit">Send</button></form>') },
      { 'index.html': page('<form action="#"><label>Email <input type="email" name="email"></label><button>Subscribe</button></form>') },
      { 'index.html': page('<form action="contact.php" method="post"><label>Email <input type="email" name="email"></label><button>Send</button></form>') },
      { 'index.html': page('<form id="contact"><label>Email <input type="email" name="email"></label><button>Send</button></form>\n<script>document.getElementById("contact").addEventListener("submit", (e) => { e.preventDefault(); console.log("sent"); });</script>') },
      { 'index.html': page('<form action="/order" method="post"><label>Email <input type="email" id="email"></label><button>Order</button></form>') },
    ],
  },
  {
    rule: 'dead-form', about: 'a form in a React app that goes nowhere', pkg: react,
    fine: [
      { 'src/Shop.jsx': part('<form onSubmit={onSave}><input type="email" aria-label="Email" /><button>Send</button></form>') },
      { 'src/Shop.jsx': part('<form action={save}><input type="email" name="email" aria-label="Email" /><button>Send</button></form>', "import { save } from './actions';"), 'src/actions.js': "'use server';\nexport async function save(form) { await fetch('/api', { method: 'POST', body: form }); }\n" },
      { 'src/Shop.jsx': part('<form onSubmit={handleSubmit(send)}><input type="email" aria-label="Email" {...register("email")} /><button>Send</button></form>', "import { useForm } from 'react-hook-form';\nimport axios from 'axios';", 'const { register, handleSubmit } = useForm();\n  const send = (data) => axios.post("/api/contact", data);') },
      { 'src/Shop.jsx': part('<form onSubmit={(e) => { e.preventDefault(); setItems([...items, text]); }}><input aria-label="Task" value={text} onChange={(e) => setText(e.target.value)} /><button>Add</button></form>', '', "const [items, setItems] = useState([]);\n  const [text, setText] = useState('');") },
    ],
    flawed: [
      { 'src/Shop.jsx': part('<form><input type="email" aria-label="Email" /><button>Subscribe</button></form>') },
      { 'src/Shop.jsx': part('<form onSubmit={(e) => e.preventDefault()}><input type="email" aria-label="Email" /><button>Subscribe</button></form>') },
      { 'src/Shop.jsx': part('<form onSubmit={send}><input type="email" aria-label="Email" /><button>Subscribe</button></form>', '', 'const send = (e) => {\n    e.preventDefault();\n    console.log("send it");\n  };') },
    ],
  },
  {
    rule: 'fake-success', about: 'a form that says thank you and sends nothing', pkg: react,
    fine: [
      { 'src/Shop.jsx': part('<form onSubmit={send}><input type="email" aria-label="Email" /><button>Send</button></form>', '', "const send = async (e) => {\n    e.preventDefault();\n    await fetch('/api/contact', { method: 'POST', body: new FormData(e.target) });\n    alert('Thank you! We got your message.');\n  };") },
      { 'src/Shop.jsx': part('<form onSubmit={send}><input type="email" aria-label="Email" /><button>Send</button></form>', "import { sendMessage } from './mail';", "const send = (e) => {\n    e.preventDefault();\n    sendMessage(e.target.email.value);\n    alert('Thank you! We got your message.');\n  };") },
      { 'index.html': page('<form id="contact"><label>Email <input type="email"></label><button>Send</button></form>\n<script>document.querySelector("#contact").onsubmit = (e) => { e.preventDefault(); if (!e.target.elements[0].value) { alert("Please enter your email"); return; } e.target.submit(); };</script>') },
    ],
    flawed: [
      { 'src/Shop.jsx': part('<form onSubmit={send}><input type="email" aria-label="Email" /><button>Send</button></form>', '', "const send = (e) => {\n    e.preventDefault();\n    alert('Thank you! We got your message.');\n  };") },
      { 'src/Shop.jsx': part('{sent ? <p>Thank you for your message!</p> : <form onSubmit={send}><input type="email" aria-label="Email" /><button>Send</button></form>}', '', 'const [sent, setSent] = useState(false);\n  const send = (e) => {\n    e.preventDefault();\n    setSent(true);\n  };') },
      { 'index.html': page('<form id="contact"><label>Email <input type="email"></label><button>Send</button></form>\n<p id="note"></p>\n<script>document.querySelector("#contact").addEventListener("submit", (e) => { e.preventDefault(); document.querySelector("#note").textContent = "Your message was sent successfully"; e.target.reset(); });</script>') },
      { 'index.html': page('<form onsubmit="alert(\'Your order was placed\'); return false;"><label>Email <input type="email"></label><button>Order</button></form>') },
      { 'index.html': page('<button onclick="alert(\'Added to cart!\')">Add to cart</button>') },
    ],
  },
  {
    rule: 'field-not-sent', about: 'a field without a name',
    fine: [
      { 'index.html': page('<form action="/order" method="post"><label>Email <input type="email" name="email"></label><label>Note <input type="text" name="note"></label><button>Order</button></form>') },
      { 'index.html': page('<form action="/order" method="post" id="order"><label>Email <input type="email" name="email"></label><label>Note <input type="text" id="note"></label><button>Order</button></form>\n<script>document.querySelector("#order").addEventListener("submit", (e) => { e.preventDefault(); fetch("/order", { method: "POST", body: document.querySelector("#note").value }); });</script>') },
      { 'index.html': page('<form action="/order" method="post"><label>Email <input type="email" name="email"></label><input type="checkbox" id="show" onclick="toggle()"><button>Order</button></form>\n<script>function toggle() { document.body.classList.toggle("open"); }</script>') },
      // This field only shortens the list on the page.
      { 'index.html': page('<form action="/exam" method="post"><label>Title <input type="text" name="title"></label><input id="filter" placeholder="Filter by topic"><label><input type="checkbox" name="q" value="1"> Trees</label><button>Save</button></form>\n<script>document.getElementById("filter").addEventListener("input", (e) => { for (const l of document.querySelectorAll("label")) l.hidden = !l.textContent.includes(e.target.value); });</script>') },
    ],
    flawed: [
      { 'index.html': page('<form action="/order" method="post"><label>Email <input type="email" name="email"></label><label>Address <input type="text" id="address"></label><button>Order</button></form>') },
      // The script only looks at it.
      { 'index.html': page('<form action="/order" method="post" id="order"><label>Email <input type="email" name="email"></label><label>Address <input type="text" id="address"></label><button>Order</button></form>\n<script>document.getElementById("address").addEventListener("input", (e) => { e.target.classList.toggle("short", e.target.value.length < 5); });</script>') },
    ],
  },
  {
    rule: 'dead-link', about: 'a link that leads nowhere',
    fine: [
      { 'index.html': page('<a href="about.html">About</a><a href="#top">To the top</a><a href="#prices">Prices</a><h2 id="prices">Prices</h2>'), 'about.html': page('<h1>About us</h1>') },
      { 'index.html': page('<a href="#" onclick="show()">More</a>\n<script>function show() { document.body.classList.add("more"); }</script>') },
      { 'index.html': page('<a href="#" class="more">More</a>\n<script>document.querySelector(".more").addEventListener("click", () => { document.body.classList.add("more"); });</script>') },
      { 'index.html': page('<a href="#" data-bs-toggle="dropdown" class="nav-link">More</a>') },
      { 'index.html': page('<a href="#menu" class="skip">Skip</a><nav><a name="menu"></a></nav>') },
      { 'index.html': page('<a href="#">Corner shop</a>') },
      { 'index.html': page('<a class="navbar-brand">Corner shop</a>') },
    ],
    flawed: [
      { 'index.html': page('<a href="#">Our prices</a><a href="#">Delivery</a>') },
      { 'index.html': page('<a href="">Our prices</a>') },
      { 'index.html': page('<a>Our prices</a>') },
      { 'index.html': page('<a href="#prices">Our prices</a><h2 id="price">Prices</h2>') },
      { 'index.html': page('<section id="plan"><h2>Your plan</h2><p>Make a plan.</p><a href="#plan" class="button">Start planning</a></section>') },
      { 'index.html': page('<a href="#" class="smooth">Delivery</a>\n<script>document.querySelectorAll(\'a[href^="#"]\').forEach((a) => a.addEventListener("click", (e) => { e.preventDefault(); document.querySelector(a.getAttribute("href"))?.scrollIntoView(); }));</script>') },
    ],
  },
  {
    rule: 'dead-link', about: 'a link in a React app that leads nowhere', pkg: react,
    fine: [
      { 'src/Shop.jsx': part('<a href="#" onClick={onSave}>Save</a>') },
      { 'src/Shop.jsx': part('<a href="/prices">Prices</a>') },
      { 'src/Shop.jsx': part('<a href="#prices">Prices</a><h2 id="prices">Prices</h2>') },
      { 'src/Shop.jsx': part('<a {...rest}>Prices</a>', "const rest = { href: '/prices' };") },
    ],
    flawed: [
      { 'src/Shop.jsx': part('<a href="#">Prices</a>') },
      { 'src/Shop.jsx': part('<Nav.Link href="#link">Prices</Nav.Link>', "import Nav from 'react-bootstrap/Nav';") },
      { 'src/Shop.jsx': part('<Link to="#">Prices</Link>', "import { Link } from 'react-router-dom';") },
    ],
  },
  {
    rule: 'looks-clickable', about: 'something that looks like a link and does nothing', pkg: react,
    fine: [
      { 'src/Shop.jsx': part('<li className="cursor-pointer" onClick={onSave}>Save</li>') },
      { 'src/Shop.jsx': part('<div onClick={onSave}><span className="cursor-pointer">Save</span></div>') },
      { 'src/Shop.jsx': part('<div className="cursor-pointer"><a href="/prices">Prices</a></div>') },
      { 'src/Shop.jsx': part('<label className="cursor-pointer"><input type="checkbox" /> Remember me</label>') },
      { 'src/Shop.jsx': part('<Link to="/cart"><img className="cursor-pointer" src="/cart.png" alt="Cart" /></Link>', "import { Link } from 'react-router-dom';") },
      { 'src/Shop.jsx': part('<input type="range" className="cursor-pointer" aria-label="Size" onChange={onSave} />') },
      { 'src/Shop.jsx': part('<nav><ul><li><a href="/">Home</a></li><li><a href="/prices">Prices</a></li></ul></nav>') },
    ],
    flawed: [
      { 'src/Shop.jsx': part('<ul><li className="border-b cursor-pointer">Home</li><li className="border-b cursor-pointer">Prices</li></ul>') },
      { 'src/Shop.jsx': part('<BiSearch className="cursor-pointer" size={20} />', "import { BiSearch } from 'react-icons/bi';") },
      { 'src/Shop.jsx': part('<nav><ul><li>Home</li><li>Prices</li><li>Contact</li></ul></nav>') },
      { 'index.html': page('<div class="card">Shoes</div><div class="card">Hats</div>', '<style>.card { padding: 1em; cursor: pointer; }</style>') },
      { 'index.html': page('<header><ul><li>Home</li><li>Prices</li><li>Contact</li></ul></header>') },
    ],
  },
  {
    rule: 'placeholder-text', about: 'text that only fills the space',
    fine: [
      { 'index.html': page('<h1>Corner shop</h1><p>We sell bread, milk and fruit. Coming in autumn: pumpkins.</p>') },
      { 'index.html': page('<input aria-label="Email" placeholder="you@example.com">') },
      { 'index.html': page('<p>We look for “Lorem ipsum”, links to nowhere and other leftovers.</p>') },
      { 'names.js': "export const kinds = ['placeholder', 'button1', 'button2'];\ndocument.title = kinds[0];\n" },
      { 'docs/lorem.md': 'Lorem ipsum dolor sit amet is used by designers.\n', 'index.html': page('<h1>Corner shop</h1>') },
      // Usual headings and names of fields, and the buttons of an editor
      { 'index.html': page('<h3>Description</h3><p>Bread with nuts.</p><h3>Description</h3><p>Bread with seeds.</p>') },
      { 'src/Shop.jsx': part('<form onSubmit={save}><label>Description<textarea name="a" /></label><Field label="Description"><textarea name="b" /></Field><button>Save</button></form>', 'const save = (e) => { e.preventDefault(); send(new FormData(e.target)); };') },
      { 'src/Shop.jsx': part('{buttons.map((b) => <button key={b.title} title={b.title} onClick={() => format(b.as)}>{b.icon}</button>)}', "const buttons = [{ title: 'Heading 1', icon: 'H1', as: 'h1' }, { title: 'Heading 2', icon: 'H2', as: 'h2' }];") },
    ],
    flawed: [
      { 'index.html': page('<p>Lorem ipsum dolor sit amet, consectetur adipiscing elit.</p>') },
      { 'index.html': page('<h2>Heading 1</h2><p>Bread</p><h2>Heading 2</h2><p>Milk</p>') },
      { 'index.html': page('<p>Your text here</p>') },
      { 'index.html': page('<p>Call us: 123-456-7890 or write to info@example.com</p>') },
      { 'index.html': page('<p>shoes</p>'.repeat(12)) },
      { 'src/Shop.jsx': part('<p>Sed ut perspiciatis unde omnis iste natus error sit voluptatem accusantium.</p>') },
      { 'src/Shop.jsx': part('{texts.map((t) => <p key={t}>{t}</p>)}', "const texts = ['Lorem ipsum dolor sit amet, consectetur adipiscing elit'];") },
    ],
  },
  {
    rule: 'placeholder-image', about: 'pictures that only fill the space',
    fine: { 'index.html': page('<img src="https://cdn.example.org/shoes.jpg" alt="Shoes">') },
    flawed: [
      { 'index.html': page('<img src="https://via.placeholder.com/300x200" alt="Shoes">') },
      { 'index.html': page('<img src="https://picsum.photos/200" alt="Shoes">') },
      { 'src/Shop.jsx': part('<img src="https://placehold.co/600x400" alt="Shoes" />') },
    ],
  },
  {
    rule: 'template-page', about: 'the page that a tool made to start with', pkg: react,
    fine: { 'src/App.jsx': part('<h1>Corner shop</h1><p>Bread, milk and fruit.</p>') },
    flawed: [
      { 'src/App.jsx': part('<h1>Vite + React</h1><p>Edit <code>src/App.jsx</code> and save to test HMR</p>') },
      { 'src/App.js': part('<p>Edit <code>src/App.js</code> and save to reload.</p><a href="https://reactjs.org">Learn React</a>') },
      { 'index.html': page('<h1>Welcome to nginx!</h1><p>If you see this page, the nginx web server is successfully installed and working.</p>') },
    ],
  },
  {
    rule: 'empty-page', about: 'a page without anything on it',
    fine: [
      { 'index.html': page('<h1>Corner shop</h1><p>Bread, milk and fruit for the whole street, every day from seven in the morning.</p>') },
      { 'index.html': page('<div id="root"></div><script type="module" src="/src/main.js"></script>'), 'src/main.js': "document.querySelector('#root').textContent = 'Corner shop';\n" },
      { 'index.html': '<!doctype html><meta http-equiv="refresh" content="0; url=shop.html">\n', 'shop.html': page('<h1>Shop</h1><p>Bread, milk and fruit for the whole street, every day.</p>') },
      { 'views/empty.ejs': '' },
      { 'public/index.html': page('<noscript>You need JavaScript.</noscript><div id="root"></div>'), 'package.json': '{ "name": "shop", "dependencies": { "react-scripts": "5.0.1" } }', 'src/index.js': "document.getElementById('root').append('Corner shop');\n" },
    ],
    flawed: [
      { 'index.html': page('<h1>Corner shop</h1><a href="prices.html">Prices</a>'), 'prices.html': '' },
      { 'index.html': page('<h1>Corner shop</h1><a href="prices.html">Prices</a>'), 'prices.html': page('') },
      { 'index.html': page('<h1>Corner shop</h1><a href="prices.html">Prices</a>'), 'prices.html': page('<h1>Prices</h1>') },
    ],
  },
]);

test('a form without a goal is one finding, and its own button is not another one', async () => {
  const { hits } = await look({ 'index.html': page('<form><label>Email <input type="email"></label><button>Send</button></form>') });
  assert.deepEqual(hits.map((h) => h.rule).filter((r) => /^dead-/.test(r)), ['dead-form']);
});

test('a link that opens something is no dead link, and a dead one is not reported twice', async () => {
  const { hits } = await look({ 'index.html': page('<a href="#">Prices</a><a href="#">Delivery</a>') });
  assert.deepEqual([...new Set(hits.map((h) => h.rule).filter((r) => /link$/.test(r)))], ['dead-link']);
});

test('a finding says where it is, and what was expected', async () => {
  const { hits } = await look({ 'src/Shop.jsx': line("import { useState } from 'react';", 'export default function Shop() {', '  return (', '    <section>', '      <button className="buy">Buy now</button>', '    </section>', '  );', '}') }, react);
  const [hit] = hits.filter((h) => h.rule === 'dead-button');
  assert.equal(hit.line, 5);
  assert.match(hit.note, /Buy now/);
});

// Taken from finished projects, where the first version of these checks was wrong.
cases([
  {
    rule: 'dead-button', about: 'buttons that a framework, a script or another part of the app takes care of',
    fine: [
      { 'src/app/tabs.component.html': '<ul ngbNav>\n  <li [ngbNavItem]="1"><button ngbNavLink i18n>Links</button></li>\n</ul>\n', 'src/app/tabs.component.ts': "export const tabs = 1;\n" },
      { 'src/app/tag.component.html': '<button type="button" class="tag">{{ name }}</button>\n', 'src/app/tag.component.ts': "import { Component } from '@angular/core';\n@Component({ selector: 'app-tag', templateUrl: './tag.component.html' })\nexport class TagComponent {}\n", 'src/app/list.component.html': '<div><app-tag [name]="name" (click)="open(name)"></app-tag></div>\n' },
      { 'src/Net.vue': '<template>\n  <div><div v-if="false"><button type="button">Add</button></div><p>Networks</p></div>\n</template>\n' },
      { 'views/login.jsp': '<%@ page contentType="text/html" %>\n<div><button id="hint">Hint</button></div>\n<script>\n  var hash = <%= levelHash %>;\n  $("#hint").click(function () { $.get(hash, show); });\n</script>\n' },
      { 'index.html': page('<button onclick="return false;" data-toggle="modal" data-target="#sure">Delete</button>') },
      { 'app/views/_vote.html.erb': '<div><%= form_tag("/vote") do %><button type="submit" class="up">Up</button><% end %></div>\n' },
      { 'src/Chat.jsx': "export default function Chat({ clear }) {\n  return (\n    <button\n      onClick={async () => {\n        const { confirm } = await import('./dialog.js');\n        confirm({ title: 'Sure?', onOk: clear });\n      }}\n    >\n      Clear\n    </button>\n  );\n}\n" },
      { 'src/Store.jsx': "import { useStore } from './store.js';\n\nexport default function Star({ id }) {\n  const { toggleFeatured, createItem } = useStore();\n  return (\n    <div>\n      <button onClick={() => toggleFeatured(id)}>Star</button>\n      <button onClick={() => createItem(id)}>Copy</button>\n    </div>\n  );\n}\n", 'src/store.js': "export { useStore } from 'some-store';\n" },
      { 'src/editor.js': "const createElement = (tag, options) => Object.assign(document.createElement(tag), options);\nconst button = createElement('button', { className: 'bold' });\nbutton.onclick = () => document.execCommand('bold');\ndocument.body.append(button);\n" },
    ],
    flawed: [
      { 'src/Side.svelte': '<script>\n  let isOpen = false;\n</script>\n<aside><button class="close" aria-label="Close">x</button>{isOpen}</aside>\n' },
      { 'index.html': page('<button id="one">One</button><button id="two">Two</button>\n<script>document.querySelector("#one").addEventListener("click", () => location.reload());</script>\n<script>document.title = "Shop";</script>') },
    ],
  },
  {
    rule: 'dead-form', about: 'forms that are watched, or sent by their button',
    fine: [
      { 'src/Login.jsx': "import { useState } from 'react';\n\nexport default function Login({ login }) {\n  const [name, setName] = useState('');\n  return (\n    <form onSubmit={(e) => e.preventDefault()}>\n      <input name=\"name\" value={name} onChange={(e) => setName(e.target.value)} />\n      <button type=\"submit\" onClick={() => login(name)}>Sign in</button>\n    </form>\n  );\n}\n" },
      { 'src/Settings.jsx': "export default function Settings({ control, Field }) {\n  return (\n    <form onSubmit={(e) => e.preventDefault()}>\n      <input name=\"size\" {...control.size} />\n    </form>\n  );\n}\n" },
      { 'index.html': page('<form onsubmit="return false;"><input name="phone" type="tel"><button type="button" onclick="login()">Sign in</button></form>\n<script>function login() { fetch("/login", { method: "POST" }); }</script>') },
      { 'templates/pet.html': '<html xmlns:th="http://www.thymeleaf.org"><body><form th:object="${pet}" method="post"><input type="text" th:field="*{name}"><button type="submit">Add</button></form></body></html>\n', 'src/main/java/Pets.java': 'class Pets {}\n' },
    ],
    flawed: { 'src/Login.jsx': "import { useState } from 'react';\n\nexport default function Login() {\n  const [name, setName] = useState('');\n  return (\n    <form onSubmit={(e) => e.preventDefault()}>\n      <input name=\"name\" value={name} onChange={(e) => setName(e.target.value)} />\n      <button type=\"submit\">Sign in</button>\n    </form>\n  );\n}\n" },
  },
  {
    rule: 'dead-link', about: 'links that open a menu',
    fine: [
      { 'index.html': page('<nav><ul><li class="dropdown"><a href="#">Products</a><ul class="menu"><li><a href="shoes.html">Shoes</a></li></ul></li></ul></nav>') },
      { 'src/Top.jsx': "import { Link } from 'react-router-dom';\n\nexport default function Top({ user }) {\n  return (\n    <div className=\"dropdown\">\n      <Link to=\"#\">{user.name}</Link>\n      <ul className=\"dropdown-content\"><li><Link to=\"/profile\">Profile</Link></li></ul>\n    </div>\n  );\n}\n" },
      { 'templates/side.html': '<ul><li data-toggle="collapse" data-target="#more"><a href="#">More</a></li></ul>{{ user }}\n' },
      { 'src/save.js': "const a = window.document.createElement('a');\na.download = 'list.csv';\na.click();\n" },
    ],
    flawed: [
      { 'index.html': page('<p><a>https://github.com/anna/shop</a></p>') },
      { 'index.html': page('<nav><ul><li><a href="#">Products</a></li><li><a href="shoes.html">Shoes</a></li></ul></nav>') },
    ],
  },
  {
    rule: 'looks-clickable', about: 'styles that count for another part of the app only',
    fine: [
      { 'src/app/list.component.html': '<div><span class="name">Anna</span></div>\n', 'src/app/other.component.scss': 'span { cursor: pointer; }\n' },
      { 'index.html': page('<div class="head"><span>Shop</span></div>\n<link rel="stylesheet" href="shop.scss">'), 'shop.scss': '.list {\n  span { cursor: pointer; }\n}\n' },
      { 'index.html': page('<table class="files"><thead><tr><th>Name</th></tr></thead></table>'), 'shop.css': '.files tr { cursor: pointer; }\n' },
    ],
    flawed: { 'index.html': page('<div class="list"><span>Shoes</span></div>'), 'shop.scss': '.list {\n  span { cursor: pointer; }\n}\n' },
  },
]);

cases([
  {
    rule: 'dead-button', about: 'buttons whose handler stands inside or around them, or that become a link',
    fine: [
      { 'package.json': '{"name":"a","version":"1.0.0"}\n', 'src/Names.jsx': "import { Button } from '@mantine/core';\nimport { Link } from 'react-router-dom';\n\nexport const Names = () => <Button renderRoot={(props) => <Link {...props} to=\"/faces\" />}>Name people</Button>;\n" },
      { 'src/Sheet.jsx': "import { Modal, Pressable, Text } from 'react-native';\n\nexport const Sheet = ({ onClose }) => (\n  <Modal>\n    <Pressable onPress={onClose}>\n      <Pressable onPress={() => {}}><Text>Choose an album</Text></Pressable>\n    </Pressable>\n  </Modal>\n);\n" },
      { 'src/More.jsx': "import { ActionIcon, Menu } from '@mantine/core';\n\nexport const More = ({ remove }) => (\n  <Menu>\n    <Menu.Target><ActionIcon onClick={(e) => e.stopPropagation()}>…</ActionIcon></Menu.Target>\n    <Menu.Dropdown><Menu.Item onClick={remove}>Remove</Menu.Item></Menu.Dropdown>\n  </Menu>\n);\n" },
      { 'src/Lane.jsx': "export const Lane = ({ editor }) => (\n  <button type=\"button\" onClick={(e) => { e.stopPropagation(); editor.commands.select({ kind: 'music' }); }}>Music</button>\n);\n" },
      { 'src/Find.jsx': "import { useRef } from 'react';\n\nexport function Find() {\n  const field = useRef(null);\n  return <div><input ref={field} name=\"q\" onChange={(e) => window.find(e.target.value)} /><button type=\"button\" onClick={() => field.current.focus()}>Find</button></div>;\n}\n" },
      { 'src/app/picker.component.html': '<div><button class="color"><div [id]="id" class="dot" (click)="toggle()"></div></button></div>\n', 'src/app/picker.component.ts': 'export const picker = 1;\n' },
    ],
    flawed: { 'src/Card.jsx': "export const Card = () => (\n  <section>\n    <h2>Shoes</h2>\n    <button type=\"button\" onClick={(e) => e.stopPropagation()}>Buy</button>\n  </section>\n);\n" },
  },
  {
    rule: 'looks-clickable', about: 'a style that buttons share with other parts',
    fine: { 'src/thumbs.css': '.thumb { cursor: pointer; }\n', 'src/Thumbs.jsx': "import './thumbs.css';\n\nexport const Thumbs = ({ items, show }) => items.map((m) => (m.isCurrent ? <span className=\"thumb current\" key={m.id}>{m.name}</span> : <button type=\"button\" className=\"thumb\" key={m.id} onClick={() => show(m)}>{m.name}</button>));\n" },
    flawed: { 'src/thumbs.css': '.thumb { cursor: pointer; }\n', 'src/Thumbs.jsx': "import './thumbs.css';\n\nexport const Thumbs = ({ items }) => items.map((m) => <span className=\"thumb\" key={m.id}>{m.name}</span>);\n" },
  },
]);

cases([
  {
    rule: 'dead-form', about: 'a form that only empties its fields', pkg: react,
    fine: [
      { 'index.html': page('<form id="news"><label>Email <input type="email" name="email"></label><button>Join</button></form>\n<script>const form = document.querySelector("#news");\nform.addEventListener("submit", (event) => { event.preventDefault(); fetch("/api/news", { method: "POST", body: new FormData(form) }); form.reset(); });</script>') },
      { 'index.html': page('<form id="clock"><label>Seconds <input type="number" name="seconds"></label><button>Start</button></form>\n<script>document.querySelector("#clock").addEventListener("submit", (event) => { event.preventDefault(); timer.reset(); });</script>') },
    ],
    flawed: [
      { 'index.html': page('<form id="news"><label>Email <input type="email" name="email"></label><button>Join</button></form>\n<script>const form = document.querySelector("#news");\nform.addEventListener("submit", (event) => { event.preventDefault(); form.reset(); });</script>') },
      { 'src/Shop.jsx': part('<form onSubmit={(e) => { e.preventDefault(); e.target.reset(); }}><input type="email" aria-label="Email" /><button>Join</button></form>') },
      { 'src/Shop.jsx': part('<form onSubmit={handleSubmit(() => reset())}><input type="email" aria-label="Email" {...register("email")} /><button>Join</button></form>', "import { useForm } from 'react-hook-form';", 'const { register, handleSubmit, reset } = useForm();') },
    ],
  },
  {
    rule: 'dead-button', about: 'buttons that another part gives their work', pkg: react,
    fine: [
      { 'src/Shop.jsx': part('<Slider {...settings}><p>Bread</p></Slider>', "import Slider from 'react-slick';", 'const settings = { dots: true, prevArrow: <button className="left">Back</button>, nextArrow: <button className="right">Next</button> };') },
      { 'src/Shop.vue': '<template>\n  <button v-b-toggle.menu type="button">Menu</button>\n</template>\n' },
      { 'src/Shop.jsx': part('<form onSubmit={onSave}><button type="reset">Empty all fields</button><button type="button" onClick={(e) => e.target.form.reset()}>Start again</button></form>') },
    ],
    flawed: [
      { 'src/Shop.jsx': part('{parts.top}', '', 'const parts = { top: <button className="buy">Buy</button> };') },
      { 'src/Shop.vue': '<template>\n  <button v-show="open" type="button">Menu</button>\n</template>\n' },
    ],
  },
  {
    rule: 'dead-link', about: 'a link around a part that works', pkg: react,
    fine: { 'src/Shop.jsx': part('<a href="#"><i className="fa fa-heart" onClick={onSave} /></a>') },
    flawed: { 'src/Shop.jsx': part('<a href="#"><i className="fa fa-heart" /></a>') },
  },
  {
    rule: 'placeholder-text', about: 'units and stickers that stand next to many things',
    fine: [
      { 'index.html': page(Array.from({ length: 14 }, (_, i) => `<div class="card"><h3>Bread ${i}</h3><p class="price">7${i} <span>Dollars only</span></p></div>`).join('\n')) },
      { 'index.html': page(Array.from({ length: 14 }, (_, i) => `<div class="card"><span class="badge">Special price</span><h3>Bread ${i}</h3></div>`).join('\n')) },
    ],
    flawed: { 'index.html': page(Array.from({ length: 14 }, () => '<div class="card"><h3 class="title">Product name</h3></div>').join('\n')) },
  },
]);

test('a button without words is named by its icon', async () => {
  const notes = async (body, before = '') => (await look({ 'src/Shop.jsx': part(body, before) }, react)).hits.filter((h) => /^dead-/.test(h.rule)).map((h) => h.note);
  assert.match((await notes('<button className="round"><FaShoppingCart /></button>', "import { FaShoppingCart } from 'react-icons/fa';"))[0], /^The button with the icon "shopping cart"/);
  assert.match((await notes('<button className="round"><i className="fa fa-search" /></button>'))[0], /^The button with the icon "search"/);
  assert.match((await notes('<button className="round"><TrashIcon /></button>', "import { TrashIcon } from '@heroicons/react/24/outline';"))[0], /^The button with the icon "trash"/);
  assert.match((await notes('<button className="round"><img src={logo} alt="" /></button>', "import logo from './logo.svg';"))[0], /^This button/);
});

test('a script is also found when the folders were lost in an upload', async () => {
  const files = { 'index.html': page('<button id="add">Add</button>\n<button id="pay">Pay now</button>\n<script src="js/shop.js"></script>'), 'shop.js': 'document.getElementById("add").addEventListener("click", () => { document.body.append("one more"); });' };
  const dead = (hits) => hits.filter((h) => h.rule === 'dead-button').map((h) => h.line);
  assert.deepEqual(dead((await look(files)).hits), [6]);
  // Two scripts with this name: nobody can say which one was meant, so nothing is said about the buttons.
  assert.deepEqual(dead((await look({ ...files, 'old/shop.js': 'export const old = 1;' })).hits), []);
});

test('a page that holds a whole packed app is left alone', async () => {
  const packed = `!function(e){${'var a=e.b(1),c=a.d("x");'.repeat(90)}}(window);`;
  const { hits } = await look({ 'docs.html': page(`<div id="docs"><button class="sc-a">Post</button></div>\n<script>${packed}</script>`) });
  assert.deepEqual(hits.filter((h) => h.rule === 'dead-button'), []);
});
