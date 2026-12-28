import { $, api, button, el, link, onSubmit, run, say } from '../core.js';
import { showUnread, start } from '../member.js';
import { facts, fullTime, planLink, shortTime } from '../plan.js';

const HOUR = 3_600_000;
const STATE = { planned: 'Planned', arrived: 'You have arrived', late: 'Past your home time', home: 'Home safe' };
const wanted = new URLSearchParams(location.search).get('with');
let members = [];
let editing = null; // the plan being changed

const two = (n) => String(n).padStart(2, '0');
const dayOf = (d) => `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
const timeOf = (d) => `${two(d.getHours())}:${two(d.getMinutes())}`;
const zone = () => Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';

// The place and time are in the message too, so it still helps if the link can't be opened.
const message = (p) => `I'm meeting ${p.showName ? p.withName : 'someone from HeartLink'} at ${p.place} on ${fullTime(p.meetAt, p.zone)}. `
  + `I expect to be home by ${fullTime(p.homeBy, p.zone)}. Please check that I'm home safe: ${planLink(p)}`;

function sharing(p) {
  const row = el('div', '', 'row');
  const whatsapp = link('WhatsApp', `https://wa.me/?text=${encodeURIComponent(message(p))}`, 'button');
  whatsapp.target = '_blank';
  whatsapp.rel = 'noopener';
  row.append(whatsapp);
  if (navigator.share) {
    row.append(button('Text or another app', async () => {
      try { await navigator.share({ text: message(p) }); } catch (err) { if (err.name !== 'AbortError') throw new Error('Your device could not share this. Copy the message instead.', { cause: err }); }
    }, 'alt'));
  }
  row.append(button('Copy message', async () => {
    try {
      await navigator.clipboard.writeText(message(p));
      return `Copied. Paste it into a message to ${p.contact}.`;
    } catch {
      const box = el('textarea');
      box.value = message(p);
      box.rows = 5;
      box.readOnly = true;
      box.setAttribute('aria-label', 'Message to copy');
      row.after(box);
      box.select();
      return 'Copy the message from the box.';
    }
  }, 'alt'));
  return row;
}

function card(p) {
  const step = (name, text) => async () => { await api(`/plans/${p.id}/check-in`, 'POST', { step: name }); await load(); return text; };
  const box = el('section', '', `plan ${p.state}`);
  const title = el('h2', `Meeting ${p.withName}`);
  const seen = `${p.contact} will see this when they open your link.`;
  box.append(title, el('p', STATE[p.state], 'badge'),
    facts([['Place', p.place], ['Starts', shortTime(p.meetAt, p.zone)], ['Home by', shortTime(p.homeBy, p.zone)], ['Trusted contact', p.contact]]));
  if (p.state === 'home') {
    box.append(el('p', 'Glad you are home. This plan and its link are deleted a day after you check in.'));
    const row = el('div', '', 'row');
    row.append(button('Undo', step('not-home', 'You are no longer marked as home.'), 'alt'), remover(p));
    box.append(row);
    return box;
  }
  if (p.state === 'late') box.append(el('p', `Your link now tells ${p.contact} that you have not checked in. Check in, or give yourself more time.`, 'note'));
  const checks = el('div', '', 'row');
  if (!p.arrivedAt) checks.append(button('I have arrived', step('arrived', `Saved. ${seen}`)));
  checks.append(button('I am home safe', step('home', `Saved. ${seen}`), p.arrivedAt ? '' : 'alt'));
  if (p.arrivedAt || p.state === 'late') {
    checks.append(button('Add 1 hour', async () => {
      const homeBy = new Date(Math.max(Date.now(), new Date(p.homeBy)) + HOUR);
      await change(p, { homeBy });
      await load();
      return `Home time moved to ${shortTime(homeBy, p.zone)}. ${seen}`;
    }, 'alt'));
  }
  if (p.arrivedAt) checks.append(button('Undo arrival', step('planned', 'You are no longer marked as arrived.'), 'alt'));
  const more = el('div', '', 'row');
  more.append(button('Change plan', () => edit(p), 'alt'), remover(p));
  box.append(checks, el('h3', `Send it to ${p.contact}`),
    el('p', `HeartLink does not message ${p.contact} for you. Send the plan yourself, and ask them to open the link around your home time.`), sharing(p), more);
  return box;
}

// Asks once more in place, because the contact's link stops working at once.
function remover(p) {
  let sure = false;
  const b = button('Delete plan', async () => {
    if (!sure) {
      sure = true;
      b.textContent = 'Yes, delete it';
      return `${p.contact}'s link will stop working. Press again to delete.`;
    }
    await api(`/plans/${p.id}`, 'DELETE');
    if (editing?.id === p.id) reset();
    await load();
    return 'Plan deleted.';
  }, 'alt');
  return b;
}

const change = (p, changes) => api(`/plans/${p.id}`, 'PUT', {
  place: p.place, contact: p.contact, showName: p.showName, meetAt: p.meetAt, homeBy: p.homeBy, zone: p.zone, ...changes,
});

function fillPeople(extra) {
  const people = extra ? [extra] : members;
  $('with').replaceChildren(...people.map((m) => { const o = el('option', m.firstName); o.value = m.id; return o; }));
  $('with').disabled = Boolean(extra);
  $('none').hidden = people.length > 0;
  $('form').hidden = !people.length;
}

function reset() {
  editing = null;
  $('form').reset();
  fillPeople();
  if (members.some((m) => m.id === wanted)) $('with').value = wanted;
  $('form-title').textContent = 'Plan a safe meeting';
  $('save').textContent = 'Save my plan';
  $('cancel').hidden = true;
  $('date').min = dayOf(new Date());
}

function edit(p) {
  editing = p;
  fillPeople({ id: '', firstName: p.withName });
  const from = new Date(p.meetAt);
  $('date').min = '';
  $('place').value = p.place;
  $('date').value = dayOf(from);
  $('time').value = timeOf(from);
  $('home').value = timeOf(new Date(p.homeBy));
  $('contact').value = p.contact;
  $('show').checked = p.showName;
  $('form-title').textContent = `Change your meeting with ${p.withName}`;
  $('save').textContent = 'Save changes';
  $('cancel').hidden = false;
  $('plan-form').scrollIntoView();
  $('place').focus({ preventScroll: true });
}

async function load() {
  const { plans } = await api('/plans');
  $('plans').replaceChildren(...plans.map(card));
}

onSubmit('form', async () => {
  const body = { place: $('place').value.trim(), contact: $('contact').value.trim(), showName: $('show').checked, zone: zone() };
  if (!body.place) return 'Enter the place you are meeting at.';
  if (!$('date').value || !$('time').value) return 'Choose the date and time of the meeting.';
  if (!$('home').value) return 'Choose the time you expect to be home.';
  if (!body.contact) return 'Enter the name of your trusted contact.';
  const meetAt = new Date(`${$('date').value}T${$('time').value}`);
  const homeBy = new Date(`${$('date').value}T${$('home').value}`);
  if (homeBy <= meetAt) homeBy.setDate(homeBy.getDate() + 1); // home after midnight
  Object.assign(body, { meetAt, homeBy });
  const before = editing;
  if (before) await change(before, body);
  else await api('/plans', 'POST', { with: $('with').value, ...body });
  reset();
  await load();
  $('plans').scrollIntoView();
  return before ? `Changed. The link shows the new details, but tell ${body.contact} too, because your earlier message has the old ones.`
    : `Your plan is saved. Now send it to ${body.contact}.`;
});
$('cancel').addEventListener('click', () => { reset(); say(); });

run($('sign-out'), async () => {
  const { profile } = await start({ setup: true });
  members = profile?.status === 'approved' ? (await showUnread()).members : [];
  reset();
  await load();
  // A plan turns late while the page is open. A card being used is left alone.
  setInterval(() => { if (!document.hidden && !$('plans').contains(document.activeElement)) load().catch(() => {}); }, 60_000);
  return '';
});
