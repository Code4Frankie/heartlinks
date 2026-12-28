import { $, api, el, link, photo, run } from '../core.js';
import { breakdown, choices, place } from '../match.js';
import { showUnread, start } from '../member.js';
import { safety } from '../safety.js';

const id = new URLSearchParams(location.search).get('id') ?? '';

async function draw() {
  const { member: m } = await api(`/members/${encodeURIComponent(id)}`);
  document.title = `${m.firstName} | HeartLink`;
  const side = el('aside');
  side.append(photo(m.id, m.firstName));
  const main = el('div');
  main.append(el('h1', `${m.firstName}, ${m.age}`), el('p', place(m), 'quiet'), el('p', 'Reviewed', 'badge'), el('p', m.bio),
    el('p', `Looking for: ${m.intentions.join(', ').toLowerCase()}`, 'quiet'), el('p', `Interests: ${m.interests.join(', ').toLowerCase()}`, 'quiet'),
    el('h2', `${m.match.total}% match`), breakdown(m.match), el('br'));
  if (m.relation === 'connected') {
    const row = el('div', '', 'row');
    row.append(link('Open your chat', `/chats/?with=${m.id}`, 'button'), link('Invite on a virtual date', `/dates/?with=${m.id}`, 'button alt'), link('Plan a safe meeting', `/safe-meeting/?with=${m.id}`, 'button alt'));
    main.append(row);
  }
  else if (m.relation === 'sent') main.append(el('p', `You said yes to ${m.firstName}. Waiting for a reply.`, 'note'));
  else main.append(choices(m, (liked) => { if (liked) return draw(); location.replace('/discover/'); return undefined; }));
  main.append(safety(m, () => { $('view').replaceChildren(link('Back to Discover', '/discover/')); }));
  const grid = el('div', '', 'columns');
  grid.append(side, main);
  $('view').replaceChildren(grid);
}

run($('sign-out'), async () => {
  await start({ setup: true });
  await draw().catch((err) => {
    if (err.code !== 'NOT_FOUND') throw err;
    $('view').replaceChildren(el('h1', 'This profile is not available'), link('Back to Discover', '/discover/'));
  });
  await showUnread();
  return '';
});
