import { randomBytes, randomUUID } from 'node:crypto';
import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import Joi from 'joi';
import { requireRole } from './auth.js';
import { relations } from './social.js';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const MAX_OPEN = 5;
const text = (max) => Joi.string().trim().min(1).max(max).required();
const zone = (value) => { new Intl.DateTimeFormat('en', { timeZone: value }); return value; }; // throws if unknown
const details = {
  place: text(200), contact: text(40), showName: Joi.boolean().required(),
  meetAt: Joi.date().iso().required(), homeBy: Joi.date().iso().required(), zone: Joi.string().max(60).custom(zone).required(),
};
const schemas = { create: Joi.object({ with: text(60), ...details }), change: Joi.object(details) };
const missing = (res) => res.status(404).json({ errorCode: 'NOT_FOUND', message: 'Not found.' });
const invalid = (res, message) => res.status(400).json({ errorCode: 'INVALID_INPUT', message });

const FIELDS = { place: 'place', contact: 'trusted contact', with: 'person you are meeting', meetAt: 'date and time', homeBy: 'home time' };
function problem({ meetAt, homeBy }, now = Date.now()) {
  if (homeBy <= now) return 'Your home time has already passed. Choose a later one.';
  if (homeBy <= meetAt || homeBy - meetAt > DAY) return 'Choose a home time within 24 hours after the meeting starts.';
  if (meetAt - now > 90 * DAY) return 'Choose a date in the next 90 days.';
  return null;
}

// An unfinished plan is kept for 30 days in case someone needs it. After a safe return it goes in a day.
const keepUntil = ({ homeBy, homeAt }) => (homeAt ? new Date(homeAt.getTime() + DAY) : new Date(homeBy.getTime() + 30 * DAY));
export const planState = (p, now = Date.now()) => (p.homeAt ? 'home' : p.homeBy <= now ? 'late' : p.arrivedAt ? 'arrived' : 'planned');
const common = (p) => ({ place: p.place, contact: p.contact, meetAt: p.meetAt, homeBy: p.homeBy, zone: p.zone,
  arrivedAt: p.arrivedAt ?? null, homeAt: p.homeAt ?? null, state: planState(p) });

export function planRoutes({ store, config }) {
  const router = Router();
  const { visible, connected } = relations(store);
  const audit = (req, action) => store.audit({ who: req.account.id, action, ip: req.ip });
  const current = async (query) => (await store.find('plans', query)).filter((p) => p.expires > new Date());
  router.use((req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });

  // The trusted contact has no account: the long random link is the key.
  const sharedLimit = rateLimit({ windowMs: 60_000, limit: 120, message: { errorCode: 'TOO_MANY_REQUESTS', message: 'Too many attempts. Try again in a minute.' } });
  router.get('/shared/:token', sharedLimit, async (req, res) => {
    const [plan] = await current({ token: req.params.token });
    if (!plan) return missing(res);
    const owner = await store.getProfile(plan.owner);
    res.json({ plan: { ...common(plan), firstName: owner?.firstName ?? 'A HeartLink member', meeting: plan.showName ? plan.withName : null } });
  });

  router.use(requireRole({ store, config }));
  const mine = (p) => ({ ...common(p), id: p.planId, token: p.token, withName: p.withName, showName: p.showName });
  const limit = rateLimit({ windowMs: HOUR, limit: 60, keyGenerator: (req) => req.account.id,
    message: { errorCode: 'TOO_MANY_REQUESTS', message: 'Too many changes. Try again later.' } });
  const read = (name) => (req, res, next) => {
    const { value, error } = schemas[name].validate(req.body ?? {});
    const wrong = error ? `Check the ${FIELDS[error.details[0].path[0]] ?? 'plan'}.` : problem(value);
    if (wrong) return invalid(res, wrong);
    req.body = value;
    next();
  };
  const own = async (req, res, next) => {
    [req.plan] = await current({ planId: req.params.id, owner: req.account.id });
    return req.plan ? next() : missing(res);
  };
  const save = async (res, plan, changes) => {
    const next = { ...plan, ...changes };
    const expires = keepUntil(next);
    await store.put('plans', { planId: plan.planId, owner: plan.owner }, { ...changes, expires });
    res.json({ plan: mine(next) });
  };

  router.get('/', async (req, res) => {
    const plans = await current({ owner: req.account.id });
    res.json({ plans: plans.sort((a, b) => a.meetAt - b.meetAt).map(mine) });
  });

  router.post('/', limit, read('create'), async (req, res) => {
    const me = req.account.id;
    const { with: other, ...rest } = req.body;
    const both = (await visible(me, other)) && (await connected(me, other)) ? await store.getProfile(other) : null;
    if (!both) return invalid(res, 'Choose someone you are connected to.');
    if ((await current({ owner: me })).filter((p) => !p.homeAt).length >= MAX_OPEN) return invalid(res, `You can have ${MAX_OPEN} open plans. Finish or delete one first.`);
    const plan = { planId: randomUUID(), owner: me, with: other, withName: both.firstName, token: randomBytes(32).toString('base64url'),
      ...rest, arrivedAt: null, homeAt: null };
    await store.add('plans', { ...plan, expires: keepUntil(plan) });
    await audit(req, 'meeting_plan_create');
    res.status(201).json({ plan: mine(plan) });
  });

  router.put('/:id', limit, own, read('change'), async (req, res) => {
    if (req.plan.homeAt) return invalid(res, 'This meeting is over. Make a new plan instead.');
    await save(res, req.plan, req.body);
  });

  // Any step can be set again, so a wrong tap can be undone.
  router.post('/:id/check-in', limit, own, async (req, res) => {
    const now = new Date();
    const changes = {
      planned: { arrivedAt: null, homeAt: null },
      arrived: { arrivedAt: req.plan.arrivedAt ?? now, homeAt: null },
      home: { homeAt: req.plan.homeAt ?? now },
      'not-home': { homeAt: null },
    }[req.body?.step];
    if (!changes) return invalid(res, 'Choose a check-in.');
    await save(res, req.plan, changes);
  });

  router.delete('/:id', own, async (req, res) => {
    await store.remove('plans', { planId: req.plan.planId, owner: req.account.id });
    await audit(req, 'meeting_plan_delete');
    res.json({ deleted: true });
  });

  return router;
}
