import type {
  AnswerScope,
  FieldDescriptor,
  FormContext,
  SavedAnswer,
  SavedAnswerInput,
} from '../../contracts/autofill.js';
import {
  academicLevelConflict,
  academicLevelFor,
  fieldContextText,
  fixedTopic,
  localMatch,
} from './localMatch.js';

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
  const signature: unknown[] = [
    normalizeQuestion(answer.question),
    normalizeQuestion(answer.section ?? ''),
    answer.fieldType,
    (answer.options ?? []).map(normalizeQuestion),
    scope.kind,
    scope.kind === 'site' || scope.kind === 'form'
      ? scope.host.toLowerCase()
      : scope.kind === 'employer'
        ? normalizeQuestion(scope.employer)
        : '',
    normalizeQuestion(scope.country ?? ''),
    normalizeQuestion(scope.currency ?? ''),
  ];
  if (scope.kind === 'form') signature.push(scope.formKey);
  if (answer.academicLevel) signature.push(`academic:${answer.academicLevel}`);
  return JSON.stringify(signature);
}

export function scopeMatches(scope: AnswerScope, host: string, context: FormContext = {}): boolean {
  if (scope.kind === 'site' && scope.host.toLowerCase() !== host.toLowerCase()) return false;
  if (
    scope.kind === 'form' &&
    (scope.host.toLowerCase() !== host.toLowerCase() ||
      !context.formKey ||
      scope.formKey !== context.formKey)
  )
    return false;
  if (
    scope.kind === 'employer' &&
    (!context.employerConfirmed ||
      !context.employer ||
      normalizeQuestion(scope.employer) !== normalizeQuestion(context.employer))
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
  const matches = answers.filter((answer) => {
    if (academicLevelConflict(field)) return false;
    if (
      [
        'school',
        'degree',
        'fieldOfStudy',
        'graduationYear',
        'grade',
        'board',
        'university',
        'percentage',
        'cgpa',
        'gradingScale',
      ].includes(localMatch(field) ?? '') &&
      !academicLevelFor(field)
    )
      return false;
    if (
      academicLevelFor(field) !== answer.academicLevel &&
      (academicLevelFor(field) || answer.academicLevel)
    )
      return false;
    if (
      ![answer.question, ...(answer.aliases ?? [])].some(
        (question) => normalizeQuestion(question) === normalizeQuestion(field.label),
      ) ||
      answer.fieldType !== field.type ||
      !scopeMatches(answer.scope, host, context)
    )
      return false;
    if (answer.scope.kind === 'site') {
      const sameForm = !!context.formKey && answer.source?.formKey === context.formKey;
      const sameEmployer =
        !!context.employerConfirmed &&
        !!context.employer &&
        !!answer.source?.employer &&
        normalizeQuestion(answer.source.employer) === normalizeQuestion(context.employer);
      if (
        !sameForm &&
        !sameEmployer &&
        (companyQuestion(fieldContextText(field)) || fixedTopic(field))
      )
        return false;
    }
    if (answer.scope.kind === 'global' && companyQuestion(fieldContextText(field))) return false;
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
      answer.scope.kind !== 'form' &&
      !answer.scope.country
    )
      return false;
    if (
      topic === 'salary' &&
      !['site', 'form'].includes(answer.scope.kind) &&
      !answer.scope.currency
    )
      return false;
    return true;
  });
  const rank = (answer: SavedAnswer) =>
    answer.scope.kind === 'employer'
      ? 3
      : answer.scope.kind === 'form'
        ? 2
        : answer.scope.kind === 'global'
          ? 1
          : 0;
  const best = Math.max(...matches.map(rank));
  const choices = matches.filter((answer) => rank(answer) === best);
  return choices.length === 1 ? choices[0] : undefined;
}

export function companyQuestion(text: string): boolean {
  return /why.*(join|work|company|employer|interest)|interest.*(company|employer|role)|motivation.*(company|employer|role)/i.test(
    text,
  );
}
