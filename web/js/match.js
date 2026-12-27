import { api, button, el, link } from './core.js';

const LABELS = { intention: 'Intention', values: 'Values and goals', personality: 'Personality', lifestyle: 'Lifestyle', interests: 'Interests', communication: 'Communication', location: 'Location' };

export function breakdown(match) {
  const grid = el('div', '', 'parts');
  for (const [key, value] of Object.entries(match.parts)) {
    const bar = el('progress');
    bar.max = 100;
    bar.value = value;
    bar.setAttribute('aria-label', LABELS[key]);
    grid.append(el('span', LABELS[key]), bar, el('span', `${value}%`));
  }
  return grid;
}

export const place = (m) => m.city ?? 'City hidden';

// Interested and Pass. `after` runs once the choice is saved.
export function choices(member, after) {
  const choose = (liked) => async () => {
    const { connected } = await api(`/interest/${member.id}`, 'POST', { liked });
    await after(liked, connected);
    if (connected) {
      setTimeout(() => document.getElementById('msg').replaceChildren(`You and ${member.firstName} both said yes. `, link('Say hello', `/chats/?with=${member.id}`)));
    }
  };
  const row = el('div', '', 'row');
  row.append(button('Interested', choose(true)), button('Pass', choose(false), 'alt'));
  return row;
}
