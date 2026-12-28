import { $, el, link, photo, run } from '../core.js';
import { choices, place } from '../match.js';
import { showUnread, start } from '../member.js';

// Mutual, Sent and Received are separate pages. Each one says which list it shows.
const EMPTY = {
  members: 'No mutual connections yet. They appear here when you both say yes.',
  sent: 'You are not waiting for anyone.',
  received: 'Nobody is waiting for your answer.',
};
const current = $('list').dataset.list;

async function load() {
  const lists = await showUnread();
  document.querySelectorAll('[data-count]').forEach((tab) => {
    tab.textContent = `${{ members: 'Mutual', sent: 'Sent', received: 'Received' }[tab.dataset.count]} (${lists[tab.dataset.count].length})`;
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

run($('sign-out'), async () => {
  await start({ setup: true });
  await load();
  return '';
});
