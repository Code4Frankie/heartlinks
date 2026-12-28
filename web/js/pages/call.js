import { $, api, button, el, link, onSubmit, run, say } from '../core.js';
import { joinCall } from '../call.js';
import { ACTIVITIES, when } from '../dates.js';
import { start } from '../member.js';
import { safety } from '../safety.js';

const id = new URLSearchParams(location.search).get('date') ?? '';
const PICTURE = { width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 24 }, facingMode: 'user' };
const media = { audio: null, video: null, micOn: true, lite: false };
let date;
let call = null;
let endsAt = 0;
let clock;
let chatTimer;
let screenLock = null;

const preview = (video) => { video.srcObject = media.video ? new MediaStream([media.video]) : null; };
function release() {
  media.audio?.stop();
  media.video?.stop();
  Object.assign(media, { audio: null, video: null, micOn: true, lite: false });
  preview($('mine'));
}

// Turns the browser's error into something the member can act on.
async function ask(wanted) {
  if (!navigator.mediaDevices?.getUserMedia || !window.RTCPeerConnection) throw new Error('This browser can’t make video calls. Try the latest Chrome, Safari, Edge or Firefox.');
  try {
    return await navigator.mediaDevices.getUserMedia(wanted);
  } catch (err) {
    const thing = wanted.video ? 'camera and microphone' : 'microphone';
    throw new Error({
      NotAllowedError: `Your browser is blocking the ${thing}. Allow it for this site in your browser’s settings, then try again.`,
      NotFoundError: wanted.video ? 'We couldn’t find a camera and microphone. You can join with sound only.' : 'We couldn’t find a microphone on this device.',
      NotReadableError: `Another app is using your ${thing}. Close it, then try again.`,
    }[err.name] ?? `We couldn’t start your ${thing}. Try again.`, { cause: err });
  }
}
// Unplugged, or taken back in the browser's settings, during the call.
const watch = (track) => track.addEventListener('ended', () => {
  if (track !== media.video) return;
  media.video = null;
  changed();
});

async function prepare(withVideo) {
  release();
  const stream = await ask({ audio: { echoCancellation: true, noiseSuppression: true }, ...(withVideo && { video: PICTURE }) });
  [media.audio] = stream.getAudioTracks();
  media.video = stream.getVideoTracks()[0] ?? null;
  if (media.video) watch(media.video);
}

const name = () => date.person.firstName;
const toChat = (cls = 'button alt') => link('Open your chat', `/chats/?with=${date.person.id}`, cls);
const panel = (...content) => { const box = el('section', '', 'plan'); box.append(...content); $('before').replaceChildren(box); };

function lobby() {
  const row = el('div', '', 'row');
  const ready = (withVideo) => async () => {
    await prepare(withVideo);
    const go = el('div', '', 'row');
    go.append(button('Join the call', join), button('Not now', () => { release(); lobby(); }, 'alt'));
    if (withVideo) {
      const view = el('video', '', 'preview');
      Object.assign(view, { autoplay: true, playsInline: true, muted: true });
      view.setAttribute('aria-label', 'Your own picture');
      preview(view);
      panel(el('h2', 'How you look'), el('p', `${name()} can’t see or hear you until you join.`), view, go);
    } else panel(el('h2', 'Sound only'), el('p', `Your microphone is ready. ${name()} can’t hear you until you join. You can turn your camera on later.`), go);
  };
  row.append(button('Set up my camera', ready(true)), button('Use sound only', ready(false), 'alt'));
  panel(el('h2', `Your date with ${name()}`), el('p', when(date), 'quiet'), el('p', date.call.waiting ? `${name()} is in the call now.` : `${name()} is not here yet. You can go in first.`, 'badge'), el('p', 'Only the two of you are in this call, and HeartLink does not record it. Another person’s device still could, so share only what you are comfortable with. You can end the call at any moment.'), row);
}

function over(title, text, again) {
  $('call').hidden = true;
  $('title').hidden = false;
  const row = el('div', '', 'row');
  if (again) row.append(button('Go back in', open));
  row.append(toChat(again ? 'button alt' : 'button'), link('Plan a safe meeting', `/safe-meeting/?with=${date.person.id}`, 'button alt'));
  panel(el('h2', title), el('p', text), row);
}

function changed() {
  preview($('mine'));
  $('mine').hidden = !media.video;
  $('mic').textContent = media.micOn ? 'Mute' : 'Unmute';
  $('mic').setAttribute('aria-pressed', String(!media.micOn));
  $('camera').textContent = media.video ? 'Stop video' : 'Start video';
  $('lite').setAttribute('aria-pressed', String(media.lite));
  return call?.refresh();
}

function drawTime() {
  const seconds = Math.max(0, Math.round((endsAt - performance.now()) / 1000));
  $('left').textContent = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
  $('left').title = 'Time left';
  $('left').classList.toggle('soon-over', seconds <= 120);
  if (!seconds) call?.end('over');
}

function ended(reason) {
  clearInterval(clock);
  clearInterval(chatTimer);
  call = null;
  release();
  $('theirs').srcObject = null;
  screenLock?.release().catch(() => {});
  screenLock = null;
  if (reason === 'gone') {
    $('call').hidden = true;
    $('safety').replaceChildren();
    $('title').hidden = false;
    return panel(el('h2', 'This call is no longer available'), el('p', 'Your camera and microphone are off.'), link('Virtual dates', '/dates/', 'button'));
  }
  const text = 'Your camera and microphone are off.';
  if (reason === 'over') return over('Your date has ended', `${text} If you enjoyed it, suggest another one in your chat.`);
  if (reason === 'moved') return over('You joined on another tab or device', text, true);
  return over('You left the call', text, true);
}

async function join() {
  say();
  $('state').hidden = false;
  $('theirs').hidden = true;
  $('flags').textContent = '';
  let partner = { camera: true, mic: true };
  let state = '';
  const draw = () => {
    const live = state === 'connected';
    $('theirs').hidden = !live || !partner.camera;
    $('state').hidden = live && partner.camera;
    $('state').textContent = live ? `${name()}’s camera is off` : {
      waiting: `Waiting for ${name()} to join…`, connecting: `Connecting to ${name()}…`,
      reconnecting: 'The connection dropped. Trying again…', left: `${name()} left the call. You can wait here in case they come back.`,
    }[state];
    $('flags').textContent = live && !partner.mic ? 'Muted' : '';
  };
  call = await joinCall(id, media, {
    state: (now) => { if (now === 'waiting' && state === 'left') return; state = now; draw(); },
    stream: (stream) => { if ($('theirs').srcObject !== stream) $('theirs').srcObject = stream; $('theirs').play().catch(() => {}); },
    partner: (now) => { partner = now; draw(); },
    message: () => { if ($('side').hidden) $('new').hidden = false; else loadChat().catch(() => {}); },
    time: (left) => { endsAt = performance.now() + left; },
    end: ended,
  });
  $('before').replaceChildren();
  $('title').hidden = true;
  $('call').hidden = false;
  $('name').textContent = name();
  changed();
  drawTime();
  clock = setInterval(drawTime, 1000);
  chatTimer = setInterval(() => { if (!$('side').hidden) loadChat().catch(() => {}); }, 5000);
  $('end').focus({ preventScroll: true });
  screenLock = await navigator.wakeLock?.request('screen').catch(() => null) ?? null; // keeps a phone's screen on
}

$('mic').addEventListener('click', () => {
  media.micOn = !media.micOn;
  media.audio.enabled = media.micOn;
  changed();
});
// Off really stops the camera, so its light goes out.
$('camera').addEventListener('click', () => run($('camera'), async () => {
  if (media.video) {
    media.video.stop();
    media.video = null;
  } else {
    const [track] = (await ask({ video: PICTURE })).getVideoTracks();
    if (!call) return track.stop(); // the call ended while the browser was asking
    media.video = track;
    watch(track);
  }
  await changed();
  return '';
}));
$('lite').addEventListener('click', () => { media.lite = !media.lite; changed(); });
$('end').addEventListener('click', () => call?.end('left'));

let shown = '';
async function loadChat() {
  const { messages } = await api(`/messages/${date.person.id}`);
  const latest = JSON.stringify(messages);
  if (latest === shown) return;
  shown = latest;
  $('log').replaceChildren(...messages.map((m) => el('p', m.text, m.mine ? 'msg mine' : 'msg')));
  if (!messages.length) $('log').append(el('p', 'Messages here are saved in your chat.', 'empty'));
  $('log').scrollTop = $('log').scrollHeight;
}
$('chat-open').addEventListener('click', () => run($('chat-open'), async () => {
  const opening = $('side').hidden;
  $('side').hidden = !opening;
  $('chat-open').setAttribute('aria-expanded', String(opening));
  if (!opening) return '';
  $('new').hidden = true;
  await loadChat();
  $('text').focus();
  return '';
}));
onSubmit('send', async () => {
  const text = $('text').value.trim();
  if (!text) return;
  await api(`/messages/${date.person.id}`, 'POST', { text });
  $('text').value = '';
  call?.chatted();
  await loadChat();
  $('text').focus();
});

let idea = 0;
const drawIdea = () => { const { ideas } = ACTIVITIES[date.activity]; $('idea').textContent = ideas[idea % ideas.length]; };
$('next').addEventListener('click', () => { idea += 1; drawIdea(); });

let waiting;
async function open() {
  clearTimeout(waiting);
  const { videoOn, dates } = await api('/dates');
  date = dates.find((d) => d.id === id);
  if (!date) return panel(el('h2', 'This date is not available'), link('Virtual dates', '/dates/', 'button'));
  drawIdea();
  $('title').textContent = `Video date with ${name()}`;
  document.title = `Video date with ${name()} | HeartLink`;
  $('safety').replaceChildren(safety(date.person, () => { if (call) call.end('gone'); else ended('gone'); }));
  if (date.call) return lobby();
  if (!videoOn) return panel(el('h2', 'Video calls are not available yet'), el('p', 'You can still meet in your chat.'), toChat('button'));
  if (date.state === 'accepted') {
    waiting = setTimeout(() => open().catch(() => {}), 20_000);
    return panel(el('h2', 'Your call is not open yet'), el('p', `It opens 5 minutes before your date: ${when(date)}.`), toChat('button'));
  }
  if (date.state === 'invited') return panel(el('h2', 'This date is not agreed yet'), el('p', 'The call opens once you have both said yes.'), link('Virtual dates', '/dates/', 'button'));
  return over('This date is over', 'You can suggest another one.');
}

addEventListener('pagehide', () => call?.end('left'));
run($('sign-out'), async () => {
  await start({ setup: true });
  await open();
  return '';
});
