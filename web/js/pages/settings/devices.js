import { $, api, run, session } from '../../core.js';
import { showUnread, start } from '../../member.js';
import { clearOutbox } from '../../outbox.js';

$('everywhere').addEventListener('click', () => run($('everywhere'), async () => {
  await api('/auth/sign-out-everywhere', 'POST');
  session.token = '';
  clearOutbox();
  location.replace('/sign-in/');
}));

run($('sign-out'), async () => {
  await start();
  await showUnread();
  return '';
});
