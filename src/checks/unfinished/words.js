// Words and addresses that give away an unfinished app.

// "Coming soon": the app says itself that a part is missing.
export const LATER = /\b(?:coming soon|not (?:yet )?(?:been )?(?:implemented|available|ready|finished|supported)(?: yet)?|under (?:construction|development)|work in progress|to be (?:implemented|done|added)|stay tuned|available soon|will be (?:implemented|added)(?: soon| later)?|implement (?:this|me|later)|\bTODO\b|\bTBD\b)/i;
// "Thank you, we got your message": the app says that something worked.
export const DONE = /\b(?:thank(?:s| you)|sent|success\w*|received|(?:was|been|is|are|order|booking|reservation) (?:placed|confirmed|booked|saved)|placed|submitted|subscribed|registered|added to|booked|reserved|we(?:'|’| wi)ll (?:get back|be in touch|contact|reply|call)|get back to you|congratulations|signed up|logged in|payment complete)\b/i;
export const NOT_DONE = /\b(?:please|must|required|not |cannot|can(?:'|’)t|couldn(?:'|’)t|invalid|error|fail\w*|wrong|enter (?:a|an|your|the)|fill|missing|before|first|empty|already|try again|unable)\b/i;

export const saysLater = (texts) => texts.find((t) => LATER.test(t)) ?? null;
export const saysDone = (texts) => texts.find((t) => DONE.test(t) && !NOT_DONE.test(t)) ?? null;

// Text that designers and tools put in until the real one is written.
const FILLER = [
  [/^\W*lorem\s+ipsum\b(?!["”'’»])|\blorem\s+ipsum\s+dolor\b|\bdolor\s+sit\s+amet\b|\bconsectetur\s+adipisci?ng\b|\bsed\s+ut\s+perspiciatis\b|\bnemo\s+enim\s+ipsam\b|\bat\s+vero\s+eos\s+et\s+accusamus\b|\bquis\s+nostrud\b|\bexcepteur\s+sint\b|\bduis\s+aute\s+irure\b/i, 'Lorem ipsum'],
  [/\b(?:your|insert|enter|add|some|sample|dummy|placeholder|example|random)\s+(?:text|title|heading|content|description|paragraph|caption|headline|subtitle|tagline|slogan)\s*(?:goes\s+)?(?:here|\.{3}|…)/i, null],
  [/\b(?:text|title|heading|content|description|image|picture|logo|video|map|name|link|button)\s+(?:goes|will go|to be added)\s+here\b/i, null],
  [/^\s*(?:lorem|placeholder (?:text|image|title)|dummy (?:text|data)|sample (?:text|title|heading)|some (?:random )?text|test test(?: test)*|asdf\w*|qwerty|blah(?:[ ,]*blah)+|foo ?bar|xxx+|tbd|todo|your (?:logo|company|brand|business|title|text|site|website)(?: name)?(?: here)?|(?:first|second|third) slide label|card title)\s*[.!:]?\s*$/i, null],
  [/some quick example text to build on the card title|this is a wider card with supporting text|with supporting text below as a natural lead-in|some representative placeholder content|nulla vitae elit libero|cras justo odio|donec id elit non mi porta/i, 'Example text of Bootstrap'],
  [/(?<![\d-])(?:\+?1[ -.]?)?(?:\(?123\)?[ -.]?456[ -.]?7890|\(?000\)?[ -.]?000[ -.]?0000|555[ -.]?555[ -.]?5555|1234567890|0123456789|123[ -]?456[ -]?789)(?![\d-])/, 'A made-up phone number'],
  [/\b(?:info|contact|hello|support|admin|name|email|your\.?(?:name|email|mail)|user|someone|mail|you|test)@(?:example|yourdomain|domain|yourcompany|company|yoursite|yourwebsite|website|mail|email|test|abc|xyz)\.(?:com|org|net)\b/i, 'A made-up email address'],
  [/\b(?:123|1234|12345) (?:main|street|fake|any\w*|example|your) (?:st(?:reet)?|road|rd|ave(?:nue)?)\b|\b123 (?:street|main st\w*|fake street|anywhere st\w*)\b|\byour (?:street|address|city|town)\b,|\banytown\b/i, 'A made-up address'],
];

// These are only filler when they come more than once: a table may well have a column "Product name".
const GENERIC = /^\s*(?:(?:company|brand|product|service|project|card|section|page|post|blog|article|item|feature|slide|tab|category|course|event|team member|client|customer) (?:name|title|description|heading|text)(?: \d+)?|(?:menu item|menu|feature|service|item|product|link|title|heading|subheading|column|slide|section|card|button|project|post|article|image|category|client|testimonial) ?(?:#|no\.? ?)?(?:\d+|one|two|three|four|x)|(?:heading|subheading|description|john doe|jane doe|first last|some text))\s*[.!:]?\s*$/i;
export const genericIn = (text) => GENERIC.test(text);

// "Enter a valid email, like name@example.com" helps people. It is no forgotten address.
const HELPS = /(?:\b(?:like|such as|for example|example|format|as in)|\be\.?g\.?)[\s,:]*["'“‘(]?$|\b(?:valid|enter|type|must|should|please)\b[^.!?]{0,60}$/i;

// What makes a text a filler, in a few words, or null.
export function fillerIn(text) {
  const plain = text.replace(/\s+/g, ' ').trim();
  if (plain.length < 3) return null;
  for (const [pattern, name] of FILLER) {
    const m = pattern.exec(plain);
    if (m && !(name === 'A made-up email address' && HELPS.test(plain.slice(0, m.index)))) return { name, found: plain.length > 60 ? `${name === 'Lorem ipsum' ? plain.slice(0, 50) : m[0].slice(0, 50)}…` : plain };
  }
  return null;
}

// Services that give any picture, or a grey box with a size on it.
export const FILLER_PICTURE = /(?:^|\/\/|\.)(?:via\.placeholder\.com|placehold(?:er)?\.(?:it|co|com|pics|jp)|placeholder\.pics|dummyimage\.com|picsum\.photos|placekitten\.com|placeimg\.com|loremflickr\.com|lorempixel\.com|fakeimg\.pl|placebear\.com|placebeard\.it|fillmurray\.com|source\.unsplash\.com|baconmockup\.com|dummyjson\.com\/image)(?:[/:?]|$)|(?:^|\/)(?:image[ _-]?)?place[ _-]?holder[\w -]*\.(?:png|jpe?g|svg|webp|gif)$/i;

// The first page that a tool makes, before anybody has written a word.
const START_PAGES = [
  [/\bEdit\b[\s\S]{0,40}\bsrc\/App\.[jt]sx?\b[\s\S]{0,40}\bsave to (?:reload|test)/i, 'Create React App or Vite'],
  [/\bGet started by editing\b[\s\S]{0,60}(?:\bapp\/|\bpages\/|\bsrc\/)/i, 'Next.js'],
  [/\bTo get started, edit the page\.(?:tsx|js|jsx) file\b/i, 'Next.js'],
  [/\bClick on the Vite (?:and|logo)\b[\s\S]{0,40}\bto learn more\b/i, 'Vite'],
  [/\bYou[’']ve successfully created a project with\b|\bWelcome to Your Vue\.js(?: \+ TypeScript)? App\b/i, 'Vue'],
  [/\bYour app is running\b[\s\S]{0,300}\bExplore the Docs\b|\bCongratulations! Your app is running\b|<router-outlet[^>]*>[\s\S]{0,40}The content below|\bThe following is a placeholder\b[\s\S]{0,200}\bcan be replaced\b/i, 'Angular'],
  [/<NuxtWelcome\b/i, 'Nuxt'],
  [/\bWelcome to SvelteKit\b|\bVisit (?:<a[^>]*>)?(?:svelte\.dev\/docs\/kit|kit\.svelte\.dev)/i, 'SvelteKit'],
  [/\bTo get started, open the (?:<code>|<pre>)?src\/pages\b/i, 'Astro'],
  [/\bLaravel has wonderful,? (?:and thorough )?documentation\b|\bLaravel has an incredibly rich ecosystem\b/i, 'Laravel'],
  [/\bThe install worked successfully! Congratulations!/i, 'Django'],
  [/\bYay! You[’']re on (?:Ruby on )?Rails!/i, 'Rails'],
  [/\bWelcome to nginx!/i, 'nginx'],
  [/\bApache2? (?:Ubuntu|Debian|HTTP Server)? ?(?:Test|Default) Page\b/i, 'Apache'],
  [/\bOpen up App\.(?:js|tsx) to start working on your app\b|\bWelcome to React Native!?\b/i, 'React Native or Expo'],
  [/\bThis is an example page\. It[’']s different from a blog post\b|\bWelcome to WordPress\. This is your first post\b|\bJust another WordPress site\b/i, 'WordPress'],
  [/\bThis domain (?:is parked|has been registered|may be for sale)\b|\bdefault web page for this server\b|\bIf you are the owner of this website\b[\s\S]{0,120}\bhosting\b/i, 'the hosting company'],
];

export const startPageIn = (text) => START_PAGES.find(([pattern]) => pattern.test(text))?.[1] ?? null;

// Words that are always a link when they stand in a menu.
export const MENU_WORD = /^(?:home|about(?: us)?|contact(?: us)?|services?|products?|shop|store|blog|news|careers?|jobs|privacy(?: policy)?|terms(?: .{0,30})?|faqs?|help(?: cent(?:er|re))?|support|log ?in|sign ?(?:in|up)|register|pricing|prices|gallery|portfolio|projects|team|our team|menu|categories|collections?|new arrivals|men|women|kids|sale|account|my account|cart|wishlist|orders|settings|dashboard|profile|log ?out|returns?|shipping|size guide|affiliates?|press|partners|testimonials|features?|events|courses|search|deals|offers|destinations?|hotels|flights|book(?:ings?)?|resources|docs|documentation|community|forum|cookies?(?: policy)?|sitemap|legal|investors|locations?|stores?)$/i;

// Icons of these are always meant to lead to a page of the company.
export const SOCIAL = /(facebook|twitter|instagram|linked-?in|you-?tube|tik-?tok|pinterest|whats-?app|telegram|snapchat|discord|(?<=^|[-_ ])x-twitter)/i;

// Social networks, and what else people put beside them. Those in the second list also have reasons to be linked as they are.
const NETWORKS = { 'facebook.com': 'Facebook', 'fb.com': 'Facebook', 'instagram.com': 'Instagram', 'twitter.com': 'X (Twitter)', 'x.com': 'X (Twitter)', 'linkedin.com': 'LinkedIn', 'tiktok.com': 'TikTok', 'pinterest.com': 'Pinterest', 'snapchat.com': 'Snapchat', 'youtube.com': 'YouTube', 'whatsapp.com': 'WhatsApp', 'wa.me': 'WhatsApp', 't.me': 'Telegram', 'telegram.org': 'Telegram', 'threads.net': 'Threads', 'threads.com': 'Threads' };
const ALSO = { 'github.com': 'GitHub', 'discord.com': 'Discord', 'discord.gg': 'Discord', 'medium.com': 'Medium', 'reddit.com': 'Reddit', 'behance.net': 'Behance', 'dribbble.com': 'Dribbble', 'vimeo.com': 'Vimeo', 'twitch.tv': 'Twitch' };

// https://www.facebook.com/ opens Facebook itself, not the page of this app. { name, isSure }, or null.
export function networkStart(address) {
  if (!/^\s*(?:https?:)?\/\//i.test(address)) return null;
  const url = URL.parse(address.trim(), 'https://here.invalid');
  if (!url || !/^\/*(?:(?:home(?:\.php)?|feed|in|company|channel|user|c)\/*)?$/i.test(url.pathname) || /[?&](?!hl=|lang=|locale=|_rdr|ref=|ref_src=|original_referer=)\w+=/i.test(url.search)) return null;
  const host = url.hostname.replace(/^(?:www|m|mobile|[a-z]{2}(?:-[a-z]{2})?)\.(?=\w+\.\w+$)/, '');
  return NETWORKS[host] ? { name: NETWORKS[host], isSure: true } : ALSO[host] ? { name: ALSO[host], isSure: false } : null;
}

export const shortened = (text, max = 50) => {
  const one = String(text).replace(/\s+/g, ' ').trim();
  return one.length > max ? `${one.slice(0, max - 1).trimEnd()}…` : one;
};
