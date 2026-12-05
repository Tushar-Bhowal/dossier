import { MongoClient, type Db } from 'mongodb';

// Cached across invocations at module scope so Fluid Compute reuse avoids a reconnect per
// request. A single promise (not a resolved client) so concurrent cold-start callers await the
// same in-flight connection instead of racing to open several.
let clientPromise: Promise<MongoClient> | null = null;

function getClientPromise(): Promise<MongoClient> {
  if (!clientPromise) {
    const uri = process.env.MONGODB_URI;
    if (!uri) {
      throw new Error('MONGODB_URI is required (see .env.example)');
    }
    clientPromise = new MongoClient(uri, {
      serverSelectionTimeoutMS: 8000,
      connectTimeoutMS: 8000,
      socketTimeoutMS: 20000,
    })
      .connect()
      // A failed connection attempt (e.g. an Atlas M0 cluster still waking from auto-pause)
      // must not stay cached as a rejected promise — every later request would otherwise fail
      // immediately forever. Clear it so the next call tries again.
      .catch((err) => {
        clientPromise = null;
        throw err;
      });
  }
  return clientPromise;
}

async function ensureIndexes(db: Db): Promise<void> {
  await db.collection('savedAnswers').createIndex({ userId: 1, signature: 1 }, { unique: true });
  await db.collection('extensionConnections').createIndex({ tokenHash: 1 }, { unique: true });
  await db.collection('extensionConnections').createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 });
  await db.collection('extensionConnections').createIndex({ userId: 1, createdAt: -1 });
  await db.collection('runs').createIndex({ userId: 1, idempotencyKey: 1 }, { unique: true });
  await db.collection('kits').createIndex({ userId: 1 });
  await db.collection('applications').createIndex({ userId: 1, updatedAt: -1 });
  await db.collection('applications').createIndex(
    { userId: 1, 'application.jobUrl': 1 },
    { unique: true, partialFilterExpression: { 'application.jobUrl': { $type: 'string' } } },
  );
  await db.collection('applications').createIndex({ 'application.interviews.startsAt': 1 });
  // TTL indexes: MongoDB deletes these documents by itself once the date field is old enough.
  await db.collection('telegramLinks').createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 });
  await db.collection('sentReminders').createIndex({ createdAt: 1 }, { expireAfterSeconds: 30 * 24 * 60 * 60 });
  await db.collection('notificationSettings').createIndex({ 'telegram.chatId': 1 }, { sparse: true });
  await db.collection('emailUpdates').createIndex({ userId: 1, state: 1, createdAt: -1 });
  await db.collection('emailUpdates').createIndex({ createdAt: 1 }, { expireAfterSeconds: 30 * 24 * 60 * 60 });
  await db.collection('chatMessages').createIndex({ userId: 1, createdAt: -1 });
  await db.collection('chatMessages').createIndex({ userId: 1, threadId: 1, createdAt: -1 });
  await db.collection('chatMessages').createIndex({ createdAt: 1 }, { expireAfterSeconds: 30 * 24 * 60 * 60 });
  await db.collection('chatActions').createIndex({ createdAt: 1 }, { expireAfterSeconds: 7 * 24 * 60 * 60 });
  await db.collection('oauthCodes').createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 });
  await db.collection('oauthTokens').createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 });
  await db.collection('oauthTokens').createIndex({ userId: 1, kind: 1 });
  await db.collection('users').createIndex({ email: 1 }, { unique: true });
  await db.collection('users').createIndex({ googleSub: 1 }, { unique: true, sparse: true });
}

let indexesReady: Promise<void> | null = null;

// Indexes are created lazily on first use rather than requiring a separate deploy step — both
// local `next dev` and a cold serverless invocation just work, and the promise is cached so
// concurrent requests don't all race to create the same index.
export async function getDb(): Promise<Db> {
  const client = await getClientPromise();
  const db = client.db(process.env.MONGODB_DB ?? 'roleground');
  if (!indexesReady) {
    indexesReady = ensureIndexes(db);
  }
  await indexesReady;
  return db;
}
