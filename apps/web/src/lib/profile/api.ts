import type {
  CareerProfile,
  ProfileChatResult,
  ProfileChatView,
  ProfileData,
} from '@roleground/core/profile';
import type {
  ExtensionConnection,
  NewExtensionConnection,
  SavedAnswer,
  SavedAnswerWrite,
} from '@roleground/core/autofill';
import { request } from '@/lib/api';

export const PROFILE_KEY = ['career-profile'] as const;
export const PROFILE_CHAT_KEY = ['career-profile', 'chat'] as const;
export const ANSWERS_KEY = ['career-profile', 'saved-answers'] as const;
export const CONNECTIONS_KEY = ['autofill', 'connections'] as const;
export const getProfile = () => request<CareerProfile | null>('/profile');
export const saveProfile = (version: number, data: ProfileData) =>
  request<CareerProfile>('/profile', { method: 'PUT', body: JSON.stringify({ version, data }) });
export const getProfileChat = () => request<ProfileChatView>('/profile/chat');
export const sendProfileMessage = (text: string, version: number) =>
  request<ProfileChatResult>('/profile/chat', {
    method: 'POST',
    body: JSON.stringify({ text, version }),
  });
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
