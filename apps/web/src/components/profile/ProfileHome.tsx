'use client';

import * as React from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ProfileData,
  emptyProfile,
  profileData,
  type CareerProfile,
  type Contact,
} from '@roleground/core/profile';
import { Check, LoaderCircle, Save } from 'lucide-react';
import { getProfile, saveProfile, PROFILE_CHAT_KEY, PROFILE_KEY } from '@/lib/profile/api';
import { cleanProfile } from '@/lib/profile/draft';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { ProfileChat } from './ProfileChat';
import { ProfileEditor } from './ProfileEditor';
import { SavedAnswers } from './SavedAnswers';

type View = 'edit' | 'chat' | 'answers';
type Draft = { version: number; data: ProfileData; baseline: ProfileData };
const views: { id: View; label: string }[] = [
  { id: 'edit', label: 'Edit manually' },
  { id: 'chat', label: 'Chat' },
  { id: 'answers', label: 'Saved answers' },
];
const isView = (value: string | null): value is View =>
  value === 'edit' || value === 'chat' || value === 'answers';

function draftFrom(profile: CareerProfile): Draft {
  const data = profileData(profile);
  return { version: profile.version, data: structuredClone(data), baseline: structuredClone(data) };
}

export function ProfileHome() {
  const params = useSearchParams();
  const requested = params?.get('view') ?? null;
  const initialView = isView(requested) ? requested : 'edit';
  const client = useQueryClient();
  const profile = useQuery({
    queryKey: PROFILE_KEY,
    queryFn: getProfile,
    refetchOnWindowFocus: true,
  });
  const [view, setView] = React.useState<View>(initialView);
  const [seenRequest, setSeenRequest] = React.useState(initialView);
  const [draft, setDraft] = React.useState<Draft | null>(null);
  const [name, setName] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState('');
  const [pendingView, setPendingView] = React.useState<View | null>(null);
  const [reloadOpen, setReloadOpen] = React.useState(false);
  const dirty = !!draft && JSON.stringify(draft.data) !== JSON.stringify(draft.baseline);
  const current = profile.data;

  if (current && (!draft || (!dirty && draft.version !== current.version)))
    setDraft(draftFrom(current));
  if (seenRequest !== initialView) {
    setSeenRequest(initialView);
    if (dirty) setPendingView(initialView);
    else setView(initialView);
  }

  React.useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  function activate(next: View) {
    setView(next);
  }

  function choose(next: View) {
    if (next === view || busy) return;
    if (dirty) setPendingView(next);
    else activate(next);
  }

  function discard() {
    if (current) setDraft(draftFrom(current));
    else if (draft) setDraft({ ...draft, data: structuredClone(draft.baseline) });
    setError('');
  }

  async function save(): Promise<boolean> {
    if (!draft || busy) return false;
    const parsed = ProfileData.safeParse(cleanProfile(draft.data));
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      const location = issue?.path
        .map((part) => (typeof part === 'number' ? part + 1 : String(part)))
        .join(' → ');
      setError(
        `${location ? `${location}: ` : ''}${issue?.message ?? 'Check the profile fields.'}`,
      );
      return false;
    }
    setBusy(true);
    setError('');
    try {
      const saved = await saveProfile(draft.version, parsed.data);
      client.setQueryData(PROFILE_KEY, saved);
      setDraft(draftFrom(saved));
      await client.invalidateQueries({ queryKey: PROFILE_CHAT_KEY });
      return true;
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : 'Unable to save. Your draft is still here.',
      );
      void profile.refetch();
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function start(event: React.FormEvent) {
    event.preventDefault();
    if (!name.trim() || busy) return;
    setBusy(true);
    setError('');
    try {
      const saved = await saveProfile(0, emptyProfile(name));
      client.setQueryData(PROFILE_KEY, saved);
      setDraft(draftFrom(saved));
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : 'Unable to create your profile. Your name is still here.',
      );
      void profile.refetch();
    } finally {
      setBusy(false);
    }
  }

  function importContact(contact: Partial<Contact>) {
    if (!draft || busy) return;
    const additions = Object.fromEntries(
      Object.entries(contact).filter(([, value]) =>
        typeof value === 'string' ? value.trim() : Array.isArray(value) && value.length,
      ),
    );
    setDraft({
      ...draft,
      data: { ...draft.data, contact: { ...draft.data.contact, ...additions } },
    });
    activate('edit');
  }

  if (profile.isLoading)
    return (
      <div className="flex flex-col gap-5" role="status" aria-label="Loading profile">
        <Skeleton className="h-12 w-56" />
        <Skeleton className="h-16 w-full" />
        <Skeleton className="h-80 w-full" />
      </div>
    );
  if (profile.isError && !current)
    return (
      <section role="alert" className="rounded-lg border border-white/10 bg-[#111111] p-6">
        <h1 className="text-xl font-semibold">Your profile could not be loaded</h1>
        <p className="mt-2 text-sm text-white/65">
          {profile.error instanceof Error
            ? profile.error.message
            : 'Try again when your connection is back.'}
        </p>
        <div className="mt-4 flex gap-3">
          <Button className="h-11" onClick={() => void profile.refetch()}>
            Try again
          </Button>
          <Button asChild variant="outline" className="h-11">
            <Link href="/login">Sign in</Link>
          </Button>
        </div>
      </section>
    );

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-[32px] font-semibold tracking-[-0.035em]">My profile</h1>
          <p className="mt-2 max-w-3xl text-base leading-relaxed text-white/65">
            One saved profile for your career facts and application forms. Update it here or through
            chat; autofill reads the latest saved version.
          </p>
        </div>
        <Button asChild variant="outline" className="h-11">
          <Link href="/autofill">Set up autofill</Link>
        </Button>
      </header>
      {profile.isError && current && (
        <div
          role="alert"
          className="rounded-lg border border-amber-400/30 p-4 text-sm text-amber-100"
        >
          <p>The saved profile could not be refreshed. Your current work is still here.</p>
          <Button variant="outline" className="mt-3 h-11" onClick={() => void profile.refetch()}>
            Try again
          </Button>
        </div>
      )}
      {!current ? (
        <section className="mx-auto flex w-full max-w-2xl flex-col gap-4 rounded-lg border border-white/10 bg-[#111111] p-5 sm:p-7">
          <h2 className="text-xl font-semibold">Start with your name</h2>
          <p className="text-sm leading-relaxed text-white/65">
            This creates your real, private profile. Next, add information through chat or enter it
            manually. Your contact details stay out of AI requests.
          </p>
          <form className="flex flex-col gap-4" onSubmit={(event) => void start(event)}>
            <label className="text-sm font-medium" htmlFor="profile-name">
              Full name
              <Input
                id="profile-name"
                value={name}
                autoComplete="name"
                required
                maxLength={120}
                disabled={busy}
                onChange={(event) => setName(event.target.value)}
                className="mt-1 h-11"
              />
            </label>
            <label className="text-sm font-medium">
              Continue with
              <select
                value={view === 'chat' ? 'chat' : 'edit'}
                disabled={busy}
                onChange={(event) => activate(event.target.value as View)}
                className="mt-1 h-11 w-full rounded-lg border border-white/15 bg-[#141414] px-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-primary"
              >
                <option value="edit">Manual fields</option>
                <option value="chat">Chat</option>
              </select>
            </label>
            <Button type="submit" className="h-11 self-start" disabled={busy || !name.trim()}>
              {busy && <LoaderCircle className="size-4 animate-spin" />}
              {busy ? 'Saving…' : 'Save name and continue'}
            </Button>
          </form>
          {error && (
            <p role="alert" className="text-sm text-amber-100">
              {error}
            </p>
          )}
        </section>
      ) : (
        draft && (
          <>
            <nav
              aria-label="Profile views"
              className="flex flex-wrap gap-2 rounded-lg border border-white/10 bg-[#111111] p-2"
            >
              {views.map((item) => (
                <Button
                  key={item.id}
                  variant={view === item.id ? 'default' : 'ghost'}
                  className="h-11 flex-1 sm:flex-none"
                  aria-current={view === item.id ? 'page' : undefined}
                  disabled={busy}
                  onClick={() => choose(item.id)}
                >
                  {item.label}
                </Button>
              ))}
            </nav>
            {draft.version !== current.version && (
              <div
                role="alert"
                className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-400/30 bg-amber-400/5 p-4 text-sm text-amber-100"
              >
                <p>
                  A newer profile was saved elsewhere. Your draft is still here. Reload the saved
                  version before making another save.
                </p>
                <Button
                  variant="outline"
                  className="h-11 shrink-0"
                  disabled={busy}
                  onClick={() => (dirty ? setReloadOpen(true) : discard())}
                >
                  Reload saved version
                </Button>
              </div>
            )}
            <div className={view === 'edit' ? 'flex flex-col gap-5' : 'hidden'}>
              <ProfileEditor
                data={draft.data}
                onChange={(data) => {
                  setDraft({ ...draft, data });
                  setError('');
                }}
                disabled={busy}
              />
              {error && (
                <p
                  role="alert"
                  className="rounded-lg border border-amber-400/30 p-4 text-sm text-amber-100"
                >
                  {error}
                </p>
              )}
              <div className="sticky bottom-4 z-10 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-white/15 bg-[#111111]/95 p-4 shadow-xl backdrop-blur">
                <p className="flex items-center gap-2 text-sm text-white/65" aria-live="polite">
                  {busy ? (
                    <LoaderCircle className="size-4 animate-spin" />
                  ) : !dirty ? (
                    <Check className="size-4 text-emerald-300" />
                  ) : null}
                  {busy
                    ? 'Saving profile…'
                    : dirty
                      ? 'You have unsaved changes'
                      : `Saved · version ${current.version}`}
                </p>
                <div className="flex gap-2">
                  {dirty && (
                    <Button
                      variant="ghost"
                      className="h-11"
                      disabled={busy}
                      onClick={() => setReloadOpen(true)}
                    >
                      Discard draft
                    </Button>
                  )}
                  <Button
                    className="h-11"
                    disabled={busy || !dirty || draft.version !== current.version}
                    onClick={() => void save()}
                  >
                    <Save className="size-4" />
                    Save profile
                  </Button>
                </div>
              </div>
            </div>
            <div className={view === 'chat' ? undefined : 'hidden'}>
              <ProfileChat
                profile={current}
                blocked={dirty || busy}
                onImportedContact={importContact}
              />
            </div>
            <div className={view === 'answers' ? undefined : 'hidden'}>
              <SavedAnswers />
            </div>
          </>
        )
      )}
      <ConfirmDialog
        open={!!pendingView}
        onOpenChange={(open) => {
          if (!open && !busy) setPendingView(null);
        }}
        title="Save your profile draft first?"
        description="Your manual edits are not saved yet. Save them, discard the draft, or keep editing."
        confirmLabel="Discard draft and switch"
        cancelLabel="Keep editing"
        variant="default"
        confirmDisabled={busy}
        onConfirm={() => {
          const next = pendingView;
          discard();
          setPendingView(null);
          if (next) activate(next);
        }}
      >
        <Button
          className="h-11 self-start"
          disabled={busy || (!!current && !!draft && draft.version !== current.version)}
          onClick={async () => {
            const next = pendingView;
            if (next && (await save())) {
              setPendingView(null);
              activate(next);
            }
          }}
        >
          {busy ? 'Saving…' : 'Save and switch'}
        </Button>
        {error && (
          <p role="alert" className="text-sm text-amber-100">
            {error}
          </p>
        )}
      </ConfirmDialog>
      <ConfirmDialog
        open={reloadOpen}
        onOpenChange={setReloadOpen}
        title="Discard your unsaved profile draft?"
        description="The editor will reload the saved profile. Your unsaved edits will be lost."
        confirmLabel="Discard and reload"
        cancelLabel="Keep editing"
        onConfirm={() => {
          discard();
          setReloadOpen(false);
        }}
      />
    </div>
  );
}
