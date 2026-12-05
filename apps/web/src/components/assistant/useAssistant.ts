'use client';

import * as React from 'react';
import { usePathname, useSearchParams } from 'next/navigation';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  ChatMessageView,
  ChatPageName,
  ChatPart,
  ChatRequest,
  ChatThreadId,
} from '@roleground/core/applications';
import { ApiError, chatAction, clearChat, getChatHistory, getChatThreads, sendChat, type User } from '@/lib/api';
import { toast } from '@/components/ui/toast';
import { useCurrentResumeTask } from './useResumeTask';
import { composerDraftKey, hasComposerDraft } from './useComposerDraft';
import type { AssistantSubmission } from './submission';

export const CHAT_KEY = ['chat'];

// ---- What the user is looking at, so "this one" means the open application ----

let openApplicationId: string | null = null;
const pageListeners = new Set<() => void>();

export function setOpenApplication(id: string | null): void {
  if (openApplicationId === id) return;
  openApplicationId = id;
  pageListeners.forEach((l) => l());
}

function subscribePage(listener: () => void) {
  pageListeners.add(listener);
  return () => pageListeners.delete(listener);
}

function pageName(pathname: string): ChatPageName {
  if (pathname === '/home') return 'home';
  if (pathname.startsWith('/applications')) return 'applications';
  if (pathname.startsWith('/kits') || pathname.startsWith('/runs')) return 'kits';
  if (pathname.startsWith('/resumes')) return 'resumes';
  if (pathname.startsWith('/assistants')) return 'assistants';
  return 'other';
}

// ---- A card on the board glows once when the assistant changes it ----

const pulseListeners = new Set<(ids: string[]) => void>();

export function usePulse(id: string): boolean {
  const [on, setOn] = React.useState(false);
  React.useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const listener = (ids: string[]) => {
      if (!ids.includes(id)) return;
      setOn(true);
      clearTimeout(timer);
      timer = setTimeout(() => setOn(false), 1600);
    };
    pulseListeners.add(listener);
    return () => {
      pulseListeners.delete(listener);
      clearTimeout(timer);
    };
  }, [id]);
  return on;
}

function pulse(parts: ChatPart[]) {
  const ids = parts.flatMap((p) =>
    p.kind === 'done' && p.applicationId && p.state === 'done' ? [p.applicationId] : [],
  );
  if (ids.length) pulseListeners.forEach((l) => l(ids));
}

// ---- The conversation ----

export interface Failure {
  message: string;
  text: string;
  attachment?: string;
  intent?: 'profile';
}

const LONG_PASTE = 300;
export { LONG_PASTE };

function useAssistantState(visible: boolean) {
  const queryClient = useQueryClient();
  const pathname = usePathname() ?? '';
  const params = useSearchParams();
  const requestedProfile = params?.get('profile') === '1';
  const resumeTask = useCurrentResumeTask();
  const account = resumeTask.account;
  const storageKey = `roleground.active-chat:${account}`;
  const [remembered] = React.useState(() => {
    try { return account ? localStorage.getItem(storageKey) : null; }
    catch { return null; }
  });
  const [initialDraft] = React.useState(() => crypto.randomUUID());
  const [selection, setSelection] = React.useState<ChatThreadId>();
  const [localThreads, setLocalThreads] = React.useState<ChatThreadId[]>([]);
  const threadsKey = React.useMemo(() => ['chat-threads', account] as const, [account]);
  const threads = useQuery({
    queryKey: threadsKey,
    queryFn: ({ signal }) => getChatThreads(signal),
    enabled: !!account && visible,
    staleTime: 60_000,
  });
  const summaries = threads.data ?? [];
  const initial = summaries.find(({ id }) => (id ?? 'legacy') === remembered) ?? summaries[0];
  const threadId = selection !== undefined ? selection : initial ? initial.id : initialDraft;
  if (selection === undefined && threads.data !== undefined) setSelection(threadId);
  const summary = summaries.find(({ id }) => id === threadId);
  const ready = !!account && (threads.data !== undefined || selection !== undefined);
  React.useEffect(() => {
    if (!summary || !account) return;
    try { localStorage.setItem(storageKey, summary.id ?? 'legacy'); }
    catch { /* Storage can be disabled. */ }
  }, [summary, account, storageKey]);

  const historyPrefix = React.useMemo(() => [...CHAT_KEY, account] as const, [account]);
  const historyKey = React.useMemo(() => [...historyPrefix, threadId] as const, [historyPrefix, threadId]);
  const [working, setWorking] = React.useState<{ threadId: ChatThreadId; step: string | null } | null>(null);
  const [clearing, setClearing] = React.useState(false);
  const locked = React.useRef(false);
  const [failures, setFailures] = React.useState(() => new Map<ChatThreadId, Failure>());
  const busy = working?.threadId === threadId;
  const history = useQuery({
    queryKey: historyKey,
    queryFn: ({ signal }) => getChatHistory(threadId, signal),
    enabled: visible && ready && !!summary && !busy && !clearing,
    staleTime: 60_000,
  });

  const resume = {
    ...resumeTask,
    draft: resumeTask.draft?.threadId === threadId ? resumeTask.draft : null,
    receipts: resumeTask.receipts.filter((receipt) => receipt.threadId === threadId),
    current: () => {
      const draft = resumeTask.current();
      return draft?.threadId === threadId ? draft : null;
    },
    read: (file: File) => resumeTask.read(file, threadId),
  };
  const sessionThreads = [...new Set([
    ...localThreads,
    ...(resumeTask.draft ? [resumeTask.draft.threadId] : []),
    ...resumeTask.receipts.map((receipt) => receipt.threadId),
  ])].filter((id) => !summaries.some((item) => item.id === id));

  function selectThread(id: ChatThreadId) {
    if (!summary && (busy || history.data?.length || failures.has(threadId) || hasComposerDraft(queryClient.getQueryData(composerDraftKey(account, threadId))))) {
      setLocalThreads((previous) => previous.includes(threadId) ? previous : [threadId, ...previous]);
    }
    setSelection(id);
  }
  const usedProfileStarter = React.useRef(false);
  React.useEffect(() => { if (!requestedProfile) usedProfileStarter.current = false; }, [requestedProfile]);
  const applicationId = React.useSyncExternalStore(
    subscribePage,
    () => openApplicationId,
    () => null,
  );
  const setMessages = React.useCallback(
    (change: (list: ChatMessageView[]) => ChatMessageView[]) =>
      queryClient.setQueryData<ChatMessageView[]>(historyKey, (list = []) => change(list)),
    [queryClient, historyKey],
  );

  const setFailure = React.useCallback((failure: Failure | null) => {
    setFailures((previous) => {
      const next = new Map(previous);
      if (failure) next.set(threadId, failure);
      else next.delete(threadId);
      return next;
    });
  }, [threadId]);

  const refresh = React.useCallback(
    (changed: { applications: boolean; settings: boolean }, parts: ChatPart[] = []) => {
      if (changed.applications) void queryClient.invalidateQueries({ queryKey: ['applications'] });
      if (changed.settings)
        void queryClient.invalidateQueries({ queryKey: ['notification-settings'] });
      if (parts.some((p) => p.kind === 'proposal'))
        void queryClient.invalidateQueries({ queryKey: ['email-updates'] });
      pulse(parts);
    },
    [queryClient],
  );

  const send = React.useCallback(
    async (text: string, attachment?: string, intent?: 'profile') => {
      if (!ready || locked.current || history.isLoading || (!text.trim() && !attachment)) return;
      locked.current = true;
      setWorking({ threadId, step: null });
      setFailure(null);
      const page = pageName(pathname);
      const body: ChatRequest = {
        intent,
        threadId: threadId ?? undefined,
        text: text.trim(),
        attachments: attachment ? [{ kind: 'paste', text: attachment }] : [],
        page: {
          name: page,
          applicationId: page === 'applications' ? (applicationId ?? undefined) : undefined,
        },
        timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      };
      const localId = `local-${crypto.randomUUID()}`;
      const activeAccount = () => queryClient.getQueryData<User>(['me'])?.id === account;
      let finished = false;
      let accepted = false;
      const recover = () => {
        setMessages((list) => list.filter((message) => message.id !== localId));
        void queryClient.invalidateQueries({ queryKey: historyKey });
        refresh({ applications: true, settings: true });
        toast.error('Connection interrupted', { description: 'Check the conversation for the reply before sending again.' });
      };
      try {
        await queryClient.cancelQueries({ queryKey: historyKey });
        if (!activeAccount()) return;
        setMessages((list) => [
          ...list,
          {
            id: localId,
            role: 'user',
            text: body.text,
            parts: [],
            attachmentLabel: attachment
              ? `Pasted text · ${attachment.length.toLocaleString('en-US')} characters`
              : undefined,
            createdAt: new Date().toISOString(),
          },
        ]);
        await sendChat(body, (event) => {
          if (!activeAccount()) return;
          if (event.type === 'step') setWorking({ threadId, step: event.text });
          if (event.type === 'user') {
            accepted = true;
            setMessages((list) => list.map((m) => (m.id === localId ? event.message : m)));
            void queryClient.invalidateQueries({ queryKey: threadsKey });
          }
          if (event.type === 'done') {
            if (
              event.message.parts.some(
                (part) => part.kind === 'profile_update' && part.privateInput,
              )
            )
              queryClient.setQueryData(['assistant-profile-input', event.message.id], {
                text,
                attachment,
              });
            finished = true;
            setMessages((list) => list.some((message) => message.id === event.message.id) ? list : [...list, event.message]);
            refresh(event.changed, event.message.parts);
          }
          if (event.type === 'error') {
            finished = true;
            if (!accepted) setMessages((list) => list.filter((message) => message.id !== localId));
            setFailure({ message: event.message, text, attachment, intent });
          }
        });
        // The connection dropped before the reply: the server still finished, so load what it saved.
        if (!finished && activeAccount()) recover();
      } catch (err) {
        if (!activeAccount()) return;
        if (err instanceof ApiError) {
          setMessages((list) => list.filter((m) => m.id !== localId));
          setFailure({
            message:
              err.code === 'daily_limit'
                ? "You've reached today's 60 messages. The assistant is back tomorrow; everything still works by hand."
                : err.message,
            text,
            attachment,
            intent,
          });
        } else {
          recover();
        }
      } finally {
        locked.current = false;
        if (activeAccount()) {
          setWorking(null);
          if (accepted || !finished) void queryClient.invalidateQueries({ queryKey: threadsKey });
        }
      }
    },
    [ready, history.isLoading, threadId, pathname, applicationId, account, historyKey, threadsKey, setMessages, setFailure, refresh, queryClient],
  );

  const act = React.useCallback(
    async (messageId: string, actionId: string, verb: 'undo' | 'confirm' | 'cancel') => {
      try {
        const result = await chatAction(actionId, verb);
        setMessages((list) =>
          list.map((m) =>
            m.id !== messageId
              ? m
              : {
                  ...m,
                  parts: m.parts.map((p) =>
                    'actionId' in p && p.actionId === actionId ? { ...p, state: result.state } : p,
                  ),
                },
          ),
        );
        refresh(result.changed);
      } catch (err) {
        toast.error(verb === 'undo' ? "Couldn't undo that" : "Couldn't do that", {
          description:
            err instanceof ApiError
              ? err.message.charAt(0).toUpperCase() + err.message.slice(1)
              : 'Try again in a moment.',
        });
      }
    },
    [setMessages, refresh],
  );

  const setProposalState = React.useCallback(
    (updateId: string, state: 'applied' | 'dismissed') =>
      queryClient.setQueriesData<ChatMessageView[]>({ queryKey: historyPrefix }, (list) =>
        list?.map((m) => ({
          ...m,
          parts: m.parts.map((p) =>
            p.kind === 'proposal' && p.update.id === updateId ? { ...p, state } : p,
          ),
        })),
      ),
    [queryClient, historyPrefix],
  );

  const clear = async () => {
    if (locked.current || resumeTask.current()?.busy) return;
    locked.current = true;
    setClearing(true);
    try {
      await Promise.all([queryClient.cancelQueries({ queryKey: historyPrefix }), queryClient.cancelQueries({ queryKey: threadsKey })]);
      await clearChat();
      if (queryClient.getQueryData<User>(['me'])?.id !== account) return;
      const drafts = [...new Set([...sessionThreads, ...summaries.map(({ id }) => id), threadId])]
        .filter((id) => hasComposerDraft(queryClient.getQueryData(composerDraftKey(account, id))));
      queryClient.setQueriesData({ queryKey: historyPrefix }, []);
      queryClient.setQueryData(threadsKey, []);
      queryClient.removeQueries({ queryKey: ['assistant-profile-input'] });
      setFailures(new Map());
      setLocalThreads(drafts);
      const draft = resumeTask.current();
      setSelection(draft ? draft.threadId : drafts.length ? drafts[0] : crypto.randomUUID());
      resumeTask.clearReceipts();
      try { localStorage.removeItem(storageKey); }
      catch { /* Storage can be disabled. */ }
    } catch {
      toast.error("Couldn't clear chat history");
    } finally {
      locked.current = false;
      setClearing(false);
    }
  };

  return {
    messages: history.data ?? [],
    resume,
    threadId,
    summary,
    threads: summaries,
    sessionThreads,
    threadsLoading: threads.isLoading,
    threadsError: threads.isError,
    reloadThreads: threads.refetch,
    selectThread,
    newChat: () => selectThread(crypto.randomUUID()),
    canClear: summaries.length > 0 || !!history.data?.length || resumeTask.receipts.length > 0,
    clearBlocked: !!working || clearing || resumeTask.busy,
    canAttachResume: ready && (!resumeTask.draft || (!!resume.draft && resume.draft.phase !== 'saving')),
    resumeElsewhere: resumeTask.draft && !resume.draft ? { threadId: resumeTask.draft.threadId } : null,
    ready,
    requestedProfile,
    submit: (submission: AssistantSubmission) => {
      if (!ready || locked.current || history.isLoading) return false;
      if (submission.kind === 'resume')
        return resume.current()?.id === submission.taskId && resume.submit(submission.taskId, submission.text);
      const profileStarter = requestedProfile && !usedProfileStarter.current;
      if (profileStarter) usedProfileStarter.current = true;
      void send(submission.text, submission.pastedText, profileStarter ? 'profile' : undefined);
      return true;
    },
    continueProfile: (messageId: string) => {
      if (locked.current || !ready || history.isLoading) return;
      const key = ['assistant-profile-input', messageId];
      const input = queryClient.getQueryData<{ text: string; attachment?: string }>(key);
      if (input) { queryClient.setQueryData(key, null); void send(input.text, input.attachment, 'profile'); }
    },
    loading: history.isLoading,
    loadError: history.isError,
    reload: history.refetch,
    busy,
    blocked: !ready || !!working || clearing || history.isLoading,
    replyElsewhere: !!working && !busy,
    step: busy ? working.step : null,
    failure: failures.get(threadId) ?? null,
    dismissFailure: () => setFailure(null),
    send,
    act,
    setProposalState,
    clear,
  };
}

export type Assistant = ReturnType<typeof useAssistantState>;
const AssistantContext = React.createContext<Assistant | null>(null);

export function AssistantSession({ children, visible }: { children: React.ReactNode; visible: boolean }) {
  const assistant = useAssistantState(visible);
  return React.createElement(AssistantContext.Provider, { value: assistant }, children);
}

export function useAssistant() {
  const assistant = React.useContext(AssistantContext);
  if (!assistant) throw new Error('Chat requires AssistantProvider.');
  return assistant;
}
