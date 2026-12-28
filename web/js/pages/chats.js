import { $, api, el, link, onSubmit, photo, run, say } from '../core.js';
import { showUnread, start } from '../member.js';
import { keep, sendWaiting, waitingFor } from '../outbox.js';
import { safety } from '../safety.js';

const POLL = 5000;
let timer;
let open = null; // id of the open chat
const time = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

function drawPeople(members) {
  if (!members.length) return $('people').replaceChildren(el('p', 'No conversations yet. They open when you and someone else both say yes.'));
  return $('people').replaceChildren(...members.map((m) => {
    const a = el('a');
    a.href = `/chats/?with=${m.id}`;
    if (m.id === open) a.setAttribute('aria-current', 'true');
    a.append(photo(m.id), el('span', m.firstName));
    if (m.unread && m.id !== open) a.append(el('span', `${m.unread} new`, 'count'));
    return a;
  }));
}

async function openChat(m, me) {
  const head = el('div', '', 'talk-head');
  const back = link('All messages', '/chats/', 'back');
  const title = el('h2');
  title.append(link(`${m.firstName}, ${m.age}`, `/member/?id=${m.id}`));
  const report = safety(m, async () => {
    clearInterval(timer);
    open = null;
    history.replaceState(null, '', '/chats/');
    $('chat').classList.remove('open');
    $('talk').replaceChildren(el('p', 'Choose a conversation to open it.', 'empty'));
    drawPeople((await showUnread()).members);
  });
  const meet = link('Plan a safe meeting', `/safe-meeting/?with=${m.id}`, 'meet');
  head.append(back, title, meet, report);
  const warning = el('p', 'Never send money to someone you have not met. ', 'warn');
  const tap = el('button', 'Report', 'tap');
  tap.type = 'button';
  tap.addEventListener('click', () => { report.open = true; report.querySelector('select').focus(); });
  warning.append(tap);

  const log = el('div', '', 'log');
  log.setAttribute('role', 'log');
  log.tabIndex = 0;
  const form = el('form', '', 'send');
  form.id = 'send';
  const input = el('input');
  input.maxLength = 1000;
  input.autocomplete = 'off';
  input.placeholder = 'Write a message';
  input.setAttribute('aria-label', 'Message');
  form.append(input, el('button', 'Send'));
  $('talk').replaceChildren(head, log, warning, form);
  $('chat').classList.add('open');

  let shown = '';
  let last = [];
  const load = async () => {
    await sendWaiting(me.id);
    const { messages } = await api(`/messages/${m.id}`);
    draw(messages);
  };
  const draw = (sent) => {
    const messages = [...sent, ...waitingFor(me.id, m.id)];
    last = sent;
    const latest = JSON.stringify(messages);
    if (latest === shown) return;
    shown = latest;
    const atEnd = log.scrollHeight - log.scrollTop - log.clientHeight < 80;
    log.replaceChildren(...messages.map((x) => {
      const p = el('p', x.text, x.mine ? 'msg mine' : 'msg');
      p.append(el('small', x.waiting ? 'Waiting for a connection' : time.format(new Date(x.at)) + (x.mine ? ` · ${x.read ? 'Read' : 'Sent'}` : '')));
      return p;
    }));
    if (!messages.length) log.append(el('p', `Say hello to ${m.firstName}.`, 'empty'));
    if (atEnd) log.scrollTop = log.scrollHeight;
  };
  onSubmit('send', async () => {
    const text = input.value.trim();
    if (!text) return;
    try {
      await api(`/messages/${m.id}`, 'POST', { text });
      input.value = '';
      await load();
    } catch (err) {
      if (err.code !== 'OFFLINE') throw err;
      if (input.value) keep(me.id, m.id, text);
      input.value = '';
      draw(last);
    }
    log.scrollTop = log.scrollHeight;
    input.focus();
  });
  await load();
  timer = setInterval(() => {
    if (document.hidden) return;
    load().catch((err) => {
      if (!log.isConnected) return;
      if (err.code !== 'NOT_FOUND') return say(err.message); // tries again on the next turn
      clearInterval(timer);
      form.remove();
      say('This conversation is no longer available.');
    });
  }, POLL);
}

run($('sign-out'), async () => {
  const { me, profile } = await start({ setup: true });
  if (profile?.status !== 'approved') {
    $('people').replaceChildren(el('p', 'Your messages open once a moderator approves your profile.'));
    return '';
  }
  open = new URLSearchParams(location.search).get('with');
  const { members } = await showUnread();
  const person = members.find((m) => m.id === open);
  if (person) await openChat(person, me);
  drawPeople(person ? (await showUnread()).members : members);
  return open && !person ? 'That conversation is no longer available.' : '';
});
