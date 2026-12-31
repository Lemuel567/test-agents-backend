// An AI model often reports what SENTINEL has found already, in other words and at another line. A topic says which words and which rules mean the same flaw.
const MISSING = /\b(?:no|not|never|nobody|nothing|missing|without|lacks?|lacking|absent|cannot|can['’]?t|unable)\b/i;

// words: all of these stand in its title. not: words that make it another flaw. rules: the names SENTINEL has for it
// Most of them need one change for the whole app, so they count once. The ones with "near" count for that many lines of the same file.
const TOPICS = [
  { words: [/\b[cx]srf\b|cross.?site request|request forger|forged (?:requests?|forms?)/i], rules: ['csrf-off'] },
  {
    words: [/limit|throttl|lock.?out|brute.?forc|guess/i, /log.?in|sign.?in|passwords?\b|credential|attempts?\b|brute/i],
    not: /reset|\bcodes?\b|\botp\b|\bpins?\b|sign.?up|regist|upload|comment|mail|search|exam|quiz|time|minute|weak|short|easy|simple|strength|length|default|hard.?coded/i, rules: ['login-no-rate-limit'],
  },
  { words: [/passwords?\b/i, /reset|recover|forg[eo]t|new password/i, MISSING], not: /token|codes?\b|links?\b|expir|check|verif|limit|\bold\b|current|confirm|anyone|any account|others?\b/i, rules: ['no-password-reset'] },
  {
    words: [/(?:delet|remov|clos|eras)\w*\W{1,3}(?:\w+\W{1,3}){0,3}accounts?\b|\baccounts?\W{1,3}(?:\w+\W{1,3}){0,3}(?:delet|remov|clos)/i, MISSING],
    not: /check|auth|permission|owner|confirm|verif|anyone|any user|others?\b|roles?\b|log.?in|admin|orders?\b|posts?\b|data|records?\b|left|remain|stay|orphan/i, rules: ['no-account-deletion'],
  },
  { words: [/e-?mail/i, /verif|confirm|belong|prove/i, MISSING], not: /format|syntax|invalid|pattern|sent|sending|order/i, rules: ['email-not-verified'] },
  { words: [/security headers?|content.?security.?policy|\bcsp\b|clickjack|x-frame|\bhsts\b|nosniff/i], rules: ['no-security-headers', 'site-no-csp', 'site-weak-csp', 'site-can-be-framed', 'site-no-hsts', 'site-no-nosniff'] },
  { words: [/cookies?\b/i, /secure|http.?only|same.?site|flags?\b|protect|script|configur|attribut|https/i], rules: ['weak-login-cookie', 'cookie-not-secure', 'site-weak-cookie'] },
  { words: [/debug/i], not: /\blogs?\b|logging|print|console|statement|output/i, rules: ['debug-mode-on', 'development-server', 'inside-page-open'] },
  { words: [/\bcors\b|any (?:web)?site can (?:call|use|read)|(?:all|any) origins?\b/i], rules: ['cors-any-site', 'cors-any-site-login', 'site-any-site-login'] },
  {
    words: [/\btime\b|timer|deadline|countdown|\blate\b/i, /server|enforc|browser|client|bypass|after (?:the )?(?:time|deadline|end)/i, /exam|quiz|test|submi|answer|limit|timer|deadline|attempt/i],
    rules: ['time-limit-in-browser'],
  },
  { words: [/passwords?\b/i, /length|strength|complex|short|weak|polic|\bany password|rules?\b|requirement/i], not: /hash|reset|md5|\bsha|crypt|plain|hard.?coded|default|admin|seed|sample|demo/i, rules: ['no-password-rule'] },
  { words: [/passwords?\b/i, /plain|clear.?text|unhashed|not hashed|without hash|weak hash|md5|\bsha-?1\b/i], not: /reset|\blogs?\b/i, rules: ['plain-text-password', 'fast-password-hash', 'weak-hash'] },
  {
    words: [/enumerat|(?:reveal|tell|leak|show|expos|disclos)\w*\W{1,3}(?:\w+\W{1,3}){0,4}(?:which|who|whether|if)\b.{0,40}\b(?:accounts?|users?|e-?mails?|names?)\b.{0,20}(?:exist|regist|known)/i], rules: ['login-reveals-users'],
  },
  { words: [/(?:local|session|browser).?storage/i, /token|jwt|log.?in|session/i], rules: ['token-in-browser-storage'] },
  { words: [/\bindex(?:es)?\b/i, /database|tables?\b|columns?\b|quer/i, MISSING], rules: ['column-no-index'] },
  {
    near: Infinity, words: [/hard.?coded|(?:secret|api|private|signing|encryption).?keys?\b|(?:default|fallback|built.?in|ready.?made|sample|demo|seed)\w*\W{1,3}(?:\w+\W{1,3}){0,2}(?:secrets?|passwords?|keys?|accounts?|admin)\b|passwords? in (?:the )?(?:code|source)/i],
    rules: ['hardcoded-secret', 'default-secret', 'easy-secret', 'leaked-key', 'hardcoded-login', 'easy-first-account', 'password-on-page', 'database-password-in-url', 'db-no-password', 'test-key', 'browser-api-key', 'leaked-webhook', 'docker-secret', 'secret-in-public-setting'],
  },
  { near: 15, words: [/sql.?injection|(?:quer(?:y|ies)|sql)\b.{0,40}(?:concat|unsaniti[sz]ed|unescaped|joined|string)/i], rules: ['sql-injection', 'sql-string-building', 'nosql-injection'] },
  { near: 15, words: [/\bxss\b|cross.?site script|unescaped|raw html|inner.?html|(?:html|script) injection/i], rules: ['xss-from-input', 'html-from-variable'] },
  { near: 30, words: [/\brace\b|same (?:time|moment)|simultaneous|concurren|at once|(?:stock|balance|seats?)\b.{0,40}(?:check|negative|below)/i], rules: ['race-on-balance', 'used-twice-at-once'] },
  { near: 30, words: [/(?:error|exception|stack)\w*\W{1,3}(?:\w+\W{1,3}){0,3}(?:details?|traces?|leak|expos)|(?:leak|expos|show|reveal|return|disclos)\w*\W{1,3}(?:\w+\W{1,3}){0,3}(?:internal|error details|exception|stack)/i], not: MISSING, rules: ['error-details-leak'] },
  { near: 30, words: [/pagina|whole tables?|(?:all|every) (?:rows?|records?|entries)|unbounded/i, /load|fetch|read|return|quer|pagina|get/i], rules: ['load-everything', 'page-size-open'] },
];

/** What a flaw is about, judged by its title, or null. */
export const topicOf = (title) => TOPICS.find((t) => t.words.every((w) => w.test(title)) && !t.not?.test(title)) ?? null;

/** Whether SENTINEL has found this flaw itself. at: { file, line }. hits: its findings in the whole app */
export function isCovered(title, at, hits) {
  const topic = topicOf(title);
  return Boolean(topic) && hits.some((h) => topic.rules.includes(h.rule) && (!topic.near || (h.file === at.file && Math.abs(h.line - at.line) <= topic.near)));
}

/** Whether two titles are about one thing that has to be changed once for the whole app. */
export function isOneTopic(a, b) {
  const topic = topicOf(a);
  return Boolean(topic) && !topic.near && topic === topicOf(b);
}
