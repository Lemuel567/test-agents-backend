// Parts of an app that are there, but do not work yet.
export default {
  'dead-form': {
    field: 'completeness', severity: 'high',
    title: 'A form leads nowhere',
    why: 'People fill it in and send it, but nothing takes what they typed. They wait for an answer, and you never find out that they wrote.',
    fix: 'Send the form to your server or to a form service, and only then tell people that it worked. Until that is ready, take the form out and show an email address.',
    example: '<form action="/api/contact" method="post">\n  <input name="email" type="email" required>\n  <button>Send</button>\n</form>',
  },
  'fake-success': {
    field: 'completeness', severity: 'high',
    title: 'The app says that something worked, but it did nothing',
    why: 'People believe that their order, message or sign-up arrived. It was never sent or saved, so nobody will ever act on it.',
    fix: 'Send or save it first. Show the message only when the answer says that it worked, and a different one when it did not.',
    example: "const answer = await fetch('/api/contact', { method: 'POST', body })\nsetMessage(answer.ok ? 'Thank you! We got it.' : 'That did not work. Please try again.')",
  },
  'dead-button': {
    field: 'completeness', severity: 'medium',
    title: 'Buttons do nothing',
    why: 'People click, nothing happens, and they think that the app is broken.',
    fix: 'Connect each button with what it should do, or take it out until that is ready.',
    example: "document.querySelector('#buy').addEventListener('click', startOrder)",
  },
  'dead-link': {
    field: 'completeness', severity: 'medium',
    title: 'Links lead nowhere',
    why: 'They look like the way to another page, but a click opens nothing or jumps back to the top.',
    fix: 'Give each link the address of its page. Take out the links to pages that do not exist yet.',
    example: '<a href="/prices">Prices</a>',
  },
  'looks-clickable': {
    field: 'completeness', severity: 'medium',
    title: 'Things look like links or buttons, but cannot be clicked',
    why: 'Menu entries, icons and cards that react to the mouse promise something. When the click does nothing, people do not find the way on.',
    fix: 'Put a real link or button around them, or take away the look of one.',
    example: '<li><a href="/about">About</a></li>',
  },
  'field-not-sent': {
    field: 'completeness', severity: 'medium',
    title: 'What people type into a field is never sent',
    why: 'Browsers only send the fields that have a name. The rest is lost without a message.',
    fix: 'Give every field in the form a name.',
    example: '<input type="text" name="address">',
  },
  'empty-page': {
    field: 'completeness', severity: 'medium',
    title: 'Pages are empty',
    why: 'Whoever opens them sees nothing, or only a heading.',
    fix: 'Write the page, or take out the page and every link to it.',
  },
  'template-page': {
    field: 'completeness', severity: 'high',
    title: 'The start page of the tool is still there',
    why: 'Visitors see the example page that came with the tool, and not your app.',
    fix: 'Replace it with your own first page.',
  },
  'placeholder-text': {
    field: 'completeness', severity: 'medium',
    title: 'Filler text is still in the pages',
    why: 'Text such as "Lorem ipsum", a made-up phone number or the same sentence again and again tells visitors that nobody finished the page.',
    fix: 'Write the real text, or take the part out.',
  },
  'placeholder-image': {
    field: 'completeness', severity: 'low',
    title: 'Pictures only fill the space',
    why: 'They come from a service that hands out any picture, or a grey box. They say nothing about your app, and they are gone when the service stops.',
    fix: 'Use your own pictures, and keep them in your app.',
  },
};
