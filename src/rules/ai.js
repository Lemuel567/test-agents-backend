// Flaws in apps that use an AI model.
const field = 'security';
const V = (s) => `CVSS:3.1/${s}`;

export default {
  'ai-key-in-app': {
    field, severity: 'high', cwe: 'CWE-522', cvss: V('AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:N/A:N'),
    title: 'The key for an AI service is sent to every user',
    why: 'Anyone can read what runs in a browser or on a phone. With your key, others can use the AI service and you pay the bill.',
    fix: 'Call the AI service from your own server. Keep the key there, and let the app ask your server.',
  },
  'ai-answer-run': {
    field, severity: 'high', cwe: 'CWE-94', cvss: V('AV:N/AC:H/PR:N/UI:N/S:U/C:H/I:H/A:H'),
    title: 'The answer of an AI model is run as code',
    why: 'Nobody knows for sure what a model will answer, and people can steer it with what they type. If the answer is run as code, a command or a database query, they can make your server do things.',
    fix: 'Treat the answer like text from a stranger. Let the model choose from a fixed list of actions, and check every value before you use it.',
  },
  'ai-can-run-code': {
    field, severity: 'high', cwe: 'CWE-94', cvss: V('AV:N/AC:H/PR:N/UI:N/S:U/C:H/I:H/A:H'),
    title: 'An AI model can run its own code on the server',
    why: 'The model decides what is run. Someone who can write to it, or who wrote a page that it reads, can steer that decision.',
    fix: 'Leave this tool out. If you need it, run the code in a closed-off container without secrets or internet access.',
  },
  'ai-input-in-instructions': {
    field, severity: 'medium', cwe: 'CWE-1427', cvss: V('AV:N/AC:L/PR:N/UI:N/S:U/C:L/I:L/A:N'),
    title: 'User text is mixed into the instructions for an AI model',
    why: 'The model cannot tell where your instructions end and the text of the user begins, so people can give it new instructions.',
    fix: 'Keep your instructions in the system message and send the text of the user as a message of its own. Never rely on the model to keep a secret or to decide what someone may do.',
    example: "messages: [\n  { role: 'system', content: RULES },\n  { role: 'user', content: question },\n]",
  },
  'ai-no-limit': {
    field, severity: 'medium', cwe: 'CWE-799', cvss: V('AV:N/AC:L/PR:N/UI:N/S:U/C:N/I:N/A:L'),
    title: 'Nothing limits how much people use the AI service',
    why: 'Every question costs you money. A program can ask thousands in a few minutes, and the bill is yours.',
    fix: 'Limit the number of questions for each person and the length of the answers. Also set a spending limit at the AI service itself.',
  },
  'model-code-trusted': {
    field, severity: 'medium', cwe: 'CWE-829', cvss: V('AV:N/AC:H/PR:N/UI:R/S:U/C:H/I:L/A:L'),
    title: 'Code that comes with a downloaded AI model is run',
    why: 'This setting runs program code from the model\'s page. Whoever published the model decides what it does on your computer.',
    fix: 'Choose a model that works without it. If you cannot, read its code first and pin the exact version with revision="…".',
  },
};
