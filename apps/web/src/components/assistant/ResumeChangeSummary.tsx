import { resumeProfileDiff, scopedResumeResult } from '@roleground/core/profile';
import type { ResumeImportDraft } from './useResumeImport';
import type { ResumeTask } from './useResumeTask';

export function ResumeChangeSummary({
  draft,
  task,
}: {
  draft: ResumeImportDraft;
  task: ResumeTask;
}) {
  if (!draft.review || !draft.scope) return null;
  const { scope, base, review } = draft;
  const diff = resumeProfileDiff(base, review);
  const newFacts = review.facts.filter((fact) => !base.facts.some(({ id }) => fact.id === id));
  const newSkills = review.skills.filter(
    (skill) => !base.skills.some(({ name }) => skill.name === name),
  );
  const newLanguages = review.languages.filter((language) => !base.languages.includes(language));
  const unchanged = base.entries.filter(
    (entry) =>
      review.entries.some((item) => item.id === entry.id) &&
      !diff.changed.some(({ id }) => id === entry.id),
  ).length;
  const outside = draft.batches.reduce((count, { result }) => {
    if (!result) return count;
    const scoped = scopedResumeResult(result, scope);
    return (
      count +
      result.entries.length -
      scoped.entries.length +
      result.facts.length -
      scoped.facts.length +
      result.skills.length -
      scoped.skills.length +
      result.languages.length -
      scoped.languages.length
    );
  }, 0);
  const additions = [
    ...diff.added.map((entry) => [entry.title, entry.org].filter(Boolean).join(' · ')),
    ...newFacts.map(({ text }) => text),
    ...newSkills.map(({ name }) => name),
    ...newLanguages,
  ];
  const changes = [
    ...diff.changed.flatMap(({ title, fields }) =>
      fields.map((field) => ({ ...field, field: `${title} · ${field.field}` })),
    ),
    ...diff.privateFields,
    ...diff.otherFields,
    ...diff.factChanges,
  ];
  return (
    <>
      <p className="text-white/65">
        Scope: {scope.sections.join(', ')}.{' '}
        {scope.preserveContact ? 'Keep saved contact details. ' : ''}
        {scope.preservePersonal ? 'Keep saved personal details.' : ''}
      </p>
      <p className="font-medium">
        {diff.hasChanges
          ? `${diff.added.length} new records, ${newFacts.length} new career facts, ${newSkills.length} new skills and ${newLanguages.length} new languages.`
          : task.pendingConflicts.length || task.failures.length
            ? 'No changes selected yet.'
            : 'No changes found in the reviewed details.'}
      </p>
      {draft.version > 0 && (
        <p className="text-white/65">
          {diff.changed.length} changed records · {unchanged} saved records unchanged · {outside}{' '}
          extracted items outside the scope · {task.pendingConflicts.length} choices unresolved
        </p>
      )}
      {!review.contact.name.trim() && (
        <p className="text-amber-200">Add your full name in Corrections before saving.</p>
      )}
      <details className="rounded-lg border border-white/10 p-3">
        <summary className="cursor-pointer font-medium">View changes and evidence</summary>
        {additions.length > 0 && (
          <ul className="mt-3 list-disc space-y-1 pl-5">
            {additions.map((item, index) => (
              <li key={index} className="break-words">
                {item}
              </li>
            ))}
          </ul>
        )}
        {changes.map((item, index) => (
          <dl key={index} className="mt-3 break-words border-t border-white/10 pt-2">
            <dt className="font-medium">{item.field}</dt>
            <dd>Saved: {item.before}</dd>
            <dd>Proposed: {item.after}</dd>
          </dl>
        ))}
        {diff.removed.map((item) => (
          <p key={item.id} className="mt-2">
            Removed in corrections: {item.title}
          </p>
        ))}
        {diff.photoChanged && <p>Profile photo changed in corrections.</p>}
        {draft.batches
          .flatMap(({ result }) => {
            if (!result) return [];
            const scoped = scopedResumeResult(result, scope);
            return [
              ...scoped.entries.map((item) => ({
                title: item.title,
                evidence: item.sourceEvidence,
              })),
              ...scoped.facts.map((item) => ({ title: item.text, evidence: item.sourceEvidence })),
              ...scoped.skills.map((item) => ({ title: item.name, evidence: item.sourceEvidence })),
            ];
          })
          .filter(({ evidence }) => evidence?.length)
          .map(({ title, evidence }, index) => (
            <details key={index} className="mt-3">
              <summary className="cursor-pointer">{title} · source excerpts</summary>
              <ul className="mt-2 list-disc pl-5">
                {evidence?.map((item, index) => (
                  <li key={index} className="break-words">
                    {item.page ? `Page ${item.page} · ` : ''}
                    {item.blockId} · {item.field}: {item.quote}
                  </li>
                ))}
              </ul>
            </details>
          ))}
      </details>
    </>
  );
}
