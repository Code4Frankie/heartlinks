import { $, api, onSubmit, run, session } from '../../core.js';
import { showUnread, start } from '../../member.js';
import { clearOutbox } from '../../outbox.js';

onSubmit('delete', async () => {
  if (!$('del').value) return 'Enter your password to delete your account.';
  await api('/auth/delete', 'POST', { password: $('del').value });
  session.token = '';
  clearOutbox();
  location.replace('/');
  return '';
});

run($('sign-out'), async () => {
  await start();
  await showUnread();
  return '';
});
