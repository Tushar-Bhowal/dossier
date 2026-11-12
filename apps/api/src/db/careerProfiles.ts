import { randomUUID } from 'node:crypto';
import {
  applyProfileChanges,
  describeProfileChanges,
  profileData,
  type CareerProfile,
  type ProfileChange,
  type ProfileChatView,
  type ProfileData,
  type ProfileProposal,
  type ProfileTurn,
} from '@roleground/core/profile';
import { getDb } from './mongo.js';

interface ProfileDoc {
  _id: string;
  version: number;
  data: ProfileData;
  updatedAt: Date;
  answerCount: number;
  turns: ProfileTurn[];
  pending?: { id: string; baseVersion: number; changes: ProfileChange[]; expiresAt: Date };
}

async function collection() {
  return (await getDb()).collection<ProfileDoc>('careerProfiles');
}

function view(doc: ProfileDoc): CareerProfile {
  return { ...doc.data, version: doc.version, updatedAt: doc.updatedAt.toISOString() };
}

export async function getOwnedProfile(userId: string): Promise<CareerProfile | null> {
  const doc = await (await collection()).findOne({ _id: userId });
  return doc ? view(doc) : null;
}

export async function saveOwnedProfile(
  userId: string,
  version: number,
  data: ProfileData,
): Promise<CareerProfile | null> {
  const col = await collection();
  const clean = JSON.parse(JSON.stringify(data)) as ProfileData;
  const now = new Date();
  if (version === 0) {
    const doc: ProfileDoc = {
      _id: userId,
      version: 1,
      data: clean,
      updatedAt: now,
      answerCount: 0,
      turns: [],
    };
    try {
      await col.insertOne(doc);
      return view(doc);
    } catch (error) {
      if ((error as { code?: number }).code === 11000) return null;
      throw error;
    }
  }
  const doc = await col.findOneAndUpdate(
    { _id: userId, version },
    { $set: { data: clean, updatedAt: now }, $inc: { version: 1 }, $unset: { pending: '' } },
    { returnDocument: 'after' },
  );
  return doc ? view(doc) : null;
}

function proposal(doc: ProfileDoc): ProfileProposal | null {
  const pending = doc.pending;
  if (!pending || pending.baseVersion !== doc.version || pending.expiresAt <= new Date())
    return null;
  return {
    ...pending,
    expiresAt: pending.expiresAt.toISOString(),
    preview: applyProfileChanges(doc.data, pending.changes),
    summary: describeProfileChanges(pending.changes),
  };
}

export async function getProfileChat(userId: string): Promise<ProfileChatView> {
  const doc = await (await collection()).findOne({ _id: userId });
  return { turns: doc?.turns ?? [], pending: doc ? proposal(doc) : null };
}

export async function saveProfilePlan(
  userId: string,
  version: number,
  text: string,
  reply: string,
  changes: ProfileChange[],
): Promise<ProfileChatView | null> {
  const col = await collection();
  const current = await col.findOne({ _id: userId, version });
  if (!current) return null;
  applyProfileChanges(current.data, changes);
  const createdAt = new Date().toISOString();
  const turns: ProfileTurn[] = [
    { role: 'user', text, createdAt },
    { role: 'assistant', text: reply, createdAt },
  ];
  const pending = changes.length
    ? {
        id: randomUUID(),
        baseVersion: version,
        changes,
        expiresAt: new Date(Date.now() + 86_400_000),
      }
    : undefined;
  const doc = await col.findOneAndUpdate(
    { _id: userId, version },
    {
      $push: { turns: { $each: turns, $slice: -20 } },
      ...(pending ? { $set: { pending } } : { $unset: { pending: '' } }),
    },
    { returnDocument: 'after' },
  );
  return doc ? { turns: doc.turns, pending: proposal(doc) } : null;
}

export async function applyOwnedProposal(
  userId: string,
  id: string,
  version: number,
): Promise<CareerProfile | null> {
  const col = await collection();
  const filter = {
    _id: userId,
    version,
    'pending.id': id,
    'pending.baseVersion': version,
    'pending.expiresAt': { $gt: new Date() },
  };
  const current = await col.findOne(filter);
  if (!current?.pending) return null;
  const data = applyProfileChanges(profileData(view(current)), current.pending.changes);
  const doc = await col.findOneAndUpdate(
    filter,
    {
      $set: { data: JSON.parse(JSON.stringify(data)) as ProfileData, updatedAt: new Date() },
      $inc: { version: 1 },
      $unset: { pending: '' },
    },
    { returnDocument: 'after' },
  );
  return doc ? view(doc) : null;
}

export async function cancelOwnedProposal(userId: string, id: string): Promise<boolean> {
  return (
    (
      await (
        await collection()
      ).updateOne({ _id: userId, 'pending.id': id }, { $unset: { pending: '' } })
    ).modifiedCount > 0
  );
}

export async function reserveAnswerSlot(userId: string): Promise<boolean> {
  return (
    (
      await (
        await collection()
      ).updateOne({ _id: userId, answerCount: { $lt: 500 } }, { $inc: { answerCount: 1 } })
    ).modifiedCount > 0
  );
}

export async function releaseAnswerSlot(userId: string): Promise<void> {
  await (
    await collection()
  ).updateOne({ _id: userId, answerCount: { $gt: 0 } }, { $inc: { answerCount: -1 } });
}
