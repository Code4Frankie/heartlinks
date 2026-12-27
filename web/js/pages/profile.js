import { $, onSubmit, photo, run } from '../core.js';
import { showUnread, start } from '../member.js';
import { drawFields, saveFields } from '../profile-form.js';

const STATUS = {
  approved: () => 'Your profile is approved. Other members can see it.',
  pending: () => 'Your profile is waiting for review. Others can’t see it until a moderator approves it.',
  rejected: (p) => `Your profile was not approved. Reason: ${(p.reviewNote ?? 'Other').toLowerCase()}. Make a change and save it to be reviewed again.`,
};

run($('sign-out'), async () => {
  const { me, profile } = await start({ setup: true });
  if (!profile?.gender) return location.replace('/welcome/'); // staff may not have a profile yet
  const draw = (p) => {
    $('photo').replaceChildren(photo(me.id, p.firstName));
    $('status').textContent = STATUS[p.status](p);
  };
  draw(profile);
  drawFields(profile);
  $('view').hidden = false;
  onSubmit('basics', async () => {
    draw(await saveFields(profile.hasPhoto));
    $('ph').value = '';
    return 'Saved. Your profile is waiting for review.';
  });
  await showUnread();
  return '';
});
