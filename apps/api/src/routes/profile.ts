import { Router } from 'express';
import { z } from 'zod';
import {
  ProfileChatRequest,
  ProfileSave,
  PRIVATE_TOPIC,
  profileData,
  sanitizeCareerText,
} from '@roleground/core/profile';
import { LlmCallError } from '@roleground/core';
import { requireAuth } from '../middleware/auth.js';
import { validateBody } from '../middleware/validate.js';
import { AppError } from '../middleware/error.js';
import {
  applyOwnedProposal,
  cancelOwnedProposal,
  getOwnedProfile,
  getProfileChat,
  saveOwnedProfile,
  saveProfilePlan,
} from '../db/careerProfiles.js';
import { listOwnedAnswers } from '../db/savedAnswers.js';
import { requireFeatureAllowance } from '../db/usage.js';
import { planProfileMessage } from '../profile/planner.js';

export const profileRouter = Router();
profileRouter.use(requireAuth);

profileRouter.get('/', async (req, res) => {
  res.json(await getOwnedProfile(req.userId!));
});

profileRouter.put('/', validateBody(ProfileSave), async (req, res) => {
  const body = req.body as ProfileSave;
  const saved = await saveOwnedProfile(req.userId!, body.version, body.data);
  if (!saved) {
    res
      .status(409)
      .json({
        code: 'version_conflict',
        message: 'Your profile changed elsewhere. Your draft is still available.',
        current: await getOwnedProfile(req.userId!),
      });
    return;
  }
  res.json(saved);
});

profileRouter.get('/chat', async (req, res) => {
  res.json(await getProfileChat(req.userId!));
});

profileRouter.post('/chat', validateBody(ProfileChatRequest), async (req, res, next) => {
  const body = req.body as ProfileChatRequest;
  try {
    const profile = await getOwnedProfile(req.userId!);
    if (!profile)
      throw new AppError(
        409,
        'profile_required',
        'Save your name in My profile before starting the conversation.',
      );
    if (profile.version !== body.version) {
      res
        .status(409)
        .json({
          code: 'version_conflict',
          message: 'Your profile changed. Refresh before requesting a proposal.',
          current: profile,
        });
      return;
    }
    if (PRIVATE_TOPIC.test(body.text)) {
      const reply =
        'Update those details in the private input fields or Saved answers. They are not sent to the AI.';
      const chat = await saveProfilePlan(
        req.userId!,
        body.version,
        '[Private detail update]',
        reply,
        [],
      );
      if (!chat)
        throw new AppError(409, 'version_conflict', 'Your profile changed. Refresh and try again.');
      res.json({ ...chat, reply, privateInput: true });
      return;
    }
    const answers = await listOwnedAnswers(req.userId!);
    const safeText = sanitizeCareerText(
      body.text,
      profileData(profile),
      answers.map((answer) => answer.answer),
    );
    if (!safeText) {
      res.json({
        ...(await getProfileChat(req.userId!)),
        reply: 'Use the private fields to update your contact or personal details.',
        privateInput: true,
      });
      return;
    }
    await requireFeatureAllowance(req.userId!, 'profileChat');
    const history = await getProfileChat(req.userId!);
    const planned = await planProfileMessage(
      profile,
      safeText,
      history.turns,
      answers.map((answer) => answer.answer),
    );
    const chat = await saveProfilePlan(
      req.userId!,
      body.version,
      planned.safeText,
      planned.reply,
      planned.changes,
    );
    if (!chat) {
      res
        .status(409)
        .json({
          code: 'version_conflict',
          message:
            'Your profile changed while I prepared the proposal. Your message has not been applied.',
          current: await getOwnedProfile(req.userId!),
        });
      return;
    }
    res.json({ ...chat, reply: planned.reply, question: planned.question });
  } catch (error) {
    if (
      error instanceof LlmCallError ||
      (error instanceof Error && error.message === 'GEMINI_API_KEY is required (see .env.example)')
    ) {
      next(
        new AppError(
          503,
          'llm_unavailable',
          'The AI is unavailable. Your saved profile is safe; use the manual editor or try later.',
        ),
      );
      return;
    }
    if (error instanceof z.ZodError) {
      next(
        new AppError(
          422,
          'invalid_plan',
          'That change could not form a valid profile. Please clarify it or use the manual editor.',
        ),
      );
      return;
    }
    next(error);
  }
});

profileRouter.post(
  '/changes/:id/apply',
  validateBody(z.object({ version: z.int().positive() })),
  async (req, res) => {
    const saved = await applyOwnedProposal(
      req.userId!,
      String(req.params.id),
      req.body.version as number,
    );
    if (!saved) {
      res
        .status(409)
        .json({
          code: 'version_conflict',
          message:
            'The proposal expired, was superseded, or the profile changed. Request a fresh proposal.',
          current: await getOwnedProfile(req.userId!),
        });
      return;
    }
    res.json(saved);
  },
);

profileRouter.delete('/changes/:id', async (req, res) => {
  if (!(await cancelOwnedProposal(req.userId!, String(req.params.id))))
    throw new AppError(404, 'not_found', 'This proposal is no longer pending.');
  res.status(204).end();
});
