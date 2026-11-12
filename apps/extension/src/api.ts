import { settings } from './storage';
import type { WorkerResponse, WorkerRequest } from './types';

export class ApiFailure extends Error {
  constructor(message: string, public readonly status: number, public readonly code: string) { super(message); }
}

const PATHS = new Set(['/autofill/profile', '/autofill/saved-answers', '/autofill/answer']);
export async function api<T>(path: string, method = 'GET', body?: unknown, connection?: { origin: string; token: string }): Promise<T> {
  if (!PATHS.has(path) || !['GET', 'PUT', 'POST'].includes(method)) throw new Error('That extension operation is not allowed.');
  const { origin, token } = connection ?? await settings();
  if (!token) throw new ApiFailure('Connect the extension to Roleground first.', 401, 'not_connected');
  let response: Response;
  try {
    response = await fetch(`${origin}/api/v1${path}`, { method, credentials: 'omit', redirect: 'error', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, ...(body === undefined ? {} : { body: JSON.stringify(body) }), signal: AbortSignal.timeout(120_000) });
  } catch { throw new ApiFailure('Could not reach Roleground. Start the local server or check the configured address.', 0, 'network_error'); }
  const data = await response.json().catch(() => null);
  if (!response.ok) throw new ApiFailure(typeof data?.message === 'string' ? data.message : 'Roleground could not complete this request.', response.status, typeof data?.code === 'string' ? data.code : 'request_failed');
  return data as T;
}

export async function worker<T>(message: WorkerRequest): Promise<T> {
  const result = await chrome.runtime.sendMessage(message) as WorkerResponse<T>;
  if (!result?.ok) throw new Error(result?.error ?? 'The extension worker is unavailable. Reopen the extension and rescan.');
  return result.data as T;
}
