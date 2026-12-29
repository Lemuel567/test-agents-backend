// When something in a PHP file runs: always, only after a question, or never because the page ended before.
import { functionName, lineOf, methodName, walkPhp } from './php-tree.js';
import { neverComesBack } from './php-unset.js';

/** These have to run before the page writes its first letter. */
export const HEADS = new Set(['header', 'setcookie', 'setrawcookie', 'session_start', 'session_regenerate_id', 'http_response_code']);
export const NEEDS_SESSION = new Set(['session_destroy', 'session_unset', 'session_regenerate_id']);

/** Whether everything around the first place is also around the second one. path: see readScopes() */
export const isAround = (path, inner) => path.length <= inner.length && path.every((p, i) => p.node === inner[i].node && p.part === inner[i].part);

/** Whether a place is always reached: no condition and no loop around it */
export const isAlways = (x) => !x.isMaybe && x.path.every((p) => p.part === 'try');

const ENDS = /^(?:redirect|abort|go_?to|show_?error|send_?json|respond|fail|header)/i;

/** ends(block): whether the page or the function is over behind these statements */
export const createEnds = (world) => function ends(block) {
  if (!block) return false;
  const list = block.kind === 'block' ? block.children : [block];
  return neverComesBack({ body: { children: list } }) || list.some((s) => {
    if (s.kind === 'return' || s.kind === 'continue' || s.kind === 'break') return true;
    const call = s.kind === 'expressionstatement' && s.expression?.kind === 'call' ? s.expression : null;
    const name = call && (functionName(call) ?? methodName(call));
    return Boolean(name) && (ENDS.test(name) || [...world.functionsNamed(name), ...world.methodsNamed(name)].some((fn) => fn.ends));
  });
};

/** isset($_POST['name']) or exit;  $row ?: die('Wrong password'); above a line */
export function hasShortGuard(scope, line) {
  let found = false;
  walkPhp(scope.node, (n) => {
    if (found || (n !== scope.node && /^(?:function|closure|class|method)$/.test(n.kind))) return false;
    if (n.kind === 'bin' && /^(?:or|\|\||and|&&|\?\?)$/i.test(n.type) && n.right.kind === 'exit' && lineOf(n) <= line) found = true;
    if (n.kind === 'retif' && [n.trueExpr, n.falseExpr].some((x) => x?.kind === 'exit') && lineOf(n) <= line) found = true;
    return !found;
  });
  return found;
}
