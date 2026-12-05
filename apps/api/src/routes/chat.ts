import { randomUUID } from 'node:crypto';
import { Router } from 'express';
import {
  ChatRequest,
  ChatThreadIdSchema,
  DEFAULT_PREFS,
  LlmCallError,
  isTimeZone,
  redact,
  type ChatMessageView,
  type ChatPart,
  type ChatStreamEvent,
  type ChatTurn,
} from '@roleground/core';
import { profileData, privateProfileValues, sanitizeCareerText } from '@roleground/core/profile';
import type { z } from 'zod';
import { requireAuth } from '../middleware/auth.js';
import { AppError } from '../middleware/error.js';
import { validateBody } from '../middleware/validate.js';
import { listOwnedApplications } from '../db/applications.js';
import { clearConversation, countUserMessagesSince, listChatThreads, recentMessages, saveMessage, toMessageView, type ChatMessageDoc } from '../db/chat.js';
import { getUpdateStates, listPendingUpdates } from '../db/emailUpdates.js';
import { getSettings } from '../db/notifications.js';
import { getOwnedProfile } from '../db/careerProfiles.js';
import { listOwnedAnswers } from '../db/savedAnswers.js';
import { isPrivateProfileRequest, prepareProfileUpdate } from '../profile/service.js';
import { executePlan, withoutAliases } from '../chat/executor.js';
import { planMessage } from '../chat/planner.js';
import { cancelAction, confirmDelete, undoAction, type ActionOutcome } from '../chat/undo.js';

const DAILY_MESSAGE_LIMIT = 60;
const HISTORY_TURNS = 8;
const HISTORY_PAGE = 50;
const PROFILE_HINT = /\b(?:my (?:career|profile|skills?|education|academics?|qualifications?|experience|projects?|languages?)|career profile|update (?:the )?profile|education|academics?|class[ -]?(?:10|12|x|xii)|cgpa|graduated|graduation|my degree|my college|my university)\b/i;
const PRIVATE_UPDATE_HINT = /\b(?:(?:my|new|update|change|set|save|add)\s+(?:(?:my|new)\s+)?(?:email|e-mail|phone|mobile|(?:(?:home|residential|postal) )?address|(?:(?:full|first|last|given|family|legal) )?name|salary|nationality|gender|date of birth|dob|notice period|work authori[sz]ation|sponsorship|visa|linkedin|github|portfolio)|contact details|contact information|personal details|I (?:live|reside) at)\b/i;
const TRACKER_HINT = /\b(?:applied to|applied at|application (?:status|stage)|(?:add|create|update|delete|remove|track)\s+(?:(?:my|the|an?|new)\s+)?(?:\S+\s+){0,3}(?:application|interview|reminder)|interview (?:at|with|on)|remind me|follow[ -]?up (?:with|on)|got an offer|rejected (?:by|from)|withdraw (?:my |the )?application)\b/i;
const profileAction = (action: import('@roleground/core').ChatAction) => action.type === 'update_profile' || (action.type === 'show' && action.widget === 'open_profile');

function attachmentLabel(text: string): string {
  return `Pasted text · ${text.length.toLocaleString('en-US')} characters`;
}

// What the AI sees of earlier turns: the words, plus what each reply changed ("Added Stripe …").
function toTurn(doc: ChatMessageDoc): ChatTurn {
  const done = doc.parts.flatMap((p) => (p.kind === 'done' ? [p.text] : []));
  const text = doc.attachmentLabel ? `${doc.text} [${doc.attachmentLabel}]` : doc.text;
  return { role: doc.role, text: done.length ? `${text} (${done.join('; ')})` : text };
}

// Proposal cards show whether they were applied or dismissed since, wherever that happened.
async function withProposalStates(userId: string, views: ChatMessageView[]): Promise<ChatMessageView[]> {
  const ids = views.flatMap((v) => v.parts.flatMap((p) => (p.kind === 'proposal' ? [p.update.id] : [])));
  if (!ids.length) return views;
  const states = await getUpdateStates(userId, ids);
  return views.map((v) => ({
    ...v,
    parts: v.parts.map((p): ChatPart => (p.kind === 'proposal' ? { ...p, state: states.get(p.update.id) ?? 'dismissed' } : p)),
  }));
}

export const chatRouter = Router();
chatRouter.use(requireAuth);

chatRouter.get('/threads', async (req, res) => {
  try {
    res.json(await listChatThreads(req.userId!));
  } catch (err) {
    console.error('chat threads', err instanceof Error ? err.name : 'unknown error');
    throw new AppError(503, 'chat_unavailable', 'Chat history is temporarily unavailable.');
  }
});

chatRouter.get('/', async (req, res, next) => {
  const thread = ChatThreadIdSchema.optional().safeParse(req.query.threadId);
  if (!thread.success) {
    next(new AppError(400, 'validation_error', 'Invalid chat ID.'));
    return;
  }
  try {
    const views = (await recentMessages(req.userId!, thread.data ?? null, HISTORY_PAGE)).map(toMessageView);
    res.json(await withProposalStates(req.userId!, views));
  } catch (err) {
    next(err);
  }
});

chatRouter.delete('/', async (req, res, next) => {
  try {
    await clearConversation(req.userId!, 'legacy');
    res.status(204).end();
  } catch (err) {
    next(err);
  }
});

chatRouter.delete('/threads', async (req, res) => {
  try {
    await clearConversation(req.userId!, 'all');
    res.status(204).end();
  } catch (err) {
    console.error('clear chat threads', err instanceof Error ? err.name : 'unknown error');
    throw new AppError(503, 'chat_unavailable', 'Chat history could not be cleared.');
  }
});

// Streams newline-delimited JSON: progress steps while it works, then the stored reply. If the
// connection drops, the work still finishes and the client reloads the conversation.
chatRouter.post('/', validateBody(ChatRequest), async (req, res, next) => {
  const body = req.body as z.output<typeof ChatRequest>;
  const userId = req.userId!;
  const threadId = body.threadId ?? null;
  const attachment = body.attachments[0]?.text;
  if (!body.text && !attachment) {
    next(new AppError(400, 'empty', 'type a message'));
    return;
  }
  try {
    if ((await countUserMessagesSince(userId, new Date(Date.now() - 86_400_000))) >= DAILY_MESSAGE_LIMIT) {
      next(new AppError(429, 'daily_limit', `you can send ${DAILY_MESSAGE_LIMIT} messages a day; try again tomorrow`));
      return;
    }
  } catch (err) {
    next(err);
    return;
  }

  res.status(200);
  res.setHeader('content-type', 'application/x-ndjson; charset=utf-8');
  res.setHeader('x-accel-buffering', 'no');
  const send = (event: ChatStreamEvent) => {
    if (!res.writableEnded) res.write(`${JSON.stringify(event)}\n`);
  };
  const step = (text: string) => send({ type: 'step', text });

  try {
    const now = new Date();
    const [profile, answers, history] = await Promise.all([
      getOwnedProfile(userId),
      listOwnedAnswers(userId),
      recentMessages(userId, threadId, HISTORY_TURNS),
    ]);
    const privateAnswers = answers.map((answer) => answer.answer);
    const data = profile ? profileData(profile) : undefined;
    const privatePatterns = [...(data ? privateProfileValues(data) : []), ...privateAnswers]
      .filter((value) => value.trim().length >= 3)
      .sort((a, b) => b.length - a.length)
      .map((value) => new RegExp(value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi'));
    const sanitize = (text: string) => redact(privatePatterns.reduce((safe, pattern) => safe.replace(pattern, '[PRIVATE]'), text.replace(/\brg_ext_[A-Za-z0-9_-]+\b/g, '[PRIVATE]'))).text.trim();
    const combined = [body.text, attachment].filter(Boolean).join('\n\n');
    const profileHint = PROFILE_HINT.test(body.text);
    const privateRequest = PRIVATE_UPDATE_HINT.test(body.text) || ((body.intent === 'profile' || profileHint) && (!profile || isPrivateProfileRequest(combined)));
    const profileIntent = body.intent === 'profile' || profileHint || privateRequest;
    const userDoc = await saveMessage(userId, threadId, {
      role: 'user',
      text: privateRequest ? '[Private detail update]' : (profileIntent ? sanitizeCareerText(body.text, data, privateAnswers) : sanitize(body.text)) || (profileIntent ? '[Profile update]' : body.text ? '[Private detail update]' : ''),
      parts: [],
      attachmentLabel: attachment ? attachmentLabel(attachment) : undefined,
    });
    send({ type: 'user', message: toMessageView(userDoc) });

    const finish = async (text: string, parts: ChatPart[], changed = { applications: false, settings: false }) => {
      const reply = await saveMessage(userId, threadId, { role: 'assistant', text, parts });
      send({ type: 'done', message: toMessageView(reply), changed });
    };
    const clarify = () => finish('Do you want to update your career profile or your application tracker first? Nothing has been changed.', [{ kind: 'choices', text: 'Which update should I prepare?', options: ['Update my profile', 'Update my application tracker'] }]);
    const profileReply = async () => {
      step(privateRequest ? 'Opening private input' : 'Preparing profile changes');
      const result = await prepareProfileUpdate(userId, combined);
      await finish(result.reply, [{ kind: 'profile_update', ...(result.pending ? { proposalId: result.pending.id } : {}), ...(result.privateInput ? { privateInput: true } : {}) }]);
    };
    if (profileIntent) {
      if ((profileHint || privateRequest) && TRACKER_HINT.test(body.text)) await clarify();
      else await profileReply();
      res.end();
      return;
    }

    const [settings, apps, pending] = await Promise.all([
      getSettings(userId),
      listOwnedApplications(userId),
      listPendingUpdates(userId),
    ]);
    // Until the user saves settings, the browser's time zone is the best guess for "tomorrow at 3".
    const prefs = settings?.prefs ?? {
      ...DEFAULT_PREFS,
      timezone: body.timezone && isTimeZone(body.timezone) ? body.timezone : DEFAULT_PREFS.timezone,
    };
    const channels = { telegramLinked: !!settings?.telegram, pushDevices: settings?.webpush?.length ?? 0 };

    const planned = await planMessage({
      text: body.text,
      attachment,
      page: body.page,
      prefs,
      channels,
      records: apps.map((a) => ({ id: a._id, application: a.application, updatedAt: a.updatedAt })),
      history: history.map(toTurn),
      now,
      step,
      sanitize,
      skipLinkFetch: profileHint,
    });
    if (planned.plan.actions.some(profileAction)) {
      if (planned.plan.actions.some((action) => !profileAction(action))) await clarify();
      else await profileReply();
      res.end();
      return;
    }
    const messageId = randomUUID();
    const result = await executePlan({
      userId,
      threadId,
      messageId,
      now,
      prefs,
      channels,
      planned,
      origin: attachment ? 'attachment' : 'user',
      pageApplicationId: body.page.applicationId,
      attachment: attachment ? sanitize(attachment) : undefined,
      pendingUpdates: pending.length,
      step,
    });
    const reply = await saveMessage(userId, threadId, { _id: messageId, role: 'assistant', text: sanitize(withoutAliases(planned.plan.reply)), parts: result.parts });
    send({ type: 'done', message: toMessageView(reply), changed: result.changed });
  } catch (err) {
    const aiDown = err instanceof LlmCallError;
    if (!aiDown && !(err instanceof AppError)) console.error('chat', err instanceof Error ? err.name : 'unknown error');
    send({
      type: 'error',
      code: err instanceof AppError ? err.code : aiDown ? 'ai_unavailable' : 'internal_error',
      message: err instanceof AppError ? err.message : aiDown ? "I couldn't do that right now. Try again in a minute, or do it by hand." : 'Something went wrong on our side. Try again.',
    });
  }
  res.end();
});

function sendOutcome(res: import('express').Response, outcome: ActionOutcome): void {
  if (outcome.ok) {
    res.json({ state: outcome.state, changed: outcome.changed });
    return;
  }
  res.status(outcome.code === 'not_found' ? 404 : 409).json({ code: outcome.code, message: outcome.message });
}

const ACTIONS = { undo: undoAction, confirm: confirmDelete, cancel: cancelAction } as const;

chatRouter.post('/actions/:id/:verb', async (req, res, next) => {
  const { id, verb } = req.params as { id: string; verb: string };
  const run = Object.hasOwn(ACTIONS, verb) ? ACTIONS[verb as keyof typeof ACTIONS] : undefined;
  if (!run || id.length > 64) {
    next(new AppError(404, 'not_found', 'unknown action'));
    return;
  }
  try {
    sendOutcome(res, await run(req.userId!, id));
  } catch (err) {
    next(err);
  }
});
