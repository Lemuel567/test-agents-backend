// AI features in the code of a server, for every language: user text inside the instructions, and answers that are run.
import { sentIn, valueAt } from '../decisions/sent.js';
import { brief, splitArguments } from '../text/reading.js';

// Java, Kotlin, C#, Go, Ruby and PHP. The names for JavaScript and Python are in ai.js.
export const SERVER_LANGUAGE = /^(?:java|kotlin|csharp|go|ruby|php)$/;
export const SERVER_LIBRARY = new RegExp([
  String.raw`\b(?:org\.springframework\.ai|dev\.langchain4j|com\.(?:theokanning\.)?openai|com\.anthropic|com\.aallam\.openai|com\.azure\.ai\.openai|com\.google\.(?:genai|cloud\.vertexai)|io\.github\.sashirestela)\b`,
  String.raw`\busing\s+(?:Azure\.AI\.|OpenAI\b|Microsoft\.(?:SemanticKernel|Extensions\.AI)|Anthropic\b|OllamaSharp|Betalgo)`,
  String.raw`"github\.com/(?:sashabaranov/go-openai|openai/openai-go|anthropics/anthropic-sdk-go|tmc/langchaingo|google/generative-ai-go|ollama/ollama)|"google\.golang\.org/genai"`,
  String.raw`\b(?:OpenAI|Anthropic)::Client\b|\bRubyLLM\b|\bLangchain::`,
  String.raw`\bOpenAI::(?:client|chat|factory)\(|\bOpenAI\\|\bOrhanerday\\|\bAnthropic(?:::client|\\)|\bLLPhant\\|\bPrism\\|\bGemini::`,
  String.raw`["'](?:gpt-\d|claude-\d?|gemini-\d|deepseek-(?:chat|reasoner)|text-davinci)`,
].join('|'));

// Where a question goes out to the model.
export const SERVER_ASKS = new RegExp([
  String.raw`\.(?:completions|messages|responses)\(\)\s*\.create\(|\bcreateChatCompletion\(|\.prompt\([^;]{0,600}?\.(?:call|stream)\(|\b\w*(?:chat|language|ai|llm)(?:Model|Client|Service|Assistant)\.(?:call|generate|chat|stream)\(`,
  String.raw`\b(?:CompleteChat|GetChatMessageContents?|InvokePrompt|GetChatCompletions|GetStreamingResponse)(?:Streaming)?(?:Async)?\(|\b\w*[cC]hat\w*\.GetResponseAsync\(`,
  String.raw`\bCreateChatCompletion\w*\(|\.Chat\.Completions\.New\w*\(|\.Messages\.New\w*\(|\.GenerateContent\w*\(|\bGenerateFromSinglePrompt\(`,
  String.raw`\.chat\(\s*parameters:|\.messages\(\s*(?:parameters|model):|\bRubyLLM\.chat|->(?:chat|messages|completions|responses)\(\)\s*->create|->as(?:Text|Structured)\(|->generateContent\(`,
  String.raw`/v1/(?:chat/completions|messages|responses)\b|:(?:stream)?[gG]enerateContent\b`,
].join('|'), 'i');

// What stands in front of the instructions.
const INSTRUCTIONS = new RegExp([
  String.raw`["']?\brole["']?\s*(?:=>|[:=])\s*(?:["'](?:system|developer)["']|(?:\w+\.)*(?:ChatMessageRoleSystem|ChatRole\.System|Role\.System|SYSTEM))\s*,\s*["']?content["']?\s*(?:=>|[:=])\s*`,
  String.raw`\bRole\s*:\s*(?:["'](?:system|developer)["']|(?:\w+\.)*ChatMessageRoleSystem)\s*,\s*Content\s*:\s*`,
  String.raw`\.(?:system|defaultSystem|setSystemPrompt|systemPrompt|systemInstruction|withSystemPrompt)\(\s*|->(?:withSystemPrompt|setSystemMessage|withSystemMessage)\(\s*`,
  String.raw`\bnew\s+(?:SystemMessage|SystemChatMessage|SystemPromptTemplate|ChatHistory)\(\s*|\b(?:SystemMessage|UserSystemMessage)\.(?:from|of)\(\s*|\b(?:Create|Add)SystemMessage\(\s*|\b(?:openai|anthropic)\.SystemMessage\(\s*|\bwith_instructions\(?\s*`,
  String.raw`\b(?:ChatMessage|Message)\(\s*(?:["']system["']|(?:\w+\.)*(?:ChatMessageRole\.SYSTEM(?:\.value\(\))?|ChatRole\.System|AuthorRole\.System))\s*,\s*`,
  String.raw`["']?\b(?:system|system_?(?:prompt|instructions?|message))["']?\s*(?:=>|:(?!:)|=(?![=>]))\s*(?=["'` + '`' + String.raw`$fF(]|\w+\.format|String\.format|fmt\.Sprintf|sprintf)`,
].join('|'), 'gi');
// The names in a value: request.question, $_POST['question'], params[:q]
const NAMES = /[$@]?(?<![\w.>])[A-Za-z_]\w*(?:(?:\??\.|->|::)\w+|\[[^[\]]{0,60}\]|\([^()]{0,80}\)){0,6}/g;
const BUILDS_TEXT = /^(?:String|string|fmt|str|text|format|sprintf|vsprintf|f|join|trim|new|await|if|else|for|in|and|or|not|null|nil|None|true|false|True|False)$/;

export function checkInstructionsIn(fn, hit) {
  if (!/system|instruction|developer/i.test(fn.text)) return;
  const sent = sentIn(fn);
  for (const m of fn.text.matchAll(INSTRUCTIONS)) {
    const at = m.index + m[0].length;
    const value = valueAt(fn.text, at);
    const name = /^\$?([A-Za-z_]\w*)$/.exec(value)?.[1];
    // String system = "You help. " + question; … .system(system)
    const made = name ? sent.valuesOf(name).find((v) => !isWhole(v)) ?? '' : '';
    const found = made ? sentPart(made, null) : sentPart(value, fn.bare.slice(at, at + value.length));
    if (!found) continue;
    hit('ai-input-in-instructions', fn.lineAt(m.index), isWhole(made || value) ? 'potential' : 'likely', `${brief(found)} is part of the instructions`);
  }

  // The part of a text that came from outside. `bare` is the same text without what stands in quotes.
  function sentPart(value, bare) {
    const code = bare ?? blank(value, fn);
    for (const n of code.matchAll(NAMES)) {
      const part = value.slice(n.index, n.index + n[0].length);
      if (BUILDS_TEXT.test(part) || /\b(?:id|Id|ID|locale|lang|language)\W*$/.test(part)) continue;
      const inside = /^(?:String\.format|string\.Format|fmt\.Sprintf|v?sprintf|format)\(/.exec(part);
      if (inside) {
        for (const a of splitArguments(value.slice(n.index + inside[0].length))) {
          const own = a.replace(/[)\s;]+$/, '');
          if (/^[$@A-Za-z_]/.test(own) && sent.isSent(own)) return own;
        }
      } else if (sent.isSent(part)) return part;
    }
    return null;
  }
}

const isWhole = (value) => /^[$@]?[\w.]+(?:(?:\.|->|::)\w+|\[[^[\]]{0,60}\]|\([^()]{0,80}\))*$/.test(value.trim());

// Leaves what stands between ${ and } in a text, and blanks the rest of it.
function blank(value, fn) {
  const at = fn.text.indexOf(value);
  return at < 0 ? value.replace(/"[^"\n]*"|'[^'\n]*'/g, (t) => ' '.repeat(t.length)) : fn.bare.slice(at, at + value.length);
}

const ANSWER = new RegExp([
  String.raw`\.call\(\)\s*\.(?:content|entity)\(|\.choices\(\)[^;]{0,60}\.message\(\)|\.getMessage\(\)\.getContent\(\)|\.aiMessage\(\)\.text\(\)|\b\w*(?:chat|language|ai|llm)(?:Model|Client|Service|Assistant)\.(?:generate|chat|call)\(`,
  String.raw`\.Content\[0\]\.Text|\.(?:CompleteChat|InvokePrompt|GetChatMessageContent)(?:Async)?\(|\.Choices\[0\]\.Message|\.Candidates\[0\]`,
  String.raw`\.dig\(\s*["']choices["']|\[["']choices["']\]\s*\[0\]|->choices\[0\]->message|->content\[0\]->text|->asText\(\)`,
].join('|'), 'i');
const RUNS = {
  java: /\b\w*(?:jdbcTemplate|entityManager|em|statement|stmt)\.(?:query\w*|update|execute\w*|createNativeQuery|createQuery)\(|\bgetRuntime\(\)\.exec\(|\bnew\s+ProcessBuilder\(|\.eval\(/gi,
  csharp: /\.(?:FromSqlRaw|ExecuteSqlRaw(?:Async)?|SqlQueryRaw)(?:<[^<>]{1,60}>)?\(|\bnew\s+\w*(?:Sql|SQLite|MySql|Npgsql)Command\(|\bProcess\.Start\(|\bCSharpScript\.\w+\(/g,
  go: /\b(?:db|DB|tx|conn|pool)\.(?:Query|Exec|QueryRow|Raw)(?:Context)?\(|\bexec\.Command(?:Context)?\(/g,
  ruby: /(?<![\w.])(?:eval|system|exec)\(|\.(?:execute|exec_query|find_by_sql|select_all)\(|\.instance_eval\(/g,
  php: /(?<![\w>:$])(?:eval|shell_exec|exec|system|passthru|popen|proc_open|mysqli_query|pg_query)\(|->(?:query|exec|unprepared|multi_query)\(|\bDB::(?:select|statement|unprepared|raw)\(/g,
};
RUNS.kotlin = RUNS.java;

// The answer of the model, or something made from it, in a place where text is run.
export function checkAnswersIn(fn, hit) {
  if (!ANSWER.test(fn.text) || !RUNS[fn.lang]) return;
  const names = new Set();
  const given = [...fn.text.matchAll(/(?<![\w.>])[$@]?(\w+)(?:\s*,\s*\w+)?\s*:?=(?![=>~])\s*/g)].map((m) => [m[1], valueAt(fn.text, m.index + m[0].length)]);
  for (let round = 0; round < 3; round++) for (const [name, value] of given) if (ANSWER.test(value) || holds(value, names)) names.add(name);
  for (const m of fn.text.matchAll(RUNS[fn.lang])) {
    const value = valueAt(fn.text, m.index + m[0].length);
    const bare = fn.bare.slice(m.index + m[0].length, m.index + m[0].length + value.length);
    const name = holds(bare, names);
    if (name || ANSWER.test(value)) return void hit('ai-answer-run', fn.lineAt(m.index), 'likely', `${name ? `"${name}" holds the answer and` : 'The answer'} goes into ${m[0].replace(/^[.>\s-]+/, '').replace(/\($/, '')}()`);
  }
}

const holds = (code, names) => [...names].find((n) => new RegExp(`(?<![\\w.>])[$@]?${n}\\b`).test(code));
