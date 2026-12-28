// The site's menus and footer, in one place. Every page is plain HTML, so after a change here run:
//   node tools/menus.mjs
// It writes the header, menus and footer into every page in web/, and stops if a menu item has no page.
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const WEB = fileURLToPath(new URL('../web/', import.meta.url));

// [address, name, icon, short description]
const FEATURES = [
  ['/features/compatibility-dna/', 'Compatibility DNA', 'dna', 'Eight questions behind your score'],
  ['/features/chat/', 'Private chat', 'chat', 'Opens when you both say yes'],
  ['/features/virtual-dates/', 'Virtual dates', 'calendar', 'Spend time together from anywhere'],
  ['/features/safe-meeting/', 'Safe Meeting', 'pin', 'Share your plan before you meet'],
  ['/features/reviewed-profiles/', 'Reviewed profiles', 'shield', 'Checked by a person first'],
  ['/features/privacy-controls/', 'Privacy controls', 'hide', 'Decide what others see'],
  ['/features/coming-soon/', 'Coming soon', 'journey', 'What we are working on next'],
];
const LOOKING = [
  ['/looking-for/friendship/', 'Friendship', 'people', 'New people, no pressure'],
  ['/looking-for/casual-dating/', 'Casual dating', 'cup', 'Get to know someone at ease'],
  ['/looking-for/serious-relationship/', 'Serious relationship', 'heart', 'Something meant to last'],
  ['/looking-for/marriage/', 'Marriage and life partners', 'ring', 'Someone to build a home with'],
  ['/looking-for/companionship/', 'Companionship', 'match', 'Good company, at any age'],
];
const SAFETY = [
  ['/safety/avoiding-scams/', 'Avoiding scams', 'radar', 'Signs to look for, and what to do'],
  ['/safety/first-meeting/', 'Your first meeting', 'pin', 'Before, during and after'],
  ['/safety/report-and-block/', 'Report or block', 'flag', 'How it works and what happens next'],
  ['/safety/community-guidelines/', 'Community guidelines', 'book', 'How we treat each other here'],
];
const HELP = [
  ['/questions/', 'Common questions', 'question', 'Quick answers about joining and using HeartLink'],
  ['/contact/', 'Contact us', 'mail', 'Where to go with a problem'],
  ['/about/', 'About HeartLink', 'info', 'What we are and who runs it'],
];
const MAIN = [
  ['/how-it-works/', 'How it works'],
  ['/features/', 'Features', FEATURES],
  ['/looking-for/', 'Looking for', LOOKING],
  ['/safety/', 'Safety', SAFETY],
  ['/help/', 'Help', HELP],
];

// Members area: [address, name, icon, pages inside it, who sees it]. "count" shows a number of new things.
const CONNECTIONS = [['/connections/', 'Mutual'], ['/connections/sent/', 'Sent'], ['/connections/received/', 'Received']];
const SETTINGS = [
  ['/settings/password/', 'Password'], ['/settings/email/', 'Email address'], ['/settings/devices/', 'Devices'],
  ['/settings/privacy/', 'Privacy'], ['/settings/my-data/', 'My data'], ['/settings/delete-account/', 'Delete account'],
];
const SAFETY_CENTRE = [['/safety-centre/report/', 'Report a member'], ['/safety-centre/blocked/', 'Blocked people']];
const SIDE = [
  { items: [
    ['/home/', 'Home', 'home'],
    ['/discover/', 'Discover', 'compass'],
    ['/connections/', 'Connections', 'people', CONNECTIONS],
    ['/chats/', 'Messages', 'chat', null, 'unread'],
  ] },
  { title: 'Meeting', items: [
    ['/dates/', 'Virtual dates', 'calendar', null, 'invited'],
    ['/safe-meeting/', 'Safe Meeting', 'pin'],
    ['/safety-centre/', 'Safety', 'shield', SAFETY_CENTRE],
  ] },
  { title: 'You', items: [
    ['/profile/', 'My profile', 'person'],
    ['/settings/', 'Settings', 'gear', SETTINGS],
  ] },
  { title: 'Moderation', only: 'data-staff', items: [
    ['/moderate/', 'Profiles to review', 'scan'],
    ['/reports/', 'Reports', 'flag'],
    ['/accounts/', 'Members', 'people'],
  ] },
  { only: 'data-admin', items: [
    ['/alerts/', 'Alerts', 'bell'],
    ['/audit/', 'Audit log', 'book'],
  ] },
];
const TABS = [['/home/', 'Home', 'home'], ['/discover/', 'Discover', 'compass'], ['/connections/', 'Links', 'people'], ['/chats/', 'Chat', 'chat'], ['/profile/', 'Me', 'person']];
// Pages that are not in the menu, and the item to highlight while one is open.
const BELONGS = { '/member/': '/discover/', '/call/': '/dates/', '/welcome/': '/profile/' };

const FOOTER = [
  ['Features', FEATURES],
  ['Looking for', LOOKING],
  ['Safety', [['/safety/', 'Safety advice'], ...SAFETY]],
  ['HeartLink', [['/about/', 'About'], ['/how-it-works/', 'How it works'], ['/help/', 'Help'], ['/contact/', 'Contact us'], ['/join/', 'Create an account'], ['/sign-in/', 'Sign in']]],
];
const LEGAL = [['/terms/', 'Terms'], ['/privacy/', 'Privacy Notice']];

const svg = (name, cls = '') => `<svg${cls && ` class="${cls}"`} aria-hidden="true"><use href="/assets/icons.svg#${name}"></use></svg>`;
const brand = (href) => `<a class="brand" href="${href}"><img src="/assets/logo.png" alt="" width="720" height="478">HeartLink</a>`;
const toggle = '<button class="menu" type="button" aria-expanded="false" aria-controls="nav">Menu</button>';
// "page" is the page itself. "true" is the section it belongs to.
const current = (href, path) => (href === path ? ' aria-current="page"' : path.startsWith(href) || BELONGS[path] === href ? ' aria-current="true"' : '');
const opener = (id, name) => `<button class="open" type="button" aria-expanded="false" aria-controls="${id}" aria-label="${name}: show pages">${svg('chevron')}</button>`;

function publicHeader(path) {
  const items = MAIN.map(([href, name, pages]) => {
    if (!pages) return `   <a href="${href}"${current(href, path)}>${name}</a>`;
    const id = `menu${href.replace(/\/$/, '').replaceAll('/', '-')}`;
    const inside = current(href, path) || (pages.some(([page]) => page === path) ? ' aria-current="true"' : '');
    const rows = pages.map(([page, title, icon, text]) => `     <li><a href="${page}"${current(page, path)}>${svg(icon, 'icon')}<span><b>${title}</b><small>${text}</small></span></a></li>`);
    return `   <div class="group"><a href="${href}"${inside}>${name}</a>${opener(id, name)}\n    <ul class="drop${pages.length > 4 ? ' cols' : ''}" id="${id}">\n${rows.join('\n')}\n    </ul>\n   </div>`;
  });
  return `<header class="site">
 <div class="inner">
  ${brand('/')}
  ${toggle}
  <nav id="nav" aria-label="Main">
${items.join('\n')}
   <a class="signed-out" href="/sign-in/"${current('/sign-in/', path)}>Sign in</a>
   <a class="button signed-out" href="/join/">Join</a>
   <a class="button signed-in" href="/home/">Open HeartLink</a>
  </nav>
 </div>
</header>`;
}

const memberHeader = `<header class="site">
 <div class="wide">
  ${brand('/home/')}
  ${toggle}
  <div class="top"><a href="/help/">Help</a>
   <div class="group"><a id="who" href="/profile/">My profile</a>${opener('menu-you', 'Your account')}
    <ul class="drop slim" id="menu-you">
     <li><a href="/profile/">${svg('person')}My profile</a></li>
     <li><a href="/settings/">${svg('gear')}Settings</a></li>
     <li><a href="/settings/privacy/">${svg('hide')}Privacy</a></li>
     <li><button type="button" data-sign-out>${svg('leave')}Sign out</button></li>
    </ul>
   </div>
  </div>
 </div>
</header>`;

function side(path) {
  const groups = SIDE.map(({ title, only, items }) => {
    const who = only ? ` ${only} hidden` : '';
    const rows = items.map(([href, name, icon, pages, count]) => {
      const badge = count ? ` <span id="${count}" class="count" hidden></span>` : '';
      const row = ` <a href="${href}"${current(href, path)}${who}>${svg(icon)}${name}${badge}</a>`;
      if (!pages || !path.startsWith(href)) return row;
      return `${row}\n <div class="sub">${pages.map(([page, text]) => `<a href="${page}"${page === path ? ' aria-current="page"' : ''}>${text}</a>`).join('')}</div>`;
    });
    return [title && ` <p${who}>${title}</p>`, ...rows].filter(Boolean).join('\n');
  });
  return `<nav id="nav" class="side" aria-label="Main">
${groups.join('\n')}
 <a class="phone" href="/help/">${svg('question')}Help</a>
 <button id="sign-out" type="button" data-sign-out>${svg('leave')}Sign out</button>
</nav>`;
}
const tabs = (path) => `<nav class="tabs" aria-label="Shortcuts">${TABS.map(([href, name, icon]) => `<a href="${href}"${current(href, path)}>${svg(icon)}${name}</a>`).join('')}</nav>`;

const footer = `<footer class="site">
 <div class="inner">
  <div><p class="brand"><img src="/assets/logo.png" alt="" width="720" height="478">HeartLink</p><p>Meet. Connect. Discover.<br>For adults 18 and over.</p></div>
${FOOTER.map(([title, pages]) => `  <nav aria-label="${title}"><b>${title}</b>${pages.map(([href, name]) => `<a href="${href}">${name}</a>`).join('')}</nav>`).join('\n')}
 </div>
 <div class="inner credit"><p>© 2026 HeartLink. Developed by <a href="https://www.frankiecode.org.ng" target="_blank" rel="noopener">FrankieCode Solutions LTD</a></p><p>${LEGAL.map(([href, name]) => `<a href="${href}">${name}</a>`).join('')}</p></div>
</footer>`;

const files = readdirSync(WEB, { recursive: true }).map((f) => f.replaceAll('\\', '/')).filter((f) => f.endsWith('.html'));
const missing = new Set();
for (const file of files) {
  const path = `/${file.replace(/index\.html$/, '')}`;
  let html = readFileSync(join(WEB, file), 'utf8');
  if (html.includes('id="nav"')) { // the shared Safe Meeting link has no menu, on purpose
    const swap = (pattern, text) => { html = html.replace(pattern, () => text); };
    const member = html.includes('<body class="member">');
    swap(/<header class="site">[\s\S]*?<\/header>/, member ? memberHeader : publicHeader(path));
    if (member) {
      swap(/<nav id="nav" class="side"[\s\S]*?<\/nav>/, side(path));
      swap(/<nav class="tabs"[\s\S]*?<\/nav>/, tabs(path));
    } else swap(/<footer class="site">[\s\S]*?<\/footer>/, footer);
    writeFileSync(join(WEB, file), html);
  }
  for (const [, href] of html.matchAll(/(?:href|src)="(\/[^"#?]*)/g)) {
    if (!existsSync(join(WEB, href, href.endsWith('/') ? 'index.html' : ''))) missing.add(`${href} (linked from ${path})`);
  }
}
if (missing.size) {
  console.error(`These links have no page:\n${[...missing].join('\n')}`);
  process.exitCode = 1;
} else console.log(`Menus written into ${files.length} pages. Every link has a page.`);
