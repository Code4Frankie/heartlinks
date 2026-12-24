import { createApp } from './app.js';
import { loadConfig } from './config.js';
import { createMailer } from './mailer.js';
import { memoryStore } from './stores/memory.js';
import { mongoStore } from './stores/mongo.js';

const config = loadConfig();
const store = config.mongoUri ? await mongoStore(config.mongoUri) : memoryStore();
createApp({ config, store, sendCode: createMailer(config) })
  .listen(config.port, () => console.log(`API listening on port ${config.port}`));
