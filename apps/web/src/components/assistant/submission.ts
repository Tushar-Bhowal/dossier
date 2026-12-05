import { RESUME_SECTIONS, type ResumeUpdateScope } from '@roleground/core/profile';
import type { ChatThreadId } from '@roleground/core/applications';

export type AssistantSubmission =
  | { kind: 'text'; text: string; pastedText?: string }
  | { kind: 'resume'; taskId: string; text: string };

export type ResumeTaskPhase =
  | 'reading'
  | 'ocr'
  | 'attached'
  | 'needs_clarification'
  | 'extracting_and_checking'
  | 'comparing'
  | 'awaiting_confirmation'
  | 'partial'
  | 'paused'
  | 'failed'
  | 'saving';

export interface ResumeReceipt {
  id: string;
  threadId: ChatThreadId;
  createdAt: string;
  outcome: 'saved' | 'unchanged';
}

export const FULL_RESUME_SCOPE: ResumeUpdateScope = {
  sections: [...RESUME_SECTIONS],
  preserveContact: false,
  preservePersonal: false,
};

export function resumeIntent(text: string): ResumeUpdateScope | null {
  const normalized = text
    .toLowerCase()
    .trim()
    .replace(/[.!?]+$/, '');
  const command =
    /^(?:please )?(only |just )?(?:update|populate|import|add|fill(?: in)?|refresh) (.+)$/.exec(
      normalized,
    );
  if (!command) return null;
  const request = command[2]!;
  const preserve =
    /(?:[,;.]? (?:and )?(?:keep|preserve|retain) (?:my )?(contact details|contact information|personal details|personal information))$/;
  const preserved = preserve.exec(request)?.[1];
  const target = request
    .replace(preserve, '')
    .replace(
      / (?:from|with|using) (?:(?:this|my|the) )?(?:attached )?(?:resume|cv|file|attachment)$/,
      '',
    );
  if (!command[1] && /^(?:my |the )?profile$/.test(target))
    return {
      ...FULL_RESUME_SCOPE,
      preserveContact: !!preserved?.startsWith('contact'),
      preservePersonal: !!preserved?.startsWith('personal'),
    };

  const sectionNames = {
    experience: 'experience',
    employment: 'experience',
    'work history': 'experience',
    education: 'education',
    academics: 'education',
    projects: 'projects',
    certifications: 'certifications',
    skills: 'skills',
    languages: 'languages',
  } as const;
  const labels = target
    .replace(/^(?:only |just )?/, '')
    .replace(/^my /, '')
    .replace(/ (?:only|just)$/, '')
    .split(/, *(?:and )?| and /);
  if (!labels.every((label) => Object.hasOwn(sectionNames, label))) return null;
  return {
    sections: [...new Set(labels.map((label) => sectionNames[label as keyof typeof sectionNames]))],
    preserveContact: true,
    preservePersonal: true,
  };
}
