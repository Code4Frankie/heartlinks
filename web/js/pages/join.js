import '../public.js';
import { $, api, codeResender, onSubmit, session, showEmailParts } from '../core.js';
import { dateField } from '../date-field.js';

const dob = dateField($('dob'));
let account; // kept only while this page is open, because the code step needs the password too

onSubmit('join', async () => {
  const email = $('em').value.trim();
  const password = $('pw').value;
  const dateOfBirth = dob.value;
  if (!email) return 'Enter your email address.';
  if (password.length < 8) return 'Passwords need at least 8 characters.';
  if (!dateOfBirth) return 'Enter your date of birth as day, month and year, for example 05/09/1995.';
  if (!$('ok').checked) return 'Confirm that you are 18 or older and accept the Terms and Privacy Notice.';
  const { token } = await api('/auth/register', 'POST', { email, password, dateOfBirth, acceptTerms: true });
  if (token) { // no code is needed while the site can't send emails
    session.token = token;
    location.replace('/welcome/');
    return '';
  }
  account = { email, password };
  $('sent-to').textContent = email;
  $('join').hidden = true;
  $('code').hidden = false;
  $('otp').focus();
  return '';
});
onSubmit('code', async () => {
  const code = $('otp').value.trim();
  if (!/^\d{6}$/.test(code)) return 'Enter the 6-digit code.';
  session.token = (await api('/auth/verify', 'POST', { ...account, code })).token;
  location.replace('/welcome/');
  return '';
});
codeResender('/auth/resend', () => account.email);
showEmailParts();
