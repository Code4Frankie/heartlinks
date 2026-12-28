// For tests and local development only: data is lost on restart.
export function memoryStore() {
  const accounts = new Map();
  const audits = [];
  let next = 1;
  const profiles = new Map();
  const photos = new Map();
  const tables = {};
  const rows = (name) => (tables[name] ??= []);
  const match = (query) => (row) => Object.entries(query).every(([k, v]) => row[k] === v);
  return {
    add: async (name, row) => { rows(name).push({ ...row }); },
    find: async (name, query) => rows(name).filter(match(query)),
    put: async (name, key, changes) => {
      const row = rows(name).find(match(key));
      if (row) Object.assign(row, changes);
      else rows(name).push({ ...key, ...changes });
    },
    setMany: async (name, query, changes) => rows(name).filter(match(query)).map((r) => Object.assign(r, changes)).length, // how many changed
    remove: async (name, query) => { tables[name] = rows(name).filter((row) => !match(query)(row)); },
    // Reports about the member stay on file, closed, as a safety record.
    deleteAccount: async (id) => {
      profiles.delete(id);
      photos.delete(id);
      for (const name of ['interests', 'blocks', 'messages', 'dates', 'calls']) tables[name] = rows(name).filter((r) => r.from !== id && r.to !== id);
      tables.plans = rows('plans').filter((r) => r.owner !== id);
      rows('reports').filter((r) => r.to === id).forEach((r) => { r.open = false; });
      accounts.delete(id);
    },
    listProfiles: async (status) => [...profiles].filter(([, p]) => p.status === status).map(([userId, p]) => ({ ...p, userId })),
    getPhoto: async (userId) => photos.get(userId) ?? null,
    getProfile: async (userId) => profiles.get(userId) ?? null,
    saveProfile: async (userId, changes) => {
      profiles.set(userId, { ...profiles.get(userId), ...changes, userId });
      return profiles.get(userId);
    },
    savePhoto: async (userId, file) => { photos.set(userId, file); },
    findByEmail: async (email) => [...accounts.values()].find((a) => a.email === email) ?? null,
    findById: async (id) => accounts.get(id) ?? null,
    create: async (data) => {
      const account = { id: String(next++), role: 'member', verified: false, tokenVersion: 0, failures: 0, codeAttempts: 0, ...data };
      accounts.set(account.id, account);
      return account;
    },
    update: async (id, changes) => Object.assign(accounts.get(id), changes),
    increment: async (id, field) => ++accounts.get(id)[field],
    listAccounts: async () => [...accounts.values()].reverse().slice(0, 500),
    auditsSince: async (date) => audits.filter((a) => a.at >= date),
    audit: async (entry) => { audits.push({ ...entry, at: new Date() }); },
    listAudits: async () => audits.slice(-100).reverse(),
  };
}
