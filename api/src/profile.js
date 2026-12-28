import { Router, raw } from 'express';
import Joi from 'joi';
import { rateLimit } from 'express-rate-limit';
import { requireRole } from './auth.js';
import { suggest } from './cities.js';
import { cleanJpeg } from './jpeg.js';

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
const privacy = Joi.object({ hidden: Joi.boolean().required(), hideCity: Joi.boolean().required() });
const invalid = (res, message) => res.status(400).json({ errorCode: 'INVALID_INPUT', message });

export function profileRoutes({ store, config }) {
  const router = Router();
  router.use(requireRole({ store, config }));

  // Raw DNA answers are never sent back, only whether they exist.
  const view = (p) => p && {
    firstName: p.firstName, city: p.city, bio: p.bio, meet: p.meet, gender: p.gender, interests: p.interests, intentions: p.intentions,
    status: p.status, reviewNote: p.reviewNote ?? null, hasDna: p.dnaAnswers?.length === 8, hasPhoto: Boolean(p.hasPhoto),
    hidden: Boolean(p.hidden), hideCity: Boolean(p.hideCity),
  };
  // Every change goes back to moderator review.
  const save = async (req, res, changes) => {
    const profile = await store.saveProfile(req.account.id, { ...changes, status: 'pending', reviewNote: null });
    await store.audit({ who: req.account.id, action: 'profile_update', ip: req.ip });
    res.json({ profile: view(profile) });
  };

  // Suggestions while someone types their city.
  router.get('/cities', (req, res) => res.json({ cities: suggest(String(req.query.q ?? '').slice(0, 60)) }));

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

  // Privacy choices apply at once and need no review.
  router.put('/privacy', async (req, res) => {
    const { value, error } = privacy.validate(req.body ?? {});
    if (error) return invalid(res, 'Choose on or off.');
    if (!(await store.getProfile(req.account.id))) return invalid(res, 'Set up your profile first.');
    const profile = await store.saveProfile(req.account.id, value);
    await store.audit({ who: req.account.id, action: 'privacy_update', ip: req.ip });
    res.json({ profile: view(profile) });
  });

  const exportLimit = rateLimit({ windowMs: 3_600_000, limit: 5, keyGenerator: (req) => req.account.id,
    message: { errorCode: 'TOO_MANY_REQUESTS', message: 'You can download your data 5 times an hour.' } });
  router.get('/export', exportLimit, async (req, res) => {
    const { id, email, birthDate } = req.account;
    const [profile, photo, interests, blocks, reports, sent, received, plans, asked, invited] = await Promise.all([
      store.getProfile(id), store.getPhoto(id), store.find('interests', { from: id }), store.find('blocks', { from: id }),
      store.find('reports', { from: id }), store.find('messages', { from: id }), store.find('messages', { to: id }),
      store.find('plans', { owner: id }), store.find('dates', { from: id }), store.find('dates', { to: id }),
    ]);
    await store.audit({ who: id, action: 'data_export', ip: req.ip });
    res.json({
      account: { id, email, birthDate }, profile: view(profile), compatibilityDna: profile?.dnaAnswers ?? [],
      choices: interests.map(({ to, liked }) => ({ to, liked })), blocked: blocks.map(({ to }) => to),
      reports: reports.map(({ to, reason }) => ({ to, reason })),
      messages: [...sent, ...received].sort((a, b) => a.at - b.at).map(({ from, to, text: body, at }) => ({ from, to, text: body, at })),
      meetingPlans: plans.map(({ withName, place, contact, meetAt, homeBy, arrivedAt, homeAt }) => ({ withName, place, contact, meetAt, homeBy, arrivedAt, homeAt })),
      virtualDates: [...asked, ...invited].map(({ from, to, activity, startAt, status }) => ({ from, to, activity, startAt, status })),
      photoJpegBase64: photo?.toString('base64') ?? null,
    });
  });

  // TODO before real members: virus scanning and dedicated photo storage.
  router.put('/photo', raw({ type: 'image/jpeg', limit: '1mb' }), async (req, res) => {
    const file = Buffer.isBuffer(req.body) ? cleanJpeg(req.body) : null;
    if (!file) return invalid(res, 'Send a JPG photo under 1 MB.');
    await store.savePhoto(req.account.id, file);
    await save(req, res, { hasPhoto: true });
  });

  return router;
}
