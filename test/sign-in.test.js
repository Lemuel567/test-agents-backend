// Sign-ins that nobody checks: whoever types any password gets in.
import { cases } from './pairs.js';

const react = { react: '^19.0.0', 'react-router-dom': '^7.0.0' };
const FORM = '<form onSubmit={handleSubmit}><input type="email" aria-label="Email" value={email} onChange={(e) => setEmail(e.target.value)} /><input type="password" aria-label="Password" value={password} onChange={(e) => setPassword(e.target.value)} /><button>Log in</button>{error}</form>';
const part = (handler, form = FORM, more = '') => `import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
${more}
export default function Login({ onLogin }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const navigate = useNavigate();
  ${handler}
  return (${form});
}
`;
const sent = (body) => `const handleSubmit = async (e) => {\n    e.preventDefault();\n    ${body}\n  };`;
const provider = (body) => `import { createContext, useState } from 'react';
export const Auth = createContext(null);
export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const login = async (data) => {
    ${body}
  };
  return <Auth.Provider value={{ user, login }}>{children}</Auth.Provider>;
}
`;
const page = (body, script) => `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><title>Corner shop</title></head>
<body>
${body}
<script>
${script}
</script>
</body></html>
`;
const FIELDS = '<input type="email" id="email" name="email" aria-label="Email"><input type="password" id="password" name="password" aria-label="Password">';
const form = (attributes, button = '<button>Log in</button>') => `<form ${attributes}>${FIELDS}${button}</form>`;
const heard = (body) => `document.getElementById('login').addEventListener('submit', async (e) => {\n  e.preventDefault();\n  ${body}\n});`;
const angular = (body) => ({
  'src/app/login.component.ts': `import { Component } from '@angular/core';\n@Component({ selector: 'app-login', templateUrl: './login.component.html' })\nexport class LoginComponent {\n  email = '';\n  password = '';\n  constructor(private router: Router, private auth: AuthService) {}\n  login() {\n    ${body}\n  }\n}\n`,
  'src/app/login.component.html': '<form (ngSubmit)="login()"><input [(ngModel)]="email" name="email" type="email" aria-label="Email"><input [(ngModel)]="password" name="password" type="password" aria-label="Password"><button>Log in</button></form>\n',
});

cases([
  {
    rule: 'open-sign-in', about: 'a sign-in form in React', pkg: react,
    fine: [
      { 'src/Login.jsx': part(sent("const answer = await fetch('/api/login', { method: 'POST', body: JSON.stringify({ email, password }) });\n    if (answer.ok) navigate('/dashboard');\n    else setError('Wrong');")) },
      { 'src/Login.jsx': part(sent("const user = JSON.parse(localStorage.getItem('users') ?? '[]').find((u) => u.email === email && u.password === password);\n    if (!user) return setError('Wrong');\n    localStorage.setItem('user', user.email);\n    navigate('/dashboard');")) },
      { 'src/Login.jsx': part(sent('onLogin({ email, password });')) },
      { 'src/Login.jsx': part(sent("await login(email, password);\n    navigate('/');"), FORM, "import { login } from './api';") },
      { 'src/Login.jsx': part(sent("if (password !== confirmed) return setError('Not the same');\n    navigate('/welcome');"), FORM.replace('Log in', 'Create account')) },
      { 'src/Code.jsx': part(sent("setStep('code');"), FORM.replace('Log in', 'Continue')) },
    ],
    flawed: [
      { 'src/Login.jsx': part(sent("if (!email || !password) return setError('Please fill in both fields');\n    navigate('/dashboard');")) },
      { 'src/Login.jsx': part(sent("localStorage.setItem('isLoggedIn', 'true');\n    localStorage.setItem('email', email);\n    window.location.href = '/home';")) },
      { 'src/Login.jsx': part(sent('await new Promise((done) => setTimeout(done, 1000));\n    onLogin();')) },
      { 'src/Login.jsx': part("const signIn = () => { localStorage.setItem('token', 'demo'); navigate('/'); };", '<div><input type="email" aria-label="Email" /><input type="password" aria-label="Password" /><button onClick={signIn}>Sign in</button></div>') },
      { 'src/Login.jsx': part('', '<form><input type="email" aria-label="Email" /><input type="password" aria-label="Password" /><Link to="/home"><button type="button">Log in</button></Link></form>') },
    ],
  },
  {
    rule: 'open-sign-in', about: 'login() somewhere else in the app', pkg: react,
    fine: [
      // It only keeps who it was, after the server has said yes.
      { 'src/Auth.jsx': provider("localStorage.setItem('user', JSON.stringify(data));\n    setUser(data);"), 'src/Login.jsx': part(sent("const answer = await api.post('/login', { email, password });\n    login(answer.data);")) },
      { 'src/Auth.jsx': provider("const answer = await api.post('/login', data);\n    setUser(answer.data);"), 'src/Login.jsx': part(sent('await login({ email, password });')) },
      { 'src/slice.js': "import { createSlice } from '@reduxjs/toolkit';\nexport const slice = createSlice({ name: 'auth', initialState: { user: null }, reducers: { login: (state, action) => { state.user = action.payload; } } });\n", 'src/Login.jsx': part(sent('dispatch(login({ email, password }));')) },
    ],
    flawed: [
      { 'src/Auth.jsx': provider("const mock = { name: data.username };\n    localStorage.setItem('user', JSON.stringify(mock));\n    setUser(mock);\n    return true;"), 'src/Login.jsx': part(sent('await login({ username: email, password });')) },
      { 'src/store.js': "import { create } from 'zustand';\nexport const useAuth = create((set) => ({\n  user: null,\n  login: (email, password) => set({ user: { email }, isLoggedIn: true }),\n}));\n", 'src/Login.jsx': part(sent('login(email, password);')) },
    ],
  },
  {
    rule: 'open-sign-in', about: 'a sign-in form in an ordinary page',
    fine: [
      { 'login.html': page(form('id="login"'), heard("const answer = await fetch('/login', { method: 'POST', body: new FormData(e.target) });\n  if (answer.ok) location.href = 'shop.html';")) },
      { 'login.html': page(form('id="login"'), heard("const typed = document.getElementById('password').value;\n  if (await isRight(typed)) location.href = 'shop.html';")) },
      { 'login.html': page(form('action="/login" method="post"'), 'let a = 1;') },
      { 'join.html': page(form('id="login"', '<button>Create account</button>'), heard("location.href = 'welcome.html';")) },
    ],
    flawed: [
      { 'login.html': page(form('id="login"'), heard("const email = document.getElementById('email').value;\n  alert(`Welcome ${email}!`);\n  window.location.href = 'shop.html';")) },
      { 'login.html': page(form('onsubmit="signIn(event)"'), "function signIn(e) {\n  e.preventDefault();\n  localStorage.setItem('loggedIn', 'yes');\n  location.href = document.getElementById('role').value;\n}") },
      { 'login.html': page(form('', '<button><a href="shop.html">Log in</a></button>'), 'let a = 1;') },
      { 'login.html': page(`<div class="box">${FIELDS}<button onclick="location.href='shop.html'">Login</button></div>`, 'let a = 1;') },
    ],
  },
  {
    rule: 'open-sign-in', about: 'Vue and Pinia', pkg: { vue: '^3.5.0', 'vue-router': '^4.5.0', pinia: '^3.0.0' },
    fine: { 'src/Login.vue': '<script setup>\nimport { useAuth } from "./auth";\nconst auth = useAuth();\nasync function login() {\n  if (await auth.signIn(email.value, password.value)) router.push("/home");\n}\n</script>\n<template>\n  <form @submit.prevent="login"><input v-model="email" type="email" aria-label="Email"><input v-model="password" type="password" aria-label="Password"><button>Log in</button></form>\n</template>\n' },
    flawed: [
      { 'src/Login.vue': '<script setup>\nimport { ref } from "vue";\nimport { useRouter } from "vue-router";\nconst router = useRouter();\nconst email = ref("");\nconst password = ref("");\nfunction login() {\n  if (!email.value || !password.value) return;\n  router.push("/home");\n}\n</script>\n<template>\n  <form @submit.prevent="login"><input v-model="email" type="email" aria-label="Email"><input v-model="password" type="password" aria-label="Password"><button>Log in</button></form>\n</template>\n' },
      { 'src/auth.js': "import { defineStore } from 'pinia';\nexport const useAuth = defineStore('auth', {\n  state: () => ({ user: null }),\n  actions: {\n    async login(email, password) {\n      this.user = { email };\n      localStorage.setItem('user', JSON.stringify(this.user));\n    },\n  },\n});\n", 'src/Login.vue': '<script setup>\nimport { useAuth } from "./auth";\nconst auth = useAuth();\nconst send = () => auth.login(email.value, password.value);\n</script>\n<template><button @click="send">Log in</button></template>\n' },
    ],
  },
  {
    rule: 'open-sign-in', about: 'Angular', pkg: { '@angular/core': '^21.0.0' },
    fine: angular("this.auth.login(this.email, this.password).subscribe(() => this.router.navigate(['/home']));"),
    flawed: angular("if (!this.email || !this.password) return;\n    localStorage.setItem('user', this.email);\n    this.router.navigate(['/home']);"),
  },
  {
    rule: 'open-sign-in', about: 'Svelte', pkg: { svelte: '^5.0.0' },
    fine: { 'src/Login.svelte': '<script>\n  import { signIn } from "./api";\n  let email = $state("");\n  let password = $state("");\n  async function login(event) {\n    event.preventDefault();\n    if (await signIn(email, password)) window.location.href = "/home";\n  }\n</script>\n<form onsubmit={login}><input bind:value={email} type="email" aria-label="Email"><input bind:value={password} type="password" aria-label="Password"><button>Log in</button></form>\n' },
    flawed: { 'src/Login.svelte': '<script>\n  let email = $state("");\n  let password = $state("");\n  function login(event) {\n    event.preventDefault();\n    localStorage.setItem("user", email);\n    window.location.href = "/home";\n  }\n</script>\n<form onsubmit={login}><input bind:value={email} type="email" aria-label="Email"><input bind:value={password} type="password" aria-label="Password"><button>Log in</button></form>\n' },
  },
  {
    // A form that compares the password with something is no made-up success.
    rule: 'fake-success', about: 'a sign-in that compares the password itself', pkg: react,
    fine: { 'src/Login.jsx': part(sent("const user = accounts.find((u) => u.email === email && u.password === password);\n    if (!user) return setError('Wrong');\n    navigate('/dashboard');"), FORM, "const accounts = JSON.parse(localStorage.getItem('accounts') ?? '[]');") },
    flawed: { 'src/Contact.jsx': part(sent("setError('');\n    alert('Thank you, your message was sent!');"), '<form onSubmit={handleSubmit}><input type="email" aria-label="Email" /><textarea aria-label="Message" /><button>Send</button></form>') },
  },
]);
