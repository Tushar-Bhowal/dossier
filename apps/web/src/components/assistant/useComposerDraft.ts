'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useMemo } from 'react';
import type { Contact } from '@roleground/core/profile';
import { useMe } from '@/hooks/use-me';

export const COMPOSER_DRAFT_KEY = ['assistant-composer-draft'] as const;
interface ComposerDraft { text: string; attachment: string | null; contact: Partial<Contact> | null; contactVersion: number; profileMode: boolean }
const blank = (): ComposerDraft => ({ text: '', attachment: null, contact: null, contactVersion: 0, profileMode: false });

export function useComposerDraft() {
  const client = useQueryClient();
  const { data: user } = useMe();
  const key = useMemo(() => [...COMPOSER_DRAFT_KEY, user?.id ?? 'signed-out'], [user?.id]);
  const { data = blank() } = useQuery<ComposerDraft>({ queryKey: key, queryFn: blank, enabled: false, initialData: blank, gcTime: Infinity });
  const patch = useCallback((value: Partial<ComposerDraft> | ((draft: ComposerDraft) => Partial<ComposerDraft>)) => client.setQueryData<ComposerDraft>(key, (draft = blank()) => ({ ...draft, ...(typeof value === 'function' ? value(draft) : value) })), [client, key]);
  const setProfileMode = useCallback((profileMode: boolean) => patch({ profileMode }), [patch]);
  return { ...data, patch, setProfileMode };
}
