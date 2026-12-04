import { Router } from 'express';
import { z } from 'zod';
import { ProfileChatRequest, ProfileSave, ResumeCompareRequest, ResumeImportRequest } from '@roleground/core/profile';
import { requireAuth } from '../middleware/auth.js';
import { validateBody } from '../middleware/validate.js';
import { AppError } from '../middleware/error.js';
import {
  applyOwnedProposal,
  cancelOwnedProposal,
  getOwnedProfile,
  getProfileChat,
  saveOwnedProfile,
} from '../db/careerProfiles.js';
import { prepareProfileUpdate } from '../profile/service.js';
import { compareResumeImport } from '../profile/compareImport.js';
import { prepareResumeImport } from '../profile/import.js';

export const profileRouter = Router();
profileRouter.use(requireAuth);

profileRouter.get('/', async (req, res) => {
  res.json(await getOwnedProfile(req.userId!));
});

profileRouter.put('/', validateBody(ProfileSave), async (req, res) => {
  const body = req.body as ProfileSave;
  const saved = await saveOwnedProfile(req.userId!, body.version, body.data);
  if (!saved) {
    res.status(409).json({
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

profileRouter.post('/import', validateBody(ResumeImportRequest), async (req, res) => {
  res.json(await prepareResumeImport(req.userId!, req.body as ResumeImportRequest));
});

profileRouter.post('/import/compare', validateBody(ResumeCompareRequest), async (req, res) => {
  res.json(await compareResumeImport(req.userId!, req.body as ResumeCompareRequest));
});

profileRouter.post('/chat', validateBody(ProfileChatRequest), async (req, res, next) => {
  const body = req.body as ProfileChatRequest;
  try {
    res.json(await prepareProfileUpdate(req.userId!, body.text, body.version));
  } catch (error) {
    if (error instanceof AppError && error.code === 'version_conflict') {
      res
        .status(409)
        .json({
          code: error.code,
          message: error.message,
          current: await getOwnedProfile(req.userId!),
        });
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
      res.status(409).json({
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
