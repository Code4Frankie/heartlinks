import { randomUUID } from 'node:crypto';
import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import Joi from 'joi';
import { requireRole } from './auth.js';
import { AWAY, callWindow, dateAccess } from './dates.js';

const MINUTE = 60_000;

// The sound and picture never touch this server. It only passes on the note each browser needs to find the other.
const id = Joi.string().max(40);
const schemas = {
  sync: Joi.object({
    session: id.required(),
    signal: Joi.object({ id: id.required(), for: id.required(), type: Joi.string().valid('offer', 'answer').required(), sdp: Joi.string().max(24_000).required() }),
  }),
  leave: Joi.object({ session: id.required() }),
};
const fail = (res, status, errorCode, message) => res.status(status).json({ errorCode, message });

export function callRoutes({ store, config, relay }) {
  const router = Router();
  router.use(requireRole({ store, config }));
  router.use((req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });
  const { own } = dateAccess(store);

  const limit = (count) => rateLimit({ windowMs: 10 * MINUTE, limit: count, keyGenerator: (req) => req.account.id,
    message: { errorCode: 'TOO_MANY_REQUESTS', message: 'Too many attempts. Try again in a few minutes.' } });
  const read = (name) => (req, res, next) => {
    const { value, error } = schemas[name].validate(req.body ?? {});
    if (error) return fail(res, 400, 'INVALID_INPUT', 'The request could not be read.');
    req.body = value;
    next();
  };
  // Asked on every turn, so a block, a report or a cancelled date ends the call for both people.
  const onDate = async (req, res, next) => {
    const found = await own(req.params.id, req.account.id);
    if (!found) return fail(res, 404, 'NOT_FOUND', 'Not found.');
    const { opensAt, closesAt } = callWindow(found.date);
    const now = Date.now();
    if (found.date.status !== 'accepted' || now >= closesAt) return fail(res, 409, 'CALL_OVER', 'This video call is over.');
    if (now < opensAt) return fail(res, 409, 'CALL_EARLY', 'This video call has not opened yet.');
    Object.assign(req, { ...found, left: closesAt - now });
    next();
  };

  router.post('/:id/join', limit(20), onDate, async (req, res) => {
    if (!config.videoOn) return fail(res, 503, 'VIDEO_OFF', 'Video calls are not available at the moment.');
    const { date, account } = req;
    let iceServers;
    try {
      iceServers = await relay(Math.ceil(req.left / 1000));
    } catch (err) {
      console.error(err.message);
      return fail(res, 503, 'VIDEO_OFF', 'Video calls are not available at the moment. You can meet in your chat instead.');
    }
    const session = randomUUID();
    // One place in the call each: joining again, here or on another device, replaces the earlier one.
    await store.put('calls', { dateId: date.dateId, from: account.id },
      { to: req.partner, session, signal: null, seenAt: new Date(), expires: callWindow(date).closesAt });
    // The person who sent the invitation starts the connection, so the two browsers never both try at once.
    res.json({ session, iceServers, relayOnly: config.callRelay, starts: date.from === account.id, left: req.left });
  });

  router.post('/:id/sync', limit(900), read('sync'), onDate, async (req, res) => {
    const { date, account, body: { session, signal } } = req;
    const mine = { dateId: date.dateId, from: account.id, session };
    if (!(await store.setMany('calls', mine, { seenAt: new Date(), ...(signal && { signal }) }))) {
      return fail(res, 409, 'CALL_MOVED', 'You joined this call somewhere else.');
    }
    const [them] = await store.find('calls', { dateId: date.dateId, from: req.partner });
    const here = them && Date.now() - them.seenAt < AWAY;
    res.json({ left: req.left, partner: here ? { session: them.session, signal: them.signal ?? null } : null });
  });

  // Works after a block or the end of the date too, so nothing is left behind.
  router.post('/:id/leave', read('leave'), async (req, res) => {
    await store.remove('calls', { dateId: req.params.id, from: req.account.id, session: req.body.session });
    res.json({ left: true });
  });

  return router;
}
