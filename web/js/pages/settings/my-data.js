import { $, api, el, run } from '../../core.js';
import { showUnread, start } from '../../member.js';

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
  await start();
  await showUnread();
  return '';
});
