import cors from 'cors';
import express from 'express';
import helmet from 'helmet';

export function createApp(config) {
  const app = express();
  app.use(helmet());
  app.use(cors({ origin: config.corsOrigin }));
  app.use(express.json({ limit: '32kb' }));

  app.get('/health', (req, res) => res.json({ status: 'ok' }));

  app.use((req, res) => res.status(404).json({ errorCode: 'NOT_FOUND', message: 'Not found.' }));
  app.use((err, req, res, _next) => {
    const status = err.status >= 400 && err.status < 500 ? err.status : 500;
    res.status(status).json(
      status === 500
        ? { errorCode: 'SERVER_ERROR', message: 'Something went wrong. Please try again.' }
        : { errorCode: 'BAD_REQUEST', message: 'The request could not be read.' },
    );
  });
  return app;
}
