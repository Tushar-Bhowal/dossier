'use client';

import * as React from 'react';
import {
  RESUME_SECTIONS,
  resumeProfileDiff,
  scopedResumeResult,
  type ResumeImportChoice,
  type ResumeSection,
} from '@roleground/core/profile';
import { ProfileEditor } from '@/components/profile/ProfileEditor';
import { ProgressTimeline } from '@/components/chat/ProgressTimeline';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { FULL_RESUME_SCOPE } from './submission';
import { ResumeChangeSummary } from './ResumeChangeSummary';
import type { ResumeImportDraft } from './useResumeImport';
import type { ResumeTask } from './useResumeTask';

export function ResumeSourceReview({
  task,
  draft,
}: {
  task: ResumeTask;
  draft: ResumeImportDraft;
}) {
  const canEdit = !task.busy && !draft.batches.length && !draft.review;
  return (
    <div className="space-y-4 text-sm">
      <p>
        The original file stays on this device. Automated filtering can miss identifying text. Check
        what will be shared and remove anything private.
      </p>
      {canEdit &&
        (['name', 'email', 'phone'] as const).map((field) => (
          <label key={field} className="block font-medium">
            {field === 'name' ? 'Full name' : field === 'email' ? 'Email' : 'Phone'} · local only
            <Input
              className="mt-1 h-10"
              value={draft.contact[field] ?? ''}
              maxLength={field === 'name' ? 120 : field === 'phone' ? 40 : 254}
              onChange={(event) =>
                task.patch(draft.id, { contact: { ...draft.contact, [field]: event.target.value } })
              }
            />
          </label>
        ))}
      {draft.blocks.map((block) => {
        const text = draft.safeBlocks.find((item) => item.id === block.id)?.text ?? '';
        const coverage = task.coverage.find((item) => item.blockId === block.id);
        return (
          <div key={block.id} className="space-y-2 border-t border-white/10 pt-3">
            <p>
              {block.page ? `Page ${block.page} · ` : ''}
              {block.id}
              {block.method === 'ocr' ? ' · English OCR' : ''}
            </p>
            <details>
              <summary className="cursor-pointer">Original text · local only</summary>
              <p className="whitespace-pre-wrap break-words">{block.text}</p>
            </details>
            <label className="block">
              Career text for analysis
              <Textarea
                rows={3}
                maxLength={1500}
                className="mt-1"
                value={text}
                readOnly={!canEdit}
                onChange={(event) => task.editSource(block, event.target.value)}
              />
            </label>
            <p className="text-white/65">
              {coverage?.reason ?? (text.trim() ? 'Available for analysis.' : 'Withheld locally.')}
            </p>
          </div>
        );
      })}
    </div>
  );
}

function ScopeQuestion({ task }: { task: ResumeTask }) {
  const [sections, setSections] = React.useState<ResumeSection[]>([]);
  const [contact, setContact] = React.useState(false);
  const [personal, setPersonal] = React.useState(false);
  return (
    <div className="space-y-3">
      <p role="status" className="font-semibold">
        Which parts of your profile should I update?
      </p>
      <p className="text-white/65">
        Choose what to update, or open the source text below to inspect the resume. Job tracking and
        resume rewriting are separate from this import.
      </p>
      <fieldset className="flex flex-wrap gap-x-4 gap-y-2">
        <legend className="sr-only">Profile sections to update</legend>
        {RESUME_SECTIONS.map((section) => (
          <label key={section} className="inline-flex items-center gap-1.5 capitalize">
            <input
              type="checkbox"
              checked={sections.includes(section)}
              onChange={(event) =>
                setSections(
                  event.target.checked
                    ? [...sections, section]
                    : sections.filter((item) => item !== section),
                )
              }
            />
            {section}
          </label>
        ))}
      </fieldset>
      <label className="flex items-center gap-2">
        <input
          type="checkbox"
          checked={contact}
          onChange={(event) => setContact(event.target.checked)}
        />{' '}
        Include local contact details
      </label>
      <label className="flex items-center gap-2">
        <input
          type="checkbox"
          checked={personal}
          onChange={(event) => setPersonal(event.target.checked)}
        />{' '}
        Include local personal details
      </label>
      <Button
        disabled={!sections.length || task.busy}
        onClick={() =>
          void task.analyze({
            ...FULL_RESUME_SCOPE,
            sections,
            preserveContact: !contact,
            preservePersonal: !personal,
          })
        }
      >
        Prepare selected updates
      </Button>
    </div>
  );
}

export function ResumeTaskView({ task, draft }: { task: ResumeTask; draft: ResumeImportDraft }) {
  const [confirmation, setConfirmation] = React.useState<
    'discard' | 'refresh' | 'rebuild' | 'source' | null
  >(null);
  const completed = draft.batches.filter(({ result }) => result).length;
  const compareUnavailable = draft.batches.some(({ comparison }) => comparison?.unavailable);
  const suggestions = new Map<string, string>();
  for (const { result, comparison } of draft.batches) {
    if (!result || !draft.scope) continue;
    const entries = scopedResumeResult(result, draft.scope).entries;
    for (const link of comparison?.suggestions ?? []) {
      const incoming = entries[Number(link.incomingRef.slice(1)) - 1];
      const saved = draft.base.entries[Number(link.existingRef.slice(1)) - 1];
      if (incoming && saved) suggestions.set(`entry:${incoming.id}`, saved.id);
    }
  }
  const hasChanges = draft.review ? resumeProfileDiff(draft.base, draft.review).hasChanges : false;
  return (
    <section
      className="min-w-0 space-y-4 rounded-lg border border-white/10 bg-white/[0.025] p-4 text-sm"
      aria-label="Resume import"
    >
      {draft.phase === 'needs_clarification' && <ScopeQuestion task={task} />}
      {draft.scope && (
        <ProgressTimeline
          steps={[
            { label: 'Read on this device', state: 'done' },
            {
              label:
                draft.phase === 'extracting_and_checking'
                  ? draft.busy
                  : `Extraction and source checking · ${completed}/${draft.batches.length} batches`,
              state:
                draft.phase === 'extracting_and_checking'
                  ? 'active'
                  : completed === draft.batches.length && !!draft.review
                    ? 'done'
                    : 'partial',
            },
            ...(draft.phase === 'comparing'
              ? [{ label: draft.busy, state: 'active' as const }]
              : draft.batches.some(({ comparison }) => comparison)
                ? [
                    {
                      label: compareUnavailable
                        ? 'Some matches need manual review'
                        : 'Record comparison prepared',
                      state: compareUnavailable ? ('partial' as const) : ('done' as const),
                    },
                  ]
                : draft.review && !draft.version
                  ? [
                      {
                        label: 'First profile · no saved records to compare',
                        state: 'done' as const,
                      },
                    ]
                  : []),
            ...(draft.phase === 'saving' ? [{ label: draft.busy, state: 'active' as const }] : []),
          ]}
        />
      )}
      {draft.busy && !['extracting_and_checking', 'comparing', 'saving'].includes(draft.phase) && (
        <p role="status">{draft.busy}</p>
      )}
      {draft.error && (
        <p role="alert" className="whitespace-pre-wrap break-words text-amber-200">
          {draft.error}
        </p>
      )}
      {compareUnavailable && (
        <p className="text-amber-200">
          Some comparisons were unavailable. Review the possible matches below.
        </p>
      )}
      {task.hasIssues && (
        <details className="rounded-lg border border-amber-200/20 p-3">
          <summary className="cursor-pointer font-medium">Reading and extraction issues</summary>
          <p className="mt-2">
            {task.needsReview.length} blocks need review · {task.omitted.length} withheld locally ·{' '}
            {task.failures.length} unfinished batches
          </p>
          <ul className="mt-2 list-disc space-y-1 pl-5">
            {[
              ...task.warnings,
              ...task.failures.map((batch) => batch.error ?? 'Batch not analyzed.'),
            ].map((warning, index) => (
              <li key={index}>{warning}</li>
            ))}
          </ul>
        </details>
      )}
      <details className="rounded-lg border border-white/10 p-3">
        <summary className="cursor-pointer font-medium">Review source text and coverage</summary>
        <div className="mt-3">
          <ResumeSourceReview task={task} draft={draft} />
        </div>
        {!!draft.batches.length && (
          <Button
            className="mt-3"
            variant="outline"
            disabled={task.busy || draft.conflict}
            onClick={() => setConfirmation('source')}
          >
            Edit source and restart review
          </Button>
        )}
      </details>
      {!task.busy &&
        !draft.conflict &&
        draft.scope &&
        !draft.reviewEdited &&
        (task.failures.length > 0 || !draft.review) && (
          <Button variant="outline" onClick={() => void task.analyze()}>
            Retry preparation
          </Button>
        )}
      {draft.conflict && (
        <Button variant="outline" disabled={task.busy} onClick={() => setConfirmation('refresh')}>
          Refresh saved profile and rebuild review
        </Button>
      )}
      {draft.review && (
        <>
          <ResumeChangeSummary task={task} draft={draft} />
          {task.merged?.conflicts.map((conflict) => {
            const choice = draft.choices[conflict.id];
            return (
              <fieldset
                key={conflict.id}
                className="min-w-0 space-y-2 rounded-lg border border-amber-200/20 p-3"
              >
                <legend className="px-1 font-medium">
                  {conflict.kind === 'entry'
                    ? 'Is this a correction or a separate record?'
                    : conflict.label}
                </legend>
                <p className="whitespace-pre-wrap break-words">Saved: {conflict.current}</p>
                <p className="whitespace-pre-wrap break-words">Resume: {conflict.incoming}</p>
                <select
                  aria-label={`Choose how to treat ${conflict.incoming}`}
                  className="h-11 w-full rounded-lg border border-white/20 bg-[#151515] px-2"
                  disabled={task.busy || draft.reviewEdited || draft.conflict}
                  value={
                    typeof choice === 'object' ? `record:${choice.existingId}` : (choice ?? '')
                  }
                  onChange={(event) => {
                    const value = event.target.value;
                    task.choose(
                      conflict.id,
                      value.startsWith('record:')
                        ? { existingId: value.slice(7) }
                        : ((value || undefined) as ResumeImportChoice | undefined),
                    );
                  }}
                >
                  <option value="">Leave unresolved</option>
                  <option value="keep">Keep saved details and skip this update</option>
                  {conflict.kind === 'entry' && (
                    <option value="add">Add as a separate record</option>
                  )}
                  {conflict.kind === 'entry'
                    ? conflict.candidates?.map((candidate) => (
                        <option key={candidate.id} value={`record:${candidate.id}`}>
                          Update {candidate.label}
                          {suggestions.get(conflict.id) === candidate.id
                            ? ' (suggested match)'
                            : ''}
                        </option>
                      ))
                    : conflict.canReplace && <option value="replace">Use resume details</option>}
                </select>
              </fieldset>
            );
          })}
          {draft.reviewEdited && (
            <Button
              variant="outline"
              disabled={task.busy || draft.conflict}
              onClick={() => setConfirmation('rebuild')}
            >
              Rebuild review and reset corrections
            </Button>
          )}
          <details>
            <summary className="cursor-pointer font-medium">Corrections</summary>
            <div className="mt-3">
              {draft.scope?.preserveContact && !draft.version && (
                <label className="mb-3 block">
                  Full name
                  <Input
                    maxLength={120}
                    value={draft.review.contact.name}
                    disabled={task.busy || draft.conflict}
                    onChange={(event) => {
                      if (!draft.review) return;
                      task.patch(draft.id, {
                        review: {
                          ...draft.review,
                          contact: { ...draft.review.contact, name: event.target.value },
                        },
                        reviewEdited: true,
                        acknowledged: false,
                      });
                    }}
                  />
                </label>
              )}
              <ProfileEditor
                data={draft.review}
                resumeScope={draft.scope}
                disabled={task.busy || draft.conflict}
                onChange={(review) =>
                  task.patch(draft.id, { review, reviewEdited: true, acknowledged: false })
                }
              />
            </div>
          </details>
          {task.hasIssues && hasChanges && (
            <label className="flex items-start gap-2">
              <input
                type="checkbox"
                className="mt-1"
                checked={draft.acknowledged}
                disabled={task.busy}
                onChange={(event) => task.patch(draft.id, { acknowledged: event.target.checked })}
              />
              I reviewed the remaining gaps. Save the selected changes from the available details.
            </label>
          )}
        </>
      )}
      <div className="flex flex-wrap gap-2">
        {draft.review && (hasChanges || !task.failures.length) && (
          <Button
            disabled={
              task.busy || draft.conflict || (hasChanges && task.hasIssues && !draft.acknowledged)
            }
            onClick={() => void task.save()}
          >
            {hasChanges ? (draft.version ? 'Update profile' : 'Save profile') : 'Finish review'}
          </Button>
        )}
        {task.busy && draft.phase !== 'saving' && (
          <Button variant="outline" onClick={task.stop}>
            Pause import
          </Button>
        )}
        <Button
          variant="ghost"
          disabled={draft.phase === 'saving'}
          onClick={() => setConfirmation('discard')}
        >
          {draft.review ? 'Keep current profile' : 'Discard import'}
        </Button>
      </div>
      <ConfirmDialog
        open={!!confirmation}
        onOpenChange={(open) => {
          if (!open) setConfirmation(null);
        }}
        title={
          confirmation === 'source'
            ? 'Restart the resume review?'
            : confirmation === 'refresh'
              ? 'Rebuild against the saved profile?'
              : confirmation === 'rebuild'
                ? 'Reset manual corrections?'
                : 'Discard this resume draft?'
        }
        description={
          confirmation === 'discard'
            ? 'This removes the session’s resume text and unsaved review.'
            : confirmation === 'source'
              ? 'Your readable text is kept. Extraction results, choices and corrections are reset.'
              : 'Completed extraction is kept. Choices may be reset and unsaved corrections are discarded when the review is rebuilt.'
        }
        confirmLabel={confirmation === 'discard' ? 'Discard import' : 'Rebuild review'}
        onConfirm={() => {
          if (task.current()?.id !== draft.id) return;
          if (confirmation === 'refresh') return task.refreshBaseline();
          if (confirmation === 'source') task.resetSource();
          else if (confirmation === 'rebuild') task.rebuild();
          else task.discard();
        }}
      />
    </section>
  );
}
