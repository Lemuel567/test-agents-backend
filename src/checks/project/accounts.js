// Links to set a new password, and signing in through another company. In every language.
import { sideOf } from '../js/side.js';
import { withoutComments } from '../text/reading.js';

const CODE = /^(javascript|typescript|python|php|java|kotlin|csharp|go|ruby)$/;
const RESET = /reset|forgot|recover/i;
const TOKEN_NAME = /\b(?:reset_?(?:password_?|pass_?|pwd_?)?(?:token|code|key|hash|otp)|(?:password|pass|pwd)_?reset_?(?:token|code|key|hash|otp)?|forgot_?(?:password_?)?(?:token|code|otp|key)|(?:set|find(?:One|User)?_?by_?|get_?by_?|exists_?by_?|where)(?:password_?)?reset_?(?:password_?)?(?:token|code|key|hash|otp))\b/gi;

// The address in the browser's request. Whoever sends the request can write anything there.
const HOST = /\breq(?:uest)?\.(?:headers\.(?:host|origin|referer)\b|headers\[\s*['"](?:host|origin|x-forwarded-host)['"]\s*\]|(?:get|header)\(\s*['"](?:host|origin|x-forwarded-host)['"]\s*\)|hostname\b|host\b(?!_)|host_url\b|url_root\b|base_url\b|host_with_port\b)|\$_SERVER\[\s*['"](?:HTTP_HOST|SERVER_NAME)['"]\s*\]|\brequest\.getServerName\(\)|getHeader\(\s*"(?:Host|Origin)"\s*\)|\bRequest\.Host\b|\br\.Host\b/;
const LINK = /\/[\w/.-]*(?:reset|forgot|recover)|[?&][\w-]*(?:token|key|code)=/i;

const ENDS = /(?:reset|forgot|token|otp|code|link)\w*[\s_.]*(?:exp|valid_?(?:until|to|for)|until|ttl|lifetime|max_?age|time|date|created|sent|issued)|(?:exp(?:ir\w*|ires?)?|valid_?until|valid_?to|ttl)\w*[\s_.]*(?:reset|token|otp|code|link|at|in|on|date|time)|\bexpir\w*|\bmax_age\b|TimedSerializer|PasswordResetTokenGenerator|default_token_generator|PasswordResetView|INTERVAL\s+\d+\s+(?:MINUTE|HOUR|DAY)|setex\b|\bEX\b/i;

const OUTSIDE = /accounts\.google\.com\/o\/oauth2|github\.com\/login\/oauth\/authorize|facebook\.com\/(?:v[\d.]+\/)?dialog\/oauth|login\.microsoftonline\.com\/[^\s'"`]*authorize|discord(?:app)?\.com\/(?:api\/)?oauth2\/authorize|linkedin\.com\/oauth\/v2\/authorization|accounts\.spotify\.com\/authorize|appleid\.apple\.com\/auth\/authorize|slack\.com\/oauth\/(?:v2\/)?authorize/;

const usable = (f) => !f.isTest && !f.isExample && CODE.test(f.lang);
const isServerSide = (f, project) => !/^(javascript|typescript)$/.test(f.lang) || sideOf(f, project) !== 'browser';

export default {
  id: 'accounts',
  surface: 'Password reset and sign-in with other accounts',
  fields: ['security'],
  notApplicable: 'The app has no password reset and no sign-in through another company.',
  applies: (project) => project.files.some((f) => usable(f) && (OUTSIDE.test(f.text) || /\bnew\s+\w*Strategy\s*\(/.test(f.text) || new RegExp(TOKEN_NAME.source, 'i').test(f.text) || (RESET.test(f.text) && HOST.test(f.text)))),

  async run({ project, report }) {
    const files = project.files.filter(usable);
    for (const file of files) {
      if (isServerSide(file, project)) checkLinks(file, report);
      checkSignIn(file, project, report);
    }
    checkEnd(files.filter((f) => isServerSide(f, project)), report);
  },
};

// `http://${req.headers.host}/reset/${token}`
function checkLinks(file, report) {
  const text = withoutComments(file.text, file.lang);
  if (!RESET.test(text)) return;
  if (!HOST.test(text)) {
    // Flask makes the address from the request too, when url_for() has to give a whole address.
    const flask = file.lang === 'python' && /\burl_for\(\s*['"][\w.]*(?:reset|forgot|recover)\w*['"][^)]*_external\s*=\s*True/i.exec(text);
    if (flask) report({ rule: 'reset-link-host', file: file.path, line: file.lineAt(flask.index), certainty: 'potential', note: 'url_for(…, _external=True) uses it, unless SERVER_NAME or TRUSTED_HOSTS is set' });
    return;
  }
  const names = new Set();
  for (let round = 0; round < 2; round++) {
    const known = names.size ? new RegExp(`(?<![.\\w])\\$?(?:${[...names].join('|')})\\b`) : null;
    for (const m of text.matchAll(/(?:^|[;{}(])[ \t]*(?:(?:const|let|var|String|string)\s+)?\$?(\w+)\s*:?=(?!=)\s*([^;\n]+)/gm)) if ((HOST.test(m[2]) || known?.test(m[2])) && !/^(?:process\.env|os\.environ|getenv|config)/.test(m[2]) && /url|host|link|base|domain|origin|site|address/i.test(m[1])) names.add(m[1]);
  }
  const seen = new Set();
  const spots = [...text.matchAll(new RegExp(HOST.source, 'g'))];
  if (names.size) spots.push(...text.matchAll(new RegExp(`(?<![.\\w])\\$?(?:${[...names].join('|')})\\b`, 'g')));
  for (const m of spots) {
    const rest = text.slice(m.index + m[0].length, m.index + m[0].length + 220).split(/;|\n\s*\n|\n\s*(?:const|let|var|return|await|if)\b/)[0];
    const link = LINK.exec(rest);
    if (!link || !(RESET.test(link[0]) || RESET.test(text.slice(Math.max(0, m.index - 600), m.index + 400)))) continue;
    const line = file.lineAt(m.index);
    if (seen.has(line)) continue;
    seen.add(line);
    report({ rule: 'reset-link-host', file: file.path, line, certainty: 'likely', note: `${m[0].replace(/\s+/g, '')} decides where the link leads` });
    break;
  }
}

// A code to set a new password that is saved, but has no end anywhere in the app.
function checkEnd(files, report) {
  let first = null;
  for (const file of files) {
    for (const m of file.text.matchAll(TOKEN_NAME)) {
      const around = file.text.slice(m.index, m.index + m[0].length + 60);
      // Java and C# declare a field, and Go and Ruby have a line for it in a table.
      const isField = !/script$/.test(file.lang) && /^\w+\s*(?:;|\(|\{\s*get\b|\*?string\b)|^\w+["']\s*[,\n)]/.test(around);
      if ((!isField && !/^\w+['"]?\]?\s*(?:=(?!=)|:|,)/.test(around)) || /^\w+['"]?\s*[:=]\s*(?:null|None|undefined|''|"")/.test(around)) continue;
      first ??= { file, index: m.index, name: m[0] };
    }
  }
  if (!first || files.some((f) => (RESET.test(f.text) || f === first.file) && ENDS.test(f.text))) return;
  if (files.some((f) => RESET.test(f.text) && /\bjwt\b|jsonwebtoken/i.test(f.text))) return; // Has an end of its own, and the rule for those looks at that.
  report({ rule: 'reset-token-no-end', file: first.file.path, line: first.file.lineAt(first.index), certainty: 'likely', note: `Nothing says until when "${first.name}" works` });
}

function checkSignIn(file, project, report) {
  const text = file.text;
  const link = OUTSIDE.exec(text);
  // AuthURL: "https://…" alone sends nobody there. Go's config.AuthCodeURL(state) does.
  const isUsed = link && (/response_type|redirect_uri|client_id=/.test(text) || !project.ask('makes oauth links with a state', (code) => /\.AuthCodeURL\(|[?&]state=|["']state["']/.test(code)));
  if (isUsed && !/[?&]state=|\bstate\s*[:=,}]|['"]state['"]|\bnonce\b|google_one_tap/.test(text)) report({ rule: 'oauth-no-state', file: file.path, line: file.lineAt(link.index), certainty: 'likely', note: `The link to ${link[0].split('/')[0]} has no "state"` });
  for (const m of text.matchAll(/\bnew\s+(\w*(?:Google|GitHub|Github|Facebook|Discord|LinkedIn|Spotify|Slack|OAuth2|Twitch)\w*Strategy)\s*\(\s*\{([\s\S]{0,900}?)\}\s*,/g)) {
    if (!/\b(?:state|store|pkce)\s*:/.test(m[2]) && /client_?secret/i.test(m[2])) report({ rule: 'oauth-no-state', file: file.path, line: file.lineAt(m.index), certainty: 'potential', note: `${m[1]} without "state: true"` });
  }
}
