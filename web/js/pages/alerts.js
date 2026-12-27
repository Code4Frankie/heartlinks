import { $, api, el, run } from '../core.js';
import { start } from '../member.js';

run($('sign-out'), async () => {
  const { me } = await start();
  if (me.role !== 'admin') return location.replace('/404.html');
  const { alerts } = await api('/admin/alerts');
  $('list').replaceChildren(...(alerts.length ? alerts.map((a) => {
    const row = el('div', '', 'person');
    const text = el('div', '', 'grow');
    text.append(el('b', a.kind), el('p', a.source, 'quiet'));
    row.append(text, el('span', `${a.count} times`), el('span', new Date(a.last).toLocaleString(), 'quiet'));
    return row;
  }) : [el('p', 'Nothing unusual.')]));
  return '';
});
