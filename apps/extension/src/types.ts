import type { CareerProfile } from '@roleground/core/profile';
import type { FieldDescriptor, FieldResult, FormContext, ProfileKey, SavedAnswer } from '@roleground/core/autofill';

export interface ResumeFile { name: string; base64: string; size: number }
export interface DeviceSettings { origin: string; token: string; resume?: ResumeFile }
export interface ScannedField extends FieldDescriptor {
  frameId: number;
  host: string;
  group: string;
  groupLabel: string;
  value: string;
}
export interface FrameScan {
  nonce: string;
  href: string;
  host: string;
  title: string;
  fields: ScannedField[];
  frameOrigins: string[];
  context: string;
  unsupported: string[];
}
export interface ScanSnapshot {
  token: string;
  tabId: number;
  url: string;
  host: string;
  title: string;
  fields: ScannedField[];
  frameOrigins: string[];
  unsupported: string[];
  context: string;
  frames: { frameId: number; nonce: string; href: string; documentId?: string }[];
}
export interface Candidate { field: ScannedField; result: FieldResult; note?: string; factIds?: string[]; profileKey?: ProfileKey }
export interface FillOutcome { id: string; status: 'filled' | 'unchanged' | 'rejected' | 'missing'; value: string; message?: string }
export interface PrepareInput {
  scanToken: string;
  context: FormContext;
  jobDescription: string;
  records: Record<string, string>;
  overrides?: Record<string, string>;
  useAi: boolean;
}
export interface ExtensionState {
  origin: string;
  connected: boolean;
  profile: CareerProfile | null;
  answers: SavedAnswer[];
  resume?: { name: string; size: number };
  scan: ScanSnapshot | null;
  candidates: Candidate[];
  aiProblem: string | null;
}
export interface PageWrite { id: string; text?: string; indexes?: number[]; file?: ResumeFile; replace: boolean }
export type WorkerRequest =
  | { kind: 'state' }
  | { kind: 'connect'; origin: string; token: string }
  | { kind: 'disconnect' }
  | { kind: 'scan' }
  | { kind: 'prepare'; input: PrepareInput }
  | { kind: 'fill'; scanToken: string; fields: { id: string; replace: boolean; text?: string; indexes?: number[] }[] }
  | { kind: 'read'; scanToken: string }
  | { kind: 'focus'; scanToken: string; id: string }
  | { kind: 'resume'; resume?: ResumeFile }
  | { kind: 'saveAnswer'; answer: unknown };

export interface WorkerResponse<T> { ok: boolean; data?: T; error?: string; code?: string }

export function permissionPattern(origin: string): string {
  const url = new URL(origin);
  return `${url.protocol}//${url.hostname}/*`;
}

export function apiOrigin(input: string): string {
  const url = new URL(input);
  if (url.username || url.password || (url.protocol !== 'https:' && !(url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)))) throw new Error('Use an HTTPS address, or HTTP localhost for local development.');
  return url.origin;
}
