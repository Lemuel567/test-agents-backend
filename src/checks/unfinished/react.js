// Unfinished parts of pages that are made by scripts: buttons without a handler, forms that go nowhere, menus that cannot be clicked.
import { isFunction, unwrap } from '../js/ast.js';
import { claimsSuccess, createEffects, whyNothing } from './effects.js';
import { createElements } from './elements.js';
import { createJudge, noteOf, saysSignIn, saysSignUp } from './sign-in.js';
import { isEnglish, speller } from './spelling.js';
import { pointers } from './styles.js';
import { fillerIn, FILLER_PICTURE, genericIn, MENU_WORD, networkStart, saysLater, shortened, SOCIAL, startPageIn } from './words.js';

const UI = /^(?:@mui\/(?:material|joy|lab)|@material-ui\/core|react-bootstrap|reactstrap|antd|@chakra-ui\/react|@mantine\/core|semantic-ui-react|@nextui-org\/[\w-]+|@heroui\/[\w-]+|flowbite-react|@radix-ui\/themes|primereact|rsuite|@headlessui\/react|react-native|react-native-paper|native-base|@rneui\/themed|react-native-elements)(?:\/|$)/;
const OWN_UI = /(?:^|\/)(?:ui|components)\/button$/i; // The way shadcn/ui puts its button into an app
const BUTTON = /^(?:Button|IconButton|Fab|ActionIcon|LoadingButton|MDBBtn|TouchableOpacity|TouchableHighlight|TouchableNativeFeedback|Pressable|FAB)$/;
const FORM_PACKAGE = /^(?:react-bootstrap|reactstrap|semantic-ui-react|antd)(?:\/|$)/;
const DOES_BY_NAME = /^(?:popovertarget|commandfor|command|formaction|form|href|to|as|component|asChild|render|data-(?:bs-)?(?:toggle|target|dismiss|slide|slide-to)|data-(?:modal|drawer|collapse|dropdown|tabs|carousel|dismiss|popover|tooltip)-[\w-]+|hx-[\w-]+|v-(?!show$|model$|text$|cloak$|once$|if$|for$|bind$)[\w-]+|ref|slot|dangerouslySetInnerHTML)$/i;
const GIVES_HANDLER = /Trigger|Link$|^(?:Link|NavLink|Upload|Dropzone|Popup|Popover|Dropdown|Menu|Tooltip|Dialog|Modal|CopyToClipboard|PDFDownloadLink|CSVLink|GoogleLogin|Disclosure|Listbox|Combobox|Tab|ReactToPrint|PayPal\w*|PaystackButton|Checkout)|\.(?:Button|Trigger|Target|Close|Toggle)$|Provider$|Button$/;
const FIELD = /^(?:input|textarea|select)$|(?:Input|TextField|TextArea|Textarea|Field|FormControl|Form\.Control|Select|Autocomplete|DatePicker)$/;
const ICON = /Icon$|^Icon|^(?:Fa|Md|Io|Bi|Ai|Fi|Hi|Bs|Ri|Tb|Lu|Gi|Ci|Cg|Si|Go|Im|Ti|Vsc|Rx|Pi|Sl|Fc|Gr|Di|Wi)[A-Z]\w+$/;

const isHandler = (name) => /^on[A-Z]/.test(name) && !/^on(?:Load|Error|Animation\w*|Transition\w*|Scroll|Layout|MouseEnter|MouseLeave|MouseOver|MouseOut|MouseMove|Focus|Blur|Hover\w*)$/.test(name);

export function unfinishedRules({ src, hit, taint, text, project, file }) {
  const effects = createEffects({ find: taint.findVariable, src });
  const { judgeHandler } = createJudge({ src, find: taint.findVariable, effects });
  const isBuilt = Boolean(file.isBuilt);
  const { isElement, elementOf, allAround, around, isPartOfOther, inside, words, textOf, moduleOf, isPlain, isComponent } = createElements({ src, taint, isBuilt });
  const told = new Set(); // Elements that belong to a finding already
  const generic = [];
  const spell = speller((node, note) => hit('misspelled-word', node, 'likely', note), isEnglish(text));

  const handlersOf = (el) => [...el.props].filter(([name, value]) => isHandler(name) && value !== true);
  const doesSomething = (el) => el.hasSpread || [...el.props.keys()].some((name) => DOES_BY_NAME.test(name)) || handlersOf(el).some(([, value]) => !whyNothing(effects.effectsOf(value)));
  const isForm = (el) => el.tag === 'form' || (el.tag === 'Form' && FORM_PACKAGE.test(moduleOf(el) ?? ''));
  const isButton = (el) => el.tag === 'button' || (el.tag === 'input' && /^(?:button|submit|image)$/i.test(words(el, 'type') ?? '')) || (BUTTON.test(el.tag) && (UI.test(moduleOf(el) ?? '') || OWN_UI.test(moduleOf(el) ?? '')));
  const isLinkLike = (el) => /^(?:a|label|summary|option)$/.test(el.tag) || /Link$/.test(el.tag);
  const nameOf = (el) => {
    const said = textOf(el).replace(/…/g, '').trim() || words(el, 'title') || words(el, 'aria-label') || words(el, 'value') || words(el, 'label') || words(el, 'text');
    const kind = isForm(el) ? 'form' : isButton(el) ? 'button' : el.tag === 'a' ? 'link' : 'part';
    if (said) return `"${shortened(said, 40)}"`;
    const icon = [el, ...inside(el)].map((p) => iconName(p)).find(Boolean);
    return icon ? `The ${kind} with the icon "${icon}"` : `This ${kind}`;
  };
  // <ShoppingCartIcon/>, <FaShoppingCart/>, <i className="fa fa-shopping-cart"/>
  const iconName = (el) => {
    const name = /^(?!Svg)([A-Z]\w{1,40})Icon$/.exec(el.tag)?.[1] ?? /^(?:Fa|Md|Io(?:Ios|Md)?|Bi|Ai|Fi|Hi|Bs|Ri|Tb|Lu|Gi|Ci|Cg)(?:Outline|Fill|Regular|Solid|Logo)?([A-Z][A-Za-z]{2,40}?)(?:Outlined?|Filled?|Line|Rounded|Sharp|\d+)?$/.exec(el.tag)?.[1]
      ?? /(?:^|\s)(?:fa|bi|ri|bx|ti|icon)-(?!solid|regular|brands|lg|\dx|fw|spin)([a-z][\w-]{2,40})/.exec(words(el, 'className') ?? words(el, 'class') ?? '')?.[1];
    return name?.replace(/(?<=[a-z])(?=[A-Z])|[-_]+/g, ' ').trim().toLowerCase() ?? null;
  };
  // Whether a script elsewhere looks for this element by its id.
  const isLookedFor = (el) => {
    const id = words(el, 'id');
    return Boolean(id) && project.ask(`looks for #${id}`, (code) => new RegExp(`getElementById\\(\\s*['"\`]${escaped(id)}['"\`]|['"\`]#${escaped(id)}\\b`).test(code));
  };

  // <Button renderRoot={(props) => <Link to="/" {...props} />}>: it becomes something else.
  const isDrawnByOthers = (el) => [...el.props].some(([name, value]) => value !== true && isFunction(unwrap(value)) && !/^on[A-Z]|class|style|^sx$|^css$|^key$|children/i.test(name));

  function surroundings(el) {
    let certainty = 'confirmed';
    for (const { el: up, isGiven } of allAround(el)) {
      if (isGiven || isLinkLike(up) || GIVES_HANDLER.test(up.tag) || isForm(up) || doesSomething(up)) return { form: isForm(up) && !isGiven ? up : null, isAlive: true };
      if (!isPlain(up)) certainty = 'potential';
    }
    return { form: null, isAlive: false, certainty };
  }

  function examineButton(el) {
    if (told.has(el.node) || el.hasSpread || isLookedFor(el)) return;
    const disabled = el.props.get('disabled') ?? el.props.get('isDisabled');
    if (disabled === true || disabled?.value === true) return;
    const type = el.props.get('type');
    const kind = words(el, 'type');
    if (type && kind === null && !/^(?:button|submit|reset)$/.test(String(type.value))) return; // type={type}: a building block that others fill in
    if (kind === 'reset') return;
    const handlers = handlersOf(el);
    if (!handlers.length && [...el.props.keys()].some((name) => DOES_BY_NAME.test(name))) return;
    if (isDrawnByOthers(el) || isPartOfOther(el) || inside(el).some((p) => handlersOf(p).length)) return;
    // Without a form around it: <input type="password"/> <button onClick={signIn}>Sign in</button>
    if (handlers.length && saysSignIn(textOf(el)) && !saysSignUp(textOf(el)) && (text.match(/\btype=["'{]*password\b/g) ?? []).length === 1) {
      const opens = handlers.map(([, value]) => judgeHandler(value)).find(Boolean);
      if (opens) return void hit('open-sign-in', el.at, 'likely', noteOf(opens));
    }
    const { form, isAlive, certainty } = surroundings(el);
    if (form && kind !== 'button') return; // It sends the form. See examineForm.
    if (handlers.length) {
      const done = handlers.map(([, value]) => effects.effectsOf(value));
      const reasons = done.map((d) => whyNothing(d));
      if (isAlive && !form && reasons.every(Boolean)) return; // It only keeps the click from the part around it.
      if (reasons.every(Boolean)) return void hit('dead-button', el.at, 'confirmed', `${nameOf(el)}: ${lowerFirst(reasons[0])}`);
      const claim = done.length === 1 ? claimsSuccess(done[0]) : null;
      if (claim) hit('fake-success', el.at, 'likely', `${nameOf(el)}: ${lowerFirst(claim)}, and nothing else happens`);
      return;
    }
    if (isAlive && !form) return;
    const isLater = saysLater([textOf(el)]);
    if (kind === 'submit' && !form && hasForms(project)) return; // The form may stand in the file that uses this part.
    hit('dead-button', el.at, certainty ?? 'confirmed', `${nameOf(el)} has no handler${isLater ? '' : ', so nothing happens when someone clicks it'}`);
  }

  function examineForm(el) {
    if (el.hasSpread || el.props.has('data-netlify') || el.props.has('netlify') || el.props.has('ref')) return;
    const parts = inside(el);
    const fields = parts.filter((p) => FIELD.test(p.tag) && !/^(?:hidden|submit|button|reset|image|checkbox|radio)$/i.test(words(p, 'type') ?? ''));
    const buttons = parts.filter((p) => isButton(p) || /Button$|Btn$/.test(p.tag));
    if (!fields.length) return;
    const tell = (rule, certainty, note) => {
      hit(rule, el.at, certainty, note);
      for (const b of buttons) told.add(b.node);
    };
    const all = src.getText(el.node).slice(0, 5000);
    const isSearch = /search|filter|find\b|query|keyword/i.test(all);
    const about = `The form with ${fields.length === 1 ? 'the field' : `${fields.length} fields, such as`} ${nameOfField(fields[0])}`;
    const handler = ['onSubmit', 'onFinish', 'onSubmitCapture', 'action'].map((name) => [name, el.props.get(name)]).find(([, value]) => value && value !== true);
    const signsIn = isSignIn(el, parts, buttons);
    const opens = signsIn ? [...(handler ? [handler[1]] : []), ...buttons.flatMap((b) => handlersOf(b).map(([, value]) => value))].map(judgeHandler).find(Boolean) ?? opensPage(buttons) : null;
    if (opens) return void tell('open-sign-in', 'likely', noteOf(opens));
    if (handler && handler[0] !== 'action') {
      const done = effects.effectsOf(handler[1]);
      if (done.does || done.keeps || (signsIn && done.moves !== null)) return; // It compares the password with something.
      const claim = claimsSuccess(done, { isForm: true });
      if (claim) return void tell('fake-success', 'likely', `${about}. ${claim}, but what people typed is never sent or kept`);
      if (isSearch || !buttons.length || isSentByButton(parts)) return; // Without a button, something watches the fields.
      const why = whyNothing(done, { isForm: true });
      if (why || done.shows || done.moves !== null || done.says.length) tell('dead-form', why ? 'confirmed' : 'likely', `${about}. ${why ?? 'What people typed is never sent or kept'}`);
      return;
    }
    if (handler) {
      const goal = words(el, 'action');
      if (goal === null || !/^\s*(?:#.*|javascript:.*)?$/i.test(goal)) return;
    }
    if (isSentByButton(parts)) return;
    if (!buttons.length || (isSearch && parts.some((p) => handlersOf(p).some(([name]) => name === 'onChange')))) return;
    const isOpen = parts.some((p) => isComponent(p) && !isPlain(p) && !FIELD.test(p.tag) && !UI.test(moduleOf(p) ?? '') && !ICON.test(p.tag)) || buttons.some((b) => !isButton(b));
    tell('dead-form', isOpen ? 'potential' : 'confirmed', `${about}. Nothing takes what people typed: the page just loads again`);
  }

  // One field for a password, and nothing about a new account
  const isPassword = (p) => words(p, 'type') === 'password' || /^(?:Input\.Password|PasswordInput|InputPassword)$/.test(p.tag);
  const isSignIn = (el, parts, buttons) => {
    const said = buttons.map((b) => textOf(b) || words(b, 'value') || '').join(' ');
    return parts.filter(isPassword).length === 1 && !saysSignUp(said) && (saysSignIn(said) || /log-?in|sign-?in/i.test(file.path));
  };

  // <Link to="/home"><button>Sign in</button></Link>
  const opensPage = (buttons) => {
    for (const b of buttons) {
      if (handlersOf(b).length) continue;
      const link = [around(b)?.el, ...inside(b)].find((p) => p && isLinkLike(p));
      const to = link ? words(link, 'to') ?? words(link, 'href') : null;
      if (to && /^[/\w]/.test(to)) return [`opens "${shortened(to, 40)}"`];
    }
    return null;
  };

  const isSentByButton = (parts) => parts.some((p) => handlersOf(p).some(([name, value]) => /^on(?:Click|Press|KeyDown|KeyUp|KeyPress|Submit|Search|Select|Success|Approve)$/.test(name) && !whyNothing(effects.effectsOf(value))));

  const nameOfField = (el) => {
    const said = words(el, 'placeholder') ?? words(el, 'label') ?? words(el, 'aria-label') ?? words(el, 'name') ?? words(el, 'id') ?? words(el, 'type');
    return said ? `"${shortened(said, 40)}"` : 'a text field';
  };

  function examineLink(el) {
    if (el.hasSpread || told.has(el.node)) return;
    const name = el.props.has('to') ? 'to' : 'href';
    const goal = el.props.get(name);
    const target = goal === true ? '' : words(el, name);
    if (goal && target === null) return; // It is worked out later.
    if (!goal && (el.tag !== 'a' || el.props.has('id') || el.props.has('name') || el.props.get('role'))) return;
    if ([...el.props.keys()].some((n) => /^data-(?:bs-)?(?:toggle|target|dismiss|slide)/.test(n) || n === 'ref' || n === 'as' || n === 'download') || isLookedFor(el)) return;
    const where = (target ?? '').trim();
    const network = networkStart(where);
    if (network && isNamedAfter(network, textOf(el))) return void networks.push({ node: el.at, where, ...network });
    const isEmpty = !goal || where === '' || where === '#' || where === '#!' || /^javascript:\s*(?:void\(?\s*0?\s*\)?|;)?;?\s*$/i.test(where);
    const handlers = handlersOf(el);
    if (handlers.length) {
      const reasons = handlers.map(([, value]) => whyNothing(effects.effectsOf(value)));
      if (isEmpty && reasons.every(Boolean)) hit('dead-link', el.at, 'confirmed', `${nameOf(el)}: ${lowerFirst(reasons[0])}`);
      return;
    }
    for (const { el: up, isGiven } of allAround(el)) if (isGiven || isLinkLike(up) || GIVES_HANDLER.test(up.tag) || handlersOf(up).length) return;
    if (opensMenu(el) || isPartOfOther(el) || (isEmpty && inside(el).some((p) => handlersOf(p).length))) return;
    const said = textOf(el);
    if (isEmpty) {
      if (isToTop(said, el)) return;
      hit('dead-link', el.at, 'confirmed', `${nameOf(el)} ${goal ? `leads to "${where}"` : 'has no address'}`);
    } else if (/^#[\w-]+$/.test(where) && !hasPlace(where.slice(1))) hit('dead-link', el.at, 'likely', `${nameOf(el)} leads to "${where}", but nothing in the app has that id`);
  }

  // An icon, or the name of the network. "We are on GitHub" in a sentence says something else.
  const networks = [];
  const isNamedAfter = ({ name }, said) => {
    const plain = said.replace(/[^\p{L}\d ]/gu, '').trim();
    return !plain || (plain.length <= 40 && (new RegExp(`${name.split(' ')[0]}\\b|follow|social`, 'i').test(plain) || SOCIAL.test(plain)));
  };

  // <div className="dropdown"><Link to="#">Me</Link><ul>…</ul></div>: the menu under it opens by itself when the mouse is there.
  const opensMenu = (el) => {
    const up = around(el)?.el;
    return Boolean(up) && inside(up).some((p) => p !== el && (/^(?:ul|ol)$/.test(p.tag) || /drop-?down|sub-?menu|mega/i.test(classes(p))) && inside(p).some(isLinkLike)) && !/^(?:ul|ol|nav|header|footer)$/.test(up.tag);
  };
  // A logo that leads to the top of the page is fine. So is "Back to top".
  const isToTop = (said, el) => /\b(?:top|home|logo|brand)\b/i.test(`${said} ${words(el, 'className') ?? ''}`) && !/\bnav-?link\b/i.test(words(el, 'className') ?? '');
  const hasPlace = (id) => /^(?:top|root)$/.test(id) || project.ask(`has #${id}`, (code) => new RegExp(`\\b(?:id|name|sectionId|anchor)["']?\\s*[=:]\\s*\\{?\\s*["'\`]${escaped(id)}["'\`]|["'\`]${escaped(id)}["'\`]`).test(code.replace(new RegExp(`["'\`]#${escaped(id)}["'\`]`, 'g'), '')))
    || project.files.some((f) => /^(?:html|template|vue|php)$/.test(f.lang) && new RegExp(`\\b(?:id|name)\\s*=\\s*["']?${escaped(id)}\\b`).test(f.text));

  const classes = (el) => words(el, 'className') ?? words(el, 'class') ?? '';
  // A style that buttons and links share with parts that nobody has to click
  const isOnButton = (name) => project.ask(`button with .${name}`, (code) => new RegExp(`<(?:button|a|\\w*(?:Button|Link))\\b(?:[^<>]|=>)*?class(?:Name)?=[{"'\`]+[^"'\`<>]*(?<![\\w-])${escaped(name)}(?![\\w-])`).test(code));
  const styleOf = (el) => {
    const style = unwrap(el.props.get('style') === true ? null : el.props.get('style'));
    return style?.type === 'ObjectExpression' ? src.getText(style) : '';
  };

  function examineOther(el) {
    if (el.hasSpread || told.has(el.node) || isLookedFor(el)) return;
    const isIcon = ICON.test(el.tag) || /^(?:i|svg|img)$/.test(el.tag);
    if (isComponent(el) && !(isIcon && (isBuilt || /react-icons|icons?|lucide|feather|fortawesome/i.test(moduleOf(el) ?? '')))) return;
    if (/^(?:input|select|textarea|option|label|body|html|head|title|style|meta|link|br|hr|canvas|video|audio|iframe|summary|details|dialog)$/.test(el.tag)) return;
    const own = classes(el);
    const isPointer = /(?:^|\s)cursor-pointer(?=\s|$)/.test(own) || /cursor\s*:\s*['"]pointer/.test(styleOf(el)) || pointers(project).classesIn(own).some((c) => !isOnButton(c));
    const isSocial = isIcon && SOCIAL.test(`${el.tag} ${own} ${words(el, 'alt') ?? ''}`) && !/^svg$/.test(el.tag);
    if (!isPointer && !isSocial) return;
    if (doesSomething(el) || el.props.has('ref') || el.props.has('htmlFor')) return;
    if (inside(el).some((p) => isLinkLike(p) || isButton(p) || FIELD.test(p.tag) || doesSomething(p) || (isComponent(p) && !ICON.test(p.tag)))) return;
    let certainty = isPointer && own.includes('cursor-pointer') ? 'confirmed' : 'likely';
    for (const { el: up, isGiven } of allAround(el)) {
      if (isGiven || isLinkLike(up) || isButton(up) || GIVES_HANDLER.test(up.tag) || doesSomething(up)) return;
      if (told.has(up.node)) return;
      if (!isPlain(up)) certainty = 'potential';
      // The words next to the icon are the link.
      if (isSocial && !isPointer && around(el)?.el === up && inside(up).some((p) => isLinkLike(p))) return;
    }
    if (!isPointer && /^(?:li|div|span|p)$/.test(el.tag)) return;
    told.add(el.node);
    hit('looks-clickable', el.at, certainty, isSocial ? `${isIcon ? `The ${SOCIAL.exec(`${el.tag} ${own} ${words(el, 'alt') ?? ''}`)[1]} icon` : nameOf(el)} leads nowhere` : `${nameOf(el)} shows a hand when the mouse is on it, but it has no link and no handler`);
  }

  // <nav><ul><li>Home</li><li>Prices</li></ul></nav>
  function examineList(el) {
    const items = inside(el).filter((p) => p.tag === 'li');
    if (items.length < 2 || inside(el).some((p) => isLinkLike(p) || isButton(p) || FIELD.test(p.tag) || doesSomething(p) || (isComponent(p) && !ICON.test(p.tag)) || /^(?:ul|ol)$/.test(p.tag))) return;
    const texts = items.map((i) => textOf(i));
    if (texts.some((t) => !t || t.length > 30)) return;
    let isMenu = /nav|menu/i.test(classes(el));
    let isFooter = false;
    for (const { el: up, isGiven } of allAround(el)) {
      if (isGiven || isLinkLike(up) || doesSomething(up)) return;
      if (/breadcrumb/i.test(`${classes(up)} ${words(up, 'aria-label') ?? ''}`)) return;
      if (/^(?:nav|header)$/i.test(up.tag) || /(?:^|\s|-)(?:nav(?:bar)?|menu|header)(?:$|\s|-)/i.test(classes(up))) isMenu = true;
      if (/footer/i.test(`${up.tag} ${classes(up)}`)) isFooter = true;
    }
    const known = texts.filter((t) => MENU_WORD.test(t)).length;
    if (!(isMenu ? known >= 1 || items.length >= 3 : isFooter ? known >= 2 : known >= 3 && known >= items.length / 2)) return;
    for (const i of items) {
      told.add(i.node);
      for (const p of inside(i)) told.add(p.node);
    }
    hit('looks-clickable', el.at, known >= 2 ? 'confirmed' : 'likely', `The entries ${texts.slice(0, 4).map((t) => `"${t}"`).join(', ')} look like a menu, but none of them is a link`);
  }

  function examinePicture(el) {
    const address = words(el, 'src') ?? words(el, 'image') ?? words(el, 'img');
    if (address && FILLER_PICTURE.test(address)) hit('placeholder-image', el.at, 'confirmed', shortened(address, 80));
  }

  // Text in the page, and text in lists that the page is made from.
  function examineText(node, said, isShown) {
    if (isShown || /\S\s+\S/.test(said) || /^[A-Z][a-z]+$/.test(said)) spell(node, said);
    const filler = isShown || /\S\s+\S/.test(said) ? fillerIn(said) : null;
    if (filler) hit('placeholder-text', node, isShown || filler.name === 'Lorem ipsum' ? 'confirmed' : 'likely', filler.name ? `${filler.name}: "${filler.found}"` : `"${filler.found}"`);
    // An editor calls its buttons "Heading 1" and "Heading 2".
    else if (genericIn(said) && (isShown || (/^[A-Z]/.test(said.trim()) && !/^heading \d$/i.test(said.trim())))) generic.push({ node, said: said.trim() });
  }

  const forms = [];
  const lists = [];
  const others = [];
  function visit(node) {
    const el = elementOf(node);
    if (isForm(el)) forms.push(el);
    else if (/^(?:ul|ol)$/.test(el.tag)) lists.push(el);
    others.push(el);
  }

  return {
    'JSXElement': visit,
    'CallExpression'(node) {
      if (isElement(node)) visit(node);
      // useFormik({ onSubmit: (values) => alert(JSON.stringify(values)) }), as in its guide
    },
    'JSXText'(node) {
      if (/\w/.test(node.value)) examineText(node, node.value, true);
    },
    'Literal'(node) {
      if (typeof node.value !== 'string' || node.value.length < 4 || !/[a-z\d]/i.test(node.value)) return;
      const p = node.parent;
      // const social = [{ icon: <FaFacebook />, href: 'https://facebook.com' }]
      if (p.type === 'Property' && p.value === node && p.parent.properties.length > 1 && /^(?:href|url|link|to|path|address)$/i.test(src.getText(p.key).replace(/['"]/g, ''))) {
        const network = networkStart(node.value);
        if (network) networks.push({ node, where: node.value.trim(), ...network });
      }
      if (/^(?:ImportDeclaration|ExportNamedDeclaration|ExportAllDeclaration|ImportExpression|SwitchCase|TSLiteralType|TSEnumMember)$/.test(p.type) || (p.type === 'BinaryExpression' && /^[=!]==?$/.test(p.operator))) return;
      // A picture of the app's own with such a name often stands in for one that is missing.
      if (FILLER_PICTURE.test(node.value) && !/^(?:JSXAttribute)$/.test(p.type)) return void (/^(?:https?:)?\/\//.test(node.value) && hit('placeholder-image', node, 'likely', shortened(node.value, 80)));
      const name = p.type === 'JSXAttribute' ? src.getText(p.name) : p.type === 'Property' && p.value === node ? src.getText(p.key).replace(/['"]/g, '') : '';
      if (name === 'placeholder') spell(node, node.value);
      if (/^(?:className|class|id|key|type|name|placeholder|htmlFor|for|style|rel|target|role|pattern|autoComplete|data-[\w-]+|path|exact|variant|size|color|fill|stroke|d|viewBox)$/.test(name)) return;
      if (p.type === 'CallExpression' && /^(?:require|test|describe|it|expect|getItem|setItem|log|error|warn)$/.test(p.callee.property?.name ?? p.callee.name ?? '')) return;
      examineText(node, node.value, p.type === 'JSXAttribute' || p.type === 'JSXExpressionContainer');
    },
    'Program:exit'(program) {
      const start = startPageIn(text);
      if (start) hit('template-page', program, 'confirmed', `It still shows the start page of ${start}`);
      for (const el of forms) examineForm(el);
      for (const el of lists) examineList(el);
      for (const el of others) {
        if (isButton(el)) examineButton(el);
        else if (isForm(el)) continue;
        else if (el.tag === 'a' || /^(?:Link|NavLink|Nav\.Link|NavDropdown\.Item|Dropdown\.Item|HashLink|MDBNavbarLink|ListGroup\.Item)$/.test(el.tag)) examineLink(el);
        else examineOther(el);
        if (/^(?:img|Image|Avatar|CardMedia|Card\.Img)$/.test(el.tag)) examinePicture(el);
      }
      if (networks.some((n) => n.isSure)) for (const { node, where, name } of networks) hit('network-start-page', node, 'likely', `The link to ${name} only opens ${where}`);
      const names = new Set(generic.map((g) => g.said.toLowerCase().replace(/\d+|\b(?:one|two|three|four)\b/g, '#')));
      for (const like of names) {
        const all = generic.filter((g) => g.said.toLowerCase().replace(/\d+|\b(?:one|two|three|four)\b/g, '#') === like);
        if (all.length > 1) hit('placeholder-text', all[0].node, 'likely', `"${shortened(all[0].said)}", ${all.length} times`);
      }
    },
  };
}

const hasForms = (project) => project.ask('has a form', (code) => /<(?:\w+\.)?[Ff]orm\b|\bonSubmit\b|\bhandleSubmit\b/.test(code));
const escaped = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const lowerFirst = (text) => text[0].toLowerCase() + text.slice(1);
