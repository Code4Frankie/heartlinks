import { Router } from 'express';
import { requireRole } from './auth.js';

const DAY = 24 * 60 * 60_000;
const ROLES = ['member', 'moderator', 'admin'];
const missing = (res) => res.status(404).json({ errorCode: 'NOT_FOUND', message: 'Not found.' });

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

export function adminRoutes({ store, config }) {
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

  return router;
}
