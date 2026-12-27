import '../public.js';
import { $, afterSignIn, api, onSubmit, session, showEmailParts } from '../core.js';

if (session.active) afterSignIn();
showEmailParts();
onSubmit('signin', async () => {
  const email = $('em').value.trim();
  if (!email || !$('pw').value) return 'Enter your email address and password.';
  session.token = (await api('/auth/login', 'POST', { email, password: $('pw').value })).token;
  afterSignIn();
  return '';
});
