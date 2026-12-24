// Servers that answer GraphQL questions: how large a question may be, and whether the tools for developers are open to everyone.
import { closing, splitArguments } from '../text/reading.js';

const SERVER = /['"](?:apollo-server(?:-\w+)?|@apollo\/server(?:\/[\w./-]+)?|express-graphql|graphql-yoga|graphql-http(?:\/[\w./-]+)?|@nestjs\/graphql|mercurius|@graphql-yoga\/\w+|koa-graphql)['"]|^[ \t]*(?:from|import)\s+(?:graphene|graphene_django|strawberry|ariadne|flask_graphql|tartiflette)\b|\bGraphQL\\Server\\|graphql\.servlet|com\.graphql-java|GraphQL::Schema\b|github\.com\/(?:99designs\/gqlgen|graphql-go\/)/m;
const LIMITS = /depth-?_?limit|query-?_?complexity|cost-?_?analysis|graphql-armor|max_?(?:query_?)?(?:depth|complexity|cost|aliases|tokens)|query_?depth|Query(?:Depth|Cost|Complexity)|complexity_?limit|validation_?rules|onlyPersisted|persisted_?(?:only|documents)|no-schema-introspection/i;
const CODE = /^(javascript|typescript|python|php|java|kotlin|go|ruby)$/;

export const answersGraphql = (project) => project.files.some(isServer);

const isPlan = (f) => !f.isTest && (f.lang === 'schema' || (CODE.test(f.lang) && /gql`|graphql\(|buildSchema|typeDefs|type_defs|gql\(|#graphql/i.test(f.text)));

// Names of arguments that can only be a number, or yes and no, everywhere in the plan of the data.
export function numberArguments(project) {
  const numbers = new Set();
  const others = new Set();
  for (const file of project.files.filter(isPlan)) {
    const lists = [...file.text.matchAll(/\w\s*\(([^()]*:[^()]*)\)\s*:/g), ...file.text.matchAll(/\binput\s+\w+[^{\n]{0,200}\{([^{}]*)\}/g)];
    for (const [, list] of lists) for (const m of list.matchAll(/(\w+)\s*:\s*\[?\s*(\w+)/g)) (/^(Int|Float|Boolean)$/.test(m[2]) ? numbers : others).add(m[1]);
  }
  return new Set([...numbers].filter((name) => !others.has(name)));
}

export default {
  id: 'graphql',
  surface: 'GraphQL',
  fields: ['security'],
  notApplicable: 'The app does not answer GraphQL questions.',
  applies: (project) => project.files.some(isServer),

  async run({ project, report }) {
    const servers = project.files.filter(isServer);
    const at = (file, index) => ({ file: file.path, line: file.lineAt(Math.max(0, index)) });
    const lists = project.packages.map((p) => Object.keys(project.dependenciesOf(p)).join(' ')).join(' ');
    if (!LIMITS.test(project.codeText) && !LIMITS.test(lists)) {
      const loop = roundTrip(project);
      report({ rule: 'graphql-no-limit', ...at(servers[0], servers[0].text.search(SERVER)), certainty: loop ? 'likely' : 'potential', note: loop ? `A question can go round and round: ${loop}` : 'No limit on depth or cost was found' });
    }
    checkAnswers(project, report);
    for (const file of project.files) {
      if (file.isTest || !CODE.test(file.lang) || !/graphql|apollo/i.test(file.text)) continue;
      for (const m of file.text.matchAll(/\b(introspection|playground|graphiql|graphql_ide)\s*[:=]\s*(?:true|True|['"]graphiql['"])/g)) {
        const line = file.lines[file.lineAt(m.index) - 1];
        if (!/NODE_ENV|DEBUG|isDev|development|^\s*(?:\/\/|#|\*)/i.test(line)) report({ rule: 'graphql-tools-open', ...at(file, m.index), certainty: 'confirmed', note: m[0] });
      }
    }
  },
};

function isServer(f) {
  return !f.isTest && CODE.test(f.lang) && SERVER.test(f.text);
}

const PUBLIC = /^(log_?in|sign_?in|sign_?up|register|log_?out|sign_?out|create_?(?:user|account)|add_?user|refresh|forgot|reset|request_?(?:password|reset)|verify|confirm|activate|resend|contact|subscribe|social|google|facebook|github|authenticate|token)/i;
const KNOWS_WHO = /\b(?:context|ctx|contextValue|c)\b\??\.\s*(?:\w+\??\.){0,6}(?:user|currentUser|auth|session|userId|me|viewer|token|req|request|account|isAuth)\w*|\(\s*[^()]{0,200}?,\s*\{[^{}]{0,300}?\b(?:user|currentUser|userId|me|session|auth|viewer|token|req|isAuth|account)\b[^{}]{0,300}\}\s*(?:,\s*\w+\s*)?\)\s*(?:=>|\{)|require_?(?:auth|login|user)|check_?(?:auth|user|permission)|is_?auth|authenti|authori[sz]|get_?user_?id|ensure_?(?:auth|login)|forbidden|unauth|permission|combineResolvers|with_?auth|protect|guard/i;
const WRITES = /\.\s*(?:save|create|insert\w*|update\w*|delete\w*|remove|destroy|upsert|findByIdAnd\w+|findOneAnd\w+|push|splice)\s*\(|\b(?:INSERT\s+INTO|UPDATE\s+\w+\s+SET|DELETE\s+FROM)\b/i;

// Every question and change the server answers in JavaScript, and whether it looks at who is asking.
function checkAnswers(project, report) {
  const code = project.codeText;
  const answers = project.files.filter((f) => !f.isTest && /^(javascript|typescript)$/.test(f.lang) && /\b(?:Mutation|Query)\s*:\s*\{/.test(f.text)).flatMap((file) => ['Query', 'Mutation'].flatMap((kind) => membersOf(file, kind, project)));
  if (!answers.length) return;
  const isGuardedElsewhere = /graphql-shield|authChecker|schemaDirectives|@auth(?:enticated)?\b|@(?:hasRole|isAuthenticated|requiresAuth|protected)\b|applyMiddleware\s*\(/.test(code) || /\bcontext\s*:\s*(?:async\s*)?\([^)]*\)\s*=>\s*\{[^;]*;[\s\S]{0,400}?\bif\s*\(\s*!\s*\w+[^)]*\)\s*(?:\{\s*)?throw/.test(code);
  const hasLogin = answers.some((a) => KNOWS_WHO.test(a.code)) || /jsonwebtoken|jose['"]|passport|express-session|next-auth|@clerk/.test(code);
  const isChecked = answers.some((a) => a.kind === 'Mutation' && KNOWS_WHO.test(a.code));
  project.endpoints ??= [];
  for (const a of answers) {
    const isPublic = PUBLIC.test(a.name);
    const login = KNOWS_WHO.test(a.code) ? 'yes' : isPublic ? 'public' : isGuardedElsewhere || !a.code ? 'unknown' : 'no';
    if (project.endpoints.length < 400) project.endpoints.push({ method: a.kind === 'Query' ? 'QUERY' : 'MUTATION', path: a.name, file: a.file.path, line: a.file.lineAt(a.index), guards: [], login });
    if (a.kind === 'Mutation' && login === 'no' && WRITES.test(a.code)) report({ rule: 'no-login-check', file: a.file.path, line: a.file.lineAt(a.index), certainty: hasLogin && isChecked ? 'likely' : 'potential', note: `The GraphQL change "${a.name}"${hasLogin ? '' : '. The app has no login at all, so anyone who can reach it can change this data'}` });
  }
}

// Mutation: { addPost: (parent, args) => { … }, removePost }
function membersOf(file, kind, project) {
  const out = [];
  for (const m of file.text.matchAll(new RegExp(`\\b${kind}\\s*:\\s*\\{`, 'g'))) {
    const open = m.index + m[0].length - 1;
    const end = closing(file.text, open);
    if (end < 0) continue;
    let from = open + 1;
    for (const part of splitArguments(file.text.slice(open + 1, end))) {
      const index = file.text.indexOf(part, from);
      from = index + part.length;
      const bare = part.replace(/^(?:\s*(?:\/\/[^\n]*|\/\*[\s\S]*?\*\/))+\s*/, '');
      const name = /^(?:async\s+)?['"]?(\w+)['"]?\s*(?=[:(]|$)/.exec(bare)?.[1];
      if (!name) continue;
      const other = /^\w+\s*(?::\s*(?:\w+\.)*(\w+)\s*)?$/.exec(bare);
      out.push({ kind, name, file, index: index + part.length - bare.length, code: other ? functionNamed(other[1] ?? name, project) : bare });
    }
  }
  return out;
}

// The code of a function that is written somewhere else.
function functionNamed(name, project) {
  const start = new RegExp(`(?:\\b(?:const|let|var)\\s+${name}\\s*(?::[^=\\n]+)?=(?!=)|\\bfunction\\s+${name}\\s*\\(|\\bexports\\.${name}\\s*=)`);
  for (const f of project.files) {
    if (f.isTest || !/^(javascript|typescript)$/.test(f.lang)) continue;
    const at = f.text.search(start);
    if (at < 0) continue;
    const open = f.text.slice(at).search(/\)\s*(?::[^={]{1,300})?(?:=>\s*)?\{/);
    if (open < 0) return f.text.slice(at, at + 1500);
    const brace = f.text.indexOf('{', at + open);
    const end = closing(f.text, brace);
    return f.text.slice(at, end < 0 ? at + 1500 : end);
  }
  return '';
}

// Finds types that point back at each other, such as User → posts → author → posts.
function roundTrip(project) {
  const points = new Map();
  for (const file of project.files) {
    if (!isPlan(file)) continue;
    for (const m of file.text.matchAll(/^[ \t]*(?:extend\s+)?type\s+(\w+)[^{\n]*\{([^{}]*)\}/gm)) {
      if (/^(Query|Mutation|Subscription)$/.test(m[1])) continue;
      const fields = [...m[2].matchAll(/^[ \t]*(\w+)\s*(?:\([^)]*\))?\s*:\s*(\[)?\s*(\w+)/gm)].map((f) => ({ name: f[1], many: Boolean(f[2]), to: f[3] }));
      points.set(m[1], [...(points.get(m[1]) ?? []), ...fields]);
    }
  }
  for (const start of points.keys()) {
    const waiting = [{ type: start, path: start, many: false }];
    const seen = new Set();
    while (waiting.length) {
      const { type, path, many } = waiting.shift();
      for (const f of points.get(type) ?? []) {
        if (f.to === start && (many || f.many)) return `${path} → ${f.name}`;
        if (points.has(f.to) && !seen.has(f.to)) waiting.push({ type: f.to, path: `${path} → ${f.name}`, many: many || f.many });
        seen.add(f.to);
      }
    }
  }
  return null;
}
