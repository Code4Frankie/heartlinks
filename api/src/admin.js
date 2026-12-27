import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import Joi from 'joi';
import { requireRole } from './auth.js';

const DAY = 24 * 60 * 60_000;
const ROLES = ['member', 'moderator', 'admin'];
const missing = (res) => res.status(404).json({ errorCode: 'NOT_FOUND', message: 'Not found.' });
const address = Joi.string().email({ tlds: false }).lowercase().trim().max(254).required();

// PRD section 8: failed sign-ins, code bursts, bulk exports and role changes, over the last day.
const RULES = [
  { kind: 'Failed sign-ins', test: (a) => a.action === 'sign_in_failed', by: 'ip', from: 10 },
  { kind: 'Account locked', test: (a) => a.action === 'lockout', by: 'who', from: 1 },
  { kind: 'Burst of code requests', test: (a) => a.action === 'code_request', by: 'ip', from: 10 },
  { kind: 'Repeated data downloads', test: (a) => a.action === 'data_export', by: 'who', from: 3 },
  { kind: 'Role changed', test: (a) => a.action.startsWith('role_set_'), by: 'who', from: 1 },
];
export function findAlerts(audits) {
  return RULES.flatMap(({ kind, test, by, from }) => {
    const groups = Map.groupBy(audits.filter(test), (a) => a[by]);
    return [...groups].filter(([, list]) => list.length >= from)
      .map(([source, list]) => ({ kind, source: `${by === 'ip' ? 'Address' : 'Account'} ${source}`, count: list.length, last: list.at(-1).at }));
  }).sort((a, b) => b.last - a.last);
}

export function inviteRoutes({ store, config }) {
  const router = Router();
  router.use(rateLimit({ windowMs: 60 * 60_000, limit: 5, skip: () => config.env === 'test',
    message: { errorCode: 'TOO_MANY_REQUESTS', message: 'Too many requests. Try again later.' } }));
  // Same reply whether or not the address has asked before.
  router.post('/', async (req, res) => {
    const { value, error } = address.validate(req.body?.email);
    if (error) return res.status(400).json({ errorCode: 'INVALID_INPUT', message: 'Check the email address.' });
    if (!(await store.find('invites', { email: value })).length) await store.put('invites', { email: value }, { at: new Date(), sent: false });
    res.status(202).json({ message: 'Thank you. We will email you if we can offer you a place.' });
  });
  return router;
}

export function adminRoutes({ store, config, sendCode }) {
  const router = Router();
  router.use(requireRole({ store, config }, 'admin'));
  const audit = (req, who, action) => store.audit({ who, action, ip: req.ip });

  router.get('/audit', async (req, res) => res.json(await store.listAudits()));
  router.get('/alerts', async (req, res) => res.json({ alerts: findAlerts(await store.auditsSince(new Date(Date.now() - DAY))) }));

  router.post('/members/:id/role', async (req, res) => {
    const account = await store.findById(req.params.id);
    // Nobody can change their own role, so there is always an admin left.
    if (!account || account.id === req.account.id || !ROLES.includes(req.body?.role)) return missing(res);
    await store.update(account.id, { role: req.body.role });
    await audit(req, account.id, `role_set_${req.body.role}`);
    res.json({ role: req.body.role });
  });

  router.get('/invites', async (req, res) => {
    const waiting = await store.find('invites', { sent: false });
    res.json({ invites: waiting.map(({ email, at }) => ({ email, at })) });
  });

  router.post('/invites', async (req, res) => {
    const email = String(req.body?.email ?? '');
    if (!(await store.find('invites', { email, sent: false })).length) return missing(res);
    if (req.body.send === true) {
      await sendCode(email, config.inviteCodes[0], 'invite');
      await store.put('invites', { email }, { sent: true });
    } else {
      await store.remove('invites', { email });
    }
    await audit(req, req.account.id, req.body.send === true ? 'invite_sent' : 'invite_declined');
    res.json({ done: true });
  });

  return router;
}
