import { $, api, el, onSubmit, run, session } from '../core.js';
import { clearOutbox } from '../outbox.js';
import { showUnread, start } from '../member.js';

onSubmit('password', async () => {
  if (!$('cur').value) return 'Enter your current password.';
  if ($('new').value.length < 8) return 'Passwords need at least 8 characters.';
  session.token = (await api('/auth/password', 'POST', { currentPassword: $('cur').value, newPassword: $('new').value })).token;
  $('password').reset();
  return 'Password changed. Your other devices are signed out.';
});
$('everywhere').addEventListener('click', () => run($('everywhere'), async () => {
  await api('/auth/sign-out-everywhere', 'POST');
  session.token = '';
  clearOutbox();
  location.replace('/sign-in/');
}));
$('send-code').addEventListener('click', () => run($('send-code'), async () => (await api('/auth/confirm/send', 'POST')).message));
onSubmit('confirm', async () => {
  const code = $('otp').value.trim();
  if (!/^\d{6}$/.test(code)) return 'Enter the 6-digit code.';
  await api('/auth/confirm', 'POST', { code });
  $('confirm-email').hidden = true;
  return 'Your email address is confirmed.';
});
onSubmit('delete', async () => {
  if (!$('del').value) return 'Enter your password to delete your account.';
  await api('/auth/delete', 'POST', { password: $('del').value });
  session.token = '';
  clearOutbox();
  location.replace('/');
  return '';
});

$('export').addEventListener('click', () => run($('export'), async () => {
  const data = await api('/profile/export');
  const a = el('a');
  a.href = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
  a.download = 'heartlink-my-data.json';
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  return 'Your data is in your downloads.';
}));

run($('sign-out'), async () => {
  const { me, profile } = await start();
  for (const id of ['hidden', 'hideCity']) {
    $(id).checked = Boolean(profile?.[id]);
    $(id).disabled = !profile;
    $(id).addEventListener('change', () => run($(id), async () => {
      try {
        await api('/profile/privacy', 'PUT', { hidden: $('hidden').checked, hideCity: $('hideCity').checked });
      } catch (err) {
        $(id).checked = !$(id).checked; // show what is really saved
        throw err;
      }
      return 'Saved.';
    }));
  }
  $('email').textContent = me.email;
  $('confirm-email').hidden = me.emailConfirmed || !me.emailOn;
  await showUnread();
  return '';
});
