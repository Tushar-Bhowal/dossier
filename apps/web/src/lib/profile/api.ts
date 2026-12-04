import type { CareerProfile, ProfileChatView, ProfileData } from '@roleground/core/profile';
import { ResumeCompareRequest, ResumeCompareResult, ResumeImportRequest, ResumeImportResult } from '@roleground/core/profile';
import type {
  ExtensionConnection,
  NewExtensionConnection,
  SavedAnswer,
  SavedAnswerWrite,
} from '@roleground/core/autofill';
import { request } from '@/lib/api';

export const PROFILE_KEY = ['career-profile'] as const;
export const PROFILE_DIRTY_KEY = ['career-profile-draft-dirty'] as const;
export const INLINE_PROFILE_DRAFT_KEY = ['assistant-private-profile-draft'] as const;
export const PROFILE_CHAT_KEY = ['career-profile', 'chat'] as const;
export const ANSWERS_KEY = ['career-profile', 'saved-answers'] as const;
export const CONNECTIONS_KEY = ['autofill', 'connections'] as const;
export const getProfile = () => request<CareerProfile | null>('/profile');
export const saveProfile = (version: number, data: ProfileData, signal?: AbortSignal) =>
  request<CareerProfile>('/profile', { method: 'PUT', body: JSON.stringify({ version, data }), signal });
export const prepareResumeImport = async (value: ResumeImportRequest, signal?: AbortSignal) =>
  ResumeImportResult.parse(await request<unknown>('/profile/import', {
    method: 'POST', body: JSON.stringify(ResumeImportRequest.parse(value)), signal,
  }));
export const compareResumeImport = async (value: ResumeCompareRequest, signal?: AbortSignal) =>
  ResumeCompareResult.parse(await request<unknown>('/profile/import/compare', {
    method: 'POST', body: JSON.stringify(ResumeCompareRequest.parse(value)), signal,
  }));
export const getProfileChat = () => request<ProfileChatView>('/profile/chat');
export const applyProfileProposal = (id: string, version: number) =>
  request<CareerProfile>(`/profile/changes/${encodeURIComponent(id)}/apply`, {
    method: 'POST',
    body: JSON.stringify({ version }),
  });
export const cancelProfileProposal = (id: string) =>
  request<void>(`/profile/changes/${encodeURIComponent(id)}`, { method: 'DELETE' });
export const listSavedAnswers = () => request<SavedAnswer[]>('/autofill/saved-answers');
export const saveAnswer = (answer: SavedAnswerWrite) =>
  request<SavedAnswer>('/autofill/saved-answers', { method: 'PUT', body: JSON.stringify(answer) });
export const removeAnswer = (id: string, version: number) =>
  request<void>(`/autofill/saved-answers/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    body: JSON.stringify({ version }),
  });
export const listConnections = () => request<ExtensionConnection[]>('/autofill/connections');
export const createConnection = (label: string) =>
  request<NewExtensionConnection>('/autofill/connections', {
    method: 'POST',
    body: JSON.stringify({ label }),
  });
export const revokeConnection = (id: string) =>
  request<void>(`/autofill/connections/${encodeURIComponent(id)}`, { method: 'DELETE' });
