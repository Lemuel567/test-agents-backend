import assert from 'node:assert/strict';
import { test } from 'node:test';
import ai from '../src/checks/project/ai.js';
import api from '../src/checks/project/api.js';
import js from '../src/checks/js/index.js';
import { makeProject, rulesOf, runCheck } from './helpers.js';

const OPENAI = "import OpenAI from 'openai';\n";
const ASK = "const r = await client.chat.completions.create({ model: 'm', messages });\n";
const PY = 'from openai import OpenAI\nclient = OpenAI()\nr = client.chat.completions.create(model="m", messages=m)\n';

// [rule, what, file, code with the flaw, code without it]
const CASES = [
  ['ai-key-in-app', 'browser', 'src/chat.jsx', `${OPENAI}import { useState } from 'react';\nconst client = new OpenAI({ apiKey: import.meta.env.VITE_OPENAI_KEY, dangerouslyAllowBrowser: true });`, "import { useState } from 'react';\nexport const ask = (q) => fetch('/api/ask', { method: 'POST', body: q });\n// api.openai.com is called by the server"],
  ['ai-key-in-app', 'an address', 'src/chat.jsx', "import { useState } from 'react';\nexport const ask = (q) => fetch('https://api.openai.com/v1/chat/completions', { headers: { Authorization: `Bearer ${KEY}` }, body: q });", "import express from 'express';\nexport const ask = (q) => fetch('https://api.openai.com/v1/chat/completions', { headers: { Authorization: `Bearer ${KEY}` }, body: q });"],
  ['ai-key-in-app', 'Flutter', 'lib/chat.dart', "import 'package:flutter/material.dart';\nimport 'package:google_generative_ai/google_generative_ai.dart';\nfinal model = GenerativeModel(model: 'm', apiKey: key);", "import 'package:flutter/material.dart';\nimport 'package:google_generative_ai/google_generative_ai.dart';\nfinal answer = await post('/ask');"],
  ['ai-answer-run', 'code', 'server.js', `${OPENAI}${ASK}const answer = r.choices[0].message.content;\neval(answer);`, `${OPENAI}${ASK}const answer = r.choices[0].message.content;\nres.json({ answer });`],
  ['ai-answer-run', 'query', 'app.py', `${PY}sql = r.choices[0].message.content\nquery = sql.strip()\ncursor.execute(query)`, `${PY}answer = r.choices[0].message.content\ncursor.execute("INSERT INTO chats (answer) VALUES (%s)", (answer,))`],
  ['ai-answer-run', 'command', 'app.py', `${PY}command = r.choices[0].message.content\nsubprocess.run(command, shell=True)`, `${PY}command = r.choices[0].message.content\nprint(command)\nsubprocess.run(["ls", folder])`],
  ['ai-answer-run', 'database agent', 'app.py', 'from langchain.agents import create_sql_agent\nagent = create_sql_agent(llm, db=db)', 'from langchain.agents import create_agent\nagent = create_agent(llm)'],
  ['ai-can-run-code', 'tool', 'app.py', 'from langchain_experimental.tools import PythonREPLTool\ntools = [PythonREPLTool()]', 'from langchain.tools import tool\ntools = [search]'],
  ['ai-input-in-instructions', 'JavaScript', 'server.js', `${OPENAI}const messages = [{ role: 'system', content: \`You help \${req.body.name} with \${topic}\` }];`, `${OPENAI}const messages = [{ role: 'system', content: \`Today is \${today}\` }, { role: 'user', content: \`Question: \${req.body.question}\` }];`],
  ['ai-input-in-instructions', 'Python', 'app.py', `${PY}messages = [{"role": "system", "content": f"Answer this: {user_input}"}]`, `${PY}messages = [{"role": "system", "content": f"Today is {today}"}, {"role": "user", "content": user_input}]`],
  ['model-code-trusted', 'model', 'app.py', 'from transformers import AutoModel\nm = AutoModel.from_pretrained("x/y", trust_remote_code=True)', 'from transformers import AutoModel\nm = AutoModel.from_pretrained("x/y")'],
];

for (const [rule, what, path, bad, good] of CASES) {
  test(`${rule}: ${what}`, async () => {
    const flawed = makeProject({ [path]: bad }, { pkg: null });
    assert.equal(ai.applies(flawed), true);
    assert.ok(rulesOf(await runCheck(ai, flawed)).includes(rule), 'the flaw is found');
    assert.ok(!rulesOf(await runCheck(ai, makeProject({ [path]: good }, { pkg: null }))).includes(rule), 'clean code is left alone');
  });
}

test('a key that people type in themselves is not given away', async () => {
  const project = makeProject({ 'src/chat.jsx': `${OPENAI}import { useState } from 'react';\nconst client = new OpenAI({ apiKey: localStorage.getItem('key'), dangerouslyAllowBrowser: true });` }, { pkg: null });
  assert.deepEqual((await runCheck(ai, project)).map((h) => [h.rule, h.certainty]), [['ai-key-in-app', 'potential']]);
});

test('questions without a limit', async () => {
  const server = (more = '') => ({ 'server.js': `import express from 'express';\nimport OpenAI from 'openai';\nconst client = new OpenAI();\nconst app = express();\n${more}app.post('/api/chat', async (req, res) => {\n  const r = await client.chat.completions.create({ model: 'm', messages: [{ role: 'user', content: req.body.q }] });\n  res.json(r);\n});\napp.listen(3000);` });
  const look = async (files) => {
    const project = makeProject(files);
    await runCheck(js, project);
    await runCheck(api, project);
    return (await runCheck(ai, project)).filter((h) => h.rule === 'ai-no-limit');
  };
  assert.deepEqual((await look(server())).map((h) => [h.line, h.certainty]), [[6, 'likely']]);
  assert.deepEqual(await look(server("import { rateLimit } from 'express-rate-limit';\napp.use(rateLimit({ limit: 20 }));\n")), []);
});
