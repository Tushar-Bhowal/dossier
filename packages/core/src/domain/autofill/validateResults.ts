import type { AutofillAiResult, FieldDescriptor } from '../../contracts/autofill.js';
import { fieldContextText, fixedTopic, unsafeField } from './localMatch.js';

const CAREER_KEYS = new Set([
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
  'board',
  'university',
  'percentage',
  'cgpa',
  'gradingScale',
]);

export function validateAiResult(
  result: AutofillAiResult,
  field: FieldDescriptor,
): AutofillAiResult {
  const blank = (reason: 'unsupported' | 'fixed_topic' | 'no_facts'): AutofillAiResult => ({
    id: field.id,
    kind: 'blank',
    reason,
  });
  if (result.id !== field.id || unsafeField(fieldContextText(field))) return blank('unsupported');
  if (fixedTopic(field)) return blank('fixed_topic');
  if (field.type === 'file') return blank('unsupported');
  if (result.kind === 'profile' && !CAREER_KEYS.has(result.key)) return blank('unsupported');
  const choices = ['select', 'radio', 'checkbox', 'combobox'].includes(field.type);
  if (result.kind === 'option') {
    if (
      !choices ||
      !result.indexes.length ||
      (!field.multiple && result.indexes.length !== 1) ||
      result.indexes.some((i) => i < 0 || i >= (field.options?.length ?? 0)) ||
      new Set(result.indexes).size !== result.indexes.length
    )
      return blank('unsupported');
  } else if (result.kind === 'answer') {
    if (
      choices ||
      !['text', 'textarea'].includes(field.type) ||
      !result.text.trim() ||
      !result.factIds.length ||
      result.text.length > Math.min(field.maxLength ?? 4000, 4000)
    )
      return blank('no_facts');
  }
  return result;
}
