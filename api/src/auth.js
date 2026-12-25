import { createHash, randomInt } from 'node:crypto';
import bcrypt from 'bcryptjs';
import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import Joi from 'joi';
import jwt from 'jsonwebtoken';

const MINUTE = 60_000;
const email = Joi.string().email({ tlds: false }).lowercase().trim().max(254).required();
const newPassword = Joi.string().min(8).max(72).required();
const password = Joi.string().max(72).required();
const schemas = {
  register: Joi.object({ email, password: newPassword, dateOfBirth: Joi.date().iso().max('now').required(), inviteCode: Joi.string().required(), acceptTerms: Joi.boolean().valid(true).required() }),
  verify: Joi.object({ email, password, code: Joi.string().pattern(/^\d{6}$/).required() }),
  login: Joi.object({ email, password }),
  password: Joi.object({ currentPassword: password, newPassword }),
};
const fail = (res, status, errorCode, message) => res.status(status).json({ errorCode, message });
const hashCode = (code) => createHash('sha256').update(code).digest('hex');

export function isAdult(birth, now = new Date()) {
  const eighteenth = new Date(Date.UTC(birth.getUTCFullYear() + 18, birth.getUTCMonth(), birth.getUTCDate()));
  return now >= eighteenth;
}

export function requireRole({ store, config }, ...roles) {
  return async (req, res, next) => {
    let claims;
    try {
      claims = jwt.verify((req.headers.authorization ?? '').replace(/^Bearer /, ''), config.jwtSecret, { algorithms: ['HS256'] });
    } catch {
      return fail(res, 401, 'SIGN_IN_REQUIRED', 'Please sign in.');
    }
    const account = await store.findById(claims.sub);
    if (!account || account.suspended || account.tokenVersion !== claims.v) return fail(res, 401, 'SIGN_IN_REQUIRED', 'Please sign in.');
    // Outside your role looks the same as a missing page.
    if (roles.length && !roles.includes(account.role)) return fail(res, 404, 'NOT_FOUND', 'Not found.');
    req.account = account;
    next();
  };
}

export function authRoutes({ store, config, sendCode }) {
  const router = Router();
  const rounds = config.env === 'test' ? 4 : 12;
  const dummyHash = bcrypt.hashSync('not-a-real-password', rounds);
  const audit = (req, who, action) => store.audit({ who, action, ip: req.ip });
  const sign = (a) => jwt.sign({ sub: a.id, v: a.tokenVersion }, config.jwtSecret, { expiresIn: '1h' });
  const check = (name) => (req, res, next) => {
    const { value, error } = schemas[name].validate(req.body ?? {});
    if (error) return fail(res, 400, 'INVALID_INPUT', `Check the ${error.details[0].path.join('.') || 'request'} field.`);
    req.body = value;
    next();
  };
  router.use(rateLimit({ windowMs: 15 * MINUTE, limit: 30, skip: () => config.env === 'test',
    message: { errorCode: 'TOO_MANY_REQUESTS', message: 'Too many attempts. Try again later.' } }));

  router.post('/register', check('register'), async (req, res) => {
    const { email: address, password: secret, dateOfBirth, inviteCode } = req.body;
    if (!isAdult(dateOfBirth)) return fail(res, 400, 'UNDERAGE', 'You must be 18 or older to use HeartLink.');
    if (!config.inviteCodes.includes(inviteCode)) return fail(res, 400, 'INVALID_INVITE', 'That invite code is not valid.');

    // Same work and same reply whether or not the account exists.
    const passwordHash = await bcrypt.hash(secret, rounds);
    const existing = await store.findByEmail(address);
    if (!existing?.verified) {
      const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
      const data = { email: address, passwordHash, birthDate: dateOfBirth, codeHash: hashCode(code), codeExpires: new Date(Date.now() + 10 * MINUTE), codeAttempts: 0 };
      const account = existing ? await store.update(existing.id, data) : await store.create(data);
      await audit(req, account.id, 'register');
      sendCode(address, code).catch((err) => console.error(err.message));
    }
    res.status(202).json({ message: 'We sent a 6-digit code if the address can be used.' });
  });

  // The password is required too, so nobody can set a password on someone else's address.
  router.post('/verify', check('verify'), async (req, res) => {
    const { email: address, password: secret, code } = req.body;
    const account = await store.findByEmail(address);
    const passwordOk = await bcrypt.compare(secret, account?.passwordHash ?? dummyHash);
    const reject = () => fail(res, 400, 'INVALID_CODE', 'That code did not work. Request a new one.');
    if (!account || account.verified || !passwordOk || !(account.codeExpires > new Date())) return reject();
    if ((await store.increment(account.id, 'codeAttempts')) > 5) return reject();
    if (account.codeHash !== hashCode(code)) return reject();
    const updated = await store.update(account.id, { verified: true, codeHash: null, codeExpires: null });
    await audit(req, account.id, 'verify');
    res.json({ token: sign(updated) });
  });

  router.post('/login', check('login'), async (req, res) => {
    const account = await store.findByEmail(req.body.email);
    const passwordOk = await bcrypt.compare(req.body.password, account?.passwordHash ?? dummyHash);
    const locked = account?.lockedUntil > new Date();
    if (!account || !account.verified || account.suspended || locked || !passwordOk) {
      if (account && !locked && !passwordOk && (await store.increment(account.id, 'failures')) >= 5) {
        await store.update(account.id, { failures: 0, lockedUntil: new Date(Date.now() + 15 * MINUTE) });
        await audit(req, account.id, 'lockout');
      }
      return fail(res, 401, 'SIGN_IN_FAILED', 'Email or password is incorrect, or try again later.');
    }
    await store.update(account.id, { failures: 0, lockedUntil: null });
    await audit(req, account.id, 'login');
    res.json({ token: sign(account) });
  });

  const signedIn = requireRole({ store, config });
  router.get('/me', signedIn, (req, res) => {
    const { id, email: address, role } = req.account;
    res.json({ id, email: address, role });
  });

  router.post('/password', signedIn, check('password'), async (req, res) => {
    const { account } = req;
    if (!(await bcrypt.compare(req.body.currentPassword, account.passwordHash))) {
      return fail(res, 400, 'WRONG_PASSWORD', 'Your current password is incorrect.');
    }
    const passwordHash = await bcrypt.hash(req.body.newPassword, rounds);
    // A new token version signs out every older session.
    const updated = await store.update(account.id, { passwordHash, tokenVersion: account.tokenVersion + 1 });
    await audit(req, account.id, 'password_change');
    res.json({ token: sign(updated) });
  });

  return router;
}
