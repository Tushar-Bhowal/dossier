import { z } from 'zod';
import { Entry, Fact, Skill } from './resume.js';

export const RESUME_IMPORT_MAX_PAGES = 20;
export const RESUME_IMPORT_MAX_CHARS = 60_000;
export const RESUME_IMPORT_BATCH_CHARS = 12_000;
export const RESUME_IMPORT_MAX_BLOCKS = 500;

export const ResumeSourceBlock = z.object({
  id: z.string().regex(/^B\d+$/),
  page: z.int().positive().max(RESUME_IMPORT_MAX_PAGES).nullable(),
  text: z.string().min(1).max(1500),
  method: z.enum(['text', 'ocr']),
});
export type ResumeSourceBlock = z.infer<typeof ResumeSourceBlock>;

export const ResumeImportRequest = z.object({
  version: z.int().min(0),
  blocks: z.array(ResumeSourceBlock).min(1).max(100),
}).superRefine((value, ctx) => {
  if (value.blocks.reduce((sum, block) => sum + block.text.length, 0) > RESUME_IMPORT_BATCH_CHARS)
    ctx.addIssue({ code: 'custom', message: 'This extraction batch is too large.', path: ['blocks'] });
  if (new Set(value.blocks.map((block) => block.id)).size !== value.blocks.length)
    ctx.addIssue({ code: 'custom', message: 'Source block IDs must be unique.', path: ['blocks'] });
});
export type ResumeImportRequest = z.infer<typeof ResumeImportRequest>;

export const ResumeImportCoverage = z.object({
  blockId: z.string().regex(/^B\d+$/),
  status: z.enum(['mapped', 'needs_review', 'excluded']),
  reason: z.string().max(400),
});
export type ResumeImportCoverage = z.infer<typeof ResumeImportCoverage>;

export const ResumeImportResult = z.object({
  entries: z.array(Entry).max(100),
  facts: z.array(Fact).max(500),
  skills: z.array(Skill).max(100),
  languages: z.array(z.string().min(1).max(40)).max(30),
  coverage: z.array(ResumeImportCoverage).max(100),
  warnings: z.array(z.string().max(400)).max(200),
});
export type ResumeImportResult = z.infer<typeof ResumeImportResult>;

export function resumeImportBatches(blocks: ResumeSourceBlock[]): ResumeSourceBlock[][] {
  const batches: ResumeSourceBlock[][] = [];
  let current: ResumeSourceBlock[] = [];
  let length = 0;
  for (const block of blocks) {
    ResumeSourceBlock.parse(block);
    if (current.length && (length + block.text.length > RESUME_IMPORT_BATCH_CHARS || current.length >= 100)) {
      batches.push(current);
      current = [];
      length = 0;
    }
    current.push(block);
    length += block.text.length;
  }
  if (current.length) batches.push(current);
  return batches;
}
