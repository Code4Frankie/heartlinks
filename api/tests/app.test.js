import jwt from 'jsonwebtoken';
import { readFileSync } from 'node:fs';
import request from 'supertest';
import { findAlerts } from '../src/admin.js';
import { createApp } from '../src/app.js';
import { isAdult } from '../src/auth.js';
import { closeness, locate, suggest } from '../src/cities.js';
import { loadConfig } from '../src/config.js';
import { cleanJpeg } from '../src/jpeg.js';
import { createMailer, readSender } from '../src/mailer.js';
import { createRelay } from '../src/relay.js';
import { memoryStore } from '../src/stores/memory.js';

const person = { email: 'ada@example.com', password: 'long-password-1' };
const signup = { ...person, dateOfBirth: '1995-05-05', acceptTerms: true };

function setup(env = {}) {
  const store = memoryStore();
  const codes = [];
  const app = createApp({ config: loadConfig({ NODE_ENV: 'test', ...env }), store, sendCode: async (_to, code) => { codes.push(code); } });
  return { store, codes, api: request(app), restart: (changes) => request(createApp({ config: loadConfig({ NODE_ENV: 'test', ...changes }), store, sendCode: async (_to, code) => { codes.push(code); } })) };
}
async function member() {
  const ctx = setup();
  await ctx.api.post('/auth/register').send(signup);
  const res = await ctx.api.post('/auth/verify').send({ ...person, code: ctx.codes[0] });
  return { ...ctx, token: res.body.token };
}
const jpeg = Buffer.from('ffd8ffda0002aaffd9', 'hex'); // the smallest file with a JPG's layout
const bearer = (t) => ({ Authorization: `Bearer ${t}` });

test('health, unknown route and broken JSON', async () => {
  const { api } = setup();
  expect((await api.get('/health')).body).toEqual({ status: 'ok' });
  expect((await api.get('/nope')).status).toBe(404);
  expect((await api.post('/auth/login').set('Content-Type', 'application/json').send('{')).status).toBe(400);
});

test('a bad setting stops startup', () => {
  expect(() => loadConfig({ PORT: 'abc' })).toThrow('PORT');
  expect(() => loadConfig({ NODE_ENV: 'production' })).toThrow('MONGODB_URI');
});

test('18+ gate', async () => {
  expect(isAdult(new Date('2008-12-24'), new Date('2026-12-24'))).toBe(true);
  expect(isAdult(new Date('2008-12-25'), new Date('2026-12-24'))).toBe(false);
  const { api, codes } = setup();
  const res = await api.post('/auth/register').send({ ...signup, dateOfBirth: '2015-01-01' });
  expect(res.body.errorCode).toBe('UNDERAGE');
  expect(codes).toHaveLength(0);
});

test('same reply for a new and an existing account', async () => {
  const { api } = await member();
  const again = await api.post('/auth/register').send(signup);
  const fresh = await api.post('/auth/register').send({ ...signup, email: 'new@example.com' });
  expect(again.status).toBe(202);
  expect(again.body).toEqual(fresh.body);
});

test('verify, sign in and lockout', async () => {
  const { api, token } = await member();
  expect((await api.get('/auth/me').set(bearer(token))).body.role).toBe('member');
  expect((await api.post('/auth/login').send(person)).status).toBe(200);
  for (let i = 0; i < 5; i += 1) await api.post('/auth/login').send({ ...person, password: 'wrong' });
  expect((await api.post('/auth/login').send(person)).status).toBe(401);
});

test('a code stops working after five wrong tries', async () => {
  const { api, codes } = setup();
  await api.post('/auth/register').send(signup);
  const wrong = codes[0] === '000000' ? '111111' : '000000';
  for (let i = 0; i < 5; i += 1) await api.post('/auth/verify').send({ ...person, code: wrong });
  expect((await api.post('/auth/verify').send({ ...person, code: codes[0] })).status).toBe(400);
});

test('password change signs out old sessions', async () => {
  const { api, token } = await member();
  const res = await api.post('/auth/password').set(bearer(token)).send({ currentPassword: person.password, newPassword: 'another-password-2' });
  expect(res.status).toBe(200);
  expect((await api.get('/auth/me').set(bearer(token))).status).toBe(401);
  expect((await api.get('/auth/me').set(bearer(res.body.token))).status).toBe(200);
});

test('audit log is admin only and holds no email', async () => {
  const { api, token, store } = await member();
  expect((await api.get('/admin/audit').set(bearer(token))).status).toBe(404);
  await store.update('1', { role: 'admin' });
  const res = await api.get('/admin/audit').set(bearer(token));
  expect(res.status).toBe(200);
  expect(JSON.stringify(res.body)).not.toContain(person.email);
});

test('profile, DNA and photo are saved; answers stay private', async () => {
  const { api, token } = await member();
  const body = { gender: 'Woman', interests: ['Music'], firstName: 'Ada', city: 'Lagos', bio: 'Hello', meet: 'Everyone', intentions: ['Friendship'] };
  expect((await api.get('/profile')).status).toBe(401);
  expect((await api.put('/profile').set(bearer(token)).send(body)).body.profile.status).toBe('pending');
  const dnaRes = await api.put('/profile/dna').set(bearer(token)).send({ answers: [0, 1, 2, 3, 0, 1, 2, 3] });
  expect(dnaRes.body.profile.hasDna).toBe(true);
  expect(dnaRes.body.profile.dnaAnswers).toBeUndefined();
  const photo = (data) => api.put('/profile/photo').set(bearer(token)).set('Content-Type', 'image/jpeg').send(data);
  expect((await photo(Buffer.from('not a photo'))).status).toBe(400);
  expect((await photo(jpeg)).body.profile.hasPhoto).toBe(true);
});

test('several web addresses can be allowed', async () => {
  const config = loadConfig({ NODE_ENV: 'test', CORS_ORIGIN: 'http://localhost:3000,https://example.com' });
  const res = await request(createApp({ config, store: memoryStore() })).get('/health').set('Origin', 'https://example.com');
  expect(res.headers['access-control-allow-origin']).toBe('https://example.com');
});

test('approval, mutual interest, chat, block and moderator access', async () => {
  const { api, codes, store } = setup();
  const join = async (email, gender, meet) => {
    await api.post('/auth/register').send({ ...signup, email });
    const { token } = (await api.post('/auth/verify').send({ ...person, email, code: codes.at(-1) })).body;
    const { id } = (await api.get('/auth/me').set(bearer(token))).body;
    await api.put('/profile').set(bearer(token)).send({ gender, meet, firstName: 'T', city: 'Lagos', bio: 'Hi', interests: ['Music'], intentions: ['Friendship'] });
    await api.put('/profile/dna').set(bearer(token)).send({ answers: [0, 0, 0, 0, 0, 0, 0, 0] });
    return { id, auth: bearer(token) };
  };
  const a = await join('a@example.com', 'Woman', 'Men');
  const b = await join('b@example.com', 'Man', 'Women');
  const found = async () => (await api.get('/discover').set(a.auth)).body.members;
  expect(await found()).toHaveLength(0);
  expect((await api.get('/mod/queue').set(a.auth)).status).toBe(404);
  await store.saveProfile(a.id, { status: 'approved' });
  await store.saveProfile(b.id, { status: 'approved' });
  expect((await found())[0].match.total).toBe(100);
  await api.post(`/interest/${b.id}`).set(a.auth).send({ liked: true });
  expect((await api.post(`/messages/${b.id}`).set(a.auth).send({ text: 'hi' })).status).toBe(404);
  expect((await api.post(`/interest/${a.id}`).set(b.auth).send({ liked: true })).body.connected).toBe(true);
  expect((await api.post(`/messages/${b.id}`).set(a.auth).send({ text: 'hi' })).status).toBe(201);
  expect((await api.get('/connections').set(b.auth)).body.members[0].unread).toBe(1);
  await api.post(`/block/${a.id}`).set(b.auth);
  expect((await api.get(`/messages/${b.id}`).set(a.auth)).status).toBe(404);
});

test('a new code replaces the old one, but not within a minute', async () => {
  const { api, codes, store } = setup();
  await api.post('/auth/register').send(signup);
  expect((await api.post('/auth/resend').send({ email: person.email })).status).toBe(202);
  expect(codes).toHaveLength(1);
  await store.update('1', { codeExpires: new Date(Date.now() + 5 * 60_000) });
  await api.post('/auth/resend').send({ email: person.email });
  expect(codes).toHaveLength(2);
  expect((await api.post('/auth/verify').send({ ...person, code: codes[1] })).status).toBe(200);
});

test('password reset works once, signs out old sessions and hides unknown addresses', async () => {
  const { api, codes, token } = await member();
  const known = await api.post('/auth/forgot').send({ email: person.email });
  const unknown = await api.post('/auth/forgot').send({ email: 'nobody@example.com' });
  expect(known.body).toEqual(unknown.body);
  expect(codes).toHaveLength(2);
  const reset = { email: person.email, code: codes[1], newPassword: 'fresh-password-3' };
  expect(codes[1]).toMatch(/^\d{8}$/);
  expect((await api.post('/auth/reset').send(reset)).status).toBe(200);
  expect((await api.post('/auth/reset').send(reset)).status).toBe(400);
  expect((await api.get('/auth/me').set(bearer(token))).status).toBe(401);
  expect((await api.post('/auth/login').send({ ...person, password: 'fresh-password-3' })).status).toBe(200);
});

test('a reset code stops working after five wrong tries', async () => {
  const { api, codes } = await member();
  await api.post('/auth/forgot').send({ email: person.email });
  const send = (code) => api.post('/auth/reset').send({ email: person.email, code, newPassword: 'fresh-password-3' });
  const wrong = codes[1] === '00000000' ? '11111111' : '00000000';
  for (let i = 0; i < 5; i += 1) await send(wrong);
  expect((await send(codes[1])).status).toBe(400);
});

test('sessions renew for up to 12 hours, and can all be ended', async () => {
  const { api, token } = await member();
  const config = loadConfig({ NODE_ENV: 'test' });
  const old = jwt.sign({ sub: '1', v: 0, since: Date.now() - 13 * 3_600_000 }, config.jwtSecret);
  expect((await api.post('/auth/renew').set(bearer(old))).status).toBe(401);
  const renewed = (await api.post('/auth/renew').set(bearer(token))).body.token;
  await api.post('/auth/sign-out-everywhere').set(bearer(renewed));
  expect((await api.get('/auth/me').set(bearer(renewed))).status).toBe(401);
});

test('deleting an account needs the password and removes the data', async () => {
  const { api, token, store } = await member();
  await store.saveProfile('1', { firstName: 'Ada' });
  await store.add('messages', { pair: '1:2', from: '2', to: '1', text: 'hi' });
  await store.put('reports', { from: '2', to: '1' }, { reason: 'Other', open: true });
  expect((await api.post('/auth/delete').set(bearer(token)).send({ password: 'wrong' })).status).toBe(400);
  expect((await api.post('/auth/delete').set(bearer(token)).send({ password: person.password })).status).toBe(200);
  expect(await store.findByEmail(person.email)).toBeNull();
  expect(await store.getProfile('1')).toBeNull();
  expect(await store.find('messages', { pair: '1:2' })).toHaveLength(0);
  expect((await store.find('reports', { to: '1' }))[0].open).toBe(false);
});

test('a rejected profile shows why, and blocks can be undone', async () => {
  const { api, token, store } = await member();
  await store.saveProfile('1', { firstName: 'Ada', status: 'pending' });
  await store.update('1', { role: 'moderator' });
  await api.post('/mod/profiles/1').set(bearer(token)).send({ approve: false, note: 'Photo is unclear' });
  const { profile } = (await api.get('/profile').set(bearer(token))).body;
  expect([profile.status, profile.reviewNote]).toEqual(['rejected', 'Photo is unclear']);
  await store.put('blocks', { from: '1', to: '2' }, {});
  expect((await api.get('/blocks').set(bearer(token))).body.members).toEqual([{ id: '2', firstName: 'Former member' }]);
  await api.delete('/block/2').set(bearer(token));
  expect((await api.get('/blocks').set(bearer(token))).body.members).toHaveLength(0);
});

async function couple() {
  const ctx = setup();
  const join = async (email, changes) => {
    const account = await ctx.store.create({ email, passwordHash: 'x', birthDate: new Date('1995-05-05'), verified: true });
    await ctx.store.saveProfile(account.id, {
      firstName: email[0].toUpperCase(), city: 'Lagos', bio: 'Hi', interests: ['Music'], intentions: ['Friendship'],
      dnaAnswers: [0, 0, 0, 0, 0, 0, 0, 0], hasPhoto: true, status: 'approved', ...changes,
    });
    const secret = loadConfig({ NODE_ENV: 'test' }).jwtSecret;
    return { id: account.id, auth: bearer(jwt.sign({ sub: account.id, v: 0, since: Date.now() }, secret)) };
  };
  const a = await join('a@example.com', { gender: 'Woman', meet: 'Men' });
  const b = await join('b@example.com', { gender: 'Man', meet: 'Women' });
  return { ...ctx, a, b };
}

test('discover filters by intention, age and city', async () => {
  const { api, a } = await couple();
  const count = async (query) => (await api.get(`/discover?${query}`).set(a.auth)).body.members?.length;
  expect(await count('')).toBe(1);
  expect(await count('intention=Friendship&city=lag&minAge=18&maxAge=99')).toBe(1);
  expect(await count('intention=Companionship')).toBe(0);
  expect(await count('city=Abuja')).toBe(0);
  expect(await count('minAge=60')).toBe(0);
  expect((await api.get('/discover?minAge=12').set(a.auth)).status).toBe(400);
});

test('interest shows as sent and received, then connected', async () => {
  const { api, a, b } = await couple();
  const lists = async (who) => {
    const { members, sent, received } = (await api.get('/connections').set(who.auth)).body;
    return [members.length, sent.length, received.length];
  };
  await api.post(`/interest/${b.id}`).set(a.auth).send({ liked: true });
  expect([await lists(a), await lists(b)]).toEqual([[0, 1, 0], [0, 0, 1]]);
  expect((await api.get(`/members/${b.id}`).set(a.auth)).body.member.relation).toBe('sent');
  await api.post(`/interest/${a.id}`).set(b.auth).send({ liked: true });
  expect([await lists(a), await lists(b)]).toEqual([[1, 0, 0], [1, 0, 0]]);
});

test('a hidden profile is not suggested, and a hidden city stays private', async () => {
  const { api, a, b } = await couple();
  const privacy = (hidden, hideCity) => api.put('/profile/privacy').set(b.auth).send({ hidden, hideCity });
  expect((await privacy(false, true)).body.profile.status).toBe('approved');
  const [seen] = (await api.get('/discover').set(a.auth)).body.members;
  expect([seen.city, seen.match.parts.location]).toEqual([null, 0]);
  expect((await api.get('/discover?city=Lagos').set(a.auth)).body.members).toHaveLength(0);
  await privacy(true, false);
  expect((await api.get('/discover').set(a.auth)).body.members).toHaveLength(0);
  expect((await api.get(`/members/${b.id}`).set(a.auth)).status).toBe(404);
});

test('reporting blocks at once and puts possible minors first', async () => {
  const { api, a, b, store } = await couple();
  await store.put('reports', { from: 'x', to: a.id }, { reason: 'Other', open: true });
  await api.post(`/interest/${b.id}`).set(a.auth).send({ liked: true });
  await api.post(`/interest/${a.id}`).set(b.auth).send({ liked: true });
  await api.post(`/report/${b.id}`).set(a.auth).send({ reason: 'Possible minor' });
  expect((await api.post(`/messages/${a.id}`).set(b.auth).send({ text: 'hi' })).status).toBe(404);
  await store.update(a.id, { role: 'moderator' });
  expect((await api.get('/mod/queue').set(a.auth)).body.reports[0].reason).toBe('Possible minor');
});

test('a download holds your data and nobody else\'s profile', async () => {
  const { api, a, b, store } = await couple();
  await store.add('messages', { pair: 'x', from: b.id, to: a.id, text: 'hello', at: new Date() });
  const { body } = await api.get('/profile/export').set(a.auth);
  expect([body.account.email, body.compatibilityDna.length, body.messages[0].text]).toEqual(['a@example.com', 8, 'hello']);
  expect(JSON.stringify(body)).not.toMatch(/b@example|passwordHash|codeHash/);
});

test('moderators manage members, only admins manage staff and roles', async () => {
  const { api, a, b, store } = await couple();
  await store.update(a.id, { role: 'moderator' });
  expect((await api.post(`/mod/members/${b.id}`).set(a.auth).send({ suspend: true })).body.suspended).toBe(true);
  expect((await api.get('/profile').set(b.auth)).status).toBe(401);
  await api.post(`/mod/members/${b.id}`).set(a.auth).send({ suspend: false });
  await store.update(b.id, { role: 'admin' });
  await store.put('reports', { from: 'x', to: b.id }, { reason: 'Other', open: true });
  expect((await api.post(`/mod/members/${b.id}`).set(a.auth).send({ suspend: true })).status).toBe(404);
  expect((await api.post(`/mod/reports/x/${b.id}`).set(a.auth).send({ suspend: true })).status).toBe(404);
  expect((await api.post(`/admin/members/${b.id}/role`).set(b.auth).send({ role: 'member' })).status).toBe(404);
  expect((await api.post(`/admin/members/${a.id}/role`).set(b.auth).send({ role: 'member' })).body.role).toBe('member');
  expect((await api.get('/admin/alerts').set(b.auth)).body.alerts[0].kind).toBe('Role changed');
  expect(JSON.stringify((await api.get('/mod/members').set(b.auth)).body)).not.toContain('@');
});

test('alerts need a pattern, not one mistake', () => {
  const failed = (n) => Array.from({ length: n }, () => ({ action: 'sign_in_failed', who: 'unknown', ip: '1.1.1.1', at: new Date() }));
  expect(findAlerts(failed(9))).toHaveLength(0);
  expect(findAlerts(failed(10))[0]).toMatchObject({ kind: 'Failed sign-ins', count: 10 });
});

test('anyone can sign up, and asking twice sends one email', async () => {
  const { api, codes } = setup();
  await api.post('/auth/register').send(signup);
  expect((await api.post('/auth/register').send({ ...signup, inviteCode: 'from-an-old-page' })).status).toBe(202);
  expect(codes).toHaveLength(1);
  expect((await api.post('/auth/verify').send({ ...person, code: codes[0] })).status).toBe(200);
});

test('photos lose their location data', () => {
  const exif = Buffer.from('ffe1000647505331', 'hex');
  expect(cleanJpeg(Buffer.concat([jpeg.subarray(0, 2), exif, jpeg.subarray(2)]))).toEqual(jpeg);
  expect(cleanJpeg(Buffer.from('ffd8ffe1ffff', 'hex'))).toBeNull();
});

test('data we never collect is refused', async () => {
  const { api, a } = await couple();
  const body = { gender: 'Woman', interests: ['Music'], firstName: 'A', city: 'Lagos', bio: 'Hi', meet: 'Men', intentions: ['Friendship'] };
  expect((await api.put('/profile').set(a.auth).send(body)).status).toBe(200);
  for (const field of ['nationalId', 'bankAccount', 'cardNumber', 'latitude', 'longitude', 'contacts', 'phone']) {
    expect((await api.put('/profile').set(a.auth).send({ ...body, [field]: '1' })).status).toBe(400);
  }
});

const LIVE = { MONGODB_URI: 'mongodb://not-used' }; // a live site with no Brevo key
test('while email is off, people join and sign in without a code', async () => {
  const { api, codes, store } = setup(LIVE);
  expect((await api.get('/auth/options')).body).toEqual({ emailOn: false, videoOn: false });
  const res = await api.post('/auth/register').send(signup);
  expect([res.status, codes.length]).toEqual([201, 0]);
  expect((await api.get('/auth/me').set(bearer(res.body.token))).body).toMatchObject({ emailConfirmed: false, emailOn: false });
  expect((await api.post('/auth/login').send(person)).status).toBe(200);
  // An address that is taken is never handed over, whatever password is sent.
  const again = await api.post('/auth/register').send({ ...signup, password: 'someone-else-1' });
  expect([again.status, again.body.token]).toEqual([409, undefined]);
  expect((await api.post('/auth/register').send({ ...signup, email: 'kid@example.com', dateOfBirth: '2015-01-01' })).body.errorCode).toBe('UNDERAGE');
  expect((await api.post('/auth/forgot').send({ email: person.email })).body.errorCode).toBe('EMAIL_OFF');
  expect((await store.findByEmail(person.email)).emailUnconfirmed).toBe(true);
});

test('people already waiting for a code can sign in while email is off', async () => {
  const { api, restart } = setup();
  await api.post('/auth/register').send(signup);
  expect((await api.post('/auth/login').send(person)).status).toBe(401);
  const live = restart(LIVE);
  expect((await live.post('/auth/login').send({ ...person, password: 'wrong' })).status).toBe(401);
  expect((await live.post('/auth/login').send(person)).status).toBe(200);
});

test('once email is on, codes are needed again and earlier members can confirm', async () => {
  const { api, codes, restart } = setup(LIVE);
  const { token } = (await api.post('/auth/register').send(signup)).body;
  const live = restart({ ...LIVE, BREVO_API_KEY: 'key', EMAIL_FROM: 'hello@example.com' });
  expect((await live.post('/auth/register').send({ ...signup, email: 'new@example.com' })).body.token).toBeUndefined();
  expect((await live.post('/auth/login').send({ ...person, email: 'new@example.com' })).status).toBe(401);
  expect((await live.get('/auth/me').set(bearer(token))).body).toMatchObject({ emailConfirmed: false, emailOn: true });
  await live.post('/auth/confirm/send').set(bearer(token));
  const wrong = codes.at(-1) === '000000' ? '111111' : '000000';
  expect((await live.post('/auth/confirm').set(bearer(token)).send({ code: wrong })).status).toBe(400);
  expect((await live.post('/auth/confirm').set(bearer(token)).send({ code: codes.at(-1) })).status).toBe(200);
  expect((await live.get('/auth/me').set(bearer(token))).body.emailConfirmed).toBe(true);
});

test('email settings', async () => {
  const live = { NODE_ENV: 'production', MONGODB_URI: 'mongodb://x', JWT_SECRET: 'x'.repeat(32) };
  expect(loadConfig(live).emailOn).toBe(false);
  expect(loadConfig({ ...live, BREVO_API_KEY: '', EMAIL_FROM: '', RESEND_API_KEY: 'old' }).emailOn).toBe(false);
  expect(() => loadConfig({ ...live, BREVO_API_KEY: 'key' })).toThrow('EMAIL_FROM');
  expect(loadConfig({ ...live, BREVO_API_KEY: 'key', EMAIL_FROM: 'a@b.co' }).emailOn).toBe(true);
  expect(readSender('HeartLink <hello@example.com>')).toEqual({ name: 'HeartLink', email: 'hello@example.com' });
  expect(readSender('hello@example.com')).toEqual({ name: 'HeartLink', email: 'hello@example.com' });
  await expect(createMailer(loadConfig(live))('a@b.co', '123456')).rejects.toThrow('Email is off');
});

const HOUR = 3_600_000;
const inHours = (n) => new Date(Date.now() + n * HOUR).toISOString();
async function planned() {
  const ctx = await couple();
  const { api, a, b } = ctx;
  const plan = { with: b.id, place: 'Cafe One, Ikeja', contact: 'Mum', showName: true, meetAt: inHours(2), homeBy: inHours(5), zone: 'Africa/Lagos' };
  const create = (changes) => api.post('/plans').set(a.auth).send({ ...plan, ...changes });
  const early = (await create()).status;
  await api.post(`/interest/${b.id}`).set(a.auth).send({ liked: true });
  await api.post(`/interest/${a.id}`).set(b.auth).send({ liked: true });
  return { ...ctx, plan, create, early, shared: (token) => api.get(`/plans/shared/${token}`) };
}

test('a meeting plan needs a connection and sensible times', async () => {
  const { create, early } = await planned();
  expect(early).toBe(400);
  expect((await create({ homeBy: inHours(1) })).status).toBe(400);
  expect((await create({ homeBy: inHours(27) })).status).toBe(400);
  expect((await create({ meetAt: inHours(-3), homeBy: inHours(-1) })).status).toBe(400);
  expect((await create({ meetAt: inHours(24 * 91), homeBy: inHours(24 * 91 + 2) })).status).toBe(400);
  expect((await create({ zone: 'Mars/Base' })).status).toBe(400);
  expect((await create({ phone: '0800' })).status).toBe(400);
  for (let i = 0; i < 5; i += 1) expect((await create()).status).toBe(201);
  expect((await create()).status).toBe(400);
});

test('a trusted contact follows the plan by its link and sees nothing more', async () => {
  const { api, a, create, shared, plan } = await planned();
  const { id, token } = (await create()).body.plan;
  expect(token).toMatch(/^[\w-]{43}$/);
  const res = await shared(token);
  expect(res.headers['cache-control']).toBe('no-store');
  expect(res.body.plan).toEqual({ firstName: 'A', meeting: 'B', place: plan.place, contact: 'Mum', meetAt: plan.meetAt, homeBy: plan.homeBy,
    zone: 'Africa/Lagos', arrivedAt: null, homeAt: null, state: 'planned' });
  expect((await shared(`${token.slice(0, -1)}!`)).status).toBe(404);
  const step = async (name) => { await api.post(`/plans/${id}/check-in`).set(a.auth).send({ step: name }); return (await shared(token)).body.plan.state; };
  expect([await step('arrived'), await step('home'), await step('not-home'), await step('planned')]).toEqual(['arrived', 'home', 'arrived', 'planned']);
  const rest = { ...plan, with: undefined };
  await api.put(`/plans/${id}`).set(a.auth).send({ ...rest, showName: false, place: 'Cafe Two' });
  expect((await shared(token)).body.plan).toMatchObject({ place: 'Cafe Two', meeting: null });
  await api.delete(`/plans/${id}`).set(a.auth);
  expect((await shared(token)).status).toBe(404);
});

test('only the person who made a plan can see or change it', async () => {
  const { api, a, b, create, plan } = await planned();
  const { id } = (await create()).body.plan;
  const rest = { ...plan, with: undefined };
  expect((await api.get('/plans').set(b.auth)).body.plans).toHaveLength(0);
  expect((await api.put(`/plans/${id}`).set(b.auth).send(rest)).status).toBe(404);
  expect((await api.post(`/plans/${id}/check-in`).set(b.auth).send({ step: 'home' })).status).toBe(404);
  expect((await api.delete(`/plans/${id}`).set(b.auth)).status).toBe(404);
  const mine = (await api.get('/profile/export').set(a.auth)).body.meetingPlans;
  expect([mine.length, mine[0].place, mine[0].token]).toEqual([1, plan.place, undefined]);
  expect((await api.get('/profile/export').set(b.auth)).body.meetingPlans).toHaveLength(0);
});

test('a late plan says so, outlives a block or the other account, and expires', async () => {
  const { api, a, b, create, shared, store } = await planned();
  const { id, token } = (await create()).body.plan;
  await store.put('plans', { planId: id }, { meetAt: new Date(Date.now() - 3 * HOUR), homeBy: new Date(Date.now() - HOUR) });
  expect((await shared(token)).body.plan.state).toBe('late');
  await api.post(`/block/${b.id}`).set(a.auth);
  await store.deleteAccount(b.id);
  expect((await shared(token)).body.plan).toMatchObject({ state: 'late', meeting: 'B' });
  await api.post(`/plans/${id}/check-in`).set(a.auth).send({ step: 'home' });
  const [row] = await store.find('plans', { planId: id });
  expect(row.expires - row.homeAt).toBe(24 * HOUR);
  await store.put('plans', { planId: id }, { expires: new Date(Date.now() - 1) });
  expect((await shared(token)).status).toBe(404);
  await create();
  await store.deleteAccount(a.id);
  expect(await store.find('plans', { owner: a.id })).toHaveLength(0);
});

test('cities are found however people write them, and distance is scored in steps', () => {
  expect(locate('lagos nigeria')).toBe(locate('Lagos'));
  expect(locate('Lagos, Portugal').country).toBe('PT');
  expect(locate('Some estate, Lagos')).toBe(locate('Lagos'));
  expect([locate('London, Ontario').country, locate('Port-Harcourt').name, locate('Nowhere at all')]).toEqual(['CA', 'Port Harcourt', null]);
  const from = (city) => closeness('Lagos', city);
  expect(['Lagos, Nigeria', 'Ikeja, Lagos', 'Ibadan', 'Benin City', 'Abuja', 'London'].map(from)).toEqual([100, 100, 60, 40, 0, 0]);
  expect([closeness('My village', 'my  Village'), closeness('My village', 'Lagos')]).toEqual([100, 0]);
  expect(suggest('lag')[0]).toBe('Lagos, Nigeria');
  expect(suggest('l')).toEqual([]);
});

test('nearby cities raise the score, unless either city is hidden', async () => {
  const { api, a, b, store } = await couple();
  await store.saveProfile(b.id, { city: 'Ibadan, Nigeria' });
  const location = async () => (await api.get('/discover').set(a.auth)).body.members[0].match.parts.location;
  expect(await location()).toBe(60);
  expect((await api.get('/discover?city=ibadan').set(a.auth)).body.members).toHaveLength(1);
  await store.saveProfile(a.id, { hideCity: true });
  expect(await location()).toBe(0);
  await store.saveProfile(a.id, { hideCity: false });
  await store.saveProfile(b.id, { hideCity: true });
  expect(await location()).toBe(0);
  expect((await api.get('/discover?city=ibadan').set(a.auth)).body.members).toHaveLength(0);
});

async function dating() {
  const ctx = await planned();
  const { api, a, b } = ctx;
  const invite = (changes) => api.post('/dates').set(a.auth).send({ with: b.id, activity: 'coffee', startAt: inHours(3), ...changes });
  const act = (who, id, path, body) => api.post(`/dates/${id}/${path}`).set(who.auth).send(body);
  const seen = async (who) => (await api.get('/dates').set(who.auth)).body.dates;
  return { ...ctx, invite, act, seen };
}

test('a virtual date needs a connection, a known activity and a time to come', async () => {
  const { api, a, b, invite } = await dating();
  expect((await invite({ activity: 'dancing' })).status).toBe(400);
  expect((await invite({ startAt: inHours(-1) })).status).toBe(400);
  expect((await invite({ startAt: inHours(24 * 91) })).status).toBe(400);
  expect((await invite({ with: a.id })).status).toBe(400);
  for (let i = 0; i < 3; i += 1) expect((await invite()).status).toBe(201);
  expect((await invite()).status).toBe(400);
  await api.post(`/interest/${a.id}`).set(b.auth).send({ liked: false });
  expect((await invite()).body.message).toMatch('connected');
});

test('only the invited person answers, and a new time needs a new answer', async () => {
  const { api, a, b, invite, act, seen } = await dating();
  const { id } = (await invite()).body.date;
  const badge = async (who) => (await api.get('/connections').set(who.auth)).body.members[0].invitations;
  expect([await badge(a), await badge(b)]).toEqual([0, 1]);
  expect((await act(a, id, 'answer', { accept: true, version: 1 })).status).toBe(400);
  // Both at once: B accepts what they saw, after A has already moved it.
  await api.put(`/dates/${id}`).set(a.auth).send({ activity: 'games', startAt: inHours(5), version: 1 });
  expect((await act(b, id, 'answer', { accept: true, version: 1 })).body.errorCode).toBe('DATE_CHANGED');
  expect((await act(b, id, 'answer', { accept: true, version: 2 })).body.date).toMatchObject({ state: 'accepted', activity: 'games', byMe: true });
  expect(await badge(b)).toBe(0);
  await api.put(`/dates/${id}`).set(b.auth).send({ activity: 'games', startAt: inHours(6), version: 3 });
  expect((await seen(a))[0]).toMatchObject({ state: 'invited', byMe: false, person: { firstName: 'B' } });
  expect(await badge(a)).toBe(1);
  expect((await act(a, id, 'answer', { accept: false, version: 4 })).body.date.state).toBe('declined');
  expect((await act(a, id, 'cancel', { version: 5 })).status).toBe(400);
});

test('a date is live only for its length, then it is over', async () => {
  const { b, invite, act, seen, store } = await dating();
  const { id } = (await invite()).body.date;
  const at = async (minutesAgo) => {
    await store.setMany('dates', { dateId: id }, { startAt: new Date(Date.now() - minutesAgo * 60_000) });
    return (await seen(b))[0].state;
  };
  expect(await at(1)).toBe('missed');
  expect((await act(b, id, 'answer', { accept: true, version: 1 })).status).toBe(400);
  await store.setMany('dates', { dateId: id }, { status: 'accepted' });
  expect([await at(-1), await at(1), await at(16)]).toEqual(['accepted', 'live', 'past']);
  await store.setMany('dates', { dateId: id }, { expires: new Date(Date.now() - 1) });
  expect(await seen(b)).toHaveLength(0);
});

test('dates stay between the two people, and end with a block or a deleted account', async () => {
  const { api, a, b, codes, invite, act, seen, store } = await dating();
  const { id } = (await invite()).body.date;
  const other = { ...person, email: 'other@example.com' };
  await api.post('/auth/register').send({ ...signup, ...other });
  const { token } = (await api.post('/auth/verify').send({ ...other, code: codes.at(-1) })).body;
  const stranger = { auth: bearer(token) };
  expect(await seen(stranger)).toHaveLength(0);
  expect((await act(stranger, id, 'cancel', { version: 1 })).status).toBe(404);
  expect((await api.get('/profile/export').set(b.auth)).body.virtualDates).toHaveLength(1);
  await api.post(`/block/${b.id}`).set(a.auth);
  expect([...await seen(a), ...await seen(b)]).toHaveLength(0);
  expect((await act(b, id, 'answer', { accept: true, version: 1 })).status).toBe(404);
  await store.deleteAccount(b.id);
  expect(await store.find('dates', {})).toHaveLength(0);
});

// An agreed date that is open for a video call now.
async function calling() {
  const ctx = await dating();
  const { api, a, b, invite, act, store } = ctx;
  const { id } = (await invite({ activity: 'video' })).body.date;
  const call = (who, path, body) => api.post(`/calls/${id}/${path}`).set(who.auth).send(body);
  const agree = async () => {
    await act(b, id, 'answer', { accept: true, version: 1 });
    await store.setMany('dates', { dateId: id }, { startAt: new Date(Date.now() - 60_000) });
  };
  const enter = async (who) => (await call(who, 'join')).body.session;
  return { ...ctx, id, call, agree, enter, a, b };
}
const note = (type, to) => ({ id: 'one', for: to, type, sdp: 'v=0' });

test('a call opens only for an agreed date, from 5 minutes before until its end', async () => {
  const { b, id, call, agree, store } = await calling();
  await store.setMany('dates', { dateId: id }, { startAt: new Date(Date.now() + 60_000) });
  expect((await call(b, 'join')).body.errorCode).toBe('CALL_OVER'); // invited, not accepted
  await agree();
  const at = async (minutes) => {
    await store.setMany('dates', { dateId: id }, { startAt: new Date(Date.now() + minutes * 60_000) });
    const { status, body } = await call(b, 'join');
    return body.errorCode ?? status;
  };
  expect([await at(6), await at(4), await at(-29), await at(-31)]).toEqual(['CALL_EARLY', 200, 200, 'CALL_OVER']);
});

test('two people are introduced, and each can see when the other is there', async () => {
  const { a, b, call, agree, enter, seen, store } = await calling();
  await agree();
  expect((await seen(b))[0].call).toEqual({ waiting: false });
  const first = (await call(a, 'join')).body;
  expect(first).toMatchObject({ starts: true, relayOnly: false, iceServers: [] });
  expect((await seen(b))[0].call).toEqual({ waiting: true });
  expect((await call(a, 'sync', { session: first.session })).body.partner).toBeNull();
  const second = await enter(b);
  await call(a, 'sync', { session: first.session, signal: note('offer', second) });
  expect((await call(b, 'sync', { session: second })).body.partner).toEqual({ session: first.session, signal: note('offer', second) });
  expect((await call(b, 'sync', { session: second, signal: { ...note('offer', 'x'), sdp: 'x'.repeat(24_001) } })).status).toBe(400);
  // Joining again elsewhere replaces the first place.
  const moved = await enter(a);
  expect((await call(a, 'sync', { session: first.session })).body.errorCode).toBe('CALL_MOVED');
  expect((await call(b, 'sync', { session: second })).body.partner).toEqual({ session: moved, signal: null });
  await store.setMany('calls', { session: moved }, { seenAt: new Date(Date.now() - 16_000) });
  expect((await call(b, 'sync', { session: second })).body.partner).toBeNull();
  await call(b, 'leave', { session: second });
  expect((await call(a, 'sync', { session: moved })).body.partner).toBeNull();
});

test('a stranger cannot join, and a block or cancelled date ends the call', async () => {
  const { api, a, b, id, codes, call, agree, enter, act, store } = await calling();
  await agree();
  const other = { ...person, email: 'other@example.com' };
  await api.post('/auth/register').send({ ...signup, ...other });
  const { token } = (await api.post('/auth/verify').send({ ...other, code: codes.at(-1) })).body;
  expect((await call({ auth: bearer(token) }, 'join')).status).toBe(404);
  const session = await enter(a);
  await enter(b);
  await act(b, id, 'cancel', { version: 2 });
  expect((await call(a, 'sync', { session })).body.errorCode).toBe('CALL_OVER');
  await store.setMany('dates', { dateId: id }, { status: 'accepted' });
  await api.post(`/report/${a.id}`).set(b.auth).send({ reason: 'Harassment' });
  expect((await call(a, 'sync', { session })).status).toBe(404);
  await call(a, 'leave', { session });
  await store.deleteAccount(b.id);
  expect(await store.find('calls', {})).toHaveLength(0);
});

test('video calls need the relay on the live site, and never fall back to a direct call', async () => {
  const live = { NODE_ENV: 'production', MONGODB_URI: 'mongodb://x', JWT_SECRET: 'x'.repeat(32) };
  expect(loadConfig(live).videoOn).toBe(false);
  expect(loadConfig({ ...live, TURN_KEY_ID: 'key', TURN_KEY_SECRET: '' }).videoOn).toBe(false);
  const config = loadConfig({ ...live, TURN_KEY_ID: 'key', TURN_KEY_SECRET: 'secret' });
  expect([config.videoOn, config.callRelay]).toEqual([true, true]);

  const { a, id, store, agree } = await calling();
  await agree();
  const off = request(createApp({ config: { ...loadConfig({ NODE_ENV: 'test' }), videoOn: false }, store }));
  expect((await off.post(`/calls/${id}/join`).set(a.auth)).body.errorCode).toBe('VIDEO_OFF');
  expect((await off.get('/dates').set(a.auth)).body).toMatchObject({ videoOn: false, dates: [{ call: null }] });
  expect((await off.post('/dates').set(a.auth).send({ with: '2', activity: 'video', startAt: inHours(1) })).body.message).toMatch('not available');

  const real = globalThis.fetch;
  const asked = [];
  let answer = { ok: false, status: 500 };
  globalThis.fetch = async (url, options) => { asked.push([url, options]); return answer; };
  const quiet = console.error;
  console.error = () => {};
  try {
    const on = request(createApp({ config: { ...loadConfig({ NODE_ENV: 'test' }), callRelay: true, turnKeyId: 'key', turnKeySecret: 'secret' }, store }));
    expect((await on.post(`/calls/${id}/join`).set(a.auth)).body.errorCode).toBe('VIDEO_OFF');
    answer = { ok: true, json: async () => ({ iceServers: [{ urls: ['stun:stun.cloudflare.com:3478'] },
      { urls: ['turn:turn.cloudflare.com:3478?transport=udp', 'turn:turn.cloudflare.com:53?transport=udp'], username: 'u', credential: 'c' }] }) };
    expect((await on.post(`/calls/${id}/join`).set(a.auth)).body).toMatchObject({ relayOnly: true,
      iceServers: [{ urls: ['turn:turn.cloudflare.com:3478?transport=udp'], username: 'u', credential: 'c' }] });
    expect(asked[1][0]).toContain('/keys/key/credentials/generate-ice-servers');
    expect(JSON.parse(asked[1][1].body).ttl).toBeLessThanOrEqual(30 * 60);
    answer = { ok: true, json: async () => ({ iceServers: [] }) };
    await expect(createRelay(config)(100)).rejects.toThrow('no servers');
  } finally {
    globalThis.fetch = real;
    console.error = quiet;
  }
});

// Who may use each route. A new route fails this test until it is added here.
const ACCESS = {
  'auth.js /auth': { public: ['POST /register', 'POST /verify', 'POST /login', 'POST /resend', 'POST /forgot', 'POST /reset', 'GET /options'],
    member: ['GET /me', 'POST /password', 'POST /renew', 'POST /confirm', 'POST /confirm/send', 'POST /sign-out-everywhere', 'POST /delete'] },
  'profile.js /profile': { member: ['GET /', 'PUT /', 'PUT /dna', 'PUT /photo', 'PUT /privacy', 'GET /export', 'GET /cities'] },
  'dates.js /dates': { member: ['GET /', 'POST /', 'PUT /:id', 'POST /:id/answer', 'POST /:id/cancel'] },
  'social.js ': { member: ['GET /discover', 'GET /members/:id', 'POST /interest/:id', 'GET /connections', 'GET /messages/:id', 'POST /messages/:id',
    'POST /block/:id', 'GET /blocks', 'DELETE /block/:id', 'POST /report/:id', 'GET /photo/:id'] },
  'social.js /mod': { moderator: ['GET /queue', 'POST /profiles/:id', 'POST /reports/:from/:to', 'GET /members', 'POST /members/:id'] },
  'calls.js /calls': { member: ['POST /:id/join', 'POST /:id/sync', 'POST /:id/leave'] },
  'plans.js /plans': { public: ['GET /shared/:token'], member: ['GET /', 'POST /', 'PUT /:id', 'POST /:id/check-in', 'DELETE /:id'] },
  'admin.js /admin': { admin: ['GET /audit', 'GET /alerts', 'POST /members/:id/role'] },
};
test('every route checks the role', async () => {
  const { api, a, store } = await couple();
  const listed = Object.entries(ACCESS).flatMap(([key, levels]) => Object.values(levels).flat().map((r) => `${key.split(' ')[0]} ${r}`));
  const written = ['auth.js', 'profile.js', 'social.js', 'plans.js', 'dates.js', 'calls.js', 'admin.js'].flatMap((file) =>
    [...readFileSync(new URL(`../src/${file}`, import.meta.url), 'utf8').matchAll(/router\.(get|post|put|delete)\('([^']+)'/g)]
      .map(([, verb, path]) => `${file} ${verb.toUpperCase()} ${path}`));
  expect(listed.sort()).toEqual(written.sort());

  const rank = ['member', 'moderator', 'admin'];
  for (const [key, levels] of Object.entries(ACCESS)) {
    for (const [level, routes] of Object.entries(levels)) {
      if (level === 'public') continue;
      for (const route of routes) {
        const [verb, path] = route.split(' ');
        const url = key.split(' ')[1] + path.replace(/:\w+/g, 'none');
        const call = (auth = {}) => api[verb.toLowerCase()](url).set(auth);
        expect([url, (await call()).status]).toEqual([url, 401]);
        for (const role of rank.slice(0, rank.indexOf(level))) {
          await store.update(a.id, { role });
          expect([url, role, (await call(a.auth)).status]).toEqual([url, role, 404]);
        }
      }
    }
  }
});
