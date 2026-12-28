// Wording and dates shared by the Safe Meeting page and the page a trusted contact opens.
import { el } from './core.js';

const format = (options, zone) => new Intl.DateTimeFormat(undefined, { ...options, timeZone: zone });
const FULL = { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' };
// Always the time where the meeting is, with the time zone named, because a contact may be in another country.
export const fullTime = (date, zone) => format({ ...FULL, timeZoneName: 'short' }, zone).format(new Date(date));
export const shortTime = (date, zone) => format(FULL, zone).format(new Date(date));

export const planLink = (plan) => `${location.origin}/plan/#${plan.token}`; // after the #, so it stays out of web server logs

export function facts(rows) {
  const list = el('dl', '', 'facts');
  for (const [name, value] of rows) {
    const text = el('dd');
    text.append(value);
    list.append(el('dt', name), text);
  }
  return list;
}

export const mapLink = (place) => `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(place)}`;
