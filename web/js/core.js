// Shared by every page: the API, the sign-in and small page helpers.
const local = ['localhost', '127.0.0.1'].includes(location.hostname);
export const API = local ? 'http://localhost:4000' : 'https://heartlink-3jm1.onrender.com';
export const $ = (id) => document.getElementById(id);

const KEY = 'hl-token';
let memory = ''; // used when the browser blocks storage
export const session = {
  get token() { try { return localStorage.getItem(KEY) || memory; } catch { return memory; } },
  set token(value) {
    memory = value;
    try { if (value) localStorage.setItem(KEY, value); else localStorage.removeItem(KEY); } catch { /* storage is off */ }
  },
  get claims() {
    try { return JSON.parse(atob(this.token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))); } catch { return null; }
  },
  get active() { return (this.claims?.exp ?? 0) * 1000 > Date.now(); },
};

export function toSignIn() {
  session.token = '';
  location.replace(`/sign-in/?next=${encodeURIComponent(location.pathname + location.search)}`);
  return new Promise(() => {}); // the page is leaving, so nothing after this should run
}

export async function api(path, method = 'GET', body = undefined, type = 'application/json') {
  const headers = {};
  if (body) headers['Content-Type'] = type;
  if (session.token) headers.Authorization = `Bearer ${session.token}`;
  let res;
  try {
    res = await fetch(API + path, { method, headers, body: body && type === 'application/json' ? JSON.stringify(body) : body });
  } catch {
    throw Object.assign(new Error('Could not reach the server. Try again in a minute.'), { code: 'OFFLINE' });
  }
  const data = await res.json().catch(() => ({}));
  if (data.errorCode === 'SIGN_IN_REQUIRED') return toSignIn();
  if (!res.ok) throw Object.assign(new Error(data.message || 'Something went wrong. Please try again.'), { code: data.errorCode });
  return data;
}

export const say = (text = '') => { $('msg').textContent = text; };

// Runs an action with its button switched off, and shows any problem on the page.
export async function run(button, action) {
  button.disabled = true;
  say();
  const slow = setTimeout(() => say('Please wait. The server can take a minute to wake up.'), 3000);
  try { say((await action()) || ''); } catch (err) { say(err.message); }
  clearTimeout(slow);
  button.disabled = false;
}

export function onSubmit(id, action) {
  $(id).addEventListener('submit', (event) => {
    event.preventDefault();
    run(event.submitter || $(id).querySelector('button:not([type=button])'), action);
  });
}

export function el(tag, text = '', cls = '') {
  const node = document.createElement(tag);
  if (text) node.textContent = text;
  if (cls) node.className = cls;
  return node;
}

export function button(text, action, cls = '') {
  const node = el('button', text, cls);
  node.type = 'button';
  node.addEventListener('click', () => run(node, action));
  return node;
}

// Photos need the sign-in header, so they can't be plain image links.
export function photo(id, name = '') {
  const img = el('img', '', 'photo');
  img.alt = name && `Photo of ${name}`;
  fetch(`${API}/photo/${id}`, { headers: { Authorization: `Bearer ${session.token}` } })
    .then((res) => (res.ok ? res.blob() : null))
    .then((blob) => {
      if (!blob) return;
      img.src = URL.createObjectURL(blob);
      img.addEventListener('load', () => URL.revokeObjectURL(img.src), { once: true });
    })
    .catch(() => {});
  return img;
}

// The Menu button on a phone, and the drop-down menus. A drop-down opens on hover, or with its arrow by click, tap or keyboard.
export function menu() {
  const toggle = document.querySelector('.menu');
  toggle.addEventListener('click', () => {
    toggle.setAttribute('aria-expanded', String($('nav').classList.toggle('open')));
  });
  const groups = [...document.querySelectorAll('.group')];
  const show = (group, on) => {
    group.classList.toggle('open', on);
    group.querySelector('.open[aria-expanded]').setAttribute('aria-expanded', String(on));
  };
  const closeOthers = (kept) => groups.forEach((g) => { if (g !== kept) show(g, false); });
  const wide = matchMedia(`(min-width: ${document.body.classList.contains('member') ? 861 : 1001}px)`); // a phone's menu stays as the person left it
  for (const group of groups) {
    group.querySelector('.open[aria-expanded]').addEventListener('click', (event) => {
      closeOthers(group);
      const hovered = event.pointerType === 'mouse' && wide.matches; // the mouse has already opened it
      show(group, hovered || !group.classList.contains('open'));
    });
    group.addEventListener('pointerenter', (event) => { if (event.pointerType === 'mouse' && wide.matches) { closeOthers(group); show(group, true); } });
    group.addEventListener('pointerleave', (event) => { if (event.pointerType === 'mouse' && wide.matches) show(group, false); });
    group.addEventListener('focusout', (event) => { if (wide.matches && event.relatedTarget && !group.contains(event.relatedTarget)) show(group, false); });
  }
  document.addEventListener('click', (event) => { if (wide.matches && !event.target.closest('.group')) closeOthers(); });
  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return;
    const open = groups.find((g) => g.classList.contains('open'));
    if (open) {
      if (open.contains(document.activeElement)) open.querySelector('.open[aria-expanded]').focus();
      show(open, false);
    } else if ($('nav').classList.contains('open')) { toggle.click(); toggle.focus(); }
  });
}

// Only ever goes to a page on this site.
export function afterSignIn() {
  const wanted = new URL(new URLSearchParams(location.search).get('next') || '/home/', location.origin);
  location.replace(wanted.origin === location.origin ? wanted.pathname + wanted.search : '/home/');
}

// Shows [data-email="off"] parts while the site can't send emails, and [data-email="on"] parts otherwise.
export async function showEmailParts() {
  const { emailOn } = await api('/auth/options').catch(() => ({ emailOn: true }));
  document.querySelectorAll('[data-email]').forEach((part) => { part.hidden = (part.dataset.email === 'on') !== emailOn; });
}

export function codeResender(path, email) {
  $('resend').addEventListener('click', () => run($('resend'), async () => {
    if (!email()) return 'Enter your email address first.';
    await api(path, 'POST', { email: email() });
    return 'If the address can be used, a new code is on its way. You can ask again after a minute.';
  }));
}

export function link(text, href, cls = '') {
  const a = el('a', text, cls);
  a.href = href;
  return a;
}

// Every password box gets an eye button that shows or hides what was typed.
document.querySelectorAll('input[type=password]').forEach((input) => {
  const box = el('div', '', 'secret');
  const eye = el('button');
  eye.type = 'button';
  eye.setAttribute('aria-label', 'Show password');
  eye.innerHTML = '<svg aria-hidden="true"><use></use></svg>';
  const show = (on) => {
    input.type = on ? 'text' : 'password';
    eye.setAttribute('aria-pressed', String(on));
    eye.title = on ? 'Hide password' : 'Show password';
    eye.querySelector('use').setAttribute('href', `/assets/icons.svg#${on ? 'hide' : 'show'}`);
  };
  eye.addEventListener('click', () => { show(input.type === 'password'); });
  input.form?.addEventListener('submit', () => show(false)); // hidden again before anything is sent
  input.replaceWith(box);
  box.append(input, eye);
  input.autocapitalize = 'none';
  input.spellcheck = false;
  show(false);
});

// Keeps a copy of the pages so they still open without a connection. Members' data is never kept.
navigator.serviceWorker?.register('/sw.js').catch(() => {});
