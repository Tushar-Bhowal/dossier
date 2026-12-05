'use client';

import * as React from 'react';
import Image from 'next/image';
import { Briefcase, ChevronDown, FileText, NotebookPen, Plus, Trash2 } from 'lucide-react';
import { Button, buttonVariants } from '@/components/ui/button';
import type { ChatThreadId } from '@roleground/core/applications';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';
import { Composer, type ComposerHandle } from './Composer';
import { Thread } from './Thread';
import { useAssistant } from './useAssistant';

const suggestions = [
  { label: 'Update my profile', text: 'Update my profile from this resume', icon: FileText },
  { label: 'Track an application', text: 'I applied to ', icon: Briefcase },
  {
    label: 'Prepare for an interview',
    text: 'Make a prep kit for my interview at ',
    icon: NotebookPen,
  },
] as const;

export function AssistantHome() {
  const assistant = useAssistant();
  const composer = React.useRef<ComposerHandle>(null);
  const surface = React.useRef<HTMLElement>(null);
  const dock = React.useRef<HTMLDivElement>(null);
  const recent = React.useRef<HTMLDetailsElement>(null);
  const [clearing, setClearing] = React.useState(false);
  const conversation = !!(
    assistant.summary ||
    assistant.messages.length ||
    assistant.resume.receipts.length ||
    assistant.busy ||
    assistant.failure ||
    assistant.resume.draft?.submission
  );
  const conversations = [
    ...assistant.sessionThreads.map((id) => ({ id, title: 'Session draft' })),
    ...assistant.threads,
  ];

  function openChat(id?: ChatThreadId) {
    if (id === undefined) assistant.newChat();
    else assistant.selectThread(id);
    if (recent.current) recent.current.open = false;
    requestAnimationFrame(() => composer.current?.focus());
  }

  React.useEffect(() => {
    const panel = surface.current;
    const composerDock = dock.current;
    if (!conversation || !panel || !composerDock) return;
    const updateClearance = () => {
      panel.style.setProperty('--chat-composer-clearance', `${composerDock.offsetHeight + 8}px`);
    };
    updateClearance();
    const observer = new ResizeObserver(updateClearance);
    observer.observe(composerDock);
    return () => {
      observer.disconnect();
      panel.style.removeProperty('--chat-composer-clearance');
    };
  }, [conversation]);

  return (
    <div className="flex w-full min-w-0 flex-1 flex-col">
      <section
        ref={surface}
        aria-label="Career assistant"
        className="relative isolate flex w-full min-w-0 flex-1 flex-col rounded-2xl border border-white/10 bg-[#101010]"
      >
        {!conversation && (
          <div
            aria-hidden
            className="pointer-events-none absolute inset-0 -z-10 rounded-[inherit] bg-[radial-gradient(ellipse_at_50%_40%,rgba(251,65,40,0.12),transparent_58%),linear-gradient(160deg,#181412,#101010_60%)]"
          />
        )}
        <header className="flex min-h-14 flex-wrap items-center justify-between gap-2 border-b border-white/[0.07] px-3.5 py-2.5 sm:px-5">
          <div className="flex min-w-0 items-center gap-2.5">
            <Image
              src="/logo.png"
              alt=""
              width={24}
              height={24}
              className="size-6 shrink-0 rounded-md"
            />
            {conversation ? (
              <h1 className="truncate text-sm font-semibold text-white" title={assistant.summary?.title}>
                {assistant.summary?.title ?? 'Career assistant'}
              </h1>
            ) : (
              <span className="text-sm font-semibold text-white/85">Career assistant</span>
            )}
          </div>
          <div className="ml-auto flex flex-wrap items-center justify-end gap-1.5">
            <Button type="button" variant="outline" size="sm" onClick={() => openChat()}>
              <Plus aria-hidden /> New chat
            </Button>
            <details ref={recent} className="group relative">
              <summary className={cn(buttonVariants({ variant: 'ghost', size: 'sm' }), 'cursor-pointer list-none [&::-webkit-details-marker]:hidden')}>
                Recent chats <ChevronDown aria-hidden className="size-3.5 motion-safe:transition-transform group-open:rotate-180" />
              </summary>
              <div className="absolute right-0 top-full z-20 mt-2 w-[min(15rem,calc(100vw-4rem))] rounded-lg border border-white/10 bg-[#171717] p-1.5 shadow-lg">
                {assistant.threadsLoading && <p className="px-2 py-2 text-sm text-white/65" role="status">Loading chats…</p>}
                {assistant.threadsError && (
                  <Button type="button" variant="ghost" size="sm" onClick={() => void assistant.reloadThreads()}>Retry loading chats</Button>
                )}
                {!conversations.length && !assistant.threadsLoading && !assistant.threadsError && (
                  <p className="px-2 py-2 text-sm text-white/65">Your chats will appear here.</p>
                )}
                <ul aria-label="Recent chats" className="max-h-[min(22rem,45dvh)] space-y-0.5 overflow-y-auto">
                  {conversations.map(({ id, title }) => (
                    <li key={id ?? 'legacy'}>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        title={title}
                        aria-current={id === assistant.threadId || undefined}
                        className="w-full justify-start aria-[current=true]:bg-white/10"
                        onClick={() => openChat(id)}
                      >
                        <span className="min-w-0 truncate">{title}</span>
                      </Button>
                    </li>
                  ))}
                </ul>
              </div>
            </details>
            {assistant.canClear && (
              <Button type="button" variant="ghost" size="icon-sm" aria-label="Clear all chat history" title="Clear all chat history" onClick={() => setClearing(true)}>
                <Trash2 className="size-4" aria-hidden />
              </Button>
            )}
          </div>
        </header>
        <div
          className={cn(
            'mx-auto flex w-full min-w-0 max-w-5xl flex-1 flex-col px-3.5 sm:px-8 lg:px-12',
            conversation ? 'pt-6 sm:pt-8' : 'justify-center py-8 sm:py-12',
          )}
        >
          {!conversation && (
            <div className="mb-5 text-center sm:mb-7">
              <h1 className="mx-auto max-w-3xl text-balance text-[clamp(1.875rem,4vw,3.625rem)] font-semibold leading-[1.06] tracking-[-0.055em] text-white">
                What’s next for your career?
              </h1>
              <p className="mx-auto mt-3 max-w-2xl text-pretty text-sm leading-relaxed text-white/65 sm:mt-4 sm:text-base">
                Update your profile from a resume, log an application, or build a prep kit for your
                next interview.
              </p>
            </div>
          )}
          {(assistant.loading || (!assistant.ready && assistant.threadsLoading)) && (
            <div role="status" aria-label="Loading conversation" className="mb-3">
              <Skeleton className="h-3 w-32 rounded-full" />
            </div>
          )}
          {assistant.loadError && (
            <p role="alert" className="mb-4 text-sm text-amber-200">
              Conversation history couldn’t load.{' '}
              <button type="button" className="underline" onClick={() => void assistant.reload()}>
                Try again
              </button>
            </p>
          )}
          {assistant.threadsError && !assistant.summary && (
            <p role="alert" className="mb-4 text-sm text-amber-200">
              Saved chats couldn’t load.{' '}
              <button type="button" className="underline" onClick={() => void assistant.reloadThreads()}>Try again</button>
            </p>
          )}
          {conversation && <Thread key={assistant.threadId ?? 'legacy'} assistant={assistant} />}
          <div
            ref={dock}
            className={cn(
              conversation &&
                'bottom-0 z-10 mt-auto bg-gradient-to-t from-[#101010] from-80% to-transparent pb-3 pt-3 sm:pb-5 [@media(min-height:640px)]:sticky',
            )}
          >
            {assistant.replyElsewhere && <p className="mb-2 text-sm text-white/65" role="status">A reply is still running in another chat.</p>}
            {assistant.ready && <Composer
              key={assistant.threadId ?? 'legacy'}
              ref={composer}
              id="assistant-home-composer"
              large={!conversation}
              presentation="workspace"
              assistant={assistant}
              placeholder={
                assistant.requestedProfile
                  ? 'Describe a profile update…'
                  : conversation
                    ? 'Send a follow-up…'
                    : 'Ask about your job search…'
              }
            />}
          </div>
          {!conversation && assistant.ready && (
            <div
              aria-label="Suggested prompts"
              role="group"
              className="mt-4 flex flex-wrap justify-center gap-2 sm:mt-5"
            >
              {suggestions.map(({ label, text, icon: Icon }) => (
                <Button
                  key={label}
                  type="button"
                  size="sm"
                  variant="ghost"
                  className="h-10 gap-2 rounded-md border border-white/[0.09] bg-white/[0.025] px-3.5 text-white/75 hover:border-white/20 hover:bg-white/[0.07]"
                  onClick={() => composer.current?.fill(text)}
                >
                  <Icon className="size-3.5 text-[#ff936f]" aria-hidden /> {label}
                </Button>
              ))}
            </div>
          )}
        </div>
      </section>
      <ConfirmDialog
        open={clearing}
        onOpenChange={setClearing}
        title="Clear all chat history?"
        description="This deletes every saved conversation and clears completed resume receipts. Unsent drafts stay in this browser session."
        confirmLabel="Clear"
        confirmDisabled={assistant.clearBlocked}
        onConfirm={assistant.clear}
      />
    </div>
  );
}
