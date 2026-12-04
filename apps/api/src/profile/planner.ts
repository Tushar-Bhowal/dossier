import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import {
  Entry,
  Skill,
  PROFILE_SYSTEM,
  applyProfileChanges,
  sanitizeCareerText,
  type CareerProfile,
  type ProfileChange,
  type ProfileTurn,
} from '@roleground/core/profile';
import { checkGrounding } from '@roleground/core/autofill';
import { buildPipelineDeps } from '../pipelineDeps.js';
import { AppError } from '../middleware/error.js';

const Ref = z.string().max(16);
const ModelAction = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('set_target'),
    role: z.string().max(80),
    quote: z.string().max(1000),
  }),
  z.object({
    type: z.literal('upsert_entry'),
    ref: Ref,
    entry: Entry.omit({ id: true, link: true, credentialId: true, sourceEvidence: true }),
    quote: z.string().max(1000),
  }),
  z.object({ type: z.literal('remove_entry'), ref: Ref }),
  z.object({
    type: z.literal('upsert_fact'),
    ref: Ref,
    entryRef: Ref.nullable(),
    text: z.string().max(400),
    quote: z.string().max(1000),
  }),
  z.object({ type: z.literal('remove_fact'), ref: Ref }),
  z.object({ type: z.literal('set_skills'), skills: z.array(Skill.omit({ sourceEvidence: true })), quote: z.string().max(1000) }),
  z.object({
    type: z.literal('set_languages'),
    languages: z.array(z.string().max(40)),
    quote: z.string().max(1000),
  }),
]);
const ModelPlan = z.object({
  reply: z.string().max(800),
  question: z.string().max(300).optional(),
  actions: z.array(ModelAction),
});
const normalized = (value: string) =>
  value.normalize('NFKC').replace(/\s+/g, ' ').trim().toLowerCase();

export async function planProfileMessage(
  profile: CareerProfile,
  text: string,
  history: ProfileTurn[],
  privateAnswers: string[],
): Promise<{ reply: string; question?: string; changes: ProfileChange[]; safeText: string }> {
  const safe = (value: string) => sanitizeCareerText(value, profile, privateAnswers);
  const safeText = safe(text);
  if (!safeText)
    return {
      reply: 'Use the private input fields for those details. They stay out of AI requests.',
      changes: [],
      safeText: '[Private detail update]',
    };
  const entryRefs = new Map(profile.entries.map((entry, i) => [`E${i + 1}`, entry.id]));
  const factRefs = new Map(profile.facts.map((fact, i) => [`F${i + 1}`, fact.id]));
  const queryWords = new Set(safeText.toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) ?? []);
  const score = (value: string) =>
    [...queryWords].filter((word) => value.toLowerCase().includes(word)).length;
  const entries = profile.entries
    .map((entry, i) => ({
      ref: `E${i + 1}`,
      kind: entry.kind,
      title: safe(entry.title),
      org: entry.org ? safe(entry.org) : undefined,
      place: entry.place ? safe(entry.place) : undefined,
      grade: entry.grade ? safe(entry.grade) : undefined,
      start: entry.start,
      end: entry.end,
      current: entry.current,
      academic: entry.academic
        ? {
            ...entry.academic,
            board: entry.academic.board ? safe(entry.academic.board) : undefined,
            university: entry.academic.university ? safe(entry.academic.university) : undefined,
            branch: entry.academic.branch ? safe(entry.academic.branch) : undefined,
          }
        : undefined,
    }))
    .filter((entry) => entry.title);
  const facts = profile.facts
    .map((fact, i) => ({
      ref: `F${i + 1}`,
      entryRef: [...entryRefs].find(([, id]) => id === fact.entryId)?.[0] ?? null,
      text: safe(fact.text),
    }))
    .filter((fact) => fact.text);
  const context = {
    entries: entries
      .sort((a, b) => score(`${b.title} ${b.org ?? ''}`) - score(`${a.title} ${a.org ?? ''}`))
      .slice(0, 40),
    facts: facts.sort((a, b) => score(b.text) - score(a.text)).slice(0, 60),
    skills: profile.skills
      .map((skill) => ({ source: skill.source, name: safe(skill.name) }))
      .filter((skill) => skill.name),
    languages: profile.languages.map(safe).filter(Boolean),
    role: safe(profile.canonicalRole ?? ''),
  };
  const prompt = `PROFILE DATA\n${JSON.stringify(context)}\nHISTORY DATA\n${history
    .slice(-8)
    .map((turn) => `${turn.role}: ${safe(turn.text).slice(0, 1000)}`)
    .join('\n')}\nLATEST USER DATA\n---\n${safeText}\n---`;
  const plan = await buildPipelineDeps().llm.generate({
    model: 'flash-lite',
    system: PROFILE_SYSTEM,
    prompt,
    schema: ModelPlan,
    maxOutputTokens: 6000,
  });
  if (plan.actions.length > 20)
    throw new AppError(422, 'invalid_plan', 'Please make fewer profile changes in one message.');
  if (plan.question)
    return {
      reply: `${safe(plan.reply)}\n${safe(plan.question)}`.trim(),
      question: safe(plan.question),
      changes: [],
      safeText,
    };
  for (const action of plan.actions) {
    if (
      action.type === 'upsert_entry' &&
      /^N\d{1,3}$/.test(action.ref) &&
      !entryRefs.has(action.ref)
    )
      entryRefs.set(action.ref, randomUUID());
    if (
      action.type === 'upsert_fact' &&
      /^NF\d{1,3}$/.test(action.ref) &&
      !factRefs.has(action.ref)
    )
      factRefs.set(action.ref, randomUUID());
  }
  const resolve = (refs: Map<string, string>, ref: string) => {
    const id = refs.get(ref);
    if (!id)
      throw new AppError(
        422,
        'invalid_plan',
        'I could not identify that record. Specify which entry you mean.',
      );
    return id;
  };
  const changes: ProfileChange[] = [];
  for (const action of plan.actions) {
    if (
      'quote' in action &&
      (!action.quote.trim() || !normalized(safeText).includes(normalized(action.quote)))
    )
      throw new AppError(
        422,
        'ungrounded_plan',
        'I could not trace that change to your message. Please rephrase it or use the manual editor.',
      );
    switch (action.type) {
      case 'set_target':
        changes.push({ type: action.type, role: safe(action.role) });
        break;
      case 'upsert_entry': {
        const id = resolve(entryRefs, action.ref);
        const previous = profile.entries.find((entry) => entry.id === id);
        const entry = {
          ...previous,
          ...action.entry,
          id,
          academic: action.entry.academic
            ? { ...previous?.academic, ...action.entry.academic }
            : previous?.academic,
        };
        for (const key of ['org', 'place'] as const) {
          const value = entry[key];
          if (
            value &&
            value !== previous?.[key] &&
            !normalized(action.quote).includes(normalized(value))
          )
            throw new AppError(
              422,
              'ungrounded_plan',
              'That organization or location was not present in your message. Please clarify it or use the manual editor.',
            );
        }
        if (entry.academic) {
          for (const key of ['board', 'university', 'branch'] as const) {
            const value = entry.academic[key];
            if (
              value &&
              value !== previous?.academic?.[key] &&
              !normalized(action.quote).includes(normalized(value))
            )
              throw new AppError(
                422,
                'ungrounded_plan',
                'That board, university or branch was not present in your message. Please provide it explicitly.',
              );
          }
          const result = entry.academic.result;
          const oldResult = previous?.academic?.result;
          if (result) {
            const numbers = new Set(
              (action.quote.match(/(?<![\p{L}\p{N}])\d+(?:\.\d+)?/gu) ?? []).map(Number),
            );
            if (
              !(oldResult?.kind === result.kind && oldResult.value === result.value) &&
              !numbers.has(result.value)
            )
              throw new AppError(
                422,
                'ungrounded_plan',
                'The academic score was not present in your message. Enter it explicitly without converting it.',
              );
            if (
              oldResult?.kind !== result.kind &&
              !(
                result.kind === 'percentage'
                  ? /%|\bpercent(?:age)?\b|प्रतिशत/i
                  : /\b(?:cgpa|gpa)\b/i
              ).test(action.quote)
            )
              throw new AppError(
                422,
                'ungrounded_plan',
                'Specify whether this result is a percentage or CGPA. I cannot infer or convert it.',
              );
            if (
              result.kind === 'cgpa' &&
              !(oldResult?.kind === 'cgpa' && oldResult.scale === result.scale)
            ) {
              const scale = `${String(result.scale).replace('.', '\\.')}${Number.isInteger(result.scale) ? '(?:\\.0+)?' : '0*'}`;
              const statedScale = new RegExp(
                `(?:out\\s*of|/|scale(?:\\s+of)?|maximum(?:\\s+of)?)\\s*${scale}(?![\\d.])|(?<![\\d.])${scale}\\s*[- ]?point\\b`,
                'i',
              );
              if (!numbers.has(result.scale) || !statedScale.test(action.quote))
                throw new AppError(
                  422,
                  'ungrounded_plan',
                  'Provide the CGPA maximum scale explicitly, for example “out of 10”. I cannot invent a scale.',
                );
            }
          }
        }
        if (
          checkGrounding(
            `${entry.title} ${entry.org ?? ''} ${entry.start ?? ''} ${entry.end ?? ''} ${entry.grade ?? ''}`,
            [
              {
                text: `${action.quote} ${previous ? `${previous.title} ${previous.org ?? ''} ${previous.start ?? ''} ${previous.end ?? ''} ${previous.grade ?? ''}` : ''}`,
              },
            ],
          ).length
        )
          throw new AppError(
            422,
            'ungrounded_plan',
            'The entry included a quantity or date you did not provide. Please use the manual editor.',
          );
        changes.push({ type: action.type, entry });
        break;
      }
      case 'remove_entry':
        changes.push({ type: action.type, id: resolve(entryRefs, action.ref) });
        break;
      case 'upsert_fact': {
        const text = safe(action.text);
        if (
          !text ||
          checkGrounding(text, [{ text: action.quote }], {
            organizations: profile.entries.flatMap((entry) => (entry.org ? [entry.org] : [])),
            skills: profile.skills,
          }).length
        )
          throw new AppError(
            422,
            'ungrounded_plan',
            'A proposed fact added something your message did not support. Rephrase it or enter the fact manually.',
          );
        changes.push({
          type: action.type,
          fact: {
            id: resolve(factRefs, action.ref),
            entryId: action.entryRef ? resolve(entryRefs, action.entryRef) : null,
            text,
            originalText: action.quote,
            source: 'answer',
          },
        });
        break;
      }
      case 'remove_fact':
        changes.push({ type: action.type, id: resolve(factRefs, action.ref) });
        break;
      case 'set_skills': {
        const skills = action.skills.map((skill) => {
          const current = profile.skills.find(
            (current) => normalized(current.name) === normalized(skill.name),
          );
          if (!current && !normalized(action.quote).includes(normalized(skill.name)))
            throw new AppError(
              422,
              'ungrounded_plan',
              'A skill was not present in your message. Please name it explicitly.',
            );
          return { name: safe(skill.name), source: current?.source ?? ('self-declared' as const), ...(current?.sourceEvidence ? { sourceEvidence: current.sourceEvidence } : {}) };
        });
        changes.push({ type: action.type, skills });
        break;
      }
      case 'set_languages': {
        const languages = action.languages.map(safe).filter(Boolean);
        if (
          languages.some(
            (language) =>
              !profile.languages.some((current) => normalized(current) === normalized(language)) &&
              !normalized(action.quote).includes(normalized(language)),
          )
        )
          throw new AppError(
            422,
            'ungrounded_plan',
            'A language was not present in your message. Please name it explicitly.',
          );
        changes.push({ type: action.type, languages });
        break;
      }
    }
  }
  applyProfileChanges(profile, changes);
  return { reply: safe(plan.reply), changes, safeText };
}
