// Usage: npm run set-role -- person@example.com admin
import { loadConfig } from '../config.js';
import { mongoStore } from '../stores/mongo.js';

const [email, role] = process.argv.slice(2);
const { mongoUri } = loadConfig();
if (!mongoUri || !['member', 'moderator', 'admin'].includes(role)) throw new Error('Set MONGODB_URI and give an email and a role.');
const store = await mongoStore(mongoUri);
const account = await store.findByEmail(email?.toLowerCase());
if (account) {
  await store.update(account.id, { role });
  await store.audit({ who: account.id, action: `role_set_${role}`, ip: 'script' });
}
console.log(account ? 'Role updated.' : 'No such account.');
await store.close();
