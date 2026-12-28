import { $, el, photo, run } from '../../core.js';
import { showUnread, start } from '../../member.js';
import { safety } from '../../safety.js';

async function draw() {
  const { members } = await showUnread();
  $('report').replaceChildren(...(members.length ? members.map((m) => {
    const row = el('div', '', 'person');
    const text = el('div', '', 'grow');
    text.append(el('b', `${m.firstName}, ${m.age}`), safety(m, draw));
    row.append(photo(m.id, m.firstName), text);
    return row;
  }) : [el('p', 'You have no connections to report.')]));
}

run($('sign-out'), async () => {
  await start();
  await draw();
  return '';
});
