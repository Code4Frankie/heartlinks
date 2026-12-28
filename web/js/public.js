import { api, menu, session } from './core.js';

menu();
document.documentElement.classList.toggle('is-signed-in', session.active);
// The server sleeps when nobody uses it. Waking it now makes signing in quicker.
// It also says whether video calls are switched on: [data-video="on"] parts show if so, [data-video="off"] parts if not.
api('/auth/options').then(({ videoOn }) => {
  document.querySelectorAll('[data-video]').forEach((part) => { part.hidden = (part.dataset.video === 'on') !== Boolean(videoOn); });
}).catch(() => {});
