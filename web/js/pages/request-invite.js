import '../public.js';
import { $, api, onSubmit } from '../core.js';

onSubmit('invite', async () => {
  const email = $('em').value.trim();
  if (!email) return 'Enter your email address.';
  if (!$('ok').checked) return 'Confirm that you are 18 or older and have read the Privacy Notice.';
  const { message } = await api('/invites', 'POST', { email });
  $('invite').reset();
  return message;
});
