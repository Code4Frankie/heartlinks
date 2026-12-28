import { $, api, button, el, link, onSubmit, run, say } from '../core.js';
import { ACTIVITIES, NOT_YET, callLink, icon, isOpen, when } from '../dates.js';
import { showUnread, start } from '../member.js';
import { facts } from '../plan.js';
import { safety } from '../safety.js';

const query = new URLSearchParams(location.search);
const wanted = query.get('with');
let videoOn = false;
let members = [];
let editing = null; // the date being moved

const two = (n) => String(n).padStart(2, '0');
const dayOf = (d) => `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;

function badge(d) {
  const name = d.person.firstName;
  return {
    invited: d.byMe ? `Waiting for ${name}` : 'Waiting for your answer', accepted: 'Agreed', live: 'On now', past: 'Finished', missed: 'Not answered in time',
    declined: d.byMe ? 'You said no' : `${name} can’t make it`, cancelled: d.byMe ? 'You cancelled' : `${name} cancelled`,
  }[d.state];
}

// Every change says which version of the date it is about. If the other person was faster, the new details are shown instead.
const change = (d, path, method, body, text) => async () => {
  try {
    await api(`/dates/${d.id}${path}`, method, { ...body, version: d.version });
  } catch (err) {
    if (['DATE_CHANGED', 'NOT_FOUND', 'INVALID_INPUT'].includes(err.code)) await refresh();
    if (err.code === 'NOT_FOUND') throw new Error('This date is no longer available.', { cause: err });
    throw err;
  }
  if (editing?.id === d.id) reset();
  await refresh();
  return text;
};

function card(d) {
  const name = d.person.firstName;
  const activity = ACTIVITIES[d.activity];
  const box = el('section', '', `plan ${d.state}`);
  const head = el('div', '', 'date-head');
  const title = el('div');
  title.append(el('h2', `${activity.name} with ${name}`), el('p', badge(d), 'badge'));
  head.append(icon(activity.icon), title);
  box.append(head, facts([['When', when(d)]]));
  const row = el('div', '', 'row');
  if (d.state === 'invited' && !d.byMe) {
    row.append(button('Accept', change(d, '/answer', 'POST', { accept: true }, d.activity === 'video' ? 'Agreed. The video call opens here 5 minutes before your date.' : `Agreed. Meet ${name} in your chat at that time.`)),
      button('Suggest another time', () => edit(d), 'alt'), button('Say no', change(d, '/answer', 'POST', { accept: false }, `${name} will see that you can’t make it.`), 'alt'));
  } else {
    if (d.state === 'live' || d.call) box.append(el('p', d.call?.waiting ? `${name} is in the video call now.` : d.call ? 'Your date is open. Meet on video, or in the chat if you prefer.' : 'Your date has started. The chat has ideas to get you talking.', 'note'));
    if (d.call) row.append(link('Join video call', callLink(d), 'button'));
    row.append(link(d.state === 'live' ? 'Join in the chat' : 'Open your chat', `/chats/?with=${d.person.id}`, d.state === 'live' && !d.call ? 'button' : 'button alt'));
    if (d.state !== 'live') row.append(button(d.byMe && d.state === 'invited' ? 'Change invitation' : 'Suggest another time', () => edit(d), 'alt'));
    row.append(button(d.state === 'invited' ? 'Take back' : 'Cancel date', change(d, '/cancel', 'POST', {}, `Cancelled. ${name} will see this on their dates page.`), 'alt'));
  }
  box.append(row, safety(d.person, async () => { members = (await showUnread()).members; reset(); await load(); }));
  return box;
}

function earlier(d) {
  const row = el('li');
  row.append(el('b', `${ACTIVITIES[d.activity].name} with ${d.person.firstName}`), el('span', `${when(d)} · ${badge(d)}`, 'quiet'));
  return row;
}

let shown = '';
async function load() {
  const { dates, videoOn: on } = await api('/dates');
  videoOn = on;
  const latest = JSON.stringify(dates);
  if (latest === shown) return;
  shown = latest;
  const old = dates.filter((d) => !isOpen(d)).reverse();
  $('dates').replaceChildren(...dates.filter(isOpen).map(card));
  $('earlier').hidden = !old.length;
  $('earlier-list').replaceChildren(...old.map(earlier));
}
const refresh = () => Promise.all([load(), showUnread()]);

function drawActivities() {
  const options = Object.entries(ACTIVITIES).filter(([key]) => videoOn || key !== 'video').map(([key, a]) => {
    const label = el('label', '', 'pick');
    const input = el('input');
    Object.assign(input, { type: 'radio', name: 'activity', value: key });
    const text = el('span');
    text.append(el('b', a.name), el('small', a.text));
    label.append(input, icon(a.icon), text);
    return label;
  });
  if (videoOn) return $('activities').replaceChildren(...options);
  const later = el('div', '', 'pick later');
  const text = el('span');
  text.append(el('b', NOT_YET.name), el('small', NOT_YET.text));
  later.append(icon(NOT_YET.icon), text);
  return $('activities').replaceChildren(...options, later);
}
const pick = (key) => { document.querySelectorAll('[name=activity]').forEach((i) => { i.checked = i.value === key; }); };

function fillPeople(only) {
  const people = only ? [only] : members;
  $('with').replaceChildren(...people.map((m) => { const o = el('option', m.firstName); o.value = m.id; return o; }));
  $('with').disabled = Boolean(only);
  $('none').hidden = people.length > 0;
  $('form').hidden = !people.length;
}

function reset() {
  editing = null;
  $('form').reset();
  fillPeople();
  if (members.some((m) => m.id === wanted)) $('with').value = wanted;
  $('date').min = dayOf(new Date());
  $('form-title').textContent = 'Invite someone';
  $('save').textContent = 'Send invitation';
  $('cancel').hidden = true;
}

function edit(d) {
  editing = d;
  const at = new Date(d.startAt);
  fillPeople(d.person);
  pick(d.activity);
  $('date').value = dayOf(at);
  $('time').value = `${two(at.getHours())}:${two(at.getMinutes())}`;
  $('form-title').textContent = `Suggest a change to ${d.person.firstName}`;
  $('save').textContent = 'Send suggestion';
  $('cancel').hidden = false;
  $('date-form').scrollIntoView();
  $('date').focus({ preventScroll: true });
}

onSubmit('form', async () => {
  const activity = document.querySelector('[name=activity]:checked')?.value;
  if (!activity) return 'Choose an activity.';
  if (!$('date').value || !$('time').value) return 'Choose the date and time.';
  const startAt = new Date(`${$('date').value}T${$('time').value}`);
  if (startAt <= new Date()) return 'Choose a time that has not passed.';
  const name = $('with').selectedOptions[0].textContent;
  const sent = `Sent. ${name} will see it when they next open HeartLink. We don’t send emails about dates yet, so mention it in your chat too.`;
  if (editing) await change(editing, '', 'PUT', { activity, startAt }, '')();
  else {
    await api('/dates', 'POST', { with: $('with').value, activity, startAt });
    reset();
    await refresh();
  }
  $('dates').scrollIntoView();
  return sent;
});
$('cancel').addEventListener('click', () => { reset(); say(); });

run($('sign-out'), async () => {
  const { profile } = await start({ setup: true });
  const approved = profile?.status === 'approved';
  members = approved ? (await showUnread()).members : [];
  if (!approved) $('none').textContent = 'Your dates are paused until a moderator approves your profile.';
  $('zone').textContent = Intl.DateTimeFormat().resolvedOptions().timeZone?.replace(/_/g, ' ') || 'your device’s time';
  await load();
  drawActivities();
  reset();
  // From the Video call button in a chat: a call soon, ready to send.
  if (query.get('activity') === 'video' && videoOn && $('with').value) {
    const soon = new Date(Math.ceil((Date.now() + 5 * 60_000) / 300_000) * 300_000);
    pick('video');
    $('date').value = dayOf(soon);
    $('time').value = `${two(soon.getHours())}:${two(soon.getMinutes())}`;
    $('date-form').scrollIntoView();
  }
  // A card being used is left alone.
  setInterval(() => { if (!document.hidden && !$('dates').contains(document.activeElement)) refresh().catch(() => {}); }, 30_000);
  return '';
});
