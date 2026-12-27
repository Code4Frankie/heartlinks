import { API, menu, session } from './core.js';

menu();
document.documentElement.classList.toggle('is-signed-in', session.active);
// The server sleeps when nobody uses it. Waking it now makes signing in quicker.
fetch(`${API}/health`).catch(() => {});
