// Safety headers, cookies and what other sites may do.
const LOGIN_COOKIE = /sess|(^|[._-])sid$|auth|token|jwt|login|remember|^(connect\.sid|PHPSESSID|JSESSIONID|ASP\.NET)/i;
const FOR_SCRIPTS = /csrf|xsrf/i; // The page's own scripts have to read these.
const STRANGER = 'https://sentinel-check.example';

export function parsePolicy(value) {
  const rules = new Map();
  for (const part of value.split(';')) {
    const [name, ...words] = part.trim().split(/\s+/);
    if (name && !rules.has(name.toLowerCase())) rules.set(name.toLowerCase(), words.map((w) => w.toLowerCase()));
  }
  return rules;
}

export default {
  id: 'site-headers',
  surface: 'Safety headers and cookies',
  fields: ['security', 'privacy'],
  notApplicable: 'No live address was given.',
  applies: (site) => Boolean(site),

  async run({ site, report }) {
    const { headers, html } = site.start;
    const hit = (rule, certainty, note) => report({ rule, url: site.url, certainty, note });
    const inPage = html ? /<meta[^<>]{1,500}?http-equiv=["']?content-security-policy["']?[^<>]{0,500}?content=(["'])([\s\S]{0,8000}?)\1/i.exec(html)?.[2].replaceAll('&#39;', "'").replaceAll('&quot;', '"') : null;
    const policy = parsePolicy(headers['content-security-policy'] ?? inPage ?? '');
    if (html) {
      const scripts = policy.get('script-src') ?? policy.get('default-src');
      if (!policy.size) hit('site-no-csp', 'confirmed', headers['content-security-policy-report-only'] ? 'There is a policy, but it only reports and blocks nothing' : undefined);
      else if (!scripts) hit('site-weak-csp', 'confirmed', 'It says nothing about scripts');
      else {
        const isStrict = scripts.some((w) => /^'(nonce-|sha\d+-|strict-dynamic)/.test(w));
        const loose = scripts.filter((w) => (w === "'unsafe-inline'" && !isStrict) || w === '*' || w === 'https:' || w === 'http:' || w === 'data:');
        if (loose.length && !(isStrict && loose.every((w) => /^https?:$/.test(w)))) hit('site-weak-csp', 'confirmed', `Scripts are allowed from: ${loose.join(' ')}`);
      }
      const frames = headers['x-frame-options'];
      if (!policy.has('frame-ancestors') && !/^\s*(deny|sameorigin)\s*$/i.test(frames ?? '')) hit('site-can-be-framed', 'confirmed');
      else if (inPage && !headers['content-security-policy'] && !frames) hit('site-can-be-framed', 'confirmed', 'frame-ancestors only works as a header, not in the page');
    }
    if (!/nosniff/i.test(headers['x-content-type-options'] ?? '')) hit('site-no-nosniff', 'confirmed');
    if (html && !headers['referrer-policy'] && !/<meta[^<>]+name=["']?referrer/i.test(html)) hit('site-no-referrer-policy', 'confirmed');
    for (const name of ['server', 'x-powered-by', 'x-aspnet-version', 'x-generator']) {
      const value = headers[name];
      if (value && (name !== 'server' ? /\S/.test(value) : /\d/.test(value)) && !/^(vercel|netlify|cloudflare|next\.js)$/i.test(value)) hit('site-shows-version', 'confirmed', `${name}: ${String(value).slice(0, 80)}`);
    }
    checkCookies(site, report);

    try {
      const answer = await site.visitor.open(site.url, { headers: { origin: STRANGER }, maxBytes: 20_000 });
      if (answer.headers['access-control-allow-origin'] === STRANGER && /true/i.test(answer.headers['access-control-allow-credentials'] ?? '')) hit('site-any-site-login', 'confirmed', `It answered ${STRANGER} with "Access-Control-Allow-Credentials: true"`);
    } catch (err) {
      if (err.name === 'AbortError') throw err;
    }
  },
};

export function checkCookies(site, report) {
  const isSecure = new URL(site.url).protocol === 'https:';
  const seen = new Set();
  for (const page of site.pages) {
    for (const line of [...page.path.flatMap((s) => s.cookies), ...page.answer.cookies]) {
      const [pair, ...flags] = line.split(';').map((s) => s.trim());
      const name = pair.split('=')[0];
      if (seen.has(name) || !LOGIN_COOKIE.test(name) || FOR_SCRIPTS.test(name) || /=\s*$/.test(pair)) continue;
      seen.add(name);
      const has = (flag) => flags.some((f) => f.toLowerCase().split('=')[0] === flag);
      const missing = [!has('httponly') && 'HttpOnly', isSecure && !has('secure') && 'Secure', !has('samesite') && 'SameSite'].filter(Boolean);
      const domain = /^domain=\.?(.+)$/i.exec(flags.find((f) => /^domain=/i.test(f)) ?? '')?.[1];
      if (domain) report({ rule: 'cookie-for-subdomains', url: page.url, certainty: 'potential', note: `The cookie "${name.slice(0, 40)}" goes to every address that ends in ${domain.slice(0, 80)}` });
      if (missing.some((m) => m !== 'SameSite')) report({ rule: 'site-weak-cookie', url: page.url, certainty: 'likely', note: `The cookie "${name.slice(0, 40)}" has no ${missing.join(', ')}` });
    }
  }
}
