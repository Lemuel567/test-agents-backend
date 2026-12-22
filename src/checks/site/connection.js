// The secure connection of a live site.
export default {
  id: 'site-connection',
  surface: 'Connection and certificate',
  fields: ['security'],
  notApplicable: 'No live address was given.',
  applies: (site) => Boolean(site),

  async run({ site, report, note }) {
    const url = new URL(site.url);
    const hit = (rule, certainty, text) => report({ rule, url: site.url, certainty, note: text });
    if (site.certificateProblem) {
      const words = { CERT_HAS_EXPIRED: 'It has run out', ERR_TLS_CERT_ALTNAME_INVALID: 'It was made for another address' };
      hit('site-certificate', 'confirmed', words[site.certificateProblem] ?? 'It was not issued by a recognised provider, or part of it is missing');
      return;
    }
    if (site.isLocal) {
      note('The site runs on a local computer, so its connection was not judged. Check the public address too once it is online.');
      return;
    }
    if (url.protocol === 'http:') {
      hit('site-no-https', 'confirmed');
      return;
    }
    const days = Math.floor((Date.parse(site.start.answer.certificate?.until) - Date.now()) / 86_400_000);
    if (days < 14) hit('site-certificate-expiring', 'confirmed', `It is valid for ${days} more ${days === 1 ? 'day' : 'days'}`);
    const seconds = Number(/max-age=(\d+)/i.exec(site.start.headers['strict-transport-security'] ?? '')?.[1] ?? 0);
    if (seconds < 86_400 * 30) hit('site-no-hsts', 'confirmed', seconds ? 'The header is sent, but for less than a month' : undefined);
    if (url.port) return;
    const plain = new URL(url);
    plain.protocol = 'http:';
    try {
      const answer = await site.visitor.visit(plain, { maxBytes: 20_000 });
      const end = answer.leadsTo ?? new URL(answer.url);
      if (end.protocol === 'http:' && answer.status < 400) hit('site-http-stays-open', 'confirmed', plain.href);
    } catch {
      // The plain address is closed, which is fine.
    }
  },
};
