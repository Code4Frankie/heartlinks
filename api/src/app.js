import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import { adminRoutes } from './admin.js';
import { authRoutes } from './auth.js';
import { callRoutes } from './calls.js';
import { dateRoutes } from './dates.js';
import { planRoutes } from './plans.js';
import { profileRoutes } from './profile.js';
import { createRelay } from './relay.js';
import { modRoutes, socialRoutes } from './social.js';

export function createApp({ config, store, sendCode, relay = createRelay(config) }) {
  const app = express();
  app.set('trust proxy', 1); // Render sits in front of the API
  app.use(helmet());
  app.use(cors({ origin: config.corsOrigin }));
  app.use(express.json({ limit: '32kb' }));

  app.get('/health', (req, res) => res.json({ status: 'ok' }));

  app.use('/auth', authRoutes({ config, store, sendCode }));
  app.use('/profile', profileRoutes({ config, store }));
  app.use('/admin', adminRoutes({ config, store }));
  app.use('/dates', dateRoutes({ config, store }));
  app.use('/calls', callRoutes({ config, store, relay }));
  app.use('/plans', planRoutes({ config, store }));

  app.use('/mod', modRoutes({ config, store }));
  app.use(socialRoutes({ config, store }));

  app.use((req, res) => res.status(404).json({ errorCode: 'NOT_FOUND', message: 'Not found.' }));
  app.use((err, req, res, _next) => {
    const status = err.status >= 400 && err.status < 500 ? err.status : 500;
    if (status === 500) console.error(err.name);
    res.status(status).json(
      status === 500
        ? { errorCode: 'SERVER_ERROR', message: 'Something went wrong. Please try again.' }
        : { errorCode: 'BAD_REQUEST', message: 'The request could not be read.' },
    );
  });
  return app;
}
