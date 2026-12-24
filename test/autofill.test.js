// Form fields that the browser could fill in for people, if it knew which is which.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import js from '../src/checks/js/index.js';
import pages from '../src/checks/web/pages.js';
import { makeProject, runCheck } from './helpers.js';

const needs = async (path, text) => {
  const project = makeProject({ [path]: text }, { pkg: { dependencies: { react: '^19.0.0' } } });
  const hits = await runCheck(/\.[jt]sx?$/.test(path) ? js : pages, project);
  return hits.filter((h) => h.rule === 'no-autofill').map((h) => /"(.+)"/.exec(h.note)[1]).join(', ');
};

test('pages and templates', async () => {
  const cases = [
    ['login.html', '<form method="post"><input type="email" name="email"><input type="password" name="password"><button>Log in</button></form>', 'email, current-password'],
    ['login.html', '<form method="post"><input type="email" name="email" autocomplete="email"><input type="password" name="password" autocomplete="current-password"></form>', ''],
    ['register.html', '<form><input name="firstName"><input name="last_name"><input type="tel" name="phone"><input type="password" name="password"><input type="password" name="confirm"></form>', 'given-name, family-name, tel, new-password, new-password'],
    ['settings.html', '<form><h2>Change password</h2><input type="password" name="oldPassword"><input type="password" name="newPassword"><input type="password" name="newPassword2"></form>', 'current-password, new-password, new-password'],
    ['checkout.html', '<form><input name="customer[full_name]"><input name="shipping.address1"><input name="shipping.address2"><input name="city"><input name="zipCode"><input name="coupon"></form>', 'name, street-address, address-level2, postal-code'],
    ['index.html', '<form class="newsletter"><input type="email" placeholder="Your email"><button>Subscribe</button></form>', 'email'],
    ['views/users/new.erb', '<form action="/signup"><input type="text" name="user[email]" id="user_email"><input type="password" name="user[password]"></form>', 'email, new-password'],
    ['Pages/Login.cshtml.html', '<form><input asp-for="Input.Email"><input asp-for="Input.Password" type="password"></form>', 'email, current-password'],
    ['src/Login.vue', '<template><div><input v-model="form.username"><input v-model="form.password" type="password"><button @click="go">Sign in</button></div></template>', 'username, current-password'],
    ['src/Login.vue', '<template><form><input v-model="email" :autocomplete="kind"><input v-bind="$attrs" type="password"></form></template>', ''],
    // The name of the page says more than its links.
    ['login.html', '<form><input name="username"><input type="password" name="password"><button>Log in</button><a href="/signup">New here? Sign up</a></form>', 'username, current-password'],
    ['signup.html', '<form><input type="email" name="email"><input type="password" name="password"><a href="/login">Already have an account? Log in</a></form>', 'email, new-password'],
    ['cart.html', '<form action="/checkout"><input name="credit_card_number"><input type="password" name="credit_card_cvv"></form>', 'cc-number, cc-csc'],
    // Hidden while typing, but no password of a person
    ['setup.html', '<form><input type="password" name="openaiApiKey"><input type="password" name="db_password"><input type="password" placeholder="Organization ID"></form>', ''],
    ['admin/users/create.html', '<form><input name="username"><input type="password" name="password"></form>', ''],
    ['admin/login.html', '<form><input name="username"><input type="password" name="password"></form>', 'username, current-password'],
    // Data about somebody else, or no personal data at all
    ['students.html', '<form><h2>Add student</h2><input name="name"><input type="email" name="email"><input name="phone"><button>Save</button></form>', ''],
    ['admin/users.html', '<form><h2>New user</h2><input name="name"><input type="email" name="email"><input type="password" name="password"></form>', ''],
    ['products.html', '<form><input name="name"><input type="number" name="price"><input type="search" name="email"></form>', ''],
    ['search.html', '<form><input name="city"><button>Find a hotel</button></form>', ''],
  ];
  for (const [path, text, expected] of cases) assert.equal(await needs(path, text), expected, `${path}: ${text.slice(0, 90)}`);
});

test('React forms', async () => {
  const form = (inside, top = '') => `import { useState } from 'react';\n${top}export default function Login() {\n  const [email, setEmail] = useState('');\n  return <form onSubmit={go}>${inside}</form>;\n}\n`;
  const cases = [
    [form('<input type="email" value={email} onChange={(e) => setEmail(e.target.value)} /><input type="password" name="password" />'), 'email, current-password'],
    [form('<input type="email" autoComplete="email" /><input type="password" autoComplete="current-password" />'), ''],
    [form('<input {...register("email")} /><input type="password" {...register("password")} /><button>Create an account</button>'), 'email, new-password', 'src/Welcome.jsx'],
    [form('<input {...props} type="email" /><input {...field} type="password" />'), ''],
    [form('<TextField label="Email" name="email" /><TextField type="password" name="password" />', "import { TextField } from '@mui/material';\n"), 'email, current-password'],
    [form('<Input type="email" name="email" /><Input type="password" name="password" />', "import { Input } from '@/components/ui/input';\n"), 'email, current-password'],
    // What a field of their own does with it is not known.
    [form('<Input type="email" name="email" /><Input type="password" name="password" />', "import Input from './Input';\n"), ''],
    [form('<h2>Add employee</h2><input name="name" /><input type="email" name="email" />'), ''],
  ];
  for (const [text, expected, path = 'src/Login.jsx'] of cases) assert.equal(await needs(path, text), expected, text.slice(0, 260));
});
