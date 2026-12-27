import { $, api, button, el, run } from '../core.js';
import { showUnread, start } from '../member.js';
import { safety } from '../safety.js';

async function draw() {
  const [{ members }, blocked] = await Promise.all([showUnread(), api('/blocks')]);
  $('report').replaceChildren(...(members.length ? members.map((m) => {
    const row = el('div');
    row.append(el('b', m.firstName), safety(m, draw));
    return row;
  }) : [el('p', 'You have no connections to report.')]));
  $('blocked').replaceChildren(...(blocked.members.length ? blocked.members.map((m) => {
    const row = el('div', '', 'person');
    row.append(el('span', m.firstName), button('Unblock', async () => {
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
  return '';
});
