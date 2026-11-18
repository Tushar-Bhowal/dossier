'use client';

import * as React from 'react';
import Link from 'next/link';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ProfileData, emptyProfile, profileData } from '@roleground/core/profile';
import {
  applyProfileProposal,
  cancelProfileProposal,
  getProfile,
  getProfileChat,
  saveProfile,
  PROFILE_KEY,
  PROFILE_CHAT_KEY,
  PROFILE_DIRTY_KEY,
  INLINE_PROFILE_DRAFT_KEY,
} from '@/lib/profile/api';
import { cleanProfile } from '@/lib/profile/draft';
import { ChangesCard } from '@/components/profile/ChangesCard';
import { ProfileEditor } from '@/components/profile/ProfileEditor';
import { SavedAnswers } from '@/components/profile/SavedAnswers';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useMe } from '@/hooks/use-me';

export function ProfileAssistantCard({
  proposalId,
  privateInput = false,
  onInitialized,
  messageId,
  assistantBusy = false,
}: {
  proposalId?: string;
  privateInput?: boolean;
  onInitialized?: () => void;
  messageId: string;
  assistantBusy?: boolean;
}) {
  const client = useQueryClient();
  const { data: user } = useMe();
  const draftKey = [...INLINE_PROFILE_DRAFT_KEY, user?.id ?? 'signed-out'];
  const profile = useQuery({
    queryKey: PROFILE_KEY,
    queryFn: getProfile,
    refetchOnWindowFocus: true,
  });
  const history = useQuery({
    queryKey: PROFILE_CHAT_KEY,
    queryFn: getProfileChat,
    refetchOnWindowFocus: true,
  });
  const manual = useQuery({
    queryKey: PROFILE_DIRTY_KEY,
    queryFn: () => false,
    enabled: false,
    initialData: false,
  });
  const draftQuery = useQuery<{ version: number; data: ProfileData } | null>({
    queryKey: draftKey,
    queryFn: () => null,
    enabled: false,
    initialData: null,
    gcTime: Infinity,
  });
  const setDraft = (value: { version: number; data: ProfileData } | null) =>
    client.setQueryData(draftKey, value);
  const name = draftQuery.data?.version === 0 ? draftQuery.data.data.contact.name : '';
  const [working, setBusy] = React.useState(false);
  const busy = working || assistantBusy;
  const pendingRequest = useQuery<unknown>({ queryKey: ['assistant-profile-input', messageId], queryFn: () => null, initialData: null, enabled: false });
  const [error, setError] = React.useState('');
  const current = profile.data;
  const draft =
    draftQuery.data ?? (current ? { version: current.version, data: profileData(current) } : null);
  const dirty = !!draftQuery.data;
  React.useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  async function action(run: () => Promise<unknown>) {
    setBusy(true);
    setError('');
    try {
      await run();
      await Promise.all([
        client.invalidateQueries({ queryKey: PROFILE_KEY }),
        client.invalidateQueries({ queryKey: PROFILE_CHAT_KEY }),
      ]);
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : 'Unable to save the profile. Your draft is still here.',
      );
      void client.invalidateQueries({ queryKey: PROFILE_KEY });
    } finally {
      setBusy(false);
    }
  }

  if (profile.isLoading || history.isLoading)
    return (
      <p role="status" className="p-4 text-sm text-white/60">
        Loading your saved profile…
      </p>
    );
  if (profile.isError || history.isError)
    return (
      <div role="alert" className="rounded-lg border border-amber-300/20 p-4">
        <p>Unable to load your profile.</p>
        <Button
          variant="outline"
          className="mt-3 h-11"
          onClick={() => void Promise.all([profile.refetch(), history.refetch()])}
        >
          Retry
        </Button>
      </div>
    );
  const pending = history.data?.pending;
  const proposal = pending && (!proposalId || pending.id === proposalId) ? pending : null;
  return (
    <section
      className="flex flex-col gap-4 rounded-lg border border-white/10 bg-[#111] p-4"
      aria-label="Profile update"
    >
      <div>
        <h3 className="font-semibold">Your saved profile</h3>
        <p className="mt-1 text-sm text-white/60">
          Describe changes in this conversation. Review proposals here before saving.
        </p>
      </div>
      {!current ? (
        <form
          className="flex flex-col gap-3"
          onSubmit={(event) => {
            event.preventDefault();
            void action(async () => {
              const saved = await saveProfile(0, emptyProfile(name));
              client.setQueryData(PROFILE_KEY, saved);
              if (client.getQueryData(draftKey) === draftQuery.data) setDraft(null);
              onInitialized?.();
            });
          }}
        >
          <label className="text-sm font-medium">
            Start with your full name
            <Input
              value={name}
              maxLength={120}
              required
              className="mt-1 h-11"
              disabled={busy}
              onChange={(event) => setDraft({ version: 0, data: { ...emptyProfile(''), contact: { name: event.target.value, links: [] } } })}
            />
          </label>
          <p className="text-sm text-white/60">
            This saves directly to your profile and stays out of AI requests. Your pending career
            update will continue in this conversation.
          </p>
          <Button className="h-11 self-start" disabled={busy || !name.trim()}>
            Save name
          </Button>
        </form>
      ) : (
        <>
          {!!pendingRequest.data && <Button variant="outline" className="h-11 self-start" disabled={busy} onClick={onInitialized}>Continue pending career update</Button>}
          {proposal && (
            <ChangesCard
              current={current}
              proposal={proposal}
              busy={busy}
              blocked={manual.data || dirty}
              onApply={() =>
                void action(async () => {
                  const saved = await applyProfileProposal(proposal.id, current.version);
                  client.setQueryData(PROFILE_KEY, saved);
                })
              }
              onCancel={() => void action(() => cancelProfileProposal(proposal.id))}
            />
          )}
          {proposalId && !proposal && (
            <p className="text-sm text-white/60">
              This proposal is no longer pending. Your current profile is available below.
            </p>
          )}
          <details open={privateInput}>
            <summary className="min-h-11 cursor-pointer py-3 text-sm font-medium">
              Contact and private details · saved directly
            </summary>
            <p className="mb-3 text-sm text-white/60">
              These fields save directly. Their values are not sent to the AI.
            </p>
            {draft && (
              <ProfileEditor
                privateOnly
                data={draft.data}
                disabled={busy || manual.data}
                onChange={(data) => {
                  setDraft({ ...draft, data });
                }}
              />
            )}
            {dirty && draft?.version !== current.version && (
              <p role="alert" className="my-3 text-sm text-amber-200">
                Your profile changed elsewhere. Copy your edits, then discard this draft to use the
                current profile.
              </p>
            )}
            <div className="mt-3 flex flex-wrap gap-2">
              <Button
                className="h-11"
                disabled={!dirty || busy || manual.data || draft?.version !== current.version}
                onClick={() =>
                  void action(async () => {
                    if (!draft) return;
                    const parsed = ProfileData.parse(cleanProfile(draft.data));
                    const saved = await saveProfile(draft.version, parsed);
                    client.setQueryData(PROFILE_KEY, saved);
                    if (client.getQueryData(draftKey) === draftQuery.data) setDraft(null);
                  })
                }
              >
                Save private details
              </Button>
              {dirty && (
                <Button
                  variant="outline"
                  className="h-11"
                  disabled={busy}
                  onClick={() => {
                    setDraft(null);
                  }}
                >
                  Discard private draft
                </Button>
              )}
            </div>
          </details>
          {manual.data && (
            <p role="alert" className="text-sm text-amber-200">
              Save or discard your manual profile draft before applying chat changes.
            </p>
          )}
          <details>
            <summary className="min-h-11 cursor-pointer py-3 text-sm font-medium">
              Private application answers · save for reuse
            </summary>
            <SavedAnswers />
          </details>
        </>
      )}
      {error && (
        <p role="alert" className="whitespace-pre-wrap text-sm text-amber-200">
          {error}
        </p>
      )}
      <Button variant="outline" asChild className="h-11 self-start">
        <Link href="/profile">View manual profile and academics</Link>
      </Button>
    </section>
  );
}
