import { $, api, menu, session, toSignIn } from './core.js';
import { clearOutbox, sendWaiting } from './outbox.js';

const RENEW_AFTER = 20 * 60_000;
async function renew() {
  if (Date.now() - session.claims.iat * 1000 > RENEW_AFTER) session.token = (await api('/auth/renew', 'POST')).token;
}

// Every members' page starts here: checks the sign-in, then fills in the header.
export async function start({ setup = false } = {}) {
  menu();
  document.querySelectorAll('#nav a, .tabs a').forEach((a) => { if (a.pathname === location.pathname) a.setAttribute('aria-current', 'page'); });
  $('sign-out').addEventListener('click', () => { session.token = ''; clearOutbox(); location.replace('/'); });
  if (!session.active) await toSignIn();
  await renew();
  setInterval(() => renew().catch(() => {}), 5 * 60_000);

  const [me, { profile }] = await Promise.all([api('/auth/me'), api('/profile')]);
  if (profile?.firstName) $('who').textContent = profile.firstName;
  sendWaiting(me.id).catch(() => {});
  const staff = me.role !== 'member';
  document.querySelectorAll('[data-staff]').forEach((a) => { a.hidden = !staff; });
  document.querySelectorAll('[data-admin]').forEach((a) => { a.hidden = me.role !== 'admin'; });
  const ready = Boolean(profile?.hasPhoto && profile.gender && profile.hasDna);
  if (setup && !ready && !staff) {
    location.replace('/welcome/');
    await new Promise(() => {});
  }
  return { me, profile, ready };
}

export async function showUnread() {
  const { members, sent, received } = await api('/connections');
  const total = members.reduce((sum, m) => sum + m.unread, 0);
  $('unread').textContent = `${total} new`;
  $('unread').hidden = !total;
  const invitations = members.reduce((sum, m) => sum + m.invitations, 0);
  $('invited').textContent = `${invitations} new`;
  $('invited').hidden = !invitations;
  return { members, sent, received };
}
