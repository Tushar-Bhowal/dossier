import { z } from 'zod';
import { AcademicLevel } from './resume.js';

export const FieldType = z.enum([
  'text',
  'email',
  'tel',
  'url',
  'number',
  'date',
  'textarea',
  'select',
  'radio',
  'checkbox',
  'combobox',
  'file',
]);
export type FieldType = z.infer<typeof FieldType>;

// Labels and options come from an untrusted page: capped, never treated as instructions.
export const FieldDescriptor = z.object({
  id: z.string().max(40),
  type: FieldType,
  label: z.string().max(300),
  section: z.string().max(120).optional(),
  helpText: z.string().max(500).optional(),
  autocomplete: z.string().max(100).optional(),
  academicLevel: AcademicLevel.optional(),
  options: z.array(z.string().max(200)).max(200).optional(),
  required: z.boolean(),
  maxLength: z.int().positive().optional(),
  multiple: z.boolean().optional(),
});
export type FieldDescriptor = z.infer<typeof FieldDescriptor>;

export const ProfileKey = z.enum([
  'firstName',
  'lastName',
  'fullName',
  'email',
  'phone',
  'location',
  'city',
  'linkedin',
  'github',
  'portfolio',
  'otherLink',
  'currentTitle',
  'currentCompany',
  'yearsExperience',
  'school',
  'degree',
  'fieldOfStudy',
  'graduationYear',
  'grade',
  'languages',
  'skills',
  'addressLine1',
  'addressLine2',
  'state',
  'postalCode',
  'country',
  'nationality',
  'dateOfBirth',
  'board',
  'university',
  'percentage',
  'cgpa',
  'gradingScale',
]);
export type ProfileKey = z.infer<typeof ProfileKey>;

// Sensitive topics: answered only from saved answers, never by the AI.
export const FixedTopic = z.enum([
  'workAuthorization',
  'sponsorship',
  'salary',
  'noticePeriod',
  'relocation',
  'eeoGender',
  'eeoEthnicity',
  'eeoVeteran',
  'eeoDisability',
  'other',
]);
export type FixedTopic = z.infer<typeof FixedTopic>;

export const FormContext = z.object({
  employer: z.string().max(160).optional(),
  employerConfirmed: z.boolean().optional(),
  formKey: z
    .string()
    .regex(/^[a-f0-9]{64}$/)
    .optional(),
  country: z.string().max(80).optional(),
  currency: z.string().max(12).optional(),
});
export type FormContext = z.infer<typeof FormContext>;

export const AutofillRequest = z.object({
  fields: z.array(FieldDescriptor).min(1).max(60),
  jobDescription: z.string().max(20_000).optional(),
  // For logging and quota only; never the full URL.
  host: z.string().max(200),
  context: FormContext.optional(),
});
export type AutofillRequest = z.infer<typeof AutofillRequest>;

export const BlankReason = z.enum([
  'no_facts',
  'fixed_topic',
  'grounding_failed',
  'unsupported',
  'ai_unavailable',
]);
export type BlankReason = z.infer<typeof BlankReason>;

export const FieldResult = z.discriminatedUnion('kind', [
  z.object({
    id: z.string(),
    kind: z.literal('profile'),
    key: ProfileKey,
    text: z.string().max(4000),
  }),
  z.object({ id: z.string(), kind: z.literal('option'), indexes: z.array(z.int().min(0)).min(1) }),
  z.object({
    id: z.string(),
    kind: z.literal('answer'),
    text: z.string().max(4000),
    factIds: z.array(z.string()).min(1),
  }),
  z.object({
    id: z.string(),
    kind: z.literal('saved'),
    savedAnswerId: z.string(),
    text: z.string().max(4000),
  }),
  // The resume PDF the user picked once in the panel.
  z.object({ id: z.string(), kind: z.literal('file'), fileName: z.string().max(200) }),
  z.object({
    id: z.string(),
    kind: z.literal('blank'),
    reason: BlankReason,
    topic: FixedTopic.optional(),
  }),
]);
export type FieldResult = z.infer<typeof FieldResult>;

export const AutofillResponse = z.object({ results: z.array(FieldResult) });
export type AutofillResponse = z.infer<typeof AutofillResponse>;

export const AnswerScope = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('global'),
    country: z.string().max(80).optional(),
    currency: z.string().max(12).optional(),
  }),
  z.object({
    kind: z.literal('employer'),
    employer: z.string().trim().min(1).max(160),
    country: z.string().max(80).optional(),
    currency: z.string().max(12).optional(),
  }),
  z.object({
    kind: z.literal('site'),
    host: z.string().trim().min(1).max(200),
    country: z.string().max(80).optional(),
    currency: z.string().max(12).optional(),
  }),
  z.object({
    kind: z.literal('form'),
    host: z.string().trim().min(1).max(200),
    formKey: z.string().regex(/^[a-f0-9]{64}$/),
    country: z.string().max(80).optional(),
    currency: z.string().max(12).optional(),
  }),
]);
export type AnswerScope = z.infer<typeof AnswerScope>;

export const SavedAnswerInput = z.object({
  question: z.string().trim().min(1).max(300),
  academicLevel: AcademicLevel.optional(),
  section: z.string().max(120).optional(),
  aliases: z.array(z.string().trim().min(1).max(300)).max(20).optional(),
  source: z
    .object({
      host: z.string().trim().min(1).max(200),
      formKey: z.string().regex(/^[a-f0-9]{64}$/),
      title: z.string().max(200).optional(),
      employer: z.string().max(160).optional(),
      savedAt: z.iso.datetime(),
    })
    .optional(),
  answer: z.string().trim().min(1).max(4000),
  topic: FixedTopic.optional(),
  fieldType: FieldType,
  options: z.array(z.string().max(200)).max(200).optional(),
  scope: AnswerScope,
});
export type SavedAnswerInput = z.infer<typeof SavedAnswerInput>;
export const SavedAnswerWrite = SavedAnswerInput.extend({
  id: z.string().min(1).max(80).optional(),
  version: z.int().min(0),
}).refine((value) => (value.version === 0 ? !value.id : !!value.id), {
  message: 'New answers need version 0; updates need an ID and its current version',
});
export type SavedAnswerWrite = z.infer<typeof SavedAnswerWrite>;

export const SavedAnswer = SavedAnswerInput.extend({
  id: z.string(),
  question: z.string().max(300),
  normalized: z.string().max(300),
  answer: z.string().max(4000),
  topic: FixedTopic.optional(),
  updatedAt: z.iso.datetime(),
  version: z.int().positive(),
});
export type SavedAnswer = z.infer<typeof SavedAnswer>;

export const AutofillAiResult = z.discriminatedUnion('kind', [
  z.object({ id: z.string(), kind: z.literal('profile'), key: ProfileKey }),
  z.object({
    id: z.string(),
    kind: z.literal('option'),
    indexes: z.array(z.int().min(0)),
    factIds: z.array(z.string()).optional(),
  }),
  z.object({
    id: z.string(),
    kind: z.literal('answer'),
    text: z.string().max(4000),
    factIds: z.array(z.string()),
  }),
  z.object({ id: z.string(), kind: z.literal('blank'), reason: BlankReason }),
]);
export type AutofillAiResult = z.infer<typeof AutofillAiResult>;
export const AutofillAiResponse = z.object({ results: z.array(AutofillAiResult) });
export type AutofillAiResponse = z.infer<typeof AutofillAiResponse>;

export interface ExtensionConnection {
  id: string;
  label: string;
  createdAt: string;
  expiresAt: string;
}
export interface NewExtensionConnection extends ExtensionConnection {
  token: string;
}
