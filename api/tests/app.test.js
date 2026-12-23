import request from 'supertest';
import { createApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';

const app = createApp(loadConfig({ NODE_ENV: 'test' }));

test('health check responds', async () => {
  const res = await request(app).get('/health');
  expect(res.status).toBe(200);
  expect(res.body).toEqual({ status: 'ok' });
});

test('unknown route gives the standard error shape', async () => {
  const res = await request(app).get('/nope');
  expect(res.status).toBe(404);
  expect(res.body.errorCode).toBe('NOT_FOUND');
});

test('broken JSON is rejected', async () => {
  const res = await request(app).post('/x').set('Content-Type', 'application/json').send('{');
  expect(res.status).toBe(400);
});

test('a bad setting stops startup', () => {
  expect(() => loadConfig({ PORT: 'abc' })).toThrow('PORT');
});
