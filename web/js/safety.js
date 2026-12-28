import { api, button, el, link } from './core.js';

const REASONS = ['Possible minor', 'Asked for money', 'Fake profile', 'Harassment', 'Other'];

// "Report or block" for a profile card or a chat. `gone` runs once the person should disappear.
export function safety(person, gone) {
  const box = el('details');
  const reason = el('select');
  reason.setAttribute('aria-label', 'Reason for reporting');
  reason.append(...REASONS.map((r) => el('option', r)));
  const row = el('div', '', 'row');
  row.append(
    button('Report', async () => {
      await api(`/report/${person.id}`, 'POST', { reason: reason.value });
      await gone();
      return `Thank you. A moderator will look at your report about ${person.firstName}.`;
    }, 'alt'),
    button('Block', async () => {
      await api(`/block/${person.id}`, 'POST');
      await gone();
      return `${person.firstName} is blocked. You can undo this in Safety, under Blocked people.`;
    }, 'alt'),
  );
  const body = el('div', '', 'report');
  body.append(reason, row, link('Safety advice', '/safety/'));
  box.append(el('summary', 'Report or block'), body);
  return box;
}
