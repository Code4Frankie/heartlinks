import { $, api, button, el, run } from '../../core.js';
import { showUnread, start } from '../../member.js';

async function draw() {
  const { members } = await api('/blocks');
  $('blocked').replaceChildren(...(members.length ? members.map((m) => {
    const row = el('div', '', 'person');
    row.append(el('b', m.firstName), button('Unblock', async () => {
      await api(`/block/${m.id}`, 'DELETE');
      await draw();
      return `${m.firstName} is unblocked.`;
    }, 'alt'));
    return row;
  }) : [el('p', 'You have not blocked anyone.')]));
}

run($('sign-out'), async () => {
  await start();
  await draw();
  await showUnread();
  return '';
});
