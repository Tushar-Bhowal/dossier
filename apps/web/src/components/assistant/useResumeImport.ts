'use client';

import { useMemo } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { Contact, PersonalDetails, ProfileData, ResumeCompareResult, ResumeImportChoice, ResumeImportResult, ResumeSourceBlock, ResumeUpdateScope } from '@roleground/core/profile';
import { useMe } from '@/hooks/use-me';
import type { User } from '@/lib/api';
import type { ResumeTaskPhase } from './submission';
import type { ChatThreadId } from '@roleground/core/applications';

export const RESUME_IMPORT_DRAFT_KEY = ['resume-import-draft'] as const;
export interface ResumeImportBatch {
  blocks: ResumeSourceBlock[];
  result?: ResumeImportResult;
  error?: string;
  comparison?: ResumeCompareResult;
}
export interface ResumeImportDraft {
  id: string;
  threadId: ChatThreadId;
  fileName: string;
  phase: ResumeTaskPhase;
  submission?: { text: string; createdAt: string };
  scope?: ResumeUpdateScope;
  version: number;
  base: ProfileData;
  blocks: ResumeSourceBlock[];
  safeBlocks: ResumeSourceBlock[];
  contact: Partial<Contact>;
  personal: Partial<PersonalDetails>;
  warnings: string[];
  batches: ResumeImportBatch[];
  choices: Record<string, ResumeImportChoice>;
  review: ProfileData | null;
  reviewEdited: boolean;
  acknowledged: boolean;
  busy: string;
  error: string;
  conflict: boolean;
}

export function useResumeImport() {
  const client = useQueryClient();
  const { data: user } = useMe();
  const account = user?.id;
  const key = useMemo(() => [...RESUME_IMPORT_DRAFT_KEY, account ?? 'signed-out'], [account]);
  const { data: draft = null } = useQuery<ResumeImportDraft | null>({
    queryKey: key, queryFn: () => null, enabled: false, initialData: null, gcTime: Infinity,
  });
  const activeAccount = () => !!account && client.getQueryData<User>(['me'])?.id === account && !!client.getQueryCache().find({ queryKey: key, exact: true });
  function replace(value: ResumeImportDraft | null) {
    if (activeAccount()) client.setQueryData<ResumeImportDraft | null>(key, value);
  }
  function patch(id: string, value: Partial<ResumeImportDraft> | ((current: ResumeImportDraft) => Partial<ResumeImportDraft>)) {
    if (!activeAccount()) return;
    client.setQueryData<ResumeImportDraft | null>(key, (current) => current?.id === id
      ? { ...current, ...(typeof value === 'function' ? value(current) : value) } : current);
  }
  const current = () => activeAccount() ? client.getQueryData<ResumeImportDraft | null>(key) : null;
  const isCurrent = (id: string) => current()?.id === id;
  return { draft, replace, patch, current, isCurrent, activeAccount, account };
}
