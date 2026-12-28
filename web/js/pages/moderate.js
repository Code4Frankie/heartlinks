import { $, api, button, el, run } from '../core.js';
import { start } from '../member.js';
import { card } from '../mod-card.js';

const NOTES = ['Photo is unclear', 'Photo does not show one person', 'Introduction breaks the rules', 'Contact details in profile', 'Other'];

async function draw() {
  const { profiles } = await api('/mod/queue');
  $('title').textContent = `Profiles to review: ${profiles.length}`;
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
