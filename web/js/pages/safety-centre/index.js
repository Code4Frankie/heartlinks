import { $, run } from '../../core.js';
import { showUnread, start } from '../../member.js';

run($('sign-out'), async () => {
  await start();
  await showUnread();
  return '';
});
