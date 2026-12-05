'use client';

import * as React from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  CareerProfile,
  ProfileData,
  emptyProfile,
  profileData,
  mergeResumeImport,
  resumeImportBatches,
  RESUME_IMPORT_MAX_CHARS,
  ResumeRecordIdentity,
  scopedResumeResult,
  possibleResumeMatch,
  resumeEntryValue,
  resumeProfileDiff,
  type ResumeImportChoice,
  type ResumeSourceBlock,
  type ResumeUpdateScope,
} from '@roleground/core/profile';
import { ApiError } from '@/lib/api';
import {
  getProfile,
  compareResumeImport,
  prepareResumeImport,
  saveProfile,
  PROFILE_KEY,
  PROFILE_CHAT_KEY,
  PROFILE_DIRTY_KEY,
} from '@/lib/profile/api';
import { cleanProfile } from '@/lib/profile/draft';
import { importContact, sanitizeImportBlocks } from '@/lib/profile/importContact';
import { useResumeImport, type ResumeImportDraft, type ResumeImportBatch } from './useResumeImport';
import { resumeIntent, type ResumeReceipt } from './submission';
import type { ChatThreadId } from '@roleground/core/applications';

const resultsOf = (batches: ResumeImportBatch[], scope: ResumeUpdateScope) =>
  batches.flatMap((batch) => (batch.result ? [scopedResumeResult(batch.result, scope)] : []));

function propose(draft: ResumeImportDraft, batches = draft.batches, choices = draft.choices) {
  if (!draft.scope) return null;
  const { scope } = draft;
  return mergeResumeImport(
    draft.base,
    resultsOf(batches, scope),
    scope.preserveContact ? {} : draft.contact,
    scope.preservePersonal ? {} : draft.personal,
    choices,
    true,
  );
}

function reviewWithChoices(
  source: ResumeImportDraft,
  batches = source.batches,
  choices = source.choices,
) {
  const next = propose(source, batches, choices);
  if (!next) return null;
  const valid = Object.fromEntries(
    next.conflicts.flatMap((conflict) => {
      const value = choices[conflict.id];
      if (
        !value ||
        (typeof value === 'object' &&
          !conflict.candidates?.some(({ id }) => id === value.existingId))
      )
        return [];
      return [[conflict.id, value]];
    }),
  );
  return { review: next.data, choices: valid };
}

export function useResumeTask() {
  const client = useQueryClient();
  const store = useResumeImport();
  const { draft } = store;
  const account = store.account;
  const receiptKey = ['resume-import-receipts', account] as const;
  const { data: receipts = [] } = useQuery<ResumeReceipt[]>({
    queryKey: receiptKey,
    queryFn: () => [],
    initialData: [],
    enabled: false,
    gcTime: Infinity,
  });
  const operation = React.useRef<{
    id: string;
    controller: AbortController;
    saving: boolean;
  } | null>(null);
  const latestStore = React.useRef(store);
  React.useEffect(() => {
    latestStore.current = store;
  }, [store]);
  React.useEffect(
    () => () => {
      const running = operation.current;
      if (running && !running.saving) {
        running.controller.abort();
        latestStore.current.patch(running.id, {
          phase: 'paused',
          busy: '',
          error:
            'Import paused. Your readable text and completed batches are kept in this session.',
        });
        operation.current = null;
      }
    },
    [],
  );
  React.useEffect(() => {
    const running = operation.current;
    if (running && !latestStore.current.isCurrent(running.id)) {
      running.controller.abort();
      operation.current = null;
    }
  }, [account]);

  const results = draft?.batches.flatMap((batch) => (batch.result ? [batch.result] : [])) ?? [];
  const merged = draft ? propose(draft) : null;
  const pendingConflicts =
    merged?.conflicts.filter((conflict) => !draft?.choices[conflict.id]) ?? [];
  const coverage = results.flatMap((result) => result.coverage);
  const needsReview = coverage.filter((item) => item.status !== 'mapped');
  const omitted =
    draft?.blocks.filter((block) => !draft.safeBlocks.some((safe) => safe.id === block.id)) ?? [];
  const failures = draft?.batches.filter((batch) => !batch.result) ?? [];
  const warnings = [
    ...new Set([...(draft?.warnings ?? []), ...results.flatMap((result) => result.warnings)]),
  ];
  const hasIssues =
    warnings.length > 0 || needsReview.length > 0 || omitted.length > 0 || failures.length > 0;
  const busy = !!draft?.busy;

  function stop() {
    const running = operation.current;
    if (!running || running.saving) return;
    running.controller.abort();
    operation.current = null;
    store.patch(running.id, (current) => ({
      ...(!current.reviewEdited && !current.conflict && current.batches.some(({ result }) => result)
        ? reviewWithChoices(current)
        : {}),
      phase: 'paused',
      busy: '',
      error: 'Import paused. Completed batches and your draft are kept.',
    }));
  }
  function begin(id: string, saving = false) {
    operation.current?.controller.abort();
    const run = { id, controller: new AbortController(), saving };
    operation.current = run;
    return {
      ...run,
      active: () =>
        operation.current === run && store.isCurrent(id) && !run.controller.signal.aborted,
    };
  }
  function finish(id: string, controller: AbortController) {
    if (operation.current?.id === id && operation.current.controller === controller)
      operation.current = null;
  }
  function requireCleanProfile() {
    if (client.getQueryData<boolean>(PROFILE_DIRTY_KEY))
      throw new Error('Save or discard the manual My profile draft before importing.');
  }
  async function read(file: File, threadId: ChatThreadId) {
    if (!store.activeAccount() || store.current()) return;
    const id = crypto.randomUUID();
    const initial: ResumeImportDraft = {
      id,
      threadId,
      fileName: file.name,
      phase: 'reading',
      version: 0,
      base: emptyProfile(''),
      blocks: [],
      safeBlocks: [],
      contact: {},
      personal: {},
      warnings: [],
      batches: [],
      choices: {},
      review: null,
      reviewEdited: false,
      acknowledged: false,
      busy: 'Reading resume locally…',
      error: '',
      conflict: false,
    };
    store.replace(initial);
    const run = begin(id);
    try {
      requireCleanProfile();
      const profile = await client.fetchQuery({
        queryKey: PROFILE_KEY,
        queryFn: getProfile,
        staleTime: 0,
      });
      if (!run.active()) return;
      const { readResume } = await import('@/lib/profile/readResume');
      const document = await readResume(file, {
        signal: run.controller.signal,
        onProgress: ({ phase, message }) => {
          if (run.active()) store.patch(id, { phase, busy: message });
        },
      });
      if (!run.active()) return;
      const local = importContact(document.blocks);
      const base = profile ? profileData(profile) : emptyProfile('');
      store.patch(id, {
        version: profile?.version ?? 0,
        base,
        blocks: document.blocks,
        phase: 'attached',
        safeBlocks: sanitizeImportBlocks(document.blocks, base, local.contact, local.personal),
        contact: local.contact,
        personal: local.personal,
        warnings: [...document.warnings, ...local.warnings],
        busy: '',
      });
    } catch (error) {
      if (run.active())
        store.patch(id, {
          phase: 'failed',
          busy: '',
          error: error instanceof Error ? error.message : 'This resume could not be read.',
        });
    } finally {
      if (run.active()) store.patch(id, { busy: '' });
      finish(id, run.controller);
    }
  }
  async function compareBatches(
    source: ResumeImportDraft,
    batches: ResumeImportBatch[],
    run: ReturnType<typeof begin>,
  ) {
    if (!source.scope || !source.version) return;
    let quotaReached = false;
    for (const batch of batches) {
      if (!run.active()) return;
      if (!batch.result || batch.comparison) continue;
      const entries = scopedResumeResult(batch.result, source.scope).entries;
      const unresolved = entries.flatMap((entry, index) =>
        !source.base.entries.some(
          (existing) => resumeEntryValue(existing) === resumeEntryValue(entry),
        ) && source.base.entries.some((existing) => possibleResumeMatch(existing, entry))
          ? [{ entry, index }]
          : [],
      );
      if (!unresolved.length) continue;
      // Once dispatched, a paused client cannot tell whether the server called the provider.
      batch.comparison = { suggestions: [], unavailable: true };
      store.patch(source.id, { batches: batches.map((item) => ({ ...item })) });
      if (quotaReached) continue;
      store.patch(source.id, {
        phase: 'comparing',
        busy: 'Comparing career records with your saved profile…',
      });
      try {
        const comparison = await compareResumeImport(
          {
            version: source.version,
            scope: source.scope,
            entries: unresolved.map(({ entry }) => ResumeRecordIdentity.parse(entry)),
          },
          run.controller.signal,
        );
        if (!run.active()) return;
        batch.comparison = {
          ...comparison,
          suggestions: comparison.suggestions.flatMap((link) => {
            const match = unresolved[Number(link.incomingRef.slice(1)) - 1];
            return match ? [{ ...link, incomingRef: `I${match.index + 1}` }] : [];
          }),
        };
      } catch (error) {
        if (!run.active()) return;
        if (error instanceof ApiError && [401, 409].includes(error.status)) throw error;
        quotaReached = error instanceof ApiError && error.status === 429;
        store.patch(source.id, {
          error:
            error instanceof ApiError
              ? error.message
              : 'Comparison was unavailable. You can review the possible matches manually.',
        });
      }
      if (run.active()) store.patch(source.id, { batches: batches.map((item) => ({ ...item })) });
    }
  }

  async function analyze(scope?: ResumeUpdateScope) {
    const current = store.current();
    if (
      !current?.submission ||
      current.busy ||
      current.conflict ||
      current.reviewEdited ||
      !current.blocks.length
    )
      return;
    const source = { ...current, scope: scope ?? current.scope };
    if (!source.scope) return;
    const run = begin(source.id);
    store.patch(source.id, { scope: source.scope });
    try {
      requireCleanProfile();
      const safeBlocks = sanitizeImportBlocks(
        source.safeBlocks,
        source.base,
        source.contact,
        source.personal,
      );
      if (safeBlocks.reduce((sum, block) => sum + block.text.length, 0) > RESUME_IMPORT_MAX_CHARS)
        throw new Error(
          'The source text exceeds the import character limit. Use a shorter resume.',
        );
      const batches: ResumeImportBatch[] = source.batches.length
        ? source.batches.map((batch) => ({ ...batch }))
        : resumeImportBatches(safeBlocks).map((blocks) => ({ blocks }));
      store.patch(source.id, {
        scope: source.scope,
        safeBlocks,
        batches: batches.map((batch) => ({ ...batch })),
        phase: 'extracting_and_checking',
        busy: 'Extracting and checking details…',
        error: '',
        acknowledged: false,
      });
      let quotaReached = false;
      for (let index = 0; index < batches.length; index++) {
        if (!run.active()) return;
        const batch = batches[index]!;
        if (batch.result) continue;
        store.patch(source.id, {
          phase: 'extracting_and_checking',
          busy: `Extracting and checking details · batch ${index + 1} of ${batches.length}…`,
        });
        try {
          const result = await prepareResumeImport(
            { version: source.version, blocks: batch.blocks },
            run.controller.signal,
          );
          if (!run.active()) return;
          const ids = new Set(batch.blocks.map((block) => block.id));
          if (
            result.coverage.length !== ids.size ||
            new Set(result.coverage.map((item) => item.blockId)).size !== ids.size ||
            result.coverage.some((item) => !ids.has(item.blockId))
          )
            throw new Error(
              'The extraction did not account for this source batch. It needs another attempt.',
            );
          batches[index] = { ...batch, result, error: undefined };
        } catch (error) {
          if (!run.active()) return;
          batches[index] = {
            ...batch,
            error: error instanceof Error ? error.message : 'This batch was not analyzed.',
          };
          store.patch(source.id, { batches: batches.map((item) => ({ ...item })) });
          if (error instanceof ApiError && [401, 409].includes(error.status)) throw error;
          if (error instanceof ApiError && error.status === 429) {
            quotaReached = true;
            break;
          }
        }
        store.patch(source.id, { batches: batches.map((item) => ({ ...item })) });
      }
      if (!quotaReached) await compareBatches(source, batches, run);
      if (!run.active()) return;
      const next = reviewWithChoices(source, batches)!;
      store.patch(source.id, {
        batches,
        ...next,
        phase: batches.some((batch) => !batch.result) ? 'partial' : 'awaiting_confirmation',
        busy: '',
      });
    } catch (error) {
      if (run.active())
        store.patch(source.id, {
          phase: 'failed',
          busy: '',
          conflict: error instanceof ApiError && error.status === 409,
          error: error instanceof Error ? error.message : 'The import could not be prepared.',
        });
    } finally {
      if (run.active()) store.patch(source.id, { busy: '' });
      finish(source.id, run.controller);
    }
  }

  function submit(id: string, text: string) {
    const source = store.current();
    if (source?.id !== id || source.submission || source.busy || source.phase !== 'attached')
      return false;
    const scope = resumeIntent(text);
    store.patch(id, {
      submission: { text: text.trim(), createdAt: new Date().toISOString() },
      phase: 'needs_clarification',
    });
    if (scope) void analyze(scope);
    return true;
  }

  function choose(id: string, value?: ResumeImportChoice) {
    const source = store.current();
    if (!source || source.busy || source.reviewEdited) return;
    const choices = { ...source.choices };
    if (value) choices[id] = value;
    else delete choices[id];
    const next = reviewWithChoices(source, source.batches, choices);
    if (next) store.patch(source.id, { ...next, acknowledged: false });
  }

  async function refreshBaseline() {
    const source = store.current();
    if (!source || source.busy) return;
    const run = begin(source.id);
    store.patch(source.id, { busy: 'Refreshing your saved profile…', error: '' });
    try {
      requireCleanProfile();
      const profile = await client.fetchQuery({
        queryKey: PROFILE_KEY,
        queryFn: getProfile,
        staleTime: 0,
      });
      if (!run.active()) return;
      const base = profile ? profileData(profile) : emptyProfile('');
      store.patch(source.id, {
        version: profile?.version ?? 0,
        base,
        batches: source.batches.map((batch) => ({ ...batch, comparison: undefined })),
        choices: {},
        review: null,
        reviewEdited: false,
        acknowledged: false,
        conflict: false,
        busy: '',
      });
      if (source.scope) await analyze();
    } catch (error) {
      if (run.active())
        store.patch(source.id, {
          busy: '',
          error:
            error instanceof Error ? error.message : 'The saved profile could not be refreshed.',
        });
    } finally {
      finish(source.id, run.controller);
    }
  }

  function complete(source: ResumeImportDraft, outcome: ResumeReceipt['outcome']) {
    if (!store.isCurrent(source.id) || !source.submission) return;
    const receipt = { id: source.id, threadId: source.threadId, createdAt: source.submission.createdAt, outcome };
    client.setQueryData<ResumeReceipt[]>(receiptKey, (previous = []) => [...previous, receipt]);
    store.replace(null);
  }

  async function save() {
    const source = store.current();
    if (!source?.review || source.busy || source.conflict) return;
    if (!resumeProfileDiff(source.base, source.review).hasChanges) {
      complete(source, 'unchanged');
      return;
    }
    const run = begin(source.id, true);
    let submitted = false;
    store.patch(source.id, { phase: 'saving', busy: 'Saving your reviewed profile…', error: '' });
    try {
      requireCleanProfile();
      if (hasIssues && !source.acknowledged)
        throw new Error('Acknowledge the remaining gaps before saving.');
      const parsed = ProfileData.safeParse(cleanProfile(source.review));
      if (!parsed.success)
        throw new Error(
          parsed.error.issues
            .map((issue) => `${issue.path.join(' → ')}: ${issue.message}`)
            .slice(0, 4)
            .join('\n'),
        );
      submitted = true;
      const saved = CareerProfile.parse(
        await saveProfile(source.version, parsed.data, AbortSignal.timeout(30_000)),
      );
      if (saved.version !== source.version + 1)
        throw new Error('The returned profile version was unexpected.');
      if (!run.active()) return;
      client.setQueryData(PROFILE_KEY, saved);
      void client.invalidateQueries({ queryKey: PROFILE_CHAT_KEY });
      complete(source, 'saved');
    } catch (error) {
      if (run.active())
        store.patch(source.id, {
          phase: source.phase,
          busy: '',
          error:
            submitted && (!(error instanceof ApiError) || error.status >= 500)
              ? 'The save result could not be confirmed. Refresh your saved profile before reviewing again. Your draft is kept.'
              : error instanceof Error
                ? error.message
                : 'The profile could not be saved. Your draft is kept.',
          conflict:
            error instanceof ApiError
              ? error.status === 409 || (submitted && error.status >= 500)
              : submitted,
        });
    } finally {
      finish(source.id, run.controller);
    }
  }

  function discard() {
    if (!store.activeAccount() || operation.current?.saving) return false;
    stop();
    store.replace(null);
    return true;
  }

  function clearReceipts() {
    if (store.activeAccount() && client.getQueryCache().find({ queryKey: receiptKey, exact: true }))
      client.setQueryData(receiptKey, []);
  }

  function rebuild() {
    const source = store.current();
    if (!source || source.busy) return;
    store.patch(source.id, {
      review: propose(source)?.data ?? null,
      reviewEdited: false,
      acknowledged: false,
    });
  }

  function resetSource() {
    const source = store.current();
    if (!source || source.busy || source.conflict) return;
    store.replace({
      ...source,
      id: crypto.randomUUID(),
      submission: undefined,
      scope: undefined,
      batches: [],
      choices: {},
      review: null,
      reviewEdited: false,
      acknowledged: false,
      phase: 'attached',
      error: '',
    });
  }

  function editSource(block: ResumeSourceBlock, text: string) {
    if (!draft || draft.review || draft.batches.length) return;
    const safeBlocks = draft.safeBlocks.some((item) => item.id === block.id)
      ? draft.safeBlocks.map((item) => (item.id === block.id ? { ...item, text } : item))
      : [...draft.safeBlocks, { ...block, text }].sort(
          (a, b) => Number(a.id.slice(1)) - Number(b.id.slice(1)),
        );
    store.patch(draft.id, {
      safeBlocks,
      warnings: [
        ...new Set([
          ...draft.warnings,
          'Source text was edited locally before analysis; source excerpts reflect those edits.',
        ]),
      ],
    });
  }

  return {
    ...store,
    receipts,
    busy,
    merged,
    pendingConflicts,
    coverage,
    needsReview,
    omitted,
    failures,
    warnings,
    hasIssues,
    read,
    submit,
    analyze,
    choose,
    refreshBaseline,
    save,
    discard,
    clearReceipts,
    rebuild,
    resetSource,
    stop,
    editSource,
  };
}

export type ResumeTask = ReturnType<typeof useResumeTask>;
export const ResumeTaskContext = React.createContext<ResumeTask | null>(null);

export function useCurrentResumeTask() {
  const task = React.useContext(ResumeTaskContext);
  if (!task) throw new Error('Resume tasks require AssistantProvider.');
  return task;
}
