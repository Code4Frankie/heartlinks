import { randomUUID } from 'node:crypto';
import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import Joi from 'joi';
import { requireRole } from './auth.js';
import { relations } from './social.js';

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
const MAX_OPEN = 3; // with the same person
const KEEP = 30 * DAY;
export const AWAY = 15_000; // someone not heard from for this long has left a video call
const EARLY = 5 * MINUTE; // a video call opens this long before its date
// Minutes each activity lasts. Any date can be held on video; the video introduction is only offered while calls are switched on.
export const ACTIVITIES = { video: 30, questions: 20, coffee: 15, games: 30, quiz: 20, distance: 30, challenge: 20 };

const details = { activity: Joi.string().valid(...Object.keys(ACTIVITIES)).required(), startAt: Joi.date().iso().required() };
const version = Joi.number().integer().min(1).required();
const schemas = {
  create: Joi.object({ with: Joi.string().trim().max(60).required(), ...details }),
  change: Joi.object({ ...details, version }),
  answer: Joi.object({ accept: Joi.boolean().required(), version }),
  cancel: Joi.object({ version }),
};
const missing = (res) => res.status(404).json({ errorCode: 'NOT_FOUND', message: 'Not found.' });
const invalid = (res, message) => res.status(400).json({ errorCode: 'INVALID_INPUT', message });
const changed = (res) => res.status(409).json({ errorCode: 'DATE_CHANGED', message: 'This date has just changed. Check the new details first.' });

const FIELDS = { with: 'person you are inviting', activity: 'activity', startAt: 'date and time' };
const badTime = (startAt, now = Date.now()) => {
  if (startAt <= now) return 'Choose a time that has not passed.';
  return startAt - now > 90 * DAY ? 'Choose a date in the next 90 days.' : null;
};

const endOf = (d) => new Date(d.startAt.getTime() + ACTIVITIES[d.activity] * MINUTE);
export function dateState(d, now = Date.now()) {
  if (d.status === 'invited') return d.startAt <= now ? 'missed' : 'invited';
  if (d.status !== 'accepted') return d.status; // declined or cancelled
  if (d.startAt > now) return 'accepted';
  return endOf(d) > now ? 'live' : 'past';
}
export const callWindow = (d) => ({ opensAt: new Date(d.startAt - EARLY), closesAt: endOf(d) });
const isOpen = (d) => ['invited', 'accepted', 'live'].includes(dateState(d));

// Who may see a date: its two people, for as long as they are connected. Shared with the video calls.
export function dateAccess(store) {
  const { visible, connected } = relations(store);
  const partner = (d, me) => (d.from === me ? d.to : d.from);
  // Blocking, reporting or no longer being connected hides the date from both people at once.
  const together = async (me, id) => ((await connected(me, id)) ? visible(me, id) : null);
  const current = async (query) => (await store.find('dates', query)).filter((d) => d.expires > new Date());
  const own = async (dateId, me) => {
    const [date] = await current({ dateId });
    const both = date && [date.from, date.to].includes(me) && (await together(me, partner(date, me)));
    return both ? { date, partner: partner(date, me), them: both.theirs } : null;
  };
  return { partner, together, current, own };
}

export function dateRoutes({ store, config }) {
  const router = Router();
  router.use(requireRole({ store, config }));
  router.use((req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });
  const access = dateAccess(store);
  const { partner, together, current } = access;
  const view = (d, me, them) => ({
    id: d.dateId, activity: d.activity, minutes: ACTIVITIES[d.activity], startAt: d.startAt, endAt: endOf(d), state: dateState(d),
    version: d.version, byMe: d.lastBy === me, person: { id: partner(d, me), firstName: them.firstName },
  });

  const limit = rateLimit({ windowMs: 60 * MINUTE, limit: 40, keyGenerator: (req) => req.account.id,
    message: { errorCode: 'TOO_MANY_REQUESTS', message: 'Too many changes. Try again later.' } });
  const read = (name) => (req, res, next) => {
    const { value, error } = schemas[name].validate(req.body ?? {});
    const wrong = error ? `Check the ${FIELDS[error.details[0].path[0]] ?? 'date'}.` : value.startAt && badTime(value.startAt);
    if (wrong) return invalid(res, wrong);
    if (value.activity === 'video' && !config.videoOn) return invalid(res, 'Video calls are not available yet. Choose another activity.');
    req.body = value;
    next();
  };
  const own = async (req, res, next) => {
    const found = await access.own(req.params.id, req.account.id);
    if (!found) return missing(res);
    Object.assign(req, found);
    next();
  };
  // Saved only if nobody changed the date since this member last saw it, so nobody accepts a time they have not read.
  const save = async (req, res, changes) => {
    const { date, them, account } = req;
    const next = { ...changes, lastBy: account.id, version: date.version + 1 };
    if (req.body.version !== date.version || !(await store.setMany('dates', { dateId: date.dateId, version: date.version }, next))) return changed(res);
    return res.json({ date: view({ ...date, ...next }, account.id, them) });
  };

  router.get('/', async (req, res) => {
    const me = req.account.id;
    const rows = [...await current({ from: me }), ...await current({ to: me })];
    const people = new Map();
    for (const id of new Set(rows.map((d) => partner(d, me)))) people.set(id, (await together(me, id))?.theirs);
    // Set only while a call can be joined, with whether the other person is already in it.
    const call = async (d) => {
      const { opensAt, closesAt } = callWindow(d);
      const now = Date.now();
      if (!config.videoOn || d.status !== 'accepted' || now < opensAt || now >= closesAt) return null;
      const [them] = await store.find('calls', { dateId: d.dateId, from: partner(d, me) });
      return { waiting: Boolean(them && now - them.seenAt < AWAY) };
    };
    const shown = rows.filter((d) => people.get(partner(d, me))).sort((a, b) => a.startAt - b.startAt);
    res.json({ videoOn: config.videoOn, dates: await Promise.all(shown.map(async (d) => ({ ...view(d, me, people.get(partner(d, me))), call: await call(d) }))) });
  });

  router.post('/', limit, read('create'), async (req, res) => {
    const me = req.account.id;
    const { with: other, activity, startAt } = req.body;
    const both = await together(me, other);
    if (!both) return invalid(res, 'Choose someone you are connected to.');
    const shared = [...await current({ from: me, to: other }), ...await current({ from: other, to: me })].filter(isOpen);
    if (shared.length >= MAX_OPEN) return invalid(res, `You and ${both.theirs.firstName} already have ${MAX_OPEN} dates open. Finish or cancel one first.`);
    const date = { dateId: randomUUID(), from: me, to: other, activity, startAt, status: 'invited', lastBy: me, version: 1, expires: new Date(startAt.getTime() + KEEP) };
    await store.add('dates', date);
    res.status(201).json({ date: view(date, me, both.theirs) });
  });

  // Only the person who did not make the latest suggestion can answer it.
  router.post('/:id/answer', limit, read('answer'), own, async (req, res) => {
    if (req.body.version !== req.date.version) return changed(res);
    if (dateState(req.date) !== 'invited' || req.date.lastBy === req.account.id) return invalid(res, 'There is no invitation to answer.');
    await save(req, res, { status: req.body.accept ? 'accepted' : 'declined' });
  });

  // A new time or activity is a new suggestion, so the other person has to agree again.
  router.put('/:id', limit, read('change'), own, async (req, res) => {
    if (req.body.version !== req.date.version) return changed(res);
    if (!['invited', 'accepted'].includes(dateState(req.date))) return invalid(res, 'This date can’t be changed any more. Send a new invitation.');
    const { activity, startAt } = req.body;
    await save(req, res, { activity, startAt, status: 'invited', expires: new Date(startAt.getTime() + KEEP) });
  });

  router.post('/:id/cancel', limit, read('cancel'), own, async (req, res) => {
    if (req.body.version !== req.date.version) return changed(res);
    if (!isOpen(req.date)) return invalid(res, 'This date is already over.');
    await save(req, res, { status: 'cancelled' });
  });

  return router;
}
