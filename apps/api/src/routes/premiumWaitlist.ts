import { json, Router } from 'express';
import { z } from 'zod';
import { getDb } from '../db/mongo.js';
import { AppError } from '../middleware/error.js';
import { validateBody } from '../middleware/validate.js';

const Signup = z.strictObject({
  email: z.string().trim().max(254).toLowerCase().pipe(z.email()),
});

const parseBody = json({ limit: '2kb' });

export const premiumWaitlistRouter = Router();

premiumWaitlistRouter.post('/', (req, res, next) => {
  parseBody(req, res, (error?: { status?: number }) => {
    if (!error) return next();
    next(error.status === 413
      ? new AppError(413, 'payload_too_large', 'Waitlist request is too large.')
      : new AppError(400, 'validation_error', 'Invalid waitlist request.'));
  });
}, validateBody(Signup), async (req, res) => {
  const { email } = req.body as z.infer<typeof Signup>;
  try {
    const db = await getDb();
    await db.collection<{ _id: string; createdAt: Date }>('premiumWaitlist').updateOne(
      { _id: email },
      { $setOnInsert: { createdAt: new Date() } },
      { upsert: true },
    );
  } catch (error) {
    console.error('Premium waitlist write failed', error instanceof Error ? error.name : 'UnknownError');
    throw new AppError(503, 'waitlist_unavailable', 'The waitlist is temporarily unavailable.');
  }
  res.status(204).end();
});
