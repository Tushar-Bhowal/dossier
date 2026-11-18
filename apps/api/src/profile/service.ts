import { z } from 'zod';
import { LlmCallError, redact } from '@roleground/core';
import {
  PRIVATE_TOPIC,
  profileData,
  sanitizeCareerText,
  type ProfileChatResult,
} from '@roleground/core/profile';
import { getOwnedProfile, getProfileChat, saveProfilePlan } from '../db/careerProfiles.js';
import { listOwnedAnswers } from '../db/savedAnswers.js';
import { requireFeatureAllowance } from '../db/usage.js';
import { AppError } from '../middleware/error.js';
import { planProfileMessage } from './planner.js';

export function isPrivateProfileRequest(text: string): boolean {
  return (
    PRIVATE_TOPIC.test(text) ||
    /\b(?:contact details|contact information|personal details|my contact|I (?:live|reside) at|(?:my|new|update|change|set|save)\s+(?:(?:my|new)\s+)?(?:email|phone|mobile|address|linkedin|github|portfolio))\b/i.test(
      text,
    ) ||
    redact(text).items.some((item) => item.kind === 'email' || item.kind === 'phone')
  );
}

export async function prepareProfileUpdate(
  userId: string,
  text: string,
  version?: number,
): Promise<ProfileChatResult> {
  if (!text.trim() || text.length > 20_000)
    throw new AppError(
      422,
      'invalid_profile_message',
      'Use between 1 and 20,000 characters for a profile update.',
    );
  const profile = await getOwnedProfile(userId);
  if (!profile)
    return {
      ...(await getProfileChat(userId)),
      reply:
        'Save your name in the private input card first, then describe the profile change here.',
      privateInput: true,
    };
  if (version !== undefined && profile.version !== version)
    throw new AppError(
      409,
      'version_conflict',
      'Your profile changed. Refresh before requesting a proposal.',
    );
  if (isPrivateProfileRequest(text)) {
    const reply =
      'Update those details in the private input card or Saved answers. They are not sent to the AI.';
    const chat = await saveProfilePlan(
      userId,
      profile.version,
      '[Private detail update]',
      reply,
      [],
    );
    if (!chat)
      throw new AppError(409, 'version_conflict', 'Your profile changed. Refresh and try again.');
    return { ...chat, reply, privateInput: true };
  }
  const privateAnswers = (await listOwnedAnswers(userId)).map((answer) => answer.answer);
  const safeText = sanitizeCareerText(text, profileData(profile), privateAnswers);
  if (!safeText || !safeText.replace(/\[(?:PRIVATE|EMAIL_\d+|PHONE_\d+|LINK_\d+)\]/g, '').trim())
    return {
      ...(await getProfileChat(userId)),
      reply: 'Use the private input card to update contact or personal details.',
      privateInput: true,
    };
  await requireFeatureAllowance(userId, 'profileChat');
  try {
    const history = await getProfileChat(userId);
    const planned = await planProfileMessage(profile, safeText, history.turns, privateAnswers);
    const chat = await saveProfilePlan(
      userId,
      profile.version,
      planned.safeText,
      planned.reply,
      planned.changes,
    );
    if (!chat)
      throw new AppError(
        409,
        'version_conflict',
        'Your profile changed while I prepared the proposal. Your message has not been applied.',
      );
    return { ...chat, reply: planned.reply, question: planned.question };
  } catch (error) {
    if (
      error instanceof LlmCallError ||
      (error instanceof Error && error.message === 'GEMINI_API_KEY is required (see .env.example)')
    )
      throw new AppError(
        503,
        'llm_unavailable',
        'The AI is unavailable. Your saved profile is safe; use the manual editor or try later.',
      );
    if (error instanceof z.ZodError)
      throw new AppError(
        422,
        'invalid_plan',
        'That change could not form a valid profile. Please clarify it or use the manual editor.',
      );
    throw error;
  }
}
