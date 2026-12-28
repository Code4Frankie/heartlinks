import { $, api, run } from '../../core.js';
import { showUnread, start } from '../../member.js';

run($('sign-out'), async () => {
  const { profile } = await start();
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
  await showUnread();
  return '';
});
