// How a PHP page starts its answer: with the session of the visitor, and before the first letter of the page. And pages that save something on each visit.
import { hasFrameworkPages } from '../project/php-systems.js';
import { formsOf } from './php-forms.js';
import { createEnds, hasShortGuard, HEADS, isAlways, isAround } from './php-paths.js';
import { EXECUTES, queryOf, RUNS, textAt } from './php-queries.js';

const HELD_BACK = 4096; // So many letters XAMPP and others keep before they send the first ones.
// Pieces of pages: nobody opens them by themselves.
const PIECE = /(^|\/)(?:inc|includes?|partials?|parts|templates?|layouts?|components?|views?|blocks?|elements?|sections?|lib|libs|libraries|helpers?|classes|models?|core|src|config)\/|(^|\/)_?[\w.-]*(?:header|footer|head|nav|navbar|navigation|menu|sidebar|topbar|functions?|config|init|helpers?|constants?|session|auth|class|connect|connection|db|database)[\w-]*\.(?:inc\.)?php$/i;

const EMPTY_LINE = {
  title: 'Empty lines around the PHP code are sent before the page begins',
  why: 'Many servers send everything outside of <?php at once, also an empty line. After that, the login session and the redirects fail with "headers already sent". On other computers the same page works, which makes this hard to find.',
  fix: 'Let the file begin with <?php in the very first line, and leave out ?> at the end.',
  example: "<?php\nsession_start();",
};

/** facts: what readScopes() gave for this file. world: createPhpWorld() */
export function checkPhpAnswers({ info, facts, world, project }, hit) {
  const { infos, isUnclear } = world.aroundOf(info);
  const isFramework = hasFrameworkPages(project);
  const settings = settingsOf(project);
  if (!isFramework && !isUnclear && !settings.isPrepared) checkSession();
  if (!isFramework && !settings.holdsBack && ![...infos].some((i) => i.holdsBack) && !facts.calls.some((c) => c.name === 'headers_sent')) checkStart();
  checkVisits();

  // --- A page that asks for the login without session_start()
  function checkSession() {
    if (settings.opensSession || world.loadersOf(info).length || [...infos].some((i) => i.startsSession)) return;
    // A class that is loaded by itself can open the session, too.
    if ([...infos].some((i) => i.setsLoader || i.loadsPackages) && world.infos.some((i) => i.startsSession && i.classes.length)) return;
    if (info.sessionUse) {
      if (PIECE.test(info.file.path)) return;
      return void hit('session-not-started', info.sessionUse.line, 'confirmed', info.sessionUse.how ? `${info.sessionUse.how}() needs a session, but nothing on this page opens it` : 'This page uses $_SESSION, but nothing on it calls session_start()');
    }
    for (const l of info.loads) {
      if (!l.isPage || !l.info.sessionUse || PIECE.test(info.file.path) || !info.isShown) continue;
      return void hit('session-not-started', info.includes[l.index].line, 'likely', `"${l.info.file.path.split('/').at(-1)}" asks for the login, but nothing on this page calls session_start()`);
    }
  }

  // --- header() behind the first letter of the page
  function checkStart() {
    const late = [];
    for (const c of facts.calls) {
      if (c.scope !== facts.page || c.isMethod || c.isNew || !c.name) continue;
      const own = HEADS.has(c.name) ? null : world.functionNamed(c.name);
      if (!HEADS.has(c.name) && !own?.sendsHead) continue;
      if (c.name === 'http_response_code' && !c.count) continue;
      const before = sentBefore(c);
      if (before) late.push({ line: c.line, name: c.name, before });
    }
    // The page has begun, and then it loads a file that wants to send people on.
    for (const l of info.loads) {
      const inc = facts.includes[l.index];
      if (!inc || !l.isPage || !l.info.sendsHead || info.loads.some((x) => x !== l && x.index === l.index)) continue;
      const before = sentBefore(inc);
      if (before) late.push({ line: inc.line, name: null, file: l.info.file.path.split('/').at(-1), does: l.info.sendsHead, before });
    }
    if (!late.length) return;
    const [first] = late.toSorted((a, b) => a.line - b.line);
    if (first.before.isBlank) {
      const where = first.before.file ? `"${first.before.file}" has empty lines ${first.before.where}` : `There is an empty line ${first.before.where}`;
      return void hit('header-too-late', first.before.file ? first.line : 1, 'likely', `${where}. ${first.name ? `${first.name}() in line ${first.line}` : `"${first.file}"`} comes too late then`, EMPTY_LINE);
    }
    const what = first.name ? `${first.name}()` : `"${first.file}" calls ${first.does}() and`;
    hit('header-too-late', first.line, first.before.size >= HELD_BACK ? 'confirmed' : 'likely', `${what} ${first.name ? 'stands' : 'is loaded'} behind the start of the page, which ${first.before.file ? `"${first.before.file}" writes` : `begins in line ${first.before.line}`}${late.length > 1 ? `. The same goes for ${late.length === 2 ? 'one more place' : `${late.length - 1} more places`}` : ''}`);
  }

  // What surely went out before this place: { size: letters of HTML, line, file: the loaded file that wrote it }
  function sentBefore(at) {
    const isBefore = (x) => x.scope === at.scope && x.order < at.order && !x.isMaybe && isAround(x.path, at.path);
    let size = 0;
    let first = null;
    const take = (x, more) => { if (!first || x.order < first.order) first = { order: x.order, ...more }; };
    for (const p of facts.prints) if (isBefore(p)) { size += p.size; take(p, { line: p.line }); }
    if (/^in front/.test(info.blank ?? '') && at.scope === facts.page) take({ order: -1 }, { line: 1, isBlank: true, where: info.blank });
    for (const c of facts.calls) if (!c.isMethod && !c.isNew && c.name && isBefore(c) && world.functionNamed(c.name)?.writes) take(c, { line: c.line });
    for (const [i, inc] of facts.includes.entries()) {
      const found = info.loads.filter((l) => l.index === i);
      if (found.length !== 1 || !isBefore(inc)) continue;
      const wrote = writtenBy(found[0].info);
      const { blank, file } = found[0].info;
      if (wrote === null && blank) take(inc, { file: file.path.split('/').at(-1), isBlank: true, where: blank });
      if (wrote === null) continue;
      size += wrote;
      take(inc, { file: found[0].info.file.path.split('/').at(-1) });
    }
    return first && { ...first, size };
  }

  // Letters that a loaded file always writes, or null for none
  function writtenBy(other, seen = new Set()) {
    if (seen.has(other)) return null;
    seen.add(other);
    let size = other.writes;
    for (const l of other.loads) {
      if (!other.includes[l.index].isAlways || other.loads.some((x) => x !== l && x.index === l.index)) continue;
      const more = writtenBy(l.info, seen);
      if (more !== null) size = (size ?? 0) + more;
    }
    return size;
  }

  // --- A page with a form that stores what was typed, without asking whether something was sent
  function checkVisits() {
    if (world.loadersOf(info).length) return;
    const ends = createEnds(world);
    for (const c of facts.calls) {
      if (c.scope !== facts.page || !c.name || !isAlways(c)) continue;
      const on = c.isMethod ? c.node.what.what : c.node.arguments?.[0];
      const text = RUNS.test(c.name) ? textAt(c)?.text : EXECUTES.test(c.name) && on ? queryOf(on, c) : null;
      if (!text || !/^\s*insert\b/i.test(text)) continue;
      if (!facts.sent.some((s) => s.scope === c.scope && s.order < c.order && /^_(?:POST|REQUEST)$/.test(s.from) && isAlways(s))) continue;
      if (facts.tests.some((t) => t.scope === c.scope && t.order < c.order && isAround(t.path, c.path) && (ends(t.node.body) || ends(t.node.alternate))) || hasShortGuard(facts.page, c.line)) continue;
      if (!formsOf(info.file).some((f) => f.isPost && f.goesTo === 'here')) continue;
      return void hit('saves-when-opened', c.line, 'confirmed', 'This runs on every visit, also when no form was sent');
    }
  }
}

// What the settings of the server say about all pages
const known = new WeakMap();
function settingsOf(project) {
  if (!known.has(project)) {
    const text = project.all.filter((f) => /(^|\/)(?:php\.ini|\.user\.ini|\.htaccess)$/.test(f.path)).map((f) => f.text ?? '').join('\n').replace(/^[ \t]*[;#].*$/gm, '');
    known.set(project, {
      isPrepared: /auto_prepend_file[\s=]+["']?[\w./]/.test(text),
      opensSession: /session\.auto_start[\s=]+["']?(?:1|on)\b/i.test(text),
      holdsBack: /output_buffering[\s=]+["']?(?:on\b|[1-9])/i.test(text),
    });
  }
  return known.get(project);
}
