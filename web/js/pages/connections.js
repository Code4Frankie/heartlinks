import { $, el, link, photo, run } from '../core.js';
import { choices, place } from '../match.js';
import { showUnread, start } from '../member.js';

const EMPTY = {
  members: 'No mutual connections yet. They appear here when you both say yes.',
  sent: 'You are not waiting for anyone.',
  received: 'Nobody is waiting for your answer.',
};
const buttons = [...document.querySelectorAll('[data-list]')];
let lists;
let current = 'members';

function draw() {
  buttons.forEach((b) => {
    b.setAttribute('aria-pressed', String(b.dataset.list === current));
    b.textContent = `${{ members: 'Mutual', sent: 'Sent', received: 'Received' }[b.dataset.list]} (${lists[b.dataset.list].length})`;
  });
  const people = lists[current].map((m) => {
    const row = el('div', '', 'person');
    const text = el('div', '', 'grow');
    text.append(link(`${m.firstName}, ${m.age}`, `/member/?id=${m.id}`), el('p', { members: 'Connected', sent: 'Waiting for reply', received: place(m) }[current], 'quiet'));
    row.append(photo(m.id, m.firstName), text);
    if (current === 'members') row.append(link(m.unread ? `Chat (${m.unread} new)` : 'Chat', `/chats/?with=${m.id}`, 'button'));
    if (current === 'received') row.append(choices(m, load));
    return row;
  });
  $('list').replaceChildren(...(people.length ? people : [el('p', EMPTY[current])]));
}
async function load() {
  lists = await showUnread();
  draw();
}

run($('sign-out'), async () => {
  await start({ setup: true });
  await load();
  buttons.forEach((b) => b.addEventListener('click', () => { current = b.dataset.list; draw(); }));
  return '';
});
