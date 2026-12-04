'use client';

import * as React from 'react';
import { useQueryClient } from '@tanstack/react-query';
import {
  ProfileData, emptyProfile, profileData, mergeResumeImport, resumeImportBatches,
  RESUME_IMPORT_MAX_CHARS, type ResumeImportChoice, type ResumeSourceBlock,
} from '@roleground/core/profile';
import { ApiError } from '@/lib/api';
import { getProfile, prepareResumeImport, saveProfile, PROFILE_KEY, PROFILE_CHAT_KEY, PROFILE_DIRTY_KEY } from '@/lib/profile/api';
import { cleanProfile } from '@/lib/profile/draft';
import { importContact, sanitizeImportBlocks } from '@/lib/profile/importContact';
import { ProfileEditor } from '@/components/profile/ProfileEditor';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { useResumeImport, type ResumeImportDraft, type ResumeImportBatch } from './useResumeImport';

const label = (block: ResumeSourceBlock) => `${block.page ? `Page ${block.page} · ` : ''}${block.id}${block.method === 'ocr' ? ' · English OCR' : ''}`;
const resultsOf = (batches: ResumeImportBatch[]) => batches.flatMap((batch) => batch.result ? [batch.result] : []);

export function ProfileImport({ disabled }: { disabled: boolean }) {
  const client = useQueryClient();
  const store = useResumeImport();
  const { draft } = store;
  const account = store.account;
  const input = React.useRef<HTMLInputElement>(null);
  const operation = React.useRef<{ id: string; controller: AbortController; saving: boolean } | null>(null);
  const [notice, setNotice] = React.useState('');
  const [confirmation, setConfirmation] = React.useState<'discard' | 'replace' | 'baseline' | 'rebuild' | null>(null);
  const latestStore = React.useRef(store);
  React.useEffect(() => { latestStore.current = store; }, [store]);
  React.useEffect(() => () => {
    const running = operation.current;
    if (running && !running.saving) {
      running.controller.abort();
      latestStore.current.patch(running.id, { busy: '', error: 'Import paused. Your readable text and completed batches are kept in this session.' });
      operation.current = null;
    }
  }, []);
  React.useEffect(() => {
    const running = operation.current;
    if (running && !latestStore.current.isCurrent(running.id)) { running.controller.abort(); operation.current = null; }
  }, [account]);

  const results = draft ? resultsOf(draft.batches) : [];
  const merged = draft ? mergeResumeImport(draft.base, results, draft.contact, draft.personal, draft.choices) : null;
  const pendingConflicts = merged?.conflicts.filter((conflict) => !draft?.choices[conflict.id]) ?? [];
  const coverage = results.flatMap((result) => result.coverage);
  const needsReview = coverage.filter((item) => item.status !== 'mapped');
  const omitted = draft?.blocks.filter((block) => !draft.safeBlocks.some((safe) => safe.id === block.id)) ?? [];
  const failures = draft?.batches.filter((batch) => !batch.result) ?? [];
  const warnings = [...new Set([...(draft?.warnings ?? []), ...results.flatMap((result) => result.warnings)])];
  const hasIssues = warnings.length > 0 || needsReview.length > 0 || omitted.length > 0 || failures.length > 0;
  const busy = disabled || !!draft?.busy;

  function stop() {
    const running = operation.current;
    if (!running || running.saving) return;
    running.controller.abort();
    operation.current = null;
    store.patch(running.id, { busy: '', error: 'Import paused. Completed batches and your draft are kept.' });
  }
  function begin(id: string, saving = false) {
    operation.current?.controller.abort();
    const run = { id, controller: new AbortController(), saving };
    operation.current = run;
    return { ...run, active: () => operation.current === run && store.isCurrent(id) && !run.controller.signal.aborted };
  }
  function finish(id: string, controller: AbortController) {
    if (operation.current?.id === id && operation.current.controller === controller) operation.current = null;
  }
  function requireCleanProfile() {
    if (client.getQueryData<boolean>(PROFILE_DIRTY_KEY)) throw new Error('Save or discard the manual My profile draft before importing.');
  }
  async function read(file: File) {
    if (disabled || !store.account) return;
    setNotice('');
    const id = crypto.randomUUID();
    const initial: ResumeImportDraft = {
      id, fileName: file.name, version: 0, base: emptyProfile(''), blocks: [], safeBlocks: [],
      contact: {}, personal: {}, warnings: [], batches: [], choices: {}, review: null,
      reviewEdited: false, acknowledged: false, busy: 'Reading resume locally…', error: '', conflict: false,
    };
    store.replace(initial);
    const run = begin(id);
    try {
      requireCleanProfile();
      const profile = await client.fetchQuery({ queryKey: PROFILE_KEY, queryFn: getProfile, staleTime: 0 });
      if (!run.active()) return;
      const { readResume } = await import('@/lib/profile/readResume');
      const document = await readResume(file, { signal: run.controller.signal, onProgress: (busy) => { if (run.active()) store.patch(id, { busy }); } });
      if (!run.active()) return;
      const local = importContact(document.blocks);
      const base = profile ? profileData(profile) : emptyProfile('');
      store.patch(id, {
        version: profile?.version ?? 0, base, blocks: document.blocks,
        safeBlocks: sanitizeImportBlocks(document.blocks, base, local.contact, local.personal),
        contact: local.contact, personal: local.personal, warnings: [...document.warnings, ...local.warnings], busy: '',
      });
    } catch (error) {
      if (run.active()) store.patch(id, { busy: '', error: error instanceof Error ? error.message : 'This resume could not be read.' });
    } finally {
      if (run.active()) store.patch(id, { busy: '' });
      finish(id, run.controller);
      if (input.current) input.current.value = '';
    }
  }
  async function analyze() {
    if (!draft || busy || draft.reviewEdited) return;
    const source = draft;
    const run = begin(source.id);
    try {
      requireCleanProfile();
      const safeBlocks = sanitizeImportBlocks(source.safeBlocks, source.base, source.contact, source.personal);
      if (safeBlocks.reduce((sum, block) => sum + block.text.length, 0) > RESUME_IMPORT_MAX_CHARS)
        throw new Error('The source text exceeds the import character limit. Use a shorter resume.');
      const batches: ResumeImportBatch[] = source.batches.length
        ? source.batches.map((batch) => ({ ...batch }))
        : resumeImportBatches(safeBlocks).map((blocks) => ({ blocks }));
      store.patch(source.id, { safeBlocks, batches, busy: 'Preparing your profile…', error: '', acknowledged: false });
      for (let index = 0; index < batches.length; index++) {
        if (!run.active()) return;
        if (batches[index]!.result) continue;
        store.patch(source.id, { busy: `Analyzing section batch ${index + 1} of ${batches.length}…` });
        try {
          const result = await prepareResumeImport({ version: source.version, blocks: batches[index]!.blocks }, run.controller.signal);
          if (!run.active()) return;
          const ids = new Set(batches[index]!.blocks.map((block) => block.id));
          if (result.coverage.length !== ids.size || new Set(result.coverage.map((item) => item.blockId)).size !== ids.size || result.coverage.some((item) => !ids.has(item.blockId)))
            throw new Error('The extraction did not account for this source batch. It needs another attempt.');
          batches[index] = { ...batches[index]!, result, error: undefined };
        } catch (error) {
          if (!run.active()) return;
          batches[index] = { ...batches[index]!, error: error instanceof Error ? error.message : 'This batch was not analyzed.' };
          if (error instanceof ApiError && [401, 409, 429].includes(error.status)) {
            store.patch(source.id, { conflict: error.status === 409 });
            for (let remaining = index + 1; remaining < batches.length; remaining++) {
              if (!batches[remaining]!.result) batches[remaining] = { ...batches[remaining]!, error: 'Not analyzed because an earlier batch needs attention.' };
            }
            break;
          }
        }
        const next = mergeResumeImport(source.base, resultsOf(batches), source.contact, source.personal, source.choices);
        store.patch(source.id, { batches: [...batches], review: next.data });
      }
      if (!run.active()) return;
      const next = mergeResumeImport(source.base, resultsOf(batches), source.contact, source.personal, source.choices);
      store.patch(source.id, { batches, review: next.data, busy: '', error: safeBlocks.length ? '' : 'No career text remains after privacy filtering. Only local profile details are available to review.' });
    } catch (error) {
      if (run.active()) store.patch(source.id, { busy: '', error: error instanceof Error ? error.message : 'The import could not be prepared.' });
    } finally {
      if (run.active()) store.patch(source.id, { busy: '' });
      finish(source.id, run.controller);
    }
  }
  function choose(id: string, value: ResumeImportChoice) {
    if (!draft || draft.reviewEdited) return;
    const choices = { ...draft.choices, [id]: value };
    const next = mergeResumeImport(draft.base, results, draft.contact, draft.personal, choices);
    store.patch(draft.id, { choices, review: next.data, acknowledged: false });
  }
  async function refreshBaseline() {
    if (!draft) return;
    const source = draft;
    const run = begin(source.id);
    store.patch(source.id, { busy: 'Refreshing your saved profile…', error: '' });
    try {
      requireCleanProfile();
      const profile = await client.fetchQuery({ queryKey: PROFILE_KEY, queryFn: getProfile, staleTime: 0 });
      if (!run.active()) return;
      const base = profile ? profileData(profile) : emptyProfile('');
      const next = mergeResumeImport(base, resultsOf(source.batches), source.contact, source.personal);
      store.patch(source.id, { version: profile?.version ?? 0, base, choices: {}, review: source.review ? next.data : null, reviewEdited: false, acknowledged: false, conflict: false, busy: '' });
    } catch (error) {
      if (run.active()) store.patch(source.id, { busy: '', error: error instanceof Error ? error.message : 'The saved profile could not be refreshed.' });
    } finally { if (run.active()) store.patch(source.id, { busy: '' }); finish(source.id, run.controller); }
  }
  async function save() {
    if (!draft?.review || busy) return;
    const source = draft;
    const run = begin(source.id, true);
    let submitted = false;
    store.patch(source.id, { busy: 'Saving your reviewed profile…', error: '' });
    try {
      requireCleanProfile();
      if (pendingConflicts.length) throw new Error('Choose how to handle each conflicting detail before saving.');
      if (hasIssues && !source.acknowledged) throw new Error('Review the reading and coverage issues, then acknowledge the remaining gaps before saving.');
      const parsed = ProfileData.safeParse(cleanProfile(source.review!));
      if (!parsed.success) throw new Error(parsed.error.issues.map((issue) => `${issue.path.join(' → ')}: ${issue.message}`).slice(0, 4).join('\n'));
      submitted = true;
      const saved = await saveProfile(source.version, parsed.data, AbortSignal.timeout(30_000));
      if (!run.active()) return;
      client.setQueryData(PROFILE_KEY, saved);
      void client.invalidateQueries({ queryKey: PROFILE_CHAT_KEY });
      store.replace(null);
      setNotice('Your reviewed profile is saved and available for autofill.');
    } catch (error) {
      if (run.active()) store.patch(source.id, {
        busy: '',
        error: submitted && !(error instanceof ApiError) ? 'The save result could not be confirmed. Refresh the saved profile and review it before retrying; your draft is kept.' : error instanceof Error ? error.message : 'The profile could not be saved. Your draft is kept.',
        conflict: source.conflict || (error instanceof ApiError ? error.status === 409 : submitted),
      });
    } finally { if (run.active()) store.patch(source.id, { busy: '' }); finish(source.id, run.controller); }
  }
  function confirm() {
    const action = confirmation;
    setConfirmation(null);
    if (action === 'baseline') { void refreshBaseline(); return; }
    if (action === 'rebuild' && draft) {
      store.patch(draft.id, { review: merged!.data, reviewEdited: false, acknowledged: false });
      return;
    }
    stop();
    store.replace(null);
    setNotice('');
    if (action === 'replace') input.current?.click();
  }
  function editSource(block: ResumeSourceBlock, text: string) {
    if (!draft || draft.review || draft.batches.length) return;
    const safeBlocks = draft.safeBlocks.some((item) => item.id === block.id)
      ? draft.safeBlocks.map((item) => item.id === block.id ? { ...item, text } : item)
      : [...draft.safeBlocks, { ...block, text }].sort((a, b) => Number(a.id.slice(1)) - Number(b.id.slice(1)));
    store.patch(draft.id, { safeBlocks, warnings: [...new Set([...draft.warnings, 'Source text was edited locally before analysis; source excerpts reflect those edits.'])] });
  }

  return (
    <div className="flex flex-col gap-3 text-sm" onKeyDown={(event) => { if (event.key === 'Enter' && event.target instanceof HTMLInputElement) event.preventDefault(); }}>
      <input ref={input} type="file" accept=".pdf,.docx" className="sr-only" aria-label="Import resume for profile" disabled={busy} onChange={(event) => { const file = event.target.files?.[0]; if (file) void read(file); }} />
      <Button type="button" variant="ghost" className="h-11 self-start" disabled={busy || !store.account} onClick={() => draft ? setConfirmation('replace') : input.current?.click()}>Upload resume to populate profile</Button>
      <p className="text-sm leading-relaxed text-white/60">PDF or Word under 5 MB; up to 20 PDF pages. Scanned PDF pages use local English OCR. Review once and save the populated profile.</p>
      {notice && <p role="status" className="text-green-200">{notice}</p>}
      {draft && <section className="max-h-[65vh] space-y-4 overflow-y-auto overscroll-contain rounded-lg border border-white/15 bg-[#111111] p-3 sm:p-4" aria-label="Resume import review" aria-busy={!!draft.busy}>
        <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="break-all text-base font-semibold">{draft.fileName}</h3><Button type="button" variant="ghost" className="h-11" disabled={busy} onClick={() => setConfirmation('discard')}>Discard import</Button></div>
        {draft.busy && <div role="status"><p>{draft.busy}</p>{!draft.busy.startsWith('Saving') && <Button type="button" variant="outline" className="mt-2 h-11" onClick={stop}>Pause import</Button>}</div>}
        {draft.error && <p role="alert" className="whitespace-pre-wrap text-amber-200">{draft.error}</p>}
        {warnings.length > 0 && <details open className="rounded-lg border border-amber-200/20 p-3"><summary className="min-h-11 cursor-pointer py-3 font-medium">Reading and extraction issues ({warnings.length})</summary><ul className="list-disc space-y-2 pl-5">{warnings.map((warning) => <li key={warning} className="break-words">{warning}</li>)}</ul></details>}
        {draft.blocks.length > 0 && <>
          {!draft.review && <div className="space-y-3"><p>The file stays on this device. Only the career text below is sent for AI extraction. Automated redaction can miss identifying prose; inspect it before analyzing.</p>
            {(['name', 'email', 'phone'] as const).map((key) => <label key={key} className="block font-medium">{key === 'name' ? 'Full name' : key === 'email' ? 'Email' : 'Phone'} · local only<Input className="mt-1 h-11" value={draft.contact[key] ?? ''} disabled={busy || draft.batches.length > 0} maxLength={key === 'name' ? 120 : key === 'phone' ? 40 : 254} onChange={(event) => store.patch(draft.id, { contact: { ...draft.contact, [key]: event.target.value } })} /></label>)}
          </div>}
          <details className="rounded-lg border border-white/10 p-3"><summary className="min-h-11 cursor-pointer py-3 font-medium">Review source text and coverage ({draft.blocks.length} blocks)</summary><div className="space-y-4">{draft.blocks.map((block) => {
            const safe = draft.safeBlocks.find((item) => item.id === block.id);
            const outcome = coverage.find((item) => item.blockId === block.id);
            return <div key={block.id} className="space-y-2 border-t border-white/10 pt-3"><p className="font-medium">{label(block)}</p><details><summary className="min-h-11 cursor-pointer py-3">Original text · local only</summary><p className="whitespace-pre-wrap break-words text-white/75">{block.text}</p></details>
              <label className="block">Career text for analysis<Textarea rows={3} maxLength={1500} className="mt-1" value={safe?.text ?? ''} disabled={busy || !!draft.review || draft.batches.length > 0} onChange={(event) => editSource(block, event.target.value)} /></label>
              <p className="text-white/65">{outcome ? `${outcome.status === 'mapped' ? 'Represented' : 'Needs review'}: ${outcome.reason}` : !safe ? 'Withheld locally for privacy; inspect the original for any details to add privately.' : draft.batches.length ? 'Not analyzed yet.' : 'Ready for analysis.'}</p></div>;
          })}</div></details>
          {failures.length > 0 && draft.batches.length > 0 && <div className="space-y-2" role="status"><p>{failures.length} batch(es) have not been extracted. Successful batches are retained.</p>{failures.map((batch, index) => <p key={index} className="break-words text-amber-200">{batch.blocks[0]?.id}: {batch.error || 'Pending analysis'}</p>)}</div>}
          {(!draft.review || failures.length > 0) && <Button type="button" className="h-11" disabled={busy || draft.conflict || draft.reviewEdited} onClick={() => void analyze()}>{draft.batches.length ? 'Retry unfinished batches' : 'Analyze resume and populate profile'}</Button>}
        </>}
        {draft.conflict && <Button type="button" variant="outline" className="h-11" disabled={busy} onClick={() => setConfirmation('baseline')}>Refresh saved profile and rebuild review</Button>}
        {draft.review && <div className="space-y-4">
          <p className="font-medium">Added to this draft: {merged?.added.entries ?? 0} records, {merged?.added.facts ?? 0} career facts, {merged?.added.skills ?? 0} skills and {merged?.added.languages ?? 0} languages. Existing details are preserved.</p>
          <p className="text-white/65">{coverage.filter((item) => item.status === 'mapped').length} source blocks represented; {needsReview.length} need review; {omitted.length} withheld locally. Source matches do not prove the model associated every detail correctly.</p>
          {merged?.conflicts.map((conflict) => <fieldset key={conflict.id} className="space-y-2 rounded-lg border border-amber-200/20 p-3"><legend className="px-1 font-medium">{conflict.label}</legend><p className="whitespace-pre-wrap break-words">Saved: {conflict.current}</p><p className="whitespace-pre-wrap break-words">Resume: {conflict.incoming}</p><label className="block">Choose what to keep<select className="mt-1 h-11 w-full rounded-lg border border-white/20 bg-[#151515] px-2" value={draft.choices[conflict.id] ?? ''} disabled={busy || draft.reviewEdited} onChange={(event) => { if (event.target.value) choose(conflict.id, event.target.value as ResumeImportChoice); }}><option value="">Choose explicitly</option><option value="keep">{conflict.kind === 'entry' ? 'Keep saved record; skip imported record and its facts' : 'Keep saved details'}</option>{conflict.canReplace && <option value="replace">Use imported details</option>}{conflict.kind === 'entry' && <option value="add">Add as a separate record</option>}</select></label></fieldset>)}
          {draft.reviewEdited && <div className="space-y-2"><p>Your corrections are retained. Rebuilding the review discards those corrections and enables conflict choices or batch retries again.</p><Button type="button" variant="outline" className="h-11" disabled={busy} onClick={() => setConfirmation('rebuild')}>Rebuild review from extracted data</Button></div>}
          <details open><summary className="min-h-11 cursor-pointer py-3 font-semibold">Populated profile · review or correct</summary><ProfileEditor data={draft.review} disabled={busy || pendingConflicts.length > 0} onChange={(review) => store.patch(draft.id, { review, reviewEdited: true, acknowledged: false })} /></details>
          {hasIssues && <label className="flex min-h-11 items-start gap-3 rounded-lg border border-amber-200/20 p-3"><input type="checkbox" className="mt-1 size-4 shrink-0" checked={draft.acknowledged} disabled={busy} onChange={(event) => store.patch(draft.id, { acknowledged: event.target.checked })} /><span>I reviewed the source, reading issues and missing or uncertain details. Save only the profile shown here; unprocessed text is not added automatically.</span></label>}
          <Button type="button" className="h-11" disabled={busy || draft.conflict || pendingConflicts.length > 0 || hasIssues && !draft.acknowledged} onClick={() => void save()}>Save profile</Button>
          <p className="text-white/60">Your profile is unchanged until Save profile succeeds. Saved details become available for autofill.</p>
        </div>}
      </section>}
      <ConfirmDialog open={confirmation !== null} onOpenChange={(open) => { if (!open) setConfirmation(null); }} title={confirmation === 'baseline' ? 'Rebuild against your saved profile?' : confirmation === 'rebuild' ? 'Discard review corrections?' : 'Discard this import draft?'} description={confirmation === 'baseline' ? 'Completed extraction batches are kept. Conflict choices and unsaved review corrections are reset so you can review the latest profile.' : confirmation === 'rebuild' ? 'This keeps the extracted data and discards only your unsaved corrections in the populated review.' : 'This removes the local import draft. Your saved profile stays unchanged.'} confirmLabel={confirmation === 'replace' ? 'Choose another resume' : confirmation === 'baseline' || confirmation === 'rebuild' ? 'Rebuild review' : 'Discard import'} onConfirm={confirm} />
    </div>
  );
}
