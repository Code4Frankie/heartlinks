import { $, api, el, link, run } from '../core.js';
import { ACTIVITIES, callLink, icon, when } from '../dates.js';
import { showUnread, start } from '../member.js';
import { shortTime } from '../plan.js';

const REVIEW = {
  approved: 'Your profile is approved. Other members can see it.',
  pending: 'Your profile is waiting for review. You will see matches once a moderator approves it.',
  rejected: 'Your profile was not approved. Open My profile to see why and change it.',
};

function tile(title, text, href, name) {
  const a = link('', href);
  a.append(icon(name), el('b', title), text);
  return a;
}

run($('sign-out'), async () => {
  const { me, profile, ready } = await start();
  if (profile?.firstName) $('hello').textContent = `Welcome back, ${profile.firstName}`;
  const body = $('body');
  if (me.emailOn && !me.emailConfirmed) {
    const note = el('p', 'Please confirm your email address, so that you can reset your password if you forget it. ', 'note');
    note.append(link('Confirm my email', '/settings/email/'));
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
  const [{ members, received }, { plans }, { dates }] = await Promise.all([
    showUnread(), api('/plans').catch(() => ({ plans: [] })), api('/dates').catch(() => ({ dates: [] })),
  ]);
  const asked = dates.filter((d) => d.state === 'invited' && !d.byMe);
  const date = dates.find((d) => d.call) ?? dates.find((d) => d.state === 'live' || d.state === 'accepted');
  const next = plans.find((p) => p.state === 'late') ?? plans.find((p) => p.state !== 'home');
  const unread = members.reduce((sum, m) => sum + m.unread, 0);
  const tiles = el('div', '', 'tiles');
  tiles.append(
    tile('Discover', 'See who fits you best', '/discover/', 'compass'),
    tile('Connections', received.length ? `${received.length} waiting for your answer` : `${members.length} mutual`, received.length ? '/connections/received/' : '/connections/', 'people'),
    tile('Messages', unread ? `${unread} new` : 'Nothing new', '/chats/', 'chat'),
    tile('Virtual dates', asked.length ? `${asked.length} waiting for your answer` : date ? `${date.person.firstName}, ${when(date)}` : 'Spend time together from anywhere', '/dates/', 'calendar'),
    tile('Safe Meeting', next ? `${next.withName}, ${shortTime(next.meetAt, next.zone)}` : 'Share your plan with someone you trust', '/safe-meeting/', 'pin'),
    tile('Safety', 'Report, block and stay safe', '/safety-centre/', 'shield'),
  );
  body.replaceChildren(el('p', REVIEW[profile.status], 'note'));
  if (next?.state === 'late' || next?.state === 'arrived' || (next && new Date(next.meetAt) <= new Date())) {
    const note = el('p', next.state === 'late' ? `Are you home from meeting ${next.withName}? ${next.contact}'s link says you have not checked in. ` : `You are meeting ${next.withName}. Remember to check in. `, 'note');
    note.append(link('Check in', '/safe-meeting/'));
    body.prepend(note);
  }
  if (date?.call) {
    const note = el('p', date.call.waiting ? `${date.person.firstName} is in the video call for your date. ` : `Your date with ${date.person.firstName} is open. `, 'note');
    note.append(link('Join video call', callLink(date)));
    body.prepend(note);
  } else if (date?.state === 'live') {
    const note = el('p', `Your ${ACTIVITIES[date.activity].name.toLowerCase()} with ${date.person.firstName} is on now. `, 'note');
    note.append(link('Join in the chat', `/chats/?with=${date.person.id}`));
    body.prepend(note);
  }
  if (profile.hidden) body.append(el('p', 'Your profile is hidden. You can show it again in your privacy settings.', 'note'));
  body.append(profile.status === 'approved' ? link('Find your match', '/discover/', 'button') : link('Open my profile', '/profile/', 'button'), tiles);
  return '';
});
