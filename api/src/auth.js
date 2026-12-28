import { createHash, randomInt } from 'node:crypto';
import bcrypt from 'bcryptjs';
import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import Joi from 'joi';
import jwt from 'jsonwebtoken';

const MINUTE = 60_000;
const MAX_SESSION = 12 * 60 * MINUTE; // renewing stops here and the member signs in again
const email = Joi.string().email({ tlds: false }).lowercase().trim().max(254).required();
const newPassword = Joi.string().min(8).max(72).required();
const password = Joi.string().max(72).required();
const schemas = {
  register: Joi.object({ email, password: newPassword, dateOfBirth: Joi.date().iso().max('now').required(), inviteCode: Joi.any().strip(), acceptTerms: Joi.boolean().valid(true).required() }),
  verify: Joi.object({ email, password, code: Joi.string().pattern(/^\d{6}$/).required() }),
  login: Joi.object({ email, password }),
  resend: Joi.object({ email }),
  confirm: Joi.object({ code: Joi.string().pattern(/^\d{6}$/).required() }),
  forgot: Joi.object({ email }),
  reset: Joi.object({ email, code: Joi.string().pattern(/^\d{8}$/).required(), newPassword }),
  delete: Joi.object({ password }),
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
    req.claims = claims;
    next();
  };
}

export function authRoutes({ store, config, sendCode }) {
  const router = Router();
  const rounds = config.env === 'test' ? 4 : 12;
  const dummyHash = bcrypt.hashSync('not-a-real-password', rounds);
  const audit = (req, who, action) => store.audit({ who, action, ip: req.ip });
  const sign = (a, since = Date.now()) => jwt.sign({ sub: a.id, v: a.tokenVersion, since }, config.jwtSecret, { expiresIn: '1h' });
  // Six digits confirm a new account; a reset code has eight because it works without the password.
  const newCode = (digits) => {
    const code = String(randomInt(0, 10 ** digits)).padStart(digits, '0');
    return { code, fields: { codeHash: hashCode(code), codeExpires: new Date(Date.now() + 10 * MINUTE), codeAttempts: 0 } };
  };
  const sentRecently = (a) => a.codeExpires && new Date(a.codeExpires) - Date.now() > 9 * MINUTE;
  const background = (work) => { work().catch((err) => console.error(err.message)); };
  const check = (name) => (req, res, next) => {
    const { value, error } = schemas[name].validate(req.body ?? {});
    if (error) return fail(res, 400, 'INVALID_INPUT', `Check the ${error.details[0].path.join('.') || 'request'} field.`);
    req.body = value;
    next();
  };
  // Every member page asks for /me, so only the routes that take a password or a code are limited.
  router.use(rateLimit({ windowMs: 15 * MINUTE, limit: 30, skip: (req) => config.env === 'test' || ['/me', '/renew', '/options'].includes(req.path),
    message: { errorCode: 'TOO_MANY_REQUESTS', message: 'Too many attempts. Try again later.' } }));

  const emailOff = (res) => fail(res, 503, 'EMAIL_OFF', 'HeartLink can’t send emails yet. Please try again another day.');
  router.get('/options', (req, res) => res.json({ emailOn: config.emailOn, videoOn: config.videoOn }));

  router.post('/register', check('register'), async (req, res) => {
    await audit(req, 'unknown', 'code_request');
    const { email: address, password: secret, dateOfBirth } = req.body;
    if (!isAdult(dateOfBirth)) return fail(res, 400, 'UNDERAGE', 'You must be 18 or older to use HeartLink.');

    // Same work and same reply whether or not the account exists.
    const passwordHash = await bcrypt.hash(secret, rounds);
    const existing = await store.findByEmail(address);
    if (!config.emailOn) {
      // With no email to confirm by, signing up has to say when an address is taken.
      if (existing?.verified) return fail(res, 409, 'EMAIL_IN_USE', 'That email address already has an account. Sign in instead.');
      const data = { email: address, passwordHash, birthDate: dateOfBirth, verified: true, emailUnconfirmed: true, codeHash: null, codeExpires: null };
      const account = existing ? await store.update(existing.id, data) : await store.create(data);
      await audit(req, account.id, 'register_without_code');
      return res.status(201).json({ token: sign(account) });
    }
    if (!existing?.verified) {
      // Asking twice within a minute keeps the first code, so nobody can flood an address with emails.
      const { code, fields } = existing && sentRecently(existing) ? {} : newCode(6);
      const data = { email: address, passwordHash, birthDate: dateOfBirth, ...fields };
      const account = existing ? await store.update(existing.id, data) : await store.create(data);
      await audit(req, account.id, 'register');
      if (code) sendCode(address, code).catch((err) => console.error(err.message));
    }
    res.status(202).json({ message: 'We sent a 6-digit code if the address can be used.' });
  });

  // Both routes reply before looking the address up, so the reply and its timing say nothing about it.
  router.post('/resend', check('resend'), (req, res) => {
    if (!config.emailOn) return emailOff(res);
    res.status(202).json({ message: 'We sent a new code if the address can be used.' });
    background(async () => {
      await audit(req, 'unknown', 'code_request');
      const account = await store.findByEmail(req.body.email);
      if (!account || account.verified || sentRecently(account)) return;
      const { code, fields } = newCode(6);
      await store.update(account.id, fields);
      await sendCode(account.email, code);
    });
  });

  router.post('/forgot', check('forgot'), (req, res) => {
    if (!config.emailOn) return emailOff(res);
    res.status(202).json({ message: 'We sent a reset code if the address has an account.' });
    background(async () => {
      await audit(req, 'unknown', 'code_request');
      const account = await store.findByEmail(req.body.email);
      if (!account?.verified || account.suspended || sentRecently(account)) return;
      const { code, fields } = newCode(8);
      await store.update(account.id, fields);
      await audit(req, account.id, 'password_reset_request');
      await sendCode(account.email, code, 'reset');
    });
  });

  router.post('/reset', check('reset'), async (req, res) => {
    const { email: address, code, newPassword: secret } = req.body;
    const passwordHash = await bcrypt.hash(secret, rounds);
    const account = await store.findByEmail(address);
    const reject = () => fail(res, 400, 'INVALID_CODE', 'That code did not work. Request a new one.');
    if (!account?.verified || account.suspended || !(account.codeExpires > new Date())) return reject();
    if ((await store.increment(account.id, 'codeAttempts')) > 5) return reject();
    if (account.codeHash !== hashCode(code)) return reject();
    const updated = await store.update(account.id, {
      passwordHash, tokenVersion: account.tokenVersion + 1, codeHash: null, codeExpires: null, emailUnconfirmed: false, failures: 0, lockedUntil: null,
    });
    await audit(req, account.id, 'password_reset');
    res.json({ token: sign(updated) });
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
    if (!account || (!account.verified && config.emailOn) || account.suspended || locked || !passwordOk) {
      if (account && !locked && !passwordOk && (await store.increment(account.id, 'failures')) >= 5) {
        await store.update(account.id, { failures: 0, lockedUntil: new Date(Date.now() + 15 * MINUTE) });
        await audit(req, account.id, 'lockout');
      }
      await audit(req, account?.id ?? 'unknown', 'sign_in_failed');
      return fail(res, 401, 'SIGN_IN_FAILED', 'Email or password is incorrect, or try again later.');
    }
    // While email is off, people who were waiting for a code can simply sign in.
    const waiting = account.verified ? {} : { verified: true, emailUnconfirmed: true };
    await store.update(account.id, { failures: 0, lockedUntil: null, ...waiting });
    await audit(req, account.id, 'login');
    res.json({ token: sign(account) });
  });

  const signedIn = requireRole({ store, config });
  router.get('/me', signedIn, (req, res) => {
    const { id, email: address, role, emailUnconfirmed } = req.account;
    res.json({ id, email: address, role, emailConfirmed: !emailUnconfirmed, emailOn: config.emailOn });
  });

  // For members who joined while email was off.
  router.post('/confirm/send', signedIn, async (req, res) => {
    const { account } = req;
    if (!config.emailOn) return emailOff(res);
    if (account.emailUnconfirmed && !sentRecently(account)) {
      const { code, fields } = newCode(6);
      await store.update(account.id, fields);
      await audit(req, account.id, 'code_request');
      sendCode(account.email, code).catch((err) => console.error(err.message));
    }
    res.status(202).json({ message: 'We sent a code to your email address. It lasts 10 minutes.' });
  });

  router.post('/confirm', signedIn, check('confirm'), async (req, res) => {
    const { account } = req;
    const reject = () => fail(res, 400, 'INVALID_CODE', 'That code did not work. Request a new one.');
    if (!account.emailUnconfirmed || !(account.codeExpires > new Date())) return reject();
    if ((await store.increment(account.id, 'codeAttempts')) > 5) return reject();
    if (account.codeHash !== hashCode(req.body.code)) return reject();
    await store.update(account.id, { emailUnconfirmed: false, codeHash: null, codeExpires: null });
    await audit(req, account.id, 'email_confirmed');
    res.json({ confirmed: true });
  });

  router.post('/renew', signedIn, (req, res) => {
    const since = req.claims.since ?? 0;
    if (Date.now() - since > MAX_SESSION) return fail(res, 401, 'SIGN_IN_REQUIRED', 'Please sign in again.');
    res.json({ token: sign(req.account, since) });
  });

  router.post('/sign-out-everywhere', signedIn, async (req, res) => {
    await store.update(req.account.id, { tokenVersion: req.account.tokenVersion + 1 });
    await audit(req, req.account.id, 'sign_out_everywhere');
    res.json({ signedOut: true });
  });

  router.post('/delete', signedIn, check('delete'), async (req, res) => {
    const { account } = req;
    if (!(await bcrypt.compare(req.body.password, account.passwordHash))) {
      return fail(res, 400, 'WRONG_PASSWORD', 'Your password is incorrect.');
    }
    await store.deleteAccount(account.id);
    await audit(req, account.id, 'account_delete');
    res.json({ deleted: true });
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
