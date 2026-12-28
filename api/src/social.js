import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import Joi from 'joi';
import { requireRole } from './auth.js';
import { locate } from './cities.js';
import { INTENTIONS } from './profile.js';
import { compatible, score } from './match.js';

const filters = Joi.object({
  intention: Joi.string().valid(...INTENTIONS).allow(''), city: Joi.string().trim().max(60).allow(''),
  minAge: Joi.number().integer().min(18).max(120).allow(''), maxAge: Joi.number().integer().min(18).max(120).allow(''),
});

export const REASONS = ['Possible minor', 'Asked for money', 'Fake profile', 'Harassment', 'Other'];
export const REVIEW_NOTES = ['Photo is unclear', 'Photo does not show one person', 'Introduction breaks the rules', 'Contact details in profile', 'Other'];
const missing = (res) => res.status(404).json({ errorCode: 'NOT_FOUND', message: 'Not found.' });
const pair = (a, b) => [a, b].sort().join(':');
const age = (d) => Math.floor((Date.now() - new Date(d)) / 31_557_600_000);

// The one place that decides whether two members may see each other.
export function relations(store) {
  async function visible(me, id) {
    const [mine, theirs, account, blocked, blockedBy, reported] = await Promise.all([
      store.getProfile(me), store.getProfile(id), store.findById(id),
      store.find('blocks', { from: me, to: id }), store.find('blocks', { from: id, to: me }),
      store.find('reports', { from: me, to: id }),
    ]);
    const ok = me !== id && mine?.status === 'approved' && theirs?.status === 'approved' && account && !account.suspended
      && !blocked.length && !blockedBy.length && !reported.length && compatible(mine, theirs);
    return ok ? { mine, theirs } : null;
  }
  const liked = async (from, to) => (await store.find('interests', { from, to }))[0]?.liked === true;
  const connected = async (a, b) => (await liked(a, b)) && (await liked(b, a));
  return { visible, liked, connected };
}

export function socialRoutes({ store, config }) {
  const router = Router();
  const audit = (req, action) => store.audit({ who: req.account.id, action, ip: req.ip });
  const card = async (p) => ({
    id: p.userId, firstName: p.firstName, city: p.hideCity ? null : p.city, bio: p.bio, intentions: p.intentions, interests: p.interests ?? [],
    age: age((await store.findById(p.userId)).birthDate),
  });
  const { visible, liked, connected } = relations(store);

  // A hidden profile can still be opened by people it is already connected to.
  const viewable = async (me, id) => {
    const both = await visible(me, id);
    return both && (!both.theirs.hidden || (await connected(me, id))) ? both : null;
  };

  // Sign-in is checked per route so unknown addresses still give 404.
  router.use(['/discover', '/members', '/interest', '/connections', '/messages', '/block', '/blocks', '/report', '/photo'], requireRole({ store, config }));

  router.get('/discover', async (req, res) => {
    const { value: want, error } = filters.validate(req.query);
    if (error) return res.status(400).json({ errorCode: 'INVALID_INPUT', message: 'Check your filters. Ages start at 18.' });
    const wantedCity = want.city && locate(want.city);
    const inCity = (city) => city && (city.toLowerCase().includes(want.city.toLowerCase()) || (wantedCity && locate(city) === wantedCity));
    const fits = (m) => (!want.intention || m.intentions.includes(want.intention))
      && (!want.city || inCity(m.city))
      && m.age >= (want.minAge || 18) && m.age <= (want.maxAge || 120);
    const me = req.account.id;
    const seen = new Set((await store.find('interests', { from: me })).map((i) => i.to));
    const found = [];
    for (const p of await store.listProfiles('approved')) {
      const both = !p.hidden && !seen.has(p.userId) && (await visible(me, p.userId));
      if (!both) continue;
      const shown = await card(p);
      if (fits(shown)) found.push({ ...shown, match: score(both.mine, both.theirs) });
    }
    res.json({ members: found.sort((a, b) => b.match.total - a.match.total).slice(0, 20) });
  });

  router.get('/members/:id', async (req, res) => {
    const me = req.account.id;
    const { id } = req.params;
    const both = await viewable(me, id);
    if (!both) return missing(res);
    const mine = await liked(me, id);
    const relation = mine ? ((await liked(id, me)) ? 'connected' : 'sent') : 'none';
    res.json({ member: { ...(await card(both.theirs)), match: score(both.mine, both.theirs), relation } });
  });

  router.post('/interest/:id', async (req, res) => {
    const me = req.account.id;
    const { id } = req.params;
    if (!(await viewable(me, id))) return missing(res);
    await store.put('interests', { from: me, to: id }, { liked: req.body?.liked === true });
    res.json({ connected: await connected(me, id) });
  });

  router.get('/connections', async (req, res) => {
    const me = req.account.id;
    const members = [];
    const sent = [];
    const received = [];
    const invitations = await store.find('dates', { to: me, status: 'invited' });
    invitations.push(...await store.find('dates', { from: me, status: 'invited' }));
    const waiting = (id) => invitations.filter((d) => d.lastBy === id && d.startAt > new Date()).length;
    // `sent` never says whether the other person passed.
    for (const { to } of await store.find('interests', { from: me, liked: true })) {
      const both = await visible(me, to);
      if (!both) continue;
      if (await liked(to, me)) members.push({ ...(await card(both.theirs)), unread: (await store.find('messages', { from: to, to: me, read: false })).length, invitations: waiting(to) });
      else if (!both.theirs.hidden) sent.push(await card(both.theirs));
    }
    const answered = new Set((await store.find('interests', { from: me })).map((i) => i.to));
    for (const { from } of await store.find('interests', { to: me, liked: true })) {
      const both = !answered.has(from) && (await viewable(me, from));
      if (both) received.push(await card(both.theirs));
    }
    res.json({ members, sent, received });
  });

  const chatOnly = async (req, res, next) => {
    const me = req.account.id;
    if (!(await connected(me, req.params.id)) || !(await visible(me, req.params.id))) return missing(res);
    next();
  };
  const limit = rateLimit({ windowMs: 60_000, limit: 20, keyGenerator: (req) => req.account.id,
    message: { errorCode: 'TOO_MANY_REQUESTS', message: 'You are sending messages too fast.' } });

  router.get('/messages/:id', chatOnly, async (req, res) => {
    const me = req.account.id;
    await store.setMany('messages', { from: req.params.id, to: me }, { read: true });
    const all = await store.find('messages', { pair: pair(me, req.params.id) });
    res.json({ messages: all.slice(-100).map((m) => ({ mine: m.from === me, text: m.text, read: m.read, at: m.at })) });
  });

  router.post('/messages/:id', chatOnly, limit, async (req, res) => {
    const { value, error } = Joi.string().trim().min(1).max(1000).required().validate(req.body?.text);
    if (error) return res.status(400).json({ errorCode: 'INVALID_INPUT', message: 'Write a message of up to 1000 characters.' });
    const me = req.account.id;
    await store.add('messages', { pair: pair(me, req.params.id), from: me, to: req.params.id, text: value, read: false, at: new Date() });
    res.status(201).json({ sent: true });
  });

  router.post('/block/:id', async (req, res) => {
    if (!(await store.findById(req.params.id))) return missing(res);
    await store.put('blocks', { from: req.account.id, to: req.params.id }, {});
    await audit(req, 'block');
    res.json({ blocked: true });
  });

  router.get('/blocks', async (req, res) => {
    const list = [];
    for (const { to } of await store.find('blocks', { from: req.account.id })) {
      list.push({ id: to, firstName: (await store.getProfile(to))?.firstName ?? 'Former member' });
    }
    res.json({ members: list });
  });

  router.delete('/block/:id', async (req, res) => {
    await store.remove('blocks', { from: req.account.id, to: req.params.id });
    await audit(req, 'unblock');
    res.json({ blocked: false });
  });

  router.post('/report/:id', async (req, res) => {
    const reason = req.body?.reason;
    if (!REASONS.includes(reason) || !(await store.findById(req.params.id))) return missing(res);
    await store.put('reports', { from: req.account.id, to: req.params.id }, { reason, open: true });
    // Reporting also blocks, so the reported person can't keep writing.
    await store.put('blocks', { from: req.account.id, to: req.params.id }, {});
    await audit(req, 'report');
    res.json({ reported: true });
  });

  router.get('/photo/:id', async (req, res) => {
    const me = req.account.id;
    const { id } = req.params;
    const staff = req.account.role !== 'member';
    if (!staff && id !== me && !(await visible(me, id))) return missing(res);
    const data = await store.getPhoto(id);
    if (!data) return missing(res);
    res.type('image/jpeg').set('Cache-Control', 'no-store').send(data);
  });

  return router;
}

// Moderators manage members; only an admin manages other staff, and nobody manages themselves.
const mayManage = (staff, account) => staff.id !== account.id && (staff.role === 'admin' || account.role === 'member');

export function modRoutes({ store, config }) {
  const router = Router();
  router.use(requireRole({ store, config }, 'moderator', 'admin'));
  const audit = (req, action) => store.audit({ who: req.account.id, action, ip: req.ip });

  router.get('/queue', async (req, res) => {
    const profiles = [];
    for (const p of await store.listProfiles('pending')) {
      const account = p.hasPhoto && p.dnaAnswers?.length === 8 && (await store.findById(p.userId));
      if (account && !account.suspended) {
        profiles.push({ id: p.userId, firstName: p.firstName, age: age(account.birthDate), city: p.city, bio: p.bio, intentions: p.intentions, emailConfirmed: !account.emailUnconfirmed });
      }
    }
    const rank = (r) => (r.reason === 'Possible minor' ? 0 : 1);
    const reports = (await store.find('reports', { open: true })).sort((a, b) => rank(a) - rank(b));
    const named = await Promise.all(reports.map(async (r) => ({
      from: r.from, to: r.to, reason: r.reason, firstName: (await store.getProfile(r.to))?.firstName ?? 'Former member',
    })));
    res.json({ profiles, reports: named });
  });

  router.post('/profiles/:id', async (req, res) => {
    if (!(await store.getProfile(req.params.id))) return missing(res);
    const status = req.body?.approve === true ? 'approved' : 'rejected';
    const note = REVIEW_NOTES.includes(req.body?.note) ? req.body.note : 'Other';
    await store.saveProfile(req.params.id, { status, reviewNote: status === 'rejected' ? note : null });
    await audit(req, `profile_${status}`);
    res.json({ status });
  });

  router.post('/reports/:from/:to', async (req, res) => {
    const key = { from: req.params.from, to: req.params.to };
    if (!(await store.find('reports', key)).length) return missing(res);
    const suspend = req.body?.suspend === true;
    if (suspend) {
      const account = await store.findById(key.to);
      if (!account || !mayManage(req.account, account)) return missing(res);
      await store.update(key.to, { suspended: true });
    }
    await store.put('reports', key, { open: false });
    await audit(req, suspend ? 'suspend' : 'report_dismiss');
    res.json({ done: true });
  });

  router.get('/members', async (req, res) => {
    const members = await Promise.all((await store.listAccounts()).map(async (a) => {
      const profile = await store.getProfile(a.id);
      return {
        id: a.id, firstName: profile?.firstName ?? null, age: age(a.birthDate), role: a.role, emailConfirmed: a.verified && !a.emailUnconfirmed,
        status: a.suspended ? 'suspended' : a.verified ? profile?.status ?? 'no profile' : 'not verified',
        canManage: mayManage(req.account, a),
      };
    }));
    res.json({ members });
  });

  router.post('/members/:id', async (req, res) => {
    const account = await store.findById(req.params.id);
    if (!account || !mayManage(req.account, account)) return missing(res);
    const suspended = req.body?.suspend === true;
    await store.update(account.id, { suspended });
    await audit(req, suspended ? 'suspend' : 'restore');
    res.json({ suspended });
  });

  return router;
}
