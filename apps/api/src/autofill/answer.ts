import {
  AUTOFILL_SYSTEM,
  AutofillAiResponse,
  ProfileKey,
  checkGrounding,
  fieldContextText,
  fixedTopic,
  unsafeField,
  validateAiResult,
  type AutofillAiResult,
  type AutofillRequest,
} from '@roleground/core/autofill';
import { profileData, sanitizeCareerText, type CareerProfile } from '@roleground/core/profile';
import { buildPipelineDeps } from '../pipelineDeps.js';

export async function prepareAutofillAnswers(
  profile: CareerProfile,
  request: AutofillRequest,
  privateAnswers: string[],
): Promise<AutofillAiResponse> {
  const data = profileData(profile);
  const safe = (text: string) => sanitizeCareerText(text, data, privateAnswers);
  const results = new Map<string, AutofillAiResult>();
  const fields = request.fields.filter((field) => {
    const topic = fixedTopic(field);
    const excluded = !!topic || unsafeField(fieldContextText(field)) || field.type === 'file';
    if (excluded)
      results.set(field.id, {
        id: field.id,
        kind: 'blank',
        reason: topic ? 'fixed_topic' : 'unsupported',
      });
    return !excluded;
  });
  if (!fields.length) return { results: [...results.values()] };
  const facts = profile.facts
    .map((fact, index) => ({ alias: `F${index + 1}`, id: fact.id, text: safe(fact.text) }))
    .filter((fact) => fact.text);
  const evidence = facts.slice(0, 100);
  const descriptors = fields.map((field) => ({
    ...field,
    label: safe(field.label),
    helpText: safe(field.helpText ?? ''),
    section: safe(field.section ?? ''),
    options: field.options?.map(safe),
  }));
  const context = safe(request.jobDescription ?? '').slice(0, 20_000);
  const careerKeys = ProfileKey.options.filter(
    (key) =>
      ![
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
        'addressLine1',
        'addressLine2',
        'state',
        'postalCode',
        'country',
        'nationality',
        'dateOfBirth',
      ].includes(key),
  );
  const prompt = `PROFILE KEY NAMES\n${careerKeys.join(', ')}\nCONFIRMED FACT DATA\n${JSON.stringify(evidence.map(({ alias, text }) => ({ alias, text })))}\nFORM FIELD DATA\n${JSON.stringify(descriptors)}\nJOB/FORM CONTEXT DATA\n---\n${context}\n---`;
  const llm = buildPipelineDeps().llm;
  const generated = await llm.generate({
    model: 'flash-lite',
    system: AUTOFILL_SYSTEM,
    prompt,
    schema: AutofillAiResponse,
    maxOutputTokens: 7000,
  });
  const fieldById = new Map(fields.map((field) => [field.id, field]));
  const resolve = (result: AutofillAiResult): AutofillAiResult => {
    const field = fieldById.get(result.id);
    if (!field) return { id: result.id, kind: 'blank', reason: 'unsupported' };
    let checked = validateAiResult(result, field);
    if (checked.kind === 'answer' || checked.kind === 'option') {
      const refs = checked.factIds ?? [];
      const cited = refs.map((ref) => evidence.find((fact) => fact.alias === ref));
      if (!refs.length || cited.some((fact) => !fact) || new Set(refs).size !== refs.length)
        return { id: field.id, kind: 'blank', reason: 'no_facts' };
      const text =
        checked.kind === 'answer'
          ? checked.text
          : checked.indexes.map((index) => field.options![index]).join('\n');
      if (
        safe(text) !== text ||
        checkGrounding(
          text,
          cited.filter((fact) => !!fact),
          {
            organizations: profile.entries.flatMap((entry) => (entry.org ? [entry.org] : [])),
            skills: profile.skills,
          },
        ).length
      )
        return { id: field.id, kind: 'blank', reason: 'grounding_failed' };
      checked = { ...checked, factIds: cited.map((fact) => fact!.id) };
    }
    return checked;
  };
  for (const result of generated.results) {
    if (!fieldById.has(result.id) || results.has(result.id)) continue;
    results.set(result.id, resolve(result));
  }
  const failed = fields.filter(
    (field) =>
      results.get(field.id)?.kind === 'blank' &&
      (results.get(field.id) as { reason?: string }).reason === 'grounding_failed',
  );
  if (failed.length) {
    try {
      const repair = await llm.generate({
        model: 'flash-lite',
        system: AUTOFILL_SYSTEM,
        prompt: `${prompt}\nRewrite ONLY these field IDs, with fewer claims supported by the cited facts: ${failed.map((field) => field.id).join(', ')}. Prior candidates failed grounding.`,
        schema: AutofillAiResponse,
        maxOutputTokens: 4000,
      });
      for (const result of repair.results)
        if (failed.some((field) => field.id === result.id)) results.set(result.id, resolve(result));
    } catch {
      /* Keep the explicit grounding failure if a repair is unavailable. */
    }
  }
  for (const field of fields)
    if (!results.has(field.id))
      results.set(field.id, { id: field.id, kind: 'blank', reason: 'no_facts' });
  return { results: request.fields.map((field) => results.get(field.id)!) };
}
