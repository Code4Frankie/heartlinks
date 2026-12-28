import mongoose from 'mongoose';

const Account = mongoose.model('Account', new mongoose.Schema({
  email: { type: String, required: true, unique: true },
  passwordHash: String,
  birthDate: Date,
  role: { type: String, enum: ['member', 'moderator', 'admin'], default: 'member' },
  verified: { type: Boolean, default: false },
  emailUnconfirmed: Boolean,
  tokenVersion: { type: Number, default: 0 },
  failures: { type: Number, default: 0 },
  lockedUntil: Date,
  suspended: Boolean,
  codeHash: String,
  codeExpires: Date,
  codeAttempts: { type: Number, default: 0 },
}, { timestamps: true }));

const Audit = mongoose.model('Audit', new mongoose.Schema({
  who: String, action: String, ip: String, at: { type: Date, default: Date.now },
}));

const Profile = mongoose.model('Profile', new mongoose.Schema({
  userId: { type: String, required: true, unique: true },
  firstName: String, gender: String, interests: [String], city: String, bio: String, meet: String, intentions: [String],
  dnaAnswers: [Number], hasPhoto: Boolean, status: String, reviewNote: String,
  hidden: Boolean, hideCity: Boolean,
}, { timestamps: true }));

const Photo = mongoose.model('Photo', new mongoose.Schema({
  userId: { type: String, required: true, unique: true }, data: Buffer,
}, { timestamps: true }));

const table = (name, fields, ...indexes) => {
  const schema = new mongoose.Schema(fields, { versionKey: false });
  indexes.forEach((index) => schema.index(...[index].flat()));
  return mongoose.model(name, schema);
};
const tables = {
  interests: table('Interest', { from: String, to: String, liked: Boolean }, { from: 1, to: 1 }),
  blocks: table('Block', { from: String, to: String }, { from: 1, to: 1 }),
  reports: table('Report', { from: String, to: String, reason: String, open: Boolean }, { open: 1 }),
  messages: table('Message', { pair: String, from: String, to: String, text: String, read: Boolean, at: Date }, { pair: 1, at: 1 }),
  dates: table('Date', { dateId: String, from: String, to: String, activity: String, startAt: Date, status: String, lastBy: String, version: Number, expires: Date },
    { from: 1 }, { to: 1 }, { dateId: 1 }, [{ expires: 1 }, { expireAfterSeconds: 0 }]),
  // Who is in a video call now. Gone when they leave, or when the date ends.
  calls: table('Call', { dateId: String, from: String, to: String, session: String, signal: Object, seenAt: Date, expires: Date },
    [{ dateId: 1, from: 1 }, { unique: true }], [{ expires: 1 }, { expireAfterSeconds: 0 }]),
  // MongoDB deletes a plan by itself once `expires` has passed.
  plans: table('Plan', { planId: String, owner: String, with: String, withName: String, token: String, place: String, contact: String, showName: Boolean,
    meetAt: Date, homeBy: Date, zone: String, arrivedAt: Date, homeAt: Date, expires: Date },
  { owner: 1 }, { token: 1 }, [{ expires: 1 }, { expireAfterSeconds: 0 }]),
};

const plain = (doc) => (doc ? { ...doc, id: String(doc._id) } : null);

export async function mongoStore(uri) {
  await mongoose.connect(uri);
  await Promise.all([Account.init(), Profile.init(), Photo.init()]); // creates the unique indexes
  const upsert = { upsert: true, returnDocument: 'after' };
  return {
    add: async (name, row) => { await tables[name].create(row); },
    find: async (name, query) => tables[name].find(query).sort({ _id: 1 }).lean(),
    put: async (name, key, changes) => { await tables[name].updateOne(key, { $set: { ...key, ...changes } }, { upsert: true }); },
    setMany: async (name, query, changes) => (await tables[name].updateMany(query, { $set: changes })).matchedCount, // how many changed
    remove: async (name, query) => { await tables[name].deleteMany(query); },
    // Reports about the member stay on file, closed, as a safety record.
    deleteAccount: async (id) => {
      const either = { $or: [{ from: id }, { to: id }] };
      await Promise.all([
        Profile.deleteOne({ userId: id }), Photo.deleteOne({ userId: id }),
        ...['interests', 'blocks', 'messages', 'dates', 'calls'].map((name) => tables[name].deleteMany(either)),
        tables.plans.deleteMany({ owner: id }),
        tables.reports.updateMany({ to: id }, { $set: { open: false } }),
      ]);
      await Account.findByIdAndDelete(id); // last, so a failed attempt can be repeated
    },
    listProfiles: async (status) => Profile.find({ status }).lean(),
    getPhoto: async (userId) => {
      const photo = await Photo.findOne({ userId });
      return photo ? Buffer.from(photo.data) : null;
    },
    getProfile: async (userId) => Profile.findOne({ userId }).lean(),
    saveProfile: async (userId, changes) => Profile.findOneAndUpdate({ userId }, changes, upsert).lean(),
    savePhoto: async (userId, data) => { await Photo.findOneAndUpdate({ userId }, { data }, upsert); },
    findByEmail: async (email) => plain(await Account.findOne({ email }).lean()),
    findById: async (id) => (mongoose.isValidObjectId(id) ? plain(await Account.findById(id).lean()) : null),
    create: async (data) => plain((await Account.create(data)).toObject()),
    update: async (id, changes) => plain(await Account.findByIdAndUpdate(id, changes, { returnDocument: 'after' }).lean()),
    increment: async (id, field) => (await Account.findByIdAndUpdate(id, { $inc: { [field]: 1 } }, { returnDocument: 'after' }).lean())[field],
    listAccounts: async () => (await Account.find().sort({ _id: -1 }).limit(500).lean()).map(plain),
    auditsSince: async (date) => Audit.find({ at: { $gte: date } }).sort({ at: 1 }).lean(),
    audit: async (entry) => { await Audit.create(entry); },
    listAudits: async () => Audit.find({}, { _id: 0, __v: 0 }).sort({ at: -1 }).limit(100).lean(),
    close: () => mongoose.disconnect(),
  };
}
