'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useMemo } from 'react';
import type { Contact } from '@roleground/core/profile';
import type { ChatThreadId } from '@roleground/core/applications';
import { useMe } from '@/hooks/use-me';
import type { User } from '@/lib/api';

export const COMPOSER_DRAFT_KEY = ['assistant-composer-draft'] as const;
interface ComposerDraft { text: string; attachment: string | null; contact: Partial<Contact> | null; contactVersion: number }
const blank = (): ComposerDraft => ({ text: '', attachment: null, contact: null, contactVersion: 0 });

export function composerDraftKey(account: string | undefined, threadId: ChatThreadId) {
  return [...COMPOSER_DRAFT_KEY, account ?? 'signed-out', threadId] as const;
}

export function hasComposerDraft(draft: ComposerDraft | undefined) {
  return !!(draft?.text.trim() || draft?.attachment || draft?.contact);
}

export function useComposerDraft(threadId: ChatThreadId) {
  const client = useQueryClient();
  const { data: user } = useMe();
  const account = user?.id;
  const key = useMemo(() => composerDraftKey(account, threadId), [account, threadId]);
  const { data = blank() } = useQuery<ComposerDraft>({ queryKey: key, queryFn: blank, enabled: false, initialData: blank, gcTime: Infinity });
  const patch = useCallback((value: Partial<ComposerDraft> | ((draft: ComposerDraft) => Partial<ComposerDraft>)) => {
    if (!account || client.getQueryData<User>(['me'])?.id !== account) return;
    client.setQueryData<ComposerDraft>(key, (draft = blank()) => ({ ...draft, ...(typeof value === 'function' ? value(draft) : value) }));
  }, [client, key, account]);
  return { ...data, patch };
}
