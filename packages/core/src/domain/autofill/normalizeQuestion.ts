import type {
  AnswerScope,
  FieldDescriptor,
  FormContext,
  SavedAnswer,
  SavedAnswerInput,
} from '../../contracts/autofill.js';
import { fixedTopic } from './localMatch.js';

export function normalizeQuestion(text: string): string {
  return text
    .normalize('NFKC')
    .toLocaleLowerCase('en')
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/[?:]$/, '')
    .replace(/\s+\*+$/, '')
    .trim();
}

export function answerSignature(answer: SavedAnswerInput): string {
  const scope = answer.scope;
  return JSON.stringify([
    normalizeQuestion(answer.question),
    normalizeQuestion(answer.section ?? ''),
    answer.fieldType,
    (answer.options ?? []).map(normalizeQuestion),
    scope.kind,
    scope.kind === 'site'
      ? scope.host.toLowerCase()
      : scope.kind === 'employer'
        ? normalizeQuestion(scope.employer)
        : '',
    normalizeQuestion(scope.country ?? ''),
    normalizeQuestion(scope.currency ?? ''),
  ]);
}

export function scopeMatches(scope: AnswerScope, host: string, context: FormContext = {}): boolean {
  if (scope.kind === 'site' && scope.host.toLowerCase() !== host.toLowerCase()) return false;
  if (
    scope.kind === 'employer' &&
    (!context.employer || normalizeQuestion(scope.employer) !== normalizeQuestion(context.employer))
  )
    return false;
  if (
    scope.country &&
    (!context.country || normalizeQuestion(scope.country) !== normalizeQuestion(context.country))
  )
    return false;
  if (
    scope.currency &&
    (!context.currency || normalizeQuestion(scope.currency) !== normalizeQuestion(context.currency))
  )
    return false;
  return true;
}

export function findSavedAnswer(
  field: FieldDescriptor,
  answers: SavedAnswer[],
  host: string,
  context: FormContext = {},
): SavedAnswer | undefined {
  return answers.find((answer) => {
    if (
      normalizeQuestion(answer.question) !== normalizeQuestion(field.label) ||
      answer.fieldType !== field.type ||
      !scopeMatches(answer.scope, host, context)
    )
      return false;
    if (
      answer.section &&
      normalizeQuestion(answer.section) !== normalizeQuestion(field.section ?? '')
    )
      return false;
    if (
      JSON.stringify((answer.options ?? []).map(normalizeQuestion)) !==
      JSON.stringify((field.options ?? []).map(normalizeQuestion))
    )
      return false;
    const topic = fixedTopic(field) ?? answer.topic;
    if (topic && !fixedTopic({ label: field.label }) && !answer.section) return false;
    if (
      topic &&
      ['workAuthorization', 'sponsorship', 'salary'].includes(topic) &&
      answer.scope.kind !== 'site' &&
      !answer.scope.country
    )
      return false;
    if (topic === 'salary' && answer.scope.kind !== 'site' && !answer.scope.currency) return false;
    return true;
  });
}
