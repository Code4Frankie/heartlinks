import request from 'supertest';
import { createApp } from '../src/app.js';
import { isAdult } from '../src/auth.js';
import { loadConfig } from '../src/config.js';
import { memoryStore } from '../src/stores/memory.js';

const person = { email: 'ada@example.com', password: 'long-password-1' };
const signup = { ...person, dateOfBirth: '1995-05-05', inviteCode: 'DEV-INVITE', acceptTerms: true };

function setup() {
  const store = memoryStore();
  const codes = [];
  const app = createApp({ config: loadConfig({ NODE_ENV: 'test' }), store, sendCode: async (_to, code) => { codes.push(code); } });
  return { store, codes, api: request(app) };
}
async function member() {
  const ctx = setup();
  await ctx.api.post('/auth/register').send(signup);
  const res = await ctx.api.post('/auth/verify').send({ ...person, code: ctx.codes[0] });
  return { ...ctx, token: res.body.token };
}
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
  expect((await photo(Buffer.from([0xff, 0xd8, 0xff, 0xe0]))).body.profile.hasPhoto).toBe(true);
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
