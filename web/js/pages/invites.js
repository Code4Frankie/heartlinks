import { $, api, button, el, run } from '../core.js';
import { start } from '../member.js';

async function draw() {
  const { invites } = await api('/admin/invites');
  $('list').replaceChildren(...(invites.length ? invites.map(({ email, at }) => {
    const answer = (send, done) => async () => { await api('/admin/invites', 'POST', { email, send }); await draw(); return done; };
    const row = el('div', '', 'person');
    const text = el('div', '', 'grow');
    text.append(el('b', email), el('p', new Date(at).toLocaleDateString(), 'quiet'));
    row.append(text, button('Send invite', answer(true, `Invite sent to ${email}.`)), button('Decline', answer(false, 'Request removed.'), 'alt'));
    return row;
  }) : [el('p', 'No requests are waiting.')]));
}

run($('sign-out'), async () => {
  const { me } = await start();
  if (me.role !== 'admin') return location.replace('/404.html');
  await draw();
  return '';
});
