import { getDb } from './mongo.js';
import { AppError } from '../middleware/error.js';

type Feature = 'profileChat' | 'autofill';
interface UsageDoc {
  _id: string;
  userId: string;
  day: string;
  profileChat: number;
  autofill: number;
}

export async function requireFeatureAllowance(userId: string, feature: Feature): Promise<void> {
  const configured = Number(
    feature === 'profileChat'
      ? (process.env.PROFILE_CHAT_DAILY_LIMIT ?? 60)
      : (process.env.AUTOFILL_DAILY_LIMIT ?? 40),
  );
  const limit =
    Number.isSafeInteger(configured) && configured > 0
      ? configured
      : feature === 'profileChat'
        ? 60
        : 40;
  const day = new Date().toISOString().slice(0, 10);
  const key = `${userId}:${day}`;
  const col = (await getDb()).collection<UsageDoc>('usage');
  try {
    await col.updateOne(
      { _id: key },
      { $setOnInsert: { userId, day, profileChat: 0, autofill: 0 } },
      { upsert: true },
    );
  } catch (error) {
    if ((error as { code?: number }).code !== 11000) throw error;
  }
  const claimed = await col.updateOne(
    { _id: key, [feature]: { $lt: limit } },
    { $inc: { [feature]: 1 } },
  );
  if (!claimed.modifiedCount)
    throw new AppError(
      429,
      'quota_exceeded',
      'Today’s free AI allowance is used up. Manual editing and profile-based filling still work.',
    );
}
