import '../public.js';
import { $, api, codeResender, onSubmit, session, showEmailParts } from '../core.js';

onSubmit('code', async () => {
  const email = $('em').value.trim();
  const code = $('otp').value.trim();
  if (!email || !$('pw').value) return 'Enter your email address and password.';
  if (!/^\d{6}$/.test(code)) return 'Enter the 6-digit code.';
  session.token = (await api('/auth/verify', 'POST', { email, password: $('pw').value, code })).token;
  location.replace('/welcome/');
  return '';
});
showEmailParts();
codeResender('/auth/resend', () => $('em').value.trim());
