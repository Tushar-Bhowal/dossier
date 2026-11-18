'use client';

import * as React from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  FieldType,
  FixedTopic,
  SavedAnswerWrite,
  fixedTopic,
  type SavedAnswer,
  type SavedAnswerInput,
} from '@roleground/core/autofill';
import { Plus, Trash2 } from 'lucide-react';
import { AcademicLevel } from '@roleground/core/profile';
import { ANSWERS_KEY, listSavedAnswers, removeAnswer, saveAnswer } from '@/lib/profile/api';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { Skeleton } from '@/components/ui/skeleton';
import { useMe } from '@/hooks/use-me';

const blank = (): SavedAnswerInput => ({
  question: '',
  answer: '',
  fieldType: 'text',
  scope: { kind: 'global' },
});
type EditorState = {
  selected: SavedAnswer | null;
  draft: SavedAnswerInput;
  dirty: boolean;
  notice?: string;
};
const emptyEditor = (): EditorState => ({ selected: null, draft: blank(), dirty: false });
const selectClass =
  'mt-1 h-11 w-full rounded-lg border border-white/15 bg-[#141414] px-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-primary';
const topicLabel: Record<string, string> = {
  workAuthorization: 'Work permission',
  sponsorship: 'Visa / sponsorship',
  salary: 'Salary',
  noticePeriod: 'Notice period',
  relocation: 'Relocation',
  eeoGender: 'Gender',
  eeoEthnicity: 'Ethnicity',
  eeoVeteran: 'Veteran status',
  eeoDisability: 'Disability',
  other: 'Other private answer',
};

export function SavedAnswers() {
  const client = useQueryClient();
  const { data: user } = useMe();
  const editorKey = ['saved-answer-editor', user?.id ?? 'signed-out'];
  const editorQuery = useQuery({
    queryKey: editorKey,
    queryFn: emptyEditor,
    enabled: false,
    initialData: emptyEditor,
    gcTime: Infinity,
  });
  const editor = editorQuery.data;
  const { selected, draft, dirty } = editor;
  const query = useQuery({
    queryKey: ANSWERS_KEY,
    queryFn: listSavedAnswers,
    refetchOnWindowFocus: true,
  });
  const [error, setError] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const [deleting, setDeleting] = React.useState<SavedAnswer | null>(null);
  const [switchTo, setSwitchTo] = React.useState<{ answer: SavedAnswer | null } | null>(null);
  const edit = (answer: SavedAnswer | null) => {
    client.setQueryData<EditorState>(editorKey, {
      selected: answer,
      draft: answer
        ? {
            question: answer.question,
            section: answer.section,
            aliases: answer.aliases,
            source: answer.source,
            academicLevel: answer.academicLevel,
            answer: answer.answer,
            fieldType: answer.fieldType,
            options: answer.options,
            scope: answer.scope,
            topic: answer.topic,
          }
        : blank(),
      dirty: false,
    });
    setError('');
  };
  const choose = (answer: SavedAnswer | null) => {
    if (busy) return;
    if (dirty) setSwitchTo({ answer });
    else edit(answer);
  };
  const change = (patch: Partial<SavedAnswerInput>) => {
    client.setQueryData<EditorState>(editorKey, (current = emptyEditor()) => ({
      ...current,
      draft: { ...current.draft, ...patch },
      dirty: true,
      notice: undefined,
    }));
  };

  React.useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  async function save() {
    if (busy) return;
    const submitted = client.getQueryData<EditorState>(editorKey) ?? editor;
    const { selected, draft } = submitted;
    setError('');
    const topic = fixedTopic({ label: draft.question, section: draft.section }) ?? draft.topic;
    if (
      ['salary', 'workAuthorization', 'sponsorship'].includes(topic ?? '') &&
      draft.scope.kind !== 'site' &&
      draft.scope.kind !== 'form' &&
      !draft.scope.country
    ) {
      setError('Add the country this answer applies to, or restrict it to one website or form.');
      return;
    }
    if (
      topic === 'salary' &&
      draft.scope.kind !== 'site' &&
      draft.scope.kind !== 'form' &&
      !draft.scope.currency
    ) {
      setError('Add the currency this salary uses, or restrict the answer to one website or form.');
      return;
    }
    const parsed = SavedAnswerWrite.safeParse({
      ...draft,
      aliases: draft.aliases?.map((alias) => alias.trim()).filter(Boolean),
      topic,
      ...(selected ? { id: selected.id, version: selected.version } : { version: 0 }),
    });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? 'Check the answer fields.');
      return;
    }
    setBusy(true);
    try {
      const saved = await saveAnswer(parsed.data);
      await client.invalidateQueries({ queryKey: ANSWERS_KEY });
      if (client.getQueryData(editorKey) === submitted) edit(saved);
      else
        client.setQueryData<EditorState>(editorKey, (current = emptyEditor()) => ({
          ...current,
          notice:
            'The earlier answer was saved. Your newer draft is still here and has not been saved. Review the saved answer before replacing it.',
        }));
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : 'Unable to save. Your wording is still here.',
      );
      void client.invalidateQueries({ queryKey: ANSWERS_KEY });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-5">
      <div>
        <h2 className="text-xl font-semibold">Saved application answers</h2>
        <p className="mt-1 max-w-3xl text-sm leading-relaxed text-white/65">
          Store your own answers for reuse. These values stay out of AI requests. Questions must
          match, including their options, academic level and the country, currency, employer or form
          you specify. Equivalent wording is reused only when you confirm its meaning below.
        </p>
      </div>
      {query.isLoading ? (
        <Skeleton className="h-32 w-full" />
      ) : query.isError ? (
        <div role="alert" className="rounded-lg border border-red-400/25 p-4">
          <p>Could not load your saved answers.</p>
          <Button variant="outline" className="mt-3 h-11" onClick={() => void query.refetch()}>
            Retry
          </Button>
        </div>
      ) : (
        <div className="grid gap-5 lg:grid-cols-[minmax(200px,1fr)_minmax(0,2fr)]">
          <aside aria-label="Saved answers" className="flex flex-col gap-2">
            <Button
              variant="outline"
              className="h-11 justify-start"
              disabled={busy}
              onClick={() => choose(null)}
            >
              <Plus className="size-4" />
              New answer
            </Button>
            {!query.data?.length && (
              <p className="p-3 text-sm text-white/60">No answers saved yet.</p>
            )}
            {query.data?.map((answer) => (
              <div
                key={answer.id}
                className={`flex items-center rounded-lg border ${selected?.id === answer.id ? 'border-[#ff7a5c]/50 bg-[#ff7a5c]/5' : 'border-white/10'}`}
              >
                <button
                  type="button"
                  className="min-h-11 min-w-0 flex-1 p-3 text-left text-sm font-medium focus-visible:outline-2 focus-visible:outline-primary"
                  onClick={() => choose(answer)}
                  disabled={busy}
                >
                  <span className="block break-words">{answer.question}</span>
                  <span className="mt-1 block text-xs text-white/55">
                    {answer.scope.kind === 'employer'
                      ? answer.scope.employer
                      : answer.scope.kind === 'form'
                        ? `${answer.scope.host} · One form`
                        : answer.scope.kind === 'site'
                          ? answer.scope.host
                          : 'Across websites'}
                    {answer.scope.country ? ` · ${answer.scope.country}` : ''}
                  </span>
                  {answer.source && (
                    <span className="mt-1 block break-words text-xs text-white/55">
                      Saved from {answer.source.employer ? `${answer.source.employer} · ` : ''}
                      {answer.source.title || answer.source.host}
                    </span>
                  )}
                </button>
                <Button
                  type="button"
                  variant="ghost"
                  aria-label={`Delete answer: ${answer.question}`}
                  className="mr-1 size-11 shrink-0"
                  onClick={() => setDeleting(answer)}
                  disabled={busy}
                >
                  <Trash2 className="size-4" />
                </Button>
              </div>
            ))}
          </aside>
          <section
            className="flex flex-col gap-4 rounded-lg border border-white/10 bg-[#111111] p-4 sm:p-6"
            aria-label="Answer editor"
          >
            <h3 className="text-lg font-semibold">{selected ? 'Edit answer' : 'New answer'}</h3>
            {draft.source && (
              <div className="rounded-lg border border-white/10 bg-black/15 p-3 text-sm text-white/65">
                <h4 className="font-semibold text-white/85">Original form</h4>
                <p className="mt-1 break-words">
                  {draft.source.title || 'Untitled form'} · {draft.source.host}
                </p>
                {draft.source.employer && <p>Company: {draft.source.employer}</p>}
                <p>Saved {new Date(draft.source.savedAt).toLocaleString()}</p>
                <details className="mt-2">
                  <summary className="cursor-pointer py-2">Form identifier</summary>
                  <code className="block break-all text-xs">{draft.source.formKey}</code>
                </details>
                <p className="mt-2 text-xs">
                  This records where the answer was saved. Reuse follows the scope you choose below.
                </p>
              </div>
            )}
            <label className="text-sm font-medium">
              Question, exactly as the form asks it
              <Input
                className="mt-1 h-11"
                value={draft.question}
                maxLength={300}
                disabled={busy}
                onChange={(event) => change({ question: event.target.value })}
              />
            </label>
            <label className="text-sm font-medium">
              Form section (optional)
              <Input
                className="mt-1 h-11"
                value={draft.section ?? ''}
                maxLength={120}
                disabled={busy}
                onChange={(event) => change({ section: event.target.value || undefined })}
              />
              <span className="mt-1 block text-xs font-medium text-white/55">
                Include the section for generic questions such as “Yes or no”.
              </span>
            </label>
            <label className="text-sm font-medium">
              Your answer
              <Textarea
                className="mt-1"
                rows={4}
                value={draft.answer}
                maxLength={4000}
                disabled={busy}
                onChange={(event) => change({ answer: event.target.value })}
              />
            </label>
            <label className="text-sm font-medium">
              Equivalent question labels (optional, one per line)
              <Textarea
                className="mt-1"
                rows={3}
                value={(draft.aliases ?? []).join('\n')}
                disabled={busy}
                onChange={(event) => change({ aliases: event.target.value.split('\n') })}
              />
              <span className="mt-1 block text-xs leading-relaxed text-white/55">
                Up to 20 labels, 300 characters each. By saving, you confirm each asks for the same
                answer with the same meaning and options. Do not combine different academic levels,
                employers or amounts.
              </span>
            </label>
            <label className="text-sm font-medium">
              Academic level (when the question or its aliases ask about academics)
              <select
                value={draft.academicLevel ?? ''}
                disabled={busy}
                className={selectClass}
                onChange={(event) =>
                  change({
                    academicLevel: event.target.value
                      ? (event.target.value as SavedAnswerInput['academicLevel'])
                      : undefined,
                  })
                }
              >
                <option value="">Not an academic question</option>
                {AcademicLevel.options.map((level) => (
                  <option key={level} value={level}>
                    {level === 'class10'
                      ? 'Class 10'
                      : level === 'class12'
                        ? 'Class 12'
                        : 'College'}
                  </option>
                ))}
              </select>
            </label>
            <div className="grid gap-4 sm:grid-cols-2">
              <label className="text-sm font-medium">
                Form field type
                <select
                  className={selectClass}
                  value={draft.fieldType}
                  disabled={busy}
                  onChange={(event) =>
                    change({ fieldType: event.target.value as SavedAnswerInput['fieldType'] })
                  }
                >
                  {FieldType.options
                    .filter((type) => type !== 'file')
                    .map((type) => (
                      <option key={type}>{type}</option>
                    ))}
                </select>
              </label>
              <label className="text-sm font-medium">
                Private topic (optional)
                <select
                  className={selectClass}
                  value={draft.topic ?? ''}
                  disabled={busy}
                  onChange={(event) =>
                    change({
                      topic: event.target.value
                        ? (event.target.value as SavedAnswerInput['topic'])
                        : undefined,
                    })
                  }
                >
                  <option value="">Detect from question</option>
                  {FixedTopic.options.map((topic) => (
                    <option key={topic} value={topic}>
                      {topicLabel[topic]}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            {['select', 'radio', 'checkbox', 'combobox'].includes(draft.fieldType) && (
              <label className="text-sm font-medium">
                Options, one per line and in form order
                <Textarea
                  className="mt-1"
                  value={(draft.options ?? []).join('\n')}
                  disabled={busy}
                  rows={4}
                  onChange={(event) => change({ options: event.target.value.split('\n') })}
                />
                <span className="mt-1 block text-xs font-medium text-white/55">
                  Your answer must use the offered option text. Separate multiple checkbox choices
                  with commas.
                </span>
              </label>
            )}
            <label className="text-sm font-medium">
              Where this answer can be reused
              <select
                value={draft.scope.kind}
                className={selectClass}
                disabled={busy}
                onChange={(event) => {
                  const kind = event.target.value;
                  change({
                    scope:
                      kind === 'form'
                        ? {
                            kind,
                            host: draft.source?.host ?? '',
                            formKey: draft.source?.formKey ?? '',
                            country: draft.scope.country,
                            currency: draft.scope.currency,
                          }
                        : kind === 'site'
                          ? {
                              kind,
                              host: '',
                              country: draft.scope.country,
                              currency: draft.scope.currency,
                            }
                          : kind === 'employer'
                            ? {
                                kind,
                                employer: '',
                                country: draft.scope.country,
                                currency: draft.scope.currency,
                              }
                            : {
                                kind: 'global',
                                country: draft.scope.country,
                                currency: draft.scope.currency,
                              },
                  });
                }}
              >
                <option value="global">Matching questions across websites</option>
                <option value="employer">Only for one employer</option>
                <option value="form">Only on one form</option>
                <option value="site">Only on one website</option>
              </select>
            </label>
            {draft.scope.kind === 'site' && (
              <p className="text-xs leading-relaxed text-amber-100">
                One website can host forms for several companies. For company-specific wording,
                choose the employer or the exact form. Older website answers may need scope review
                before reuse.
              </p>
            )}
            {(draft.scope.kind === 'site' || draft.scope.kind === 'form') && (
              <label className="text-sm font-medium">
                Website host
                <Input
                  className="mt-1 h-11"
                  placeholder="jobs.example.com"
                  value={draft.scope.host}
                  maxLength={200}
                  disabled={busy}
                  onChange={(event) => {
                    if (draft.scope.kind === 'site' || draft.scope.kind === 'form')
                      change({
                        scope: {
                          ...draft.scope,
                          host: event.target.value.trim().toLowerCase(),
                        },
                      });
                  }}
                />
              </label>
            )}
            {draft.scope.kind === 'form' && (
              <label className="text-sm font-medium">
                Form identifier (from the extension)
                <Input
                  className="mt-1 h-11 font-mono"
                  value={draft.scope.formKey}
                  maxLength={64}
                  disabled={busy}
                  onChange={(event) => {
                    if (draft.scope.kind === 'form')
                      change({ scope: { ...draft.scope, formKey: event.target.value.trim() } });
                  }}
                />
                <span className="mt-1 block text-xs text-white/55">
                  Use the identifier captured for this form. A different form on the same website
                  will not match.
                </span>
              </label>
            )}
            {draft.scope.kind === 'employer' && (
              <label className="text-sm font-medium">
                Employer name
                <Input
                  className="mt-1 h-11"
                  value={draft.scope.employer}
                  maxLength={160}
                  disabled={busy}
                  onChange={(event) =>
                    change({
                      scope: { ...draft.scope, kind: 'employer', employer: event.target.value },
                    })
                  }
                />
              </label>
            )}
            <div className="grid gap-4 sm:grid-cols-2">
              <label className="text-sm font-medium">
                Applicable country
                <Input
                  className="mt-1 h-11"
                  placeholder="e.g. India"
                  value={draft.scope.country ?? ''}
                  maxLength={80}
                  disabled={busy}
                  onChange={(event) =>
                    change({ scope: { ...draft.scope, country: event.target.value || undefined } })
                  }
                />
              </label>
              <label className="text-sm font-medium">
                Currency, when relevant
                <Input
                  className="mt-1 h-11"
                  placeholder="e.g. INR"
                  value={draft.scope.currency ?? ''}
                  maxLength={12}
                  disabled={busy}
                  onChange={(event) =>
                    change({
                      scope: {
                        ...draft.scope,
                        currency: event.target.value.toUpperCase() || undefined,
                      },
                    })
                  }
                />
              </label>
            </div>
            {error && (
              <p role="alert" className="text-sm text-amber-200">
                {error}
              </p>
            )}
            {editor.notice && (
              <p role="status" className="text-sm text-amber-200">
                {editor.notice}
              </p>
            )}
            <div className="flex flex-wrap items-center gap-3">
              <Button className="h-11" disabled={busy || !dirty} onClick={() => void save()}>
                {busy ? 'Saving…' : 'Save answer'}
              </Button>
              <p aria-live="polite" className="text-sm text-white/60">
                {dirty ? 'Unsaved answer' : selected ? 'Saved' : ''}
              </p>
            </div>
          </section>
        </div>
      )}
      <ConfirmDialog
        open={!!deleting}
        onOpenChange={(open) => {
          if (!open) setDeleting(null);
        }}
        title="Delete saved answer?"
        description={`“${deleting?.question ?? ''}” will no longer be reused on forms.`}
        onConfirm={async () => {
          if (!deleting) return;
          const submitted = client.getQueryData<EditorState>(editorKey) ?? editor;
          try {
            await removeAnswer(deleting.id, deleting.version);
            const current = client.getQueryData<EditorState>(editorKey);
            if (current === submitted && submitted.selected?.id === deleting.id) edit(null);
            else if (current?.selected?.id === deleting.id)
              client.setQueryData<EditorState>(editorKey, {
                ...current,
                selected: null,
                dirty: true,
                notice:
                  'The saved answer was deleted. Your newer draft is still here; save it to create a new answer.',
              });
            await client.invalidateQueries({ queryKey: ANSWERS_KEY });
            setDeleting(null);
          } catch (cause) {
            setError(cause instanceof Error ? cause.message : 'Unable to remove the answer.');
            throw cause;
          }
        }}
      />
      <ConfirmDialog
        open={!!switchTo}
        onOpenChange={(open) => {
          if (!open) setSwitchTo(null);
        }}
        title="Discard this unsaved answer?"
        description="Your saved answers are unchanged. You can stay here and save the draft first."
        confirmLabel="Discard draft"
        cancelLabel="Keep editing"
        onConfirm={() => {
          if (switchTo) edit(switchTo.answer);
          setSwitchTo(null);
        }}
      />
    </div>
  );
}
