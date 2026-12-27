import { $, api, el, run } from '../core.js';
import { start } from '../member.js';

run($('sign-out'), async () => {
  const { me } = await start();
  if (me.role !== 'admin') return location.replace('/404.html');
  const rows = await api('/admin/audit');
  $('rows').replaceChildren(...rows.map((r) => {
    const tr = el('tr');
    tr.append(el('td', new Date(r.at).toLocaleString()), el('td', r.who), el('td', r.action.replaceAll('_', ' ')), el('td', r.ip));
    return tr;
  }));
  return '';
});
