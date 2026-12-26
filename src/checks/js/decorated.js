// Classes whose notes say which address each method answers: NestJS, routing-controllers, tsoa, Ts.ED, LoopBack, InversifyJS and OvernightJS.
// @Controller('orders') class OrderController { @UseGuards(JwtGuard) @Delete(':id') remove(@Param('id') id) { … } }
import { calleeName, getProp, pathOf, staticString } from './ast.js';

const IS_CHECK = /^(?:UseGuards|Security)$|Auth|Role|Permission|Guard|Protected|Polic(?:y|ies)|Acl/i;
const NO_CHECK = /^Api|Public|Skip|Allow|^No/i; // @ApiBearerAuth() is only for the docs.
const IS_OPEN = /Public|Skip\w*Auth|AllowAnonymous|NoAuth|NoSecurity|authenticate\.skip/i;
const TAKES_CHECKS = /^(?:Use|UseBefore|UseBeforeEach|Middleware|ClassMiddleware|UseMiddleware)$/; // @UseBefore(AuthMiddleware)

export function createDecorated({ src, about, guardNames, otherChecks }) {
  const isLoopBack = /['"]@loopback\/rest['"]/.test(src.text);
  const isTsoa = /['"](?:tsoa|@tsoa\/runtime)['"]/.test(src.text);
  const OWNER = isTsoa ? /^Route$/ : isLoopBack ? /^api$/ : /^(?:Json|Rest)?Controller$/i;
  const VERB = isLoopBack ? /^(get|post|put|patch|del|operation)$/ : /^(?:http)?(Get|Post|Put|Patch|Delete|All)$/i;

  // By the name of the note, not by what is in it: @Controller('auth') is an address.
  const noteOf = (d) => calleeName(d.expression) ?? pathOf(d.expression)?.at(-1) ?? '';
  const fullNoteOf = (d) => pathOf(d.expression.callee ?? d.expression)?.join('.') ?? noteOf(d);
  const argumentsOf = (d) => d.expression.arguments ?? [];
  // @Controller('orders'), @Controller({ path: 'orders', version: '1' }), @api({ basePath: '/orders' })
  const pathIn = (node) => staticString(node) ?? staticString((getProp(node, 'path') ?? getProp(node, 'basePath') ?? getProp(node, 'url'))?.value) ?? '';

  // A method of a class: its address, or null
  return function addressOf(node) {
    const owner = node.parent.parent;
    const above = owner.decorators ?? [];
    const own = node.decorators ?? [];
    const base = above.find((d) => OWNER.test(noteOf(d)));
    const verb = own.find((d) => VERB.test(noteOf(d)) && d.expression.type === 'CallExpression');
    if (!verb || (!base && !isLoopBack)) return null;
    const [first, second] = argumentsOf(verb);
    const isOperation = noteOf(verb) === 'operation'; // @operation('delete', '/orders/{id}')
    const word = isOperation ? staticString(first) ?? 'all' : VERB.exec(noteOf(verb))[1];
    const guards = [];
    const others = [];
    for (const d of [...above, ...own]) {
      const name = noteOf(d);
      // @controller('/orders', requireLogin) and @httpDelete('/:id', requireLogin) in InversifyJS
      const checks = TAKES_CHECKS.test(name) ? argumentsOf(d) : (d === base || d === verb) && !isOperation ? argumentsOf(d).slice(1) : [];
      if (IS_CHECK.test(name) && !NO_CHECK.test(name) && d !== base && d !== verb) guards.push(src.getText(d).slice(0, 60));
      else if (d !== base && d !== verb && !TAKES_CHECKS.test(name)) others.push(...otherChecks([d.expression.callee ?? d.expression])); // @RequiresScope('orders') of the app itself
      guards.push(...guardNames(checks));
      others.push(...otherChecks(checks));
    }
    return {
      method: word === 'del' ? 'DELETE' : word.toUpperCase(),
      path: `/${[base ? pathIn(argumentsOf(base)[0]) : '', pathIn(isOperation ? second : first)].filter(Boolean).join('/')}`,
      router: '', line: node.loc.start.line, guards: own.some((d) => IS_OPEN.test(fullNoteOf(d))) ? ['public on purpose'] : guards, others,
      handler: { info: about(node.value) }, nest: true,
    };
  };
}
