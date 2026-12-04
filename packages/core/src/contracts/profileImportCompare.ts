import { z } from 'zod';
import { Entry } from './resume.js';

export const RESUME_SECTIONS = [
  'experience',
  'education',
  'projects',
  'certifications',
  'skills',
  'languages',
  'other',
] as const;
export type ResumeSection = (typeof RESUME_SECTIONS)[number];

export const ResumeUpdateScope = z
  .object({
    sections: z.array(z.enum(RESUME_SECTIONS)).min(1).max(RESUME_SECTIONS.length),
    preserveContact: z.boolean(),
    preservePersonal: z.boolean(),
  })
  .refine(({ sections }) => new Set(sections).size === sections.length);
export type ResumeUpdateScope = z.infer<typeof ResumeUpdateScope>;

export const ResumeRecordIdentity = Entry.pick({
  kind: true,
  title: true,
  org: true,
  start: true,
  end: true,
  current: true,
});
export const ResumeCompareRequest = z.object({
  version: z.int().min(1),
  scope: ResumeUpdateScope,
  entries: z.array(ResumeRecordIdentity).min(1).max(100),
});
export type ResumeCompareRequest = z.infer<typeof ResumeCompareRequest>;

const IncomingRef = z.string().regex(/^I[1-9]\d{0,2}$/);
const ExistingRef = z.string().regex(/^E[1-9]\d{0,2}$/);
const Quote = z
  .object({
    field: z.enum(['title', 'org']),
    quote: z.string().min(1).max(160),
  })
  .strict();

export const ResumeComparisonLinks = z
  .object({
    links: z
      .array(
        z.discriminatedUnion('relation', [
          z
            .object({
              incomingRef: IncomingRef,
              relation: z.literal('same'),
              existingRef: ExistingRef,
              saved: Quote,
              incoming: Quote,
            })
            .strict(),
          z.object({ incomingRef: IncomingRef, relation: z.literal('new') }).strict(),
          z.object({ incomingRef: IncomingRef, relation: z.literal('uncertain') }).strict(),
        ]),
      )
      .max(100),
  })
  .strict();

export const ResumeCompareResult = z.object({
  suggestions: z.array(z.object({ incomingRef: IncomingRef, existingRef: ExistingRef })).max(100),
  unavailable: z.boolean(),
});
export type ResumeCompareResult = z.infer<typeof ResumeCompareResult>;
