// Security of a live website, seen from the outside.
const field = 'security';
const V = (s) => `CVSS:3.1/${s}`;

export default {
  'site-no-https': {
    field, severity: 'high', cwe: 'CWE-319', cvss: V('AV:N/AC:H/PR:N/UI:N/S:U/C:H/I:H/A:N'),
    title: 'The site does not use a secure connection',
    why: 'Everything visitors send, including passwords, can be read and changed by others on the same network.',
    fix: "Turn on HTTPS. Most hosts do it for free, and Let's Encrypt gives free certificates.",
  },
  'site-http-stays-open': {
    field, severity: 'medium', cwe: 'CWE-319', cvss: V('AV:N/AC:H/PR:N/UI:N/S:U/C:L/I:L/A:N'),
    title: 'Visitors are not moved to the secure version',
    why: 'Someone who types the address without https:// stays on an unprotected connection.',
    fix: 'Redirect every http:// address to https://.',
  },
  'site-certificate': {
    field, severity: 'high', cwe: 'CWE-295', cvss: V('AV:N/AC:H/PR:N/UI:N/S:U/C:H/I:H/A:N'),
    title: 'The security certificate is not valid',
    why: 'Browsers show visitors a full-page warning, and most people leave.',
    fix: 'Renew the certificate and make sure it covers this exact address.',
  },
  'site-certificate-expiring': {
    field, severity: 'low', cwe: 'CWE-298', cvss: V('AV:N/AC:H/PR:N/UI:N/S:U/C:L/I:N/A:N'),
    title: 'The security certificate runs out soon',
    why: 'When it does, visitors will see a security warning instead of your site.',
    fix: 'Renew it, and set up automatic renewal.',
  },
  'site-no-hsts': {
    field, severity: 'low', cwe: 'CWE-319', cvss: V('AV:N/AC:H/PR:N/UI:R/S:U/C:L/I:N/A:N'),
    title: 'Browsers are not told to always use the secure version',
    why: 'On a harmful Wi-Fi network, the first visit can be switched to an unprotected connection.',
    fix: 'Send this header.',
    example: 'Strict-Transport-Security: max-age=31536000; includeSubDomains',
  },
  'site-no-csp': {
    field, severity: 'medium', cwe: 'CWE-693', cvss: V('AV:N/AC:L/PR:N/UI:R/S:U/C:L/I:L/A:N'),
    title: 'The page has no safety net against injected scripts',
    why: 'If someone manages to get a script onto your page, nothing stops it from running. A Content Security Policy tells the browser which scripts to trust.',
    fix: 'Send a Content-Security-Policy header. Start with a strict one and allow only what your site needs.',
    example: "Content-Security-Policy: default-src 'self'; object-src 'none'; base-uri 'self'",
  },
  'site-weak-csp': {
    field, severity: 'low', cwe: 'CWE-693', cvss: V('AV:N/AC:H/PR:N/UI:R/S:U/C:L/I:N/A:N'),
    title: 'The rules for trusted scripts are too loose',
    why: 'The policy allows inline scripts or scripts from anywhere, which is what an attacker would use.',
    fix: "Remove 'unsafe-inline', 'unsafe-eval' and * from the script rules. Use a nonce for scripts that must be inline.",
  },
  'site-can-be-framed': {
    field, severity: 'medium', cwe: 'CWE-1021', cvss: V('AV:N/AC:L/PR:N/UI:R/S:U/C:N/I:L/A:N'),
    title: 'Other sites can show yours inside their own page',
    why: 'A harmful site can lay invisible copies of your buttons over its own, so visitors click things in your app without knowing.',
    fix: "Send this header, or add frame-ancestors 'none' to your Content-Security-Policy.",
    example: 'X-Frame-Options: DENY',
  },
  'site-no-nosniff': {
    field, severity: 'low', cwe: 'CWE-693', cvss: V('AV:N/AC:H/PR:N/UI:R/S:U/C:L/I:N/A:N'),
    title: 'Browsers may guess file types wrongly',
    why: 'An uploaded picture or text file could be treated as a script.',
    fix: 'Send this header.',
    example: 'X-Content-Type-Options: nosniff',
  },
  'site-no-referrer-policy': {
    field: 'privacy', severity: 'info', cwe: 'CWE-200',
    title: 'Other sites may see which page visitors came from',
    why: 'Older browsers pass on the full address, which can contain private details.',
    fix: 'Send this header.',
    example: 'Referrer-Policy: strict-origin-when-cross-origin',
  },
  'site-shows-version': {
    field, severity: 'info', cwe: 'CWE-200',
    title: 'The site tells everyone which software it runs',
    why: 'Knowing the exact version makes it easy to look up its known problems.',
    fix: "Switch off the Server and X-Powered-By headers. In Express: app.disable('x-powered-by').",
  },
  'site-weak-cookie': {
    field, severity: 'medium', cwe: 'CWE-1004', cvss: V('AV:N/AC:L/PR:N/UI:R/S:U/C:L/I:L/A:N'),
    title: 'A login cookie is missing its protections',
    why: 'Scripts on the page can read it, or it can travel over an unprotected connection. Whoever has it is logged in as that person.',
    fix: 'Set HttpOnly, Secure and SameSite on the cookie.',
    example: 'Set-Cookie: session=…; HttpOnly; Secure; SameSite=Lax',
  },
  'site-any-site-login': {
    field, severity: 'high', cwe: 'CWE-942', cvss: V('AV:N/AC:L/PR:N/UI:R/S:U/C:H/I:H/A:N'),
    title: "Any website can use your visitors' logins",
    why: 'The site told an unknown website that it may send requests with the login cookie and read the answers.',
    fix: 'Allow only the exact websites that need access.',
  },
  'site-mixed-content': {
    field, severity: 'medium', cwe: 'CWE-319', cvss: V('AV:N/AC:H/PR:N/UI:N/S:U/C:L/I:L/A:N'),
    title: 'A secure page loads insecure files',
    why: 'Browsers block these files or warn about them, and someone on the network could change them.',
    fix: 'Use https:// for every file.',
  },
  'script-no-integrity': {
    field, severity: 'low', cwe: 'CWE-353', cvss: V('AV:N/AC:H/PR:N/UI:R/S:U/C:L/I:N/A:N'),
    title: 'Scripts from other sites are loaded without a check',
    why: 'If that site is hacked, its new script runs on your pages.',
    fix: 'Add the integrity attribute that the provider gives you, or host the file yourself.',
    example: '<script src="…" integrity="sha384-…" crossorigin="anonymous"></script>',
  },
  'public-source-maps': {
    field, severity: 'info', cwe: 'CWE-540',
    title: 'Everyone can read the original code of the site',
    why: 'The site hands out source maps. They turn the packed scripts back into the code as it was written, with all comments. That is no hole by itself, but it makes it easy to look for one.',
    fix: 'Switch off source maps for the live site if the code is not public. In any case, keep keys and notes about weak spots out of code that runs in the browser.',
    example: `// vite.config.js
export default { build: { sourcemap: false } };

# Create React App: in the file .env
GENERATE_SOURCEMAP=false`,
  },
  'site-error-details': {
    field, severity: 'medium', cwe: 'CWE-209', cvss: V('AV:N/AC:L/PR:N/UI:N/S:U/C:L/I:N/A:N'),
    title: 'Error pages show how the app works inside',
    why: 'File paths and code in an error page help someone plan an attack.',
    fix: 'Switch off debug mode on the live site and show a simple error page.',
  },
};
