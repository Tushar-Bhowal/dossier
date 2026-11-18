import { createHash, randomUUID } from 'node:crypto';
import {
  SavedAnswer,
  answerSignature,
  normalizeQuestion,
  type SavedAnswerWrite,
} from '@roleground/core/autofill';
import { getDb } from './mongo.js';
import { AppError } from '../middleware/error.js';
import { releaseAnswerSlot, reserveAnswerSlot } from './careerProfiles.js';

interface AnswerDoc extends SavedAnswer {
  _id: string;
  userId: string;
  signature: string;
}
async function collection() {
  return (await getDb()).collection<AnswerDoc>('savedAnswers');
}
function view(doc: AnswerDoc): SavedAnswer {
  return SavedAnswer.parse(doc);
}

export async function listOwnedAnswers(userId: string): Promise<SavedAnswer[]> {
  return (await (await collection()).find({ userId }).sort({ updatedAt: -1 }).toArray()).map(view);
}

export async function writeOwnedAnswer(
  userId: string,
  body: SavedAnswerWrite,
): Promise<SavedAnswer | null> {
  const col = await collection();
  const { id, version, ...input } = body;
  const signature = createHash('sha256').update(answerSignature(input)).digest('hex');
  const fields = {
    ...(JSON.parse(JSON.stringify(input)) as typeof input),
    normalized: normalizeQuestion(body.question),
    signature,
    updatedAt: new Date().toISOString(),
  };
  let reserved = false;
  try {
    if (version === 0) {
      reserved = await reserveAnswerSlot(userId);
      if (!reserved)
        throw new AppError(
          409,
          'answer_limit',
          'Save a profile first, or remove an answer to stay within the 500-answer limit.',
        );
      const newId = randomUUID();
      const doc: AnswerDoc = { ...fields, _id: newId, id: newId, userId, version: 1 };
      await col.insertOne(doc);
      return view(doc);
    }
    const unset = Object.fromEntries(
      ['section', 'academicLevel', 'aliases', 'options', 'topic', 'source']
        .filter((key) => !(key in fields) || fields[key as keyof typeof fields] === undefined)
        .map((key) => [key, '' as const]),
    );
    const doc = await col.findOneAndUpdate(
      { _id: id, userId, version },
      {
        $set: fields,
        $inc: { version: 1 },
        ...(Object.keys(unset).length ? { $unset: unset } : {}),
      },
      { returnDocument: 'after' },
    );
    return doc ? view(doc) : null;
  } catch (error) {
    if (reserved) await releaseAnswerSlot(userId);
    if ((error as { code?: number }).code === 11000)
      throw new AppError(
        409,
        'duplicate_answer',
        'An answer with this question and scope already exists. Edit that answer instead.',
      );
    throw error;
  }
}

export async function deleteOwnedAnswer(
  userId: string,
  id: string,
  version: number,
): Promise<boolean> {
  const deleted =
    (await (await collection()).deleteOne({ _id: id, userId, version })).deletedCount > 0;
  if (deleted) await releaseAnswerSlot(userId);
  return deleted;
}
