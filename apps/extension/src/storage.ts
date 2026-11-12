import { apiOrigin, type DeviceSettings, type ResumeFile } from './types';

export async function trustedStorage(): Promise<void> {
  await chrome.storage.local.setAccessLevel({ accessLevel: 'TRUSTED_CONTEXTS' });
}

export async function settings(): Promise<DeviceSettings> {
  await trustedStorage();
  const data = await chrome.storage.local.get(['origin', 'token', 'resume']);
  return { origin: typeof data.origin === 'string' ? apiOrigin(data.origin) : 'http://localhost:3000', token: typeof data.token === 'string' ? data.token : '', ...(validResume(data.resume) ? { resume: data.resume as ResumeFile } : {}) };
}

export function validResume(value: unknown): value is ResumeFile {
  if (!value || typeof value !== 'object') return false;
  const file = value as Partial<ResumeFile>;
  if (!(typeof file.name === 'string' && file.name.toLowerCase().endsWith('.pdf') && file.name.length <= 200 && Number.isInteger(file.size) && Number(file.size) > 0 && Number(file.size) <= 5 * 1024 * 1024 && typeof file.base64 === 'string' && file.base64.length <= 7_000_000 && /^[A-Za-z0-9+/]+={0,2}$/.test(file.base64))) return false;
  try { const bytes = atob(file.base64); return bytes.length === file.size && bytes.startsWith('%PDF-'); } catch { return false; }
}

export async function saveConnection(origin: string, token: string): Promise<void> {
  await trustedStorage();
  await chrome.storage.local.clear();
  await chrome.storage.local.set({ origin: apiOrigin(origin), token });
}

export async function saveResume(resume?: ResumeFile): Promise<void> {
  await trustedStorage();
  if (resume && !validResume(resume)) throw new Error('Choose a PDF under 5 MB.');
  if (resume) await chrome.storage.local.set({ resume });
  else await chrome.storage.local.remove('resume');
}
