import { FormContext, SavedAnswerWrite, academicLevelConflict, academicLevelFor, answerSignature, fieldContextText, findSavedAnswer, fixedTopic, localMatch, unsafeField, type SavedAnswer } from '@roleground/core/autofill';
import type { AnswerReview, FillOutcome, ReviewedAnswer, SaveScope, ScanSnapshot } from './types';
import { EDUCATION_KEYS, JOB_KEYS } from './profileValues';

export async function digest(text: string): Promise<string> {
  return [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)))].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

export async function formKeyFor(href: string, identity: string): Promise<string> {
  const url = new URL(href);
  return digest(JSON.stringify([url.origin, url.pathname, identity]));
}

export function confirmedContext(input: unknown, formKey: string): FormContext {
  const context = FormContext.parse(input);
  const employer = context.employer?.trim();
  return { ...context, formKey, employer: employer || undefined, employerConfirmed: !!employer && context.employerConfirmed === true };
}

export async function createAnswerReview(scan: ScanSnapshot, values: FillOutcome[], readNonce: string, answers: SavedAnswer[], input: FormContext, scope: SaveScope, dismissed: Set<string>): Promise<AnswerReview | null> {
  if (!['form', 'employer', 'global'].includes(scope)) throw new Error('Choose a reuse scope.');
  const context = confirmedContext(input, scan.formKey);
  if (scope === 'employer' && !context.employerConfirmed) throw new Error('Confirm the company before saving employer answers, or keep this form scope.');
  const rows: ReviewedAnswer[] = [];
  const fingerprintParts: unknown[] = [];
  const safeTitle = (title: string) => {
    let result = title.replace(/https?:\/\/\S+/gi, '');
    for (const value of values.map((item) => item.value.trim()).filter((value) => value.length >= 2).sort((a, b) => b.length - a.length)) result = result.replace(new RegExp(value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi'), '');
    return result.replace(/\s+/g, ' ').trim().slice(0, 200) || 'Application form';
  };
  for (const field of scan.fields) {
    const value = values.find((item) => item.id === field.id);
    const key = localMatch(field);
    if (!value || value.status === 'missing' || !value.value.trim() || value.value.length > 4000 || field.type === 'file' || unsafeField(fieldContextText(field))) continue;
    if (/\b(?:consent|terms|privacy|certif\w*|attest\w*|subscribe|marketing)\b|authori[sz]e.*(?:contact|process|share|collect|background|check)/i.test(fieldContextText(field))) continue;
    if (key && !EDUCATION_KEYS.has(key) && !JOB_KEYS.has(key) && !['languages', 'skills'].includes(key)) continue;
    if (academicLevelConflict(field) || key && EDUCATION_KEYS.has(key) && !academicLevelFor(field)) continue;
    if (field.formAmbiguous && scope === 'form') continue;
    fingerprintParts.push([field.formKey, field.label, field.section, field.type, field.options, academicLevelFor(field), value.value]);
    const fieldContext = { ...context, formKey: field.formKey };
    const matched = findSavedAnswer(field, answers, field.host, fieldContext);
    const qualifiers = { ...(context.country?.trim() ? { country: context.country.trim() } : {}), ...(context.currency?.trim() ? { currency: context.currency.trim() } : {}) };
    const draft = {
      question: field.label, section: field.section, academicLevel: academicLevelFor(field), answer: value.value.trim(), fieldType: field.type, options: field.options, topic: fixedTopic(field),
      scope: scope === 'employer' ? { kind: 'employer' as const, employer: context.employer!, ...qualifiers } : scope === 'global' ? { kind: 'global' as const, ...qualifiers } : { kind: 'form' as const, host: field.host, formKey: field.formKey, ...qualifiers },
      source: { host: field.host, formKey: field.formKey, title: safeTitle(field.formTitle), ...(context.employerConfirmed ? { employer: context.employer } : {}), savedAt: new Date().toISOString() },
    };
    const canonicalDraft = matched ? { ...draft, question: matched.question, section: matched.section } : draft;
    const aliasTarget = matched && answerSignature(canonicalDraft) === answerSignature(matched) ? matched : undefined;
    const previous = answers.find((answer) => answerSignature(answer) === answerSignature(draft)) ?? aliasTarget;
    if (previous?.answer.trim() === value.value.trim()) continue;
    const write = SavedAnswerWrite.safeParse({ ...(previous && aliasTarget && previous.id === aliasTarget.id ? canonicalDraft : draft), ...(previous ? { id: previous.id, version: previous.version, aliases: previous.aliases } : { version: 0 }) });
    if (!write.success) continue;
    if (!rows.some((row) => answerSignature(row.write) === answerSignature(write.data) && row.answer === value.value)) rows.push({ fieldId: field.id, question: field.label, answer: value.value, write: write.data });
  }
  if (!rows.length) return null;
  const fingerprint = await digest(JSON.stringify([scan.formKey, context, scope, fingerprintParts]));
  if (dismissed.has(fingerprint)) return null;
  return { id: crypto.randomUUID(), readNonce, scanToken: scan.token, fingerprint, host: scan.host, formKey: scan.formKey, title: scan.title, context, scope, rows };
}
