import { $, api, el, link, onSubmit, photo, run } from '../core.js';
import { breakdown, choices, place } from '../match.js';
import { showUnread, start } from '../member.js';
import { safety } from '../safety.js';

const FILTERS = ['intention', 'minAge', 'maxAge', 'city'];

function empty(...content) {
  const p = el('p');
  p.append(...content);
  $('list').replaceChildren(p);
}

function card(m) {
  const box = el('article', '', 'card');
  const body = el('div', '', 'body');
  const remove = () => {
    box.remove();
    if (!$('list').children.length) empty('That’s everyone for now. Check back later for new members.');
  };
  const name = el('h2');
  name.append(link(`${m.firstName}, ${m.age}`, `/member/?id=${m.id}`));
  const why = el('details');
  why.append(el('summary', 'See how you match'), breakdown(m.match));
  body.append(name, el('p', `${place(m)} · Reviewed`, 'quiet'), el('p', `${m.match.total}% match`, 'score'), el('p', m.bio),
    el('p', `Looking for: ${m.intentions.join(', ').toLowerCase()}`, 'quiet'), choices(m, remove), why, safety(m, remove));
  box.append(photo(m.id, m.firstName), body);
  return box;
}

async function load() {
  const chosen = FILTERS.map((id) => [id, $(id).value.trim()]).filter(([, value]) => value);
  const { members } = await api(`/discover?${new URLSearchParams(chosen)}`);
  if (members.length) $('list').replaceChildren(...members.map(card));
  else empty(chosen.length ? 'Nobody fits these filters. Try a wider age range or another city.' : 'No new matches yet. Check back later for new members.');
}

run($('sign-out'), async () => {
  const { profile } = await start({ setup: true });
  if (profile?.status !== 'approved') {
    $('filters').hidden = true;
    empty(profile?.status === 'rejected' ? 'Your profile was not approved, so you can’t see matches yet. ' : 'You will see matches once a moderator approves your profile. ',
      link('Go to my profile', '/profile/'));
    return '';
  }
  onSubmit('filters', load);
  $('clear').addEventListener('click', () => { $('filters').reset(); run($('clear'), load); });
  await load();
  await showUnread();
  return '';
});
