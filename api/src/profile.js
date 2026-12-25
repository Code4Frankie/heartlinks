import { Router, raw } from 'express';
import Joi from 'joi';
import { requireRole } from './auth.js';

export const INTENTIONS = ['Serious relationship', 'Friendship', 'Casual dating', 'Marriage / life partner', 'Companionship'];
export const INTERESTS = ['Music', 'Food', 'Films', 'Sport', 'Travel', 'Reading', 'Faith', 'Business', 'Art', 'Tech'];
const text = (max) => Joi.string().trim().min(1).max(max).required();
const basics = Joi.object({
  firstName: text(40), city: text(60), bio: text(300),
  gender: Joi.string().valid('Woman', 'Man').required(),
  interests: Joi.array().items(Joi.string().valid(...INTERESTS)).min(1).max(5).unique().required(),
  meet: Joi.string().valid('Women', 'Men', 'Everyone').required(),
  intentions: Joi.array().items(Joi.string().valid(...INTENTIONS)).min(1).unique().required(),
});
const dna = Joi.object({ answers: Joi.array().items(Joi.number().integer().min(0).max(3)).length(8).required() });
const invalid = (res, message) => res.status(400).json({ errorCode: 'INVALID_INPUT', message });

export function profileRoutes({ store, config }) {
  const router = Router();
  router.use(requireRole({ store, config }));

  // Raw DNA answers are never sent back, only whether they exist.
  const view = (p) => p && {
    firstName: p.firstName, city: p.city, bio: p.bio, meet: p.meet, gender: p.gender, interests: p.interests, intentions: p.intentions,
    status: p.status, hasDna: p.dnaAnswers?.length === 8, hasPhoto: Boolean(p.hasPhoto),
  };
  // Every change goes back to moderator review.
  const save = async (req, res, changes) => {
    const profile = await store.saveProfile(req.account.id, { ...changes, status: 'pending' });
    await store.audit({ who: req.account.id, action: 'profile_update', ip: req.ip });
    res.json({ profile: view(profile) });
  };

  router.get('/', async (req, res) => res.json({ profile: view(await store.getProfile(req.account.id)) }));

  router.put('/', async (req, res) => {
    const { value, error } = basics.validate(req.body ?? {});
    if (error) return invalid(res, `Check the ${error.details[0].path[0] ?? 'profile'} field.`);
    await save(req, res, value);
  });

  router.put('/dna', async (req, res) => {
    const { value, error } = dna.validate(req.body ?? {});
    if (error) return invalid(res, 'Answer every question.');
    await save(req, res, { dnaAnswers: value.answers });
  });

  // TODO before real members: virus scanning and dedicated photo storage.
  router.put('/photo', raw({ type: 'image/jpeg', limit: '1mb' }), async (req, res) => {
    const file = req.body;
    if (!Buffer.isBuffer(file) || file.subarray(0, 3).toString('hex') !== 'ffd8ff') return invalid(res, 'Send a JPG photo under 1 MB.');
    await store.savePhoto(req.account.id, file);
    await save(req, res, { hasPhoto: true });
  });

  return router;
}
