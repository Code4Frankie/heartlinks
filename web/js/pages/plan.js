// The page a trusted contact opens. They have no account, so it only needs the link.
import { $, api, el, link, say } from '../core.js';
import { facts, fullTime, mapLink } from '../plan.js';

const EVERY = 60_000;
let known = false;
let timer;

function draw(p) {
  const name = p.firstName;
  const time = (date) => fullTime(date, p.zone);
  const late = p.state === 'late';
  const started = new Date(p.meetAt) <= new Date();
  const [title, text] = {
    planned: [`${name} is planning to meet someone`, started
      ? `The meeting time has passed and ${name} has not checked in as arrived. They may have forgotten, so a quick call can help.`
      : `${name} has not checked in yet.`],
    arrived: [`${name} has arrived`, `${name} checked in at ${time(p.arrivedAt)}. They expect to be home by ${time(p.homeBy)}.`],
    late: [`${name} has not checked in`, `${name} expected to be home by ${time(p.homeBy)} and has not said they are home safe.`],
    home: [`${name} is home safe`, `${name} checked in as home at ${p.homeAt && time(p.homeAt)}.`],
  }[p.state];
  document.title = `${title} | HeartLink`;
  const box = el('section', '', `plan ${p.state}`);
  box.append(el('h1', title), el('p', text, 'lead'));
  if (late) {
    const steps = el('ol');
    steps.append(el('li', `Call ${name} now.`), el('li', 'If there is no answer, try friends, family or the place below.'),
      el('li', `If you still can’t reach ${name} and you are worried, call the police or emergency services where the meeting was. Give them the details below.`));
    box.append(el('h2', 'What to do now'), steps);
  }
  const map = link('Open in Google Maps', mapLink(p.place));
  map.target = '_blank';
  map.rel = 'noopener noreferrer';
  const place = el('span');
  place.append(`${p.place} `, el('br'), map);
  const rows = [['Place', place], ['Starts', time(p.meetAt)], ['Home by', time(p.homeBy)]];
  if (p.meeting) rows.unshift(['Meeting', `${p.meeting}, from HeartLink`]);
  if (p.arrivedAt) rows.push(['Arrived', time(p.arrivedAt)]);
  box.append(facts(rows));
  $('view').replaceChildren(box);
}

async function load() {
  const token = location.hash.slice(1);
  try {
    if (!/^[\w-]{43}$/.test(token)) throw Object.assign(new Error(), { code: 'NOT_FOUND' });
    draw((await api(`/plans/shared/${token}`)).plan);
    known = true;
    say(`Last updated at ${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}. This page checks again every minute.`);
  } catch (err) {
    if (err.code !== 'NOT_FOUND') {
      say(known ? 'We could not check for news just now, so this may be out of date. Trying again in a minute.' : `${err.message} This page keeps trying.`);
      return;
    }
    clearInterval(timer);
    document.title = 'Plan not available | HeartLink';
    const box = el('section', '', 'plan');
    box.append(el('h1', 'This plan is not available'),
      el('p', 'It may have been deleted, or it ended more than a day ago. Check that you opened the whole link. If you are worried about the person who sent it, call them.'));
    $('view').replaceChildren(box);
    say();
  }
}

const slow = setTimeout(() => { if (!known) say('Please wait. The server can take a minute to wake up.'); }, 3000);
timer = setInterval(load, EVERY);
load().finally(() => clearTimeout(slow));
document.addEventListener('visibilitychange', () => { if (!document.hidden && known) load(); });
window.addEventListener('hashchange', () => location.reload());
