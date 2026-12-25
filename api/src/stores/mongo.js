import mongoose from 'mongoose';

const Account = mongoose.model('Account', new mongoose.Schema({
  email: { type: String, required: true, unique: true },
  passwordHash: String,
  birthDate: Date,
  role: { type: String, enum: ['member', 'moderator', 'admin'], default: 'member' },
  verified: { type: Boolean, default: false },
  tokenVersion: { type: Number, default: 0 },
  failures: { type: Number, default: 0 },
  lockedUntil: Date,
  codeHash: String,
  codeExpires: Date,
  codeAttempts: { type: Number, default: 0 },
}, { timestamps: true }));

const Audit = mongoose.model('Audit', new mongoose.Schema({
  who: String, action: String, ip: String, at: { type: Date, default: Date.now },
}));

const Profile = mongoose.model('Profile', new mongoose.Schema({
  userId: { type: String, required: true, unique: true },
  firstName: String, city: String, bio: String, meet: String, intentions: [String],
  dnaAnswers: [Number], hasPhoto: Boolean, status: String,
}, { timestamps: true }));

const Photo = mongoose.model('Photo', new mongoose.Schema({
  userId: { type: String, required: true, unique: true }, data: Buffer,
}, { timestamps: true }));

const plain = (doc) => (doc ? { ...doc, id: String(doc._id) } : null);

export async function mongoStore(uri) {
  await mongoose.connect(uri);
  await Promise.all([Account.init(), Profile.init(), Photo.init()]); // creates the unique indexes
  const upsert = { upsert: true, returnDocument: 'after' };
  return {
    getProfile: async (userId) => Profile.findOne({ userId }).lean(),
    saveProfile: async (userId, changes) => Profile.findOneAndUpdate({ userId }, changes, upsert).lean(),
    savePhoto: async (userId, data) => { await Photo.findOneAndUpdate({ userId }, { data }, upsert); },
    findByEmail: async (email) => plain(await Account.findOne({ email }).lean()),
    findById: async (id) => (mongoose.isValidObjectId(id) ? plain(await Account.findById(id).lean()) : null),
    create: async (data) => plain((await Account.create(data)).toObject()),
    update: async (id, changes) => plain(await Account.findByIdAndUpdate(id, changes, { returnDocument: 'after' }).lean()),
    increment: async (id, field) => (await Account.findByIdAndUpdate(id, { $inc: { [field]: 1 } }, { returnDocument: 'after' }).lean())[field],
    audit: async (entry) => { await Audit.create(entry); },
    listAudits: async () => Audit.find({}, { _id: 0, __v: 0 }).sort({ at: -1 }).limit(100).lean(),
    close: () => mongoose.disconnect(),
  };
}
