// Apps that use an AI model: who can read the key, what happens with the answers, and who can ask questions.
import { functionsIn } from '../decisions/functions.js';
import { sideOf } from '../js/side.js';
import { isPhoneApp } from '../phone/index.js';
import { brief, closing, splitArguments, withoutComments } from '../text/reading.js';
import { checkAnswersIn, checkInstructionsIn, SERVER_ASKS, SERVER_LANGUAGE, SERVER_LIBRARY } from './ai-servers.js';
import { LIMITER } from './logins.js';

const SCRIPT = /^(javascript|typescript|vue|svelte|astro)$/;
const PHONE = /^(dart|swift|kotlin|java)$/;
const LIBRARY = /['"](?:openai|@anthropic-ai\/[\w-]+|@google\/(?:generative-ai|genai)|ai|@ai-sdk\/[\w-]+|langchain|@langchain\/[\w-]+|cohere-ai|replicate|groq-sdk|@mistralai\/mistralai|ollama|@huggingface\/inference|together-ai)(?:\/[\w./-]+)?['"]|^[ \t]*(?:from|import)\s+(?:openai|anthropic|google\.generativeai|google\.genai|langchain\w*|llama_index|cohere|mistralai|groq|transformers|ollama|litellm|crewai|autogen|smolagents|pydantic_ai|huggingface_hub)\b|\bfrom\s+google\s+import\s+genai\b|package:(?:google_generative_ai|dart_openai|chat_gpt_sdk|langchain\w*)\//m;
const ADDRESS = /\b(?:api\.openai\.com|api\.anthropic\.com|generativelanguage\.googleapis\.com|api\.groq\.com|api\.mistral\.ai|api\.cohere\.(?:ai|com)|openrouter\.ai\/api|api\.deepseek\.com|api\.together\.xyz|api\.perplexity\.ai)\b/;
const ASKS = /\.(?:chat\.completions|completions|responses|messages)\.(?:create|stream|parse)\s*\(|\b(?:generate|stream)(?:Text|Object)\s*\(|\.generateContent(?:Stream)?\s*\(|\.generate_content\s*\(|\bChatCompletion\.create\s*\(|\b\w*(?:chain|llm|agent)\w*\.(?:a?invoke|run|predict|call)\s*\(|\/v1\/(?:chat\/completions|messages|responses)\b|:(?:stream)?generateContent\b/i;

const usesAi = (f) => !f.isTest && (((SCRIPT.test(f.lang) || PHONE.test(f.lang) || f.lang === 'python') && (LIBRARY.test(f.text) || ADDRESS.test(f.text)))
  || (SERVER_LANGUAGE.test(f.lang) && (SERVER_LIBRARY.test(f.text) || ADDRESS.test(f.text))));
const commentFree = (f) => withoutComments(f.text, f.lang);

export default {
  id: 'ai',
  surface: 'AI features',
  fields: ['security'],
  notApplicable: 'The app does not use an AI model.',
  applies: (project) => project.files.some(usesAi),

  async run({ project, report }) {
    const isPhone = isPhoneApp(project);
    let firstAsk = null;
    const readers = new Set();
    for (const file of project.files) {
      if (!usesAi(file)) continue;
      readers.add(file);
      const code = commentFree(file);
      const isPython = file.lang === 'python';
      const hit = (rule, index, certainty, note) => report({ rule, file: file.path, line: file.lineAt(index), certainty, note });
      const side = SCRIPT.test(file.lang) ? sideOf(file, project) : PHONE.test(file.lang) ? (isPhone ? 'browser' : 'server') : 'server';
      checkKey(code, side, hit);
      if (SERVER_LANGUAGE.test(file.lang) && !isPhone) {
        const ask = file.isExample ? null : SERVER_ASKS.exec(code);
        if (ask) firstAsk ??= { hit, index: ask.index };
      }
      if (PHONE.test(file.lang) || SERVER_LANGUAGE.test(file.lang)) continue;
      checkAnswers(code, isPython, hit);
      checkTools(code, isPython, hit);
      checkInstructions(code, isPython, hit);
      const ask = side === 'browser' || file.isExample ? null : ASKS.exec(code);
      if (ask) firstAsk ??= { hit, index: ask.index };
    }
    if (!isPhone) for (const fn of functionsIn(project)) {
      if (!readers.has(fn.file)) continue;
      const hit = (rule, line, certainty, note) => report({ rule, file: fn.file.path, line, certainty, note });
      checkInstructionsIn(fn, hit);
      checkAnswersIn(fn, hit);
    }
    const lists = project.packages.map((p) => Object.keys(project.dependenciesOf(p)).join(' ')).join(' ');
    const pages = isPhone ? [] : functionsIn(project).filter((fn) => fn.isPage && readers.has(fn.file)); // Plain PHP pages are addresses too.
    if (firstAsk && (project.endpoints?.length || pages.length) && ![project.codeText, project.packageText, lists].some((t) => LIMITER.test(t))) {
      const hasLogin = project.endpoints?.some((e) => e.login === 'yes') || pages.some((p) => p.isGuarded);
      firstAsk.hit('ai-no-limit', firstAsk.index, hasLogin ? 'potential' : 'likely', hasLogin ? 'No limit on the number of questions was found' : 'The app has no login and no limit on the number of questions');
    }
  },
};

// People may also bring a key of their own. Then nothing is given away.
const TYPED_KEY = /(?:api_?key|token)\w*['"]?\s*[:=][^;\n]{0,400}?(?:localStorage|sessionStorage|getItem|prompt\(|useState|\.value\b|\.text\b|props\.|settings\.)|\bset\w*(?:Api|API)Key\b/;
const PUBLIC_KEY = /import\.meta\.env|process\.env|\b(?:VITE|NEXT_PUBLIC|REACT_APP|EXPO_PUBLIC)_|['"`](?:sk-|AIza)/;

function checkKey(code, side, hit) {
  const allowed = /(?<!['"`])\bdangerouslyAllowBrowser\s*:\s*true\b/.exec(code);
  if (allowed) {
    const isOwn = TYPED_KEY.test(code) || !PUBLIC_KEY.test(code);
    return hit('ai-key-in-app', allowed.index, isOwn ? 'potential' : 'confirmed', isOwn ? 'Fine only if everybody types in a key of their own' : 'dangerouslyAllowBrowser: true');
  }
  if (side !== 'browser') return undefined;
  const use = /\bnew\s+(?:GoogleGenerativeAI|GoogleGenAI)\s*\(|\bGenerativeModel\s*\(/.exec(code) ?? (/authorization|x-api-key|x-goog-api-key|[?&]key=|\bapi_?key\b/i.test(code) ? ADDRESS.exec(code) : null);
  if (use) hit('ai-key-in-app', use.index, TYPED_KEY.test(code) ? 'potential' : 'likely', TYPED_KEY.test(code) ? 'Fine only if everybody types in a key of their own' : 'The AI service is called from the app itself');
  return undefined;
}

const ANSWER = /\.choices\s*(?:\?\.)?\[\s*0\s*\]\s*\??\.\s*(?:message|text)\b|\.content\s*\[\s*0\s*\]\s*\.\s*text\b|\.output_text\b|\.response\.text\s*\(|\.candidates\s*\[|\b\w*(?:chain|llm|agent)\w*\.(?:a?invoke|run|predict)\s*\(|\.generate_content\s*\(/;
const RUNS = /(?<![.\w])(eval|exec|execSync|execFile|spawn|spawnSync)\s*\(|\bnew\s+(Function)\s*\(|\b((?:child_process|cp)\.\w+|vm\.run\w+|os\.system|os\.popen|subprocess\.\w+)\s*\(|\.(query|execute|executemany|executescript|\$queryRawUnsafe|\$executeRawUnsafe|unsafe|raw)\s*\(|\b(read_sql(?:_query)?)\s*\(/g;

// The answer, or something made from it, in a place where text is run.
function checkAnswers(code, isPython, hit) {
  const names = new Set();
  const assignments = [...code.matchAll(/(?:^|[;{}])[ \t]*(?:(?:const|let|var)\s+)?(\w+)\s*(?::\s*[\w[\], |]+)?=(?!=)\s*([^;\n]+)/gm)];
  for (const m of code.matchAll(/\{\s*(?:text|object|content)\s*(?::\s*(\w+))?[^{}]{0,300}\}\s*=\s*await\s+generate(?:Text|Object)\s*\(/g)) names.add(m[1] ?? 'text');
  for (let round = 0; round < 3; round++) {
    const has = names.size ? new RegExp(`(?<![.\\w])(?:${[...names].join('|')})\\b(?!\\s*=[^=])`) : null;
    for (const m of assignments) if (ANSWER.test(m[2]) || has?.test(m[2])) names.add(m[1]);
  }
  for (const m of code.matchAll(RUNS)) {
    const open = m.index + m[0].length - 1;
    const end = closing(code, open);
    const inside = code.slice(open + 1, end < 0 ? open + 300 : end);
    const first = (splitArguments(inside)[0] ?? '').replace(isPython ? /(?<![fF])("(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*')/g : /"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'/g, '""');
    const name = [...names].find((n) => new RegExp(`(?<![.\\w])${n}\\b`).test(first));
    if (name || ANSWER.test(first)) hit('ai-answer-run', m.index, 'likely', `${name ? `"${name}" holds the answer and` : 'The answer'} goes into ${m.slice(1).find(Boolean)}()`);
  }
}

const TOOLS = /\b(PythonREPLTool|PythonAstREPLTool|PythonREPL|PythonInterpreterTool|ShellTool|BashProcess|LLMMathChain|PALChain|LocalCommandLineCodeExecutor|create_pandas_dataframe_agent|create_csv_agent|create_python_agent)\s*\(|\b(allow_dangerous_code)\s*=\s*True\b/g;

function checkTools(code, isPython, hit) {
  const seen = new Set();
  for (const m of code.matchAll(TOOLS)) {
    const name = m[1] ?? m[2];
    if (seen.has(name)) continue;
    seen.add(name);
    hit('ai-can-run-code', m.index, 'likely', name);
  }
  for (const m of code.matchAll(/\bnew\s+SqlDatabase|\bSQLDatabase(?:Toolkit|Chain)\b(?=[.(])|\bcreate_sql_agent\s*\(/g)) {
    if (!seen.has('sql')) hit('ai-answer-run', m.index, 'potential', 'The model writes its own database queries. Give it an account that can only read');
    seen.add('sql');
  }
  if (!isPython) return;
  for (const m of code.matchAll(/\btrust_remote_code\s*=\s*True\b/g)) hit('model-code-trusted', m.index, 'confirmed', 'trust_remote_code=True');
  for (const m of code.matchAll(/\ballow_dangerous_deserialization\s*=\s*True\b/g)) hit('unsafe-deserialization', m.index, 'potential', 'Safe only for files that your own app made');
}

const FROM_USER = /\breq(?:uest)?\.(?:body|query|params|args|form|json)\b/;
const LIKE_USER = /^(?:\w+\.)*(?:user_?(?:input|message|prompt|query|question|text)|question|query|prompt|input|message)$/i;

// A system message with the text of a user inside it.
function checkInstructions(code, isPython, hit) {
  for (const m of code.matchAll(/\brole['"]?\s*[:=]\s*['"](?:system|developer)['"]\s*,\s*['"]?content['"]?\s*[:=]\s*|\bsystem(?:Prompt|Instruction|_prompt|_instruction)?['"]?\s*[:=]\s*(?=[`fF])/g)) {
    const rest = code.slice(m.index + m[0].length, m.index + m[0].length + 6000);
    const text = isPython ? /^[fF](?:"""([\s\S]*?)"""|'''([\s\S]*?)'''|"((?:\\.|[^"\\\n])*)"|'((?:\\.|[^'\\\n])*)')/.exec(rest)?.slice(1).find((t) => t !== undefined) : /^`((?:\\.|[^`\\])*)`/.exec(rest)?.[1];
    if (!text) continue;
    const holes = [...text.matchAll(isPython ? /\{([^{}]+)\}/g : /\$\{([^{}]+)\}/g)].map((h) => h[1].trim());
    const bad = holes.find((h) => FROM_USER.test(h)) ?? holes.find((h) => LIKE_USER.test(h));
    if (bad) hit('ai-input-in-instructions', m.index, FROM_USER.test(bad) ? 'likely' : 'potential', `${brief(bad)} is part of the instructions`);
  }
}
