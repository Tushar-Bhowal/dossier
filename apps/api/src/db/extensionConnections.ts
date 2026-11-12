import { createHash, randomBytes, randomUUID } from 'node:crypto';
import type { ExtensionConnection, NewExtensionConnection } from '@roleground/core/autofill';
import { getDb } from './mongo.js';

interface ConnectionDoc {
  _id: string;
  userId: string;
  tokenHash: string;
  label: string;
  createdAt: Date;
  expiresAt: Date;
}
async function collection() {
  return (await getDb()).collection<ConnectionDoc>('extensionConnections');
}
function hash(value: string) {
  return createHash('sha256').update(value).digest('hex');
}
function view(doc: ConnectionDoc): ExtensionConnection {
  return {
    id: doc._id,
    label: doc.label,
    createdAt: doc.createdAt.toISOString(),
    expiresAt: doc.expiresAt.toISOString(),
  };
}

export async function createExtensionConnection(
  userId: string,
  label: string,
): Promise<NewExtensionConnection> {
  const token = `rg_ext_${randomBytes(32).toString('base64url')}`;
  const now = new Date();
  const doc: ConnectionDoc = {
    _id: randomUUID(),
    userId,
    label,
    tokenHash: hash(token),
    createdAt: now,
    expiresAt: new Date(now.getTime() + 30 * 86_400_000),
  };
  await (await collection()).insertOne(doc);
  return { ...view(doc), token };
}

export async function listExtensionConnections(userId: string): Promise<ExtensionConnection[]> {
  return (
    await (
      await collection()
    )
      .find({ userId, expiresAt: { $gt: new Date() } })
      .sort({ createdAt: -1 })
      .toArray()
  ).map(view);
}

export async function revokeExtensionConnection(userId: string, id: string): Promise<boolean> {
  return (await (await collection()).deleteOne({ _id: id, userId })).deletedCount > 0;
}

export async function extensionUser(token: string): Promise<string | null> {
  if (!/^rg_ext_[\w-]{43}$/.test(token)) return null;
  return (
    (await (await collection()).findOne({ tokenHash: hash(token), expiresAt: { $gt: new Date() } }))
      ?.userId ?? null
  );
}
