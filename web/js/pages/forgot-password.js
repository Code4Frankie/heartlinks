import '../public.js';
import { $, api, codeResender, onSubmit, session, showEmailParts } from '../core.js';

const email = () => $('em').value.trim();
onSubmit('forgot', async () => {
  if (!email()) return 'Enter your email address.';
  await api('/auth/forgot', 'POST', { email: email() });
  $('forgot').hidden = true;
  $('reset').hidden = false;
  $('otp').focus();
  return '';
});
onSubmit('reset', async () => {
  const code = $('otp').value.trim();
  if (!/^\d{8}$/.test(code)) return 'Enter the 8-digit code.';
  if ($('pw').value.length < 8) return 'Passwords need at least 8 characters.';
  session.token = (await api('/auth/reset', 'POST', { email: email(), code, newPassword: $('pw').value })).token;
  location.replace('/home/');
  return '';
});
showEmailParts();
codeResender('/auth/forgot', email);
