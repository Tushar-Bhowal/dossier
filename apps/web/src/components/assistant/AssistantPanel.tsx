'use client';

import * as React from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useQueryClient } from '@tanstack/react-query';
import { INLINE_PROFILE_DRAFT_KEY } from '@/lib/profile/api';
import { COMPOSER_DRAFT_KEY } from './useComposerDraft';
import { RESUME_IMPORT_DRAFT_KEY } from './useResumeImport';
import { MessageSquareText, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { Composer, type ComposerHandle } from './Composer';
import { Thread } from './Thread';
import { AssistantSession, useAssistant } from './useAssistant';
import { ResumeTaskContext, useResumeTask } from './useResumeTask';

const PanelContext = React.createContext<{ open: boolean; setOpen: (open: boolean) => void }>({
  open: false,
  setOpen: () => {},
});

export function useAssistantPanel() {
  return React.useContext(PanelContext);
}

function isTyping(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  return !!el && (el.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName));
}

export function AssistantProvider({ children }: { children: React.ReactNode }) {
  const client = useQueryClient();
  const resume = useResumeTask();
  React.useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => {
      const privateDirty = client.getQueriesData({ queryKey: INLINE_PROFILE_DRAFT_KEY }).some(([, draft]) => !!draft);
      const composerDirty = client.getQueriesData<{ text: string; attachment: string | null; contact: unknown }>({ queryKey: COMPOSER_DRAFT_KEY }).some(([, draft]) => !!(draft?.text.trim() || draft?.attachment || draft?.contact));
      const answerDirty = client.getQueriesData<{ dirty: boolean }>({ queryKey: ['saved-answer-editor'] }).some(([, draft]) => !!draft?.dirty);
      const importDirty = client.getQueriesData({ queryKey: RESUME_IMPORT_DRAFT_KEY }).some(([, draft]) => !!draft);
      if (privateDirty || composerDirty || answerDirty || importDirty)
        event.preventDefault();
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [client]);
  const [open, setOpen] = React.useState(false);
  const pathname = usePathname() ?? '';
  const onHome = pathname === '/home';
  const value = React.useMemo(() => ({ open: open && !onHome, setOpen }), [open, onHome]);

  // "/" opens the assistant, except on Applications, where it has always meant "search".
  React.useEffect(() => {
    if (onHome) return;
    const onKey = (e: KeyboardEvent) => {
      if (
        e.key !== '/' ||
        e.metaKey ||
        e.ctrlKey ||
        e.altKey ||
        isTyping(e.target) ||
        pathname.startsWith('/applications')
      )
        return;
      if (document.querySelector('[role="dialog"]')) return;
      e.preventDefault();
      setOpen(true);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onHome, pathname]);

  return (
    <PanelContext.Provider value={value}>
      <ResumeTaskContext.Provider value={resume}>
        <AssistantSession key={resume.account ?? 'signed-out'} visible={onHome || value.open}>
          {children}
          {!onHome && <AssistantLauncher />}
          {value.open && <AssistantPanel />}
        </AssistantSession>
      </ResumeTaskContext.Provider>
    </PanelContext.Provider>
  );
}

function AssistantLauncher() {
  const { open, setOpen } = useAssistantPanel();
  const pathname = usePathname() ?? '';
  if (open) return null;
  return (
    <button
      type="button"
      id="assistant-launcher"
      onClick={() => setOpen(true)}
      className="fixed right-4 bottom-4 z-40 inline-flex h-12 items-center gap-2 rounded-lg bg-primary pr-4 pl-3.5 text-[15px] font-semibold text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.25),0_18px_40px_-12px_rgba(251,65,40,0.75)] transition-transform hover:-translate-y-0.5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring md:right-6 md:bottom-6"
    >
      <MessageSquareText className="size-5" aria-hidden />
      Ask Roleground
      {!pathname.startsWith('/applications') && (
        <kbd className="ml-0.5 hidden rounded border border-white/30 px-1.5 text-[12px] font-semibold text-white/85 sm:inline">
          /
        </kbd>
      )}
    </button>
  );
}

// A side panel, not a modal: the board stays visible and usable, so the user sees each change land.
function AssistantPanel() {
  const { setOpen } = useAssistantPanel();
  const assistant = useAssistant();
  const composer = React.useRef<ComposerHandle>(null);

  const close = React.useCallback(() => {
    setOpen(false);
    requestAnimationFrame(() => document.getElementById('assistant-launcher')?.focus());
  }, [setOpen]);

  React.useEffect(() => {
    if (assistant.ready) composer.current?.focus();
  }, [assistant.ready]);

  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !document.querySelector('[role="dialog"], [role="alertdialog"]'))
        close();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [close]);

  return (
    <aside
      aria-label="Roleground assistant"
      className={cn(
        'fixed inset-0 z-40 flex flex-col bg-[#0e0e0e] md:inset-y-0 md:right-0 md:left-auto md:w-[420px] md:border-l md:border-white/10',
        'md:shadow-[-30px_0_80px_-20px_rgba(0,0,0,0.9)] motion-safe:animate-in motion-safe:slide-in-from-right motion-safe:duration-200',
      )}
    >
      <header className="flex h-14 shrink-0 items-center gap-2.5 border-b border-white/[0.08] px-4">
        <Image src="/logo.png" alt="" width={24} height={24} className="size-6 rounded-md" />
        <h2 className="min-w-0 flex-1 truncate text-[15px] font-semibold text-white" title={assistant.summary?.title}>
          {assistant.summary?.title ?? 'Ask Roleground'}
        </h2>
        <Button asChild variant="ghost" size="sm"><Link href="/home" onClick={() => setOpen(false)}>View chats</Link></Button>
        <Button variant="ghost" size="icon-sm" aria-label="Close assistant" onClick={close}>
          <X className="size-4" />
        </Button>
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-5">
        {assistant.loading || assistant.threadsLoading ? (
          <p role="status" className="text-sm text-white/65">Loading chat…</p>
        ) : assistant.loadError || (assistant.threadsError && !assistant.summary) ? (
          <p role="alert" className="text-sm text-amber-200">
            Chat history couldn’t load.{' '}
            <button type="button" className="underline" onClick={() => void (assistant.loadError ? assistant.reload() : assistant.reloadThreads())}>Try again</button>
          </p>
        ) : assistant.messages.length === 0 && !assistant.resume.draft?.submission && !assistant.resume.receipts.length && !assistant.busy && !assistant.failure ? (
          <div className="flex flex-col gap-2 pt-2">
            <p className="text-[15px] font-semibold text-white">What happened?</p>
            <p className="text-sm font-medium leading-relaxed text-white/60">
              &ldquo;Stripe moved me to round 2 on Thursday at 4&rdquo;, &ldquo;remind me an hour
              before interviews&rdquo;, or paste a recruiter email.
            </p>
          </div>
        ) : (
          <Thread key={assistant.threadId ?? 'legacy'} assistant={assistant} />
        )}
      </div>
      <div className="shrink-0 border-t border-white/[0.06] p-3">
        {assistant.replyElsewhere && <p className="mb-2 text-sm text-white/65" role="status">A reply is still running in another chat.</p>}
        {assistant.ready && <Composer
          key={assistant.threadId ?? 'legacy'}
          ref={composer}
          id="assistant-panel-composer"
          assistant={assistant}
          placeholder="Tell me what happened…"
        />}
      </div>
    </aside>
  );
}
