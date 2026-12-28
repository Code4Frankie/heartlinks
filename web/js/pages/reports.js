import { $, api, button, el, run } from '../core.js';
import { start } from '../member.js';
import { card } from '../mod-card.js';

async function draw() {
  const { reports } = await api('/mod/queue');
  $('title').textContent = `Open reports: ${reports.length}`;
  $('reports').replaceChildren(...(reports.length ? reports.map((r) => {
    const act = (suspend, done) => async () => { await api(`/mod/reports/${r.from}/${r.to}`, 'POST', { suspend }); await draw(); return done; };
    const row = el('div', '', 'row');
    row.append(button('Suspend account', act(true, `${r.firstName} is suspended.`), 'danger'), button('Dismiss', act(false, 'Report dismissed.'), 'alt'));
    return card(r.to, r.firstName, el('h2', r.reason), el('p', `${r.firstName} · account ${r.to}`), row);
  }) : [el('p', 'No open reports.')]));
}

run($('sign-out'), async () => {
  const { me } = await start();
  if (me.role === 'member') return location.replace('/404.html');
  await draw();
  return '';
});
