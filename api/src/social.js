import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import Joi from 'joi';
import { requireRole } from './auth.js';
import { compatible, score } from './match.js';

export const REASONS = ['Possible minor', 'Asked for money', 'Fake profile', 'Harassment', 'Other'];
const missing = (res) => res.status(404).json({ errorCode: 'NOT_FOUND', message: 'Not found.' });
const pair = (a, b) => [a, b].sort().join(':');
const age = (d) => Math.floor((Date.now() - new Date(d)) / 31_557_600_000);

export function socialRoutes({ store, config }) {
  const router = Router();
  const audit = (req, action) => store.audit({ who: req.account.id, action, ip: req.ip });
  const card = async (p) => ({
    id: p.userId, firstName: p.firstName, city: p.city, bio: p.bio, intentions: p.intentions,
    age: age((await store.findById(p.userId)).birthDate),
  });
  // The one place that decides whether two members may see each other.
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

  // Sign-in is checked per route so unknown addresses still give 404.
  router.use(['/discover', '/interest', '/connections', '/messages', '/block', '/report', '/photo'], requireRole({ store, config }));

  router.get('/discover', async (req, res) => {
    const me = req.account.id;
    const seen = new Set((await store.find('interests', { from: me })).map((i) => i.to));
    const found = [];
    for (const p of await store.listProfiles('approved')) {
      const both = !seen.has(p.userId) && (await visible(me, p.userId));
      if (both) found.push({ ...(await card(p)), match: score(both.mine, both.theirs) });
    }
    res.json({ members: found.sort((a, b) => b.match.total - a.match.total).slice(0, 20) });
  });

  router.post('/interest/:id', async (req, res) => {
    const me = req.account.id;
    const { id } = req.params;
    if (!(await visible(me, id))) return missing(res);
    await store.put('interests', { from: me, to: id }, { liked: req.body?.liked === true });
    res.json({ connected: await connected(me, id) });
  });

  router.get('/connections', async (req, res) => {
    const me = req.account.id;
    const list = [];
    for (const { to } of await store.find('interests', { from: me, liked: true })) {
      const both = (await connected(me, to)) && (await visible(me, to));
      if (both) list.push({ ...(await card(both.theirs)), unread: (await store.find('messages', { from: to, to: me, read: false })).length });
    }
    res.json({ members: list });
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

  router.post('/report/:id', async (req, res) => {
    const reason = req.body?.reason;
    if (!REASONS.includes(reason) || !(await store.findById(req.params.id))) return missing(res);
    await store.put('reports', { from: req.account.id, to: req.params.id }, { reason, open: true });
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

export function modRoutes({ store, config }) {
  const router = Router();
  router.use(requireRole({ store, config }, 'moderator', 'admin'));
  const audit = (req, action) => store.audit({ who: req.account.id, action, ip: req.ip });

  router.get('/queue', async (req, res) => {
    const profiles = (await store.listProfiles('pending'))
      .filter((p) => p.hasPhoto && p.dnaAnswers?.length === 8)
      .map((p) => ({ id: p.userId, firstName: p.firstName, city: p.city, bio: p.bio }));
    const rank = (r) => (r.reason === 'Possible minor' ? 0 : 1);
    const reports = (await store.find('reports', { open: true })).sort((a, b) => rank(a) - rank(b));
    res.json({ profiles, reports: reports.map((r) => ({ from: r.from, to: r.to, reason: r.reason })) });
  });

  router.post('/profiles/:id', async (req, res) => {
    if (!(await store.getProfile(req.params.id))) return missing(res);
    const status = req.body?.approve === true ? 'approved' : 'rejected';
    await store.saveProfile(req.params.id, { status });
    await audit(req, `profile_${status}`);
    res.json({ status });
  });

  router.post('/reports/:from/:to', async (req, res) => {
    const key = { from: req.params.from, to: req.params.to };
    if (!(await store.find('reports', key)).length) return missing(res);
    const suspend = req.body?.suspend === true;
    if (suspend) await store.update(key.to, { suspended: true });
    await store.put('reports', key, { open: false });
    await audit(req, suspend ? 'suspend' : 'report_dismiss');
    res.json({ done: true });
  });

  return router;
}
