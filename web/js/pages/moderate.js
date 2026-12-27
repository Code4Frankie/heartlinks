import { $, api, button, el, photo, run } from '../core.js';
import { start } from '../member.js';

const NOTES = ['Photo is unclear', 'Photo does not show one person', 'Introduction breaks the rules', 'Contact details in profile', 'Other'];

function card(id, name, ...content) {
  const box = el('article', '', 'card');
  const body = el('div', '', 'body');
  body.append(...content);
  box.append(photo(id, name), body);
  return box;
}

async function draw() {
  const { profiles, reports } = await api('/mod/queue');
  $('reports-title').textContent = `Open reports: ${reports.length}`;
  $('profiles-title').textContent = `Profiles to review: ${profiles.length}`;

  $('reports').replaceChildren(...(reports.length ? reports.map((r) => {
    const act = (suspend, done) => async () => { await api(`/mod/reports/${r.from}/${r.to}`, 'POST', { suspend }); await draw(); return done; };
    const row = el('div', '', 'row');
    row.append(button('Suspend account', act(true, `${r.firstName} is suspended.`), 'danger'), button('Dismiss', act(false, 'Report dismissed.'), 'alt'));
    return card(r.to, r.firstName, el('h2', r.reason), el('p', `${r.firstName} · account ${r.to}`), row);
  }) : [el('p', 'No open reports.')]));

  $('profiles').replaceChildren(...(profiles.length ? profiles.map((p) => {
    const note = el('select');
    note.setAttribute('aria-label', 'Reason for rejecting');
    note.append(...NOTES.map((n) => el('option', n)));
    const decide = (approve) => async () => {
      await api(`/mod/profiles/${p.id}`, 'POST', { approve, note: note.value });
      await draw();
      return `${p.firstName} was ${approve ? 'approved' : 'rejected'}.`;
    };
    const reject = el('details');
    const box = el('div', '', 'report');
    box.append(note, button('Reject profile', decide(false), 'alt'));
    reject.append(el('summary', 'Reject with a reason'), box);
    const row = el('div', '', 'row');
    row.append(button('Approve', decide(true)));
    return card(p.id, p.firstName, el('h2', `${p.firstName}, ${p.age}`), el('p', p.emailConfirmed ? p.city : `${p.city} · Email not confirmed`, 'quiet'), el('p', p.bio),
      el('p', `Looking for: ${p.intentions.join(', ').toLowerCase()}`, 'quiet'), row, reject);
  }) : [el('p', 'Nothing is waiting for review.')]));
}

run($('sign-out'), async () => {
  const { me } = await start();
  if (me.role === 'member') return location.replace('/404.html');
  await draw();
  return '';
});
