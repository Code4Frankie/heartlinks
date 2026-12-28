import { $, api, onSubmit, run, session } from '../../core.js';
import { showUnread, start } from '../../member.js';

onSubmit('password', async () => {
  if (!$('cur').value) return 'Enter your current password.';
  if ($('new').value.length < 8) return 'Passwords need at least 8 characters.';
  session.token = (await api('/auth/password', 'POST', { currentPassword: $('cur').value, newPassword: $('new').value })).token;
  $('password').reset();
  return 'Password changed. Your other devices are signed out.';
});

run($('sign-out'), async () => {
  await start();
  await showUnread();
  return '';
});
