import { $, api, onSubmit, run } from '../../core.js';
import { showUnread, start } from '../../member.js';

const CONFIRMED = 'Your email address is confirmed.';
$('send-code').addEventListener('click', () => run($('send-code'), async () => (await api('/auth/confirm/send', 'POST')).message));
onSubmit('confirm', async () => {
  const code = $('otp').value.trim();
  if (!/^\d{6}$/.test(code)) return 'Enter the 6-digit code.';
  await api('/auth/confirm', 'POST', { code });
  $('confirm-email').hidden = true;
  $('state').textContent = CONFIRMED;
  return '';
});

run($('sign-out'), async () => {
  const { me } = await start();
  $('email').textContent = me.email;
  $('state').textContent = me.emailConfirmed ? CONFIRMED
    : me.emailOn ? 'It is not confirmed yet. Confirm it so that you can reset your password if you forget it.'
      : 'HeartLink can’t send emails yet, so there is nothing to confirm. Keep your password somewhere safe.';
  $('confirm-email').hidden = me.emailConfirmed || !me.emailOn;
  await showUnread();
  return '';
});
