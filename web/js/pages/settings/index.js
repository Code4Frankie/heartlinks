import { $, run } from '../../core.js';
import { showUnread, start } from '../../member.js';

run($('sign-out'), async () => {
  const { me, profile } = await start();
  $('email').textContent = me.email;
  $('email-state').textContent = me.emailConfirmed ? 'Confirmed' : me.emailOn ? 'Not confirmed yet' : me.email;
  const hidden = [profile?.hidden && 'profile', profile?.hideCity && 'city'].filter(Boolean);
  $('privacy-state').textContent = hidden.length ? `Your ${hidden.join(' and ')} ${hidden.length > 1 ? 'are' : 'is'} hidden` : 'Your profile and city are shown';
  await showUnread();
  return '';
});
