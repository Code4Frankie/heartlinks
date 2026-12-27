import { $, el, link, run } from '../core.js';
import { showUnread, start } from '../member.js';

const REVIEW = {
  approved: 'Your profile is approved. Other members can see it.',
  pending: 'Your profile is waiting for review. You will see matches once a moderator approves it.',
  rejected: 'Your profile was not approved. Open My profile to see why and change it.',
};

function tile(title, text, href) {
  const a = link('', href);
  a.append(el('b', title), text);
  return a;
}

run($('sign-out'), async () => {
  const { me, profile, ready } = await start();
  if (profile?.firstName) $('hello').textContent = `Welcome back, ${profile.firstName}`;
  const body = $('body');
  if (me.emailOn && !me.emailConfirmed) {
    const note = el('p', 'Please confirm your email address, so that you can reset your password if you forget it. ', 'note');
    note.append(link('Confirm my email', '/settings/#confirm-email'));
    body.before(note);
  }
  if (!ready) {
    const steps = [profile?.gender, profile?.hasPhoto, profile?.hasDna];
    const percent = Math.round((steps.filter(Boolean).length / steps.length) * 100);
    const bar = el('progress');
    bar.max = 100;
    bar.value = percent;
    bar.setAttribute('aria-label', 'Profile progress');
    body.replaceChildren(el('p', `Your profile is ${percent}% complete. Finish it so that a moderator can review it.`), bar, link('Finish my profile', '/welcome/', 'button'));
    return me.role === 'member' ? '' : 'You can use the moderation pages without a profile.';
  }
  const { members, received } = await showUnread();
  const unread = members.reduce((sum, m) => sum + m.unread, 0);
  const tiles = el('div', '', 'tiles');
  tiles.append(
    tile('Discover', 'See who fits you best', '/discover/'),
    tile('Connections', received.length ? `${received.length} waiting for your answer` : `${members.length} mutual`, '/connections/'),
    tile('Messages', unread ? `${unread} new` : 'Nothing new', '/chats/'),
    tile('Safety', 'Report, block and stay safe', '/safety-centre/'),
  );
  body.replaceChildren(el('p', REVIEW[profile.status], 'note'));
  if (profile.hidden) body.append(el('p', 'Your profile is hidden. You can show it again in Settings.', 'note'));
  body.append(profile.status === 'approved' ? link('Find your match', '/discover/', 'button') : link('Open my profile', '/profile/', 'button'), tiles);
  return '';
});
