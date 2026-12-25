// For tests and local development only: data is lost on restart.
export function memoryStore() {
  const accounts = new Map();
  const audits = [];
  let next = 1;
  const profiles = new Map();
  const photos = new Map();
  return {
    getProfile: async (userId) => profiles.get(userId) ?? null,
    saveProfile: async (userId, changes) => {
      profiles.set(userId, { ...profiles.get(userId), ...changes });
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
    audit: async (entry) => { audits.push({ ...entry, at: new Date() }); },
    listAudits: async () => audits.slice(-100).reverse(),
  };
}
