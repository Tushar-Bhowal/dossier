import { Router, type RequestHandler } from 'express';
import { z } from 'zod';
import {
  AutofillRequest,
  SavedAnswerWrite,
  fieldContextText,
  fixedTopic,
  unsafeField,
  companyQuestion,
  normalizeQuestion,
} from '@roleground/core/autofill';
import { LlmCallError } from '@roleground/core';
import { getOwnedProfile } from '../db/careerProfiles.js';
import {
  createExtensionConnection,
  listExtensionConnections,
  revokeExtensionConnection,
} from '../db/extensionConnections.js';
import { deleteOwnedAnswer, listOwnedAnswers, writeOwnedAnswer } from '../db/savedAnswers.js';
import { requireFeatureAllowance } from '../db/usage.js';
import { requireAuth } from '../middleware/auth.js';
import { requireAutofillAuth } from '../middleware/extensionAuth.js';
import { AppError } from '../middleware/error.js';
import { validateBody } from '../middleware/validate.js';
import { prepareAutofillAnswers } from '../autofill/answer.js';

const sameOrigin: RequestHandler = (req, _res, next) => {
  try {
    const forwarded = req.get('x-forwarded-proto');
    const protocol = forwarded === 'https' ? 'https' : req.protocol;
    const expected = new URL(`${protocol}://${req.get('host')}`).origin;
    if (new URL(req.get('origin') ?? '').origin !== expected)
      return next(
        new AppError(403, 'invalid_origin', 'Open connection settings on the Roleground site.'),
      );
    next();
  } catch {
    next(new AppError(403, 'invalid_origin', 'A same-origin request is required.'));
  }
};

export const autofillRouter = Router();

autofillRouter.get('/connections', requireAuth, async (req, res) => {
  res.json(await listExtensionConnections(req.userId!));
});
autofillRouter.post(
  '/connections',
  requireAuth,
  sameOrigin,
  validateBody(z.object({ label: z.string().trim().min(1).max(80) })),
  async (req, res) => {
    if (!(await getOwnedProfile(req.userId!)))
      throw new AppError(
        409,
        'profile_required',
        'Save your profile before connecting an extension.',
      );
    res.status(201).json(await createExtensionConnection(req.userId!, req.body.label as string));
  },
);
autofillRouter.delete('/connections/:id', requireAuth, sameOrigin, async (req, res) => {
  if (!(await revokeExtensionConnection(req.userId!, String(req.params.id))))
    throw new AppError(404, 'not_found', 'Connection not found.');
  res.status(204).end();
});

autofillRouter.use(requireAutofillAuth);
autofillRouter.get('/profile', async (req, res) => {
  const profile = await getOwnedProfile(req.userId!);
  if (!profile) {
    res.json(null);
    return;
  }
  res.json({ ...profile, photo: undefined });
});
autofillRouter.get('/saved-answers', async (req, res) => {
  res.json(await listOwnedAnswers(req.userId!));
});
autofillRouter.put('/saved-answers', validateBody(SavedAnswerWrite), async (req, res) => {
  const body = req.body as SavedAnswerWrite;
  const field = { label: body.question, section: body.section };
  if (
    unsafeField(fieldContextText(field)) ||
    body.aliases?.some(unsafeField) ||
    body.fieldType === 'file'
  )
    throw new AppError(
      400,
      'unsupported_answer',
      'Security fields and file uploads cannot be saved as application answers.',
    );
  const topic = fixedTopic(field) ?? body.topic;
  if (
    body.aliases?.some(
      (alias) => fixedTopic({ label: alias, section: body.section }) !== fixedTopic(field),
    )
  )
    throw new AppError(
      400,
      'alias_topic_mismatch',
      'Equivalent questions must refer to the same application topic.',
    );
  if (
    body.aliases &&
    new Set([body.question, ...body.aliases].map(normalizeQuestion)).size !==
      body.aliases.length + 1
  )
    throw new AppError(400, 'duplicate_alias', 'Each equivalent question must be different.');
  if (
    body.scope.kind !== 'site' &&
    body.scope.kind !== 'form' &&
    ['salary', 'workAuthorization', 'sponsorship'].includes(topic ?? '') &&
    (!body.scope.country?.trim() || (topic === 'salary' && !body.scope.currency?.trim()))
  )
    throw new AppError(
      400,
      'answer_context_required',
      'Add the applicable country and salary currency, or restrict this answer to its original website.',
    );
  if (
    body.scope.kind === 'global' &&
    [fieldContextText(field), ...(body.aliases ?? [])].some(companyQuestion)
  )
    throw new AppError(
      400,
      'answer_scope_required',
      'Save employer motivation answers for a specific employer or website.',
    );
  const answer = await writeOwnedAnswer(req.userId!, { ...body, topic });
  if (!answer) {
    res.status(409).json({
      code: 'version_conflict',
      message: 'That answer changed elsewhere. Keep your wording and reload the saved answers.',
    });
    return;
  }
  res.json(answer);
});
autofillRouter.delete(
  '/saved-answers/:id',
  validateBody(z.object({ version: z.int().positive() })),
  async (req, res) => {
    if (!(await deleteOwnedAnswer(req.userId!, String(req.params.id), req.body.version as number)))
      throw new AppError(
        409,
        'version_conflict',
        'That answer changed or was already removed. Reload your saved answers.',
      );
    res.status(204).end();
  },
);
autofillRouter.post('/answer', validateBody(AutofillRequest), async (req, res, next) => {
  try {
    const profile = await getOwnedProfile(req.userId!);
    if (!profile)
      throw new AppError(
        409,
        'profile_required',
        'Create your profile before requesting written answers.',
      );
    const request = req.body as AutofillRequest;
    if (new Set(request.fields.map((field) => field.id)).size !== request.fields.length)
      throw new AppError(400, 'validation_error', 'Field IDs must be unique.');
    await requireFeatureAllowance(req.userId!, 'autofill');
    const answers = await listOwnedAnswers(req.userId!);
    res.json(
      await prepareAutofillAnswers(
        profile,
        request,
        answers.map((answer) => answer.answer),
      ),
    );
  } catch (error) {
    if (
      error instanceof LlmCallError ||
      (error instanceof Error && error.message === 'GEMINI_API_KEY is required (see .env.example)')
    ) {
      next(
        new AppError(
          503,
          'llm_unavailable',
          'Written answers are unavailable. Profile values and saved answers can still fill locally.',
        ),
      );
      return;
    }
    next(error);
  }
});
