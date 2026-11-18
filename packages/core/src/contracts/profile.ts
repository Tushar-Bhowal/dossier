import { z } from 'zod';
import { CareerProfile, Entry, Fact, Skill } from './resume.js';

const HttpUrl = z.url({ protocol: /^https?$/ });
const monthNumber = (date: string) => Number(date.slice(0, 4)) * 12 + Number(date.slice(5) || 1);

export const ProfileData = CareerProfile.omit({ version: true, updatedAt: true })
  .extend({
    entries: z.array(Entry).max(100),
    facts: z.array(Fact).max(500),
    skills: z.array(Skill).max(100),
    languages: z.array(z.string().trim().min(1).max(40)).max(30),
    skillsToLearn: z.array(z.string().trim().min(1).max(60)).max(100),
  })
  .superRefine((data, ctx) => {
    const entries = new Set<string>();
    for (const [index, entry] of data.entries.entries()) {
      if (entries.has(entry.id))
        ctx.addIssue({
          code: 'custom',
          message: 'Duplicate entry ID',
          path: ['entries', index, 'id'],
        });
      entries.add(entry.id);
      if (entry.academic && entry.kind !== 'education')
        ctx.addIssue({
          code: 'custom',
          message: 'Academic details belong to an education entry',
          path: ['entries', index, 'academic'],
        });
      const result = entry.academic?.result;
      if (result?.kind === 'cgpa' && result.value > result.scale)
        ctx.addIssue({
          code: 'custom',
          message: 'CGPA cannot exceed its grading scale',
          path: ['entries', index, 'academic', 'result', 'value'],
        });
      if (entry.link && !HttpUrl.safeParse(entry.link).success)
        ctx.addIssue({
          code: 'custom',
          message: 'Use an http or https link',
          path: ['entries', index, 'link'],
        });
      if (entry.start && entry.end && monthNumber(entry.start) > monthNumber(entry.end))
        ctx.addIssue({
          code: 'custom',
          message: 'End date must follow start date',
          path: ['entries', index, 'end'],
        });
      if (entry.current && entry.end)
        ctx.addIssue({
          code: 'custom',
          message: 'A current entry cannot have an end date',
          path: ['entries', index, 'end'],
        });
    }
    const facts = new Set<string>();
    for (const [index, fact] of data.facts.entries()) {
      if (facts.has(fact.id))
        ctx.addIssue({
          code: 'custom',
          message: 'Duplicate fact ID',
          path: ['facts', index, 'id'],
        });
      facts.add(fact.id);
      if (fact.entryId && !entries.has(fact.entryId))
        ctx.addIssue({
          code: 'custom',
          message: 'Fact references a missing entry',
          path: ['facts', index, 'entryId'],
        });
    }
    for (const [index, link] of data.contact.links.entries()) {
      if (!HttpUrl.safeParse(link.url).success)
        ctx.addIssue({
          code: 'custom',
          message: 'Use an http or https link',
          path: ['contact', 'links', index, 'url'],
        });
    }
  });
export type ProfileData = z.infer<typeof ProfileData>;

export const ProfileSave = z.object({ version: z.int().min(0), data: ProfileData });
export type ProfileSave = z.infer<typeof ProfileSave>;

export const ProfileChange = z.discriminatedUnion('type', [
  z.object({ type: z.literal('set_target'), role: z.string().max(80) }),
  z.object({ type: z.literal('upsert_entry'), entry: Entry }),
  z.object({ type: z.literal('remove_entry'), id: z.string().min(1).max(80) }),
  z.object({ type: z.literal('upsert_fact'), fact: Fact }),
  z.object({ type: z.literal('remove_fact'), id: z.string().min(1).max(80) }),
  z.object({ type: z.literal('set_skills'), skills: z.array(Skill) }),
  z.object({ type: z.literal('set_languages'), languages: z.array(z.string().max(40)) }),
]);
export type ProfileChange = z.infer<typeof ProfileChange>;

export interface ProfileProposal {
  id: string;
  baseVersion: number;
  changes: ProfileChange[];
  preview: ProfileData;
  summary: string[];
  expiresAt: string;
}
export interface ProfileTurn {
  role: 'user' | 'assistant';
  text: string;
  createdAt: string;
}
export interface ProfileChatView {
  turns: ProfileTurn[];
  pending: ProfileProposal | null;
}
export interface ProfileChatResult extends ProfileChatView {
  reply: string;
  question?: string;
  privateInput?: boolean;
}
export const ProfileChatRequest = z.object({
  text: z.string().trim().min(1).max(20_000),
  version: z.int().positive(),
});
export type ProfileChatRequest = z.infer<typeof ProfileChatRequest>;

export function profileData(profile: z.infer<typeof CareerProfile>): ProfileData {
  return ProfileData.parse(profile);
}

export function emptyProfile(name: string): ProfileData {
  return {
    region: 'IN',
    contact: { name: name.trim(), links: [] },
    entries: [],
    facts: [],
    skills: [],
    languages: [],
    skillsToLearn: [],
  };
}
