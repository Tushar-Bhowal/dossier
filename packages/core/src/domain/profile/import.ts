import type { Contact, Entry, PersonalDetails } from '../../contracts/resume.js';
import type { ProfileData } from '../../contracts/profile.js';
import type { ResumeImportResult } from '../../contracts/profileImport.js';
import { possibleResumeMatch } from './compareImport.js';

export type ResumeImportChoice = 'keep' | 'replace' | 'add' | { existingId: string };
export interface ResumeImportConflict {
  id: string;
  label: string;
  current: string;
  incoming: string;
  canReplace: boolean;
  kind: 'entry' | 'contact' | 'personal';
  candidates?: { id: string; label: string }[];
}

const normalized = (value: unknown): string => typeof value === 'string'
  ? value.normalize('NFKC').replace(/\s+/g, ' ').trim().toLowerCase()
  : JSON.stringify(value ?? null);

export function resumeEntryValue(entry: Entry): string {
  return JSON.stringify([
    entry.kind, ...[entry.title, entry.org, entry.place, entry.start, entry.end, entry.grade, entry.link, entry.credentialId].map(normalized),
    entry.current, entry.academic?.level, normalized(entry.academic?.board), normalized(entry.academic?.university), normalized(entry.academic?.branch), entry.academic?.result,
  ]);
}

function entryLabel(entry: Entry): string {
  return [entry.title, entry.org, entry.place, entry.start, entry.current ? 'present' : entry.end, entry.grade, entry.link, entry.credentialId, entry.academic?.level,
    entry.academic?.board, entry.academic?.university, entry.academic?.branch,
    entry.academic?.result ? `${entry.academic.result.value}${entry.academic.result.kind === 'percentage' ? '%' : ` / ${entry.academic.result.scale} CGPA`}` : undefined,
  ].filter(Boolean).join(' · ');
}

function possibleSameEntry(current: Entry, incoming: Entry): boolean {
  if (current.kind !== incoming.kind) return false;
  const title = normalized(current.title) === normalized(incoming.title);
  const org = !!current.org && !!incoming.org && normalized(current.org) === normalized(incoming.org);
  if (!title && !org) return false;
  if (current.start && incoming.start && current.start !== incoming.start) return false;
  if (current.end && incoming.end && current.end !== incoming.end) return false;
  return title && (org || !current.org || !incoming.org) || org && (!current.start || !incoming.start || current.start === incoming.start);
}

export function mergeResumeImport(
  base: ProfileData,
  results: ResumeImportResult[],
  contact: Partial<Contact>,
  personal: Partial<PersonalDetails>,
  choices: Record<string, ResumeImportChoice> = {},
  compareIdentities = false,
): { data: ProfileData; conflicts: ResumeImportConflict[]; added: { entries: number; facts: number; skills: number; languages: number } } {
  const data = structuredClone(base);
  const conflicts: ResumeImportConflict[] = [];
  const added = { entries: 0, facts: 0, skills: 0, languages: 0 };
  for (const [key, incoming] of Object.entries(contact)) {
    if (key === 'links' || typeof incoming !== 'string' || !incoming.trim()) continue;
    const field = key as Exclude<keyof Contact, 'links'>;
    const current = data.contact[field];
    const id = `contact:${key}`;
    if (current && normalized(current) !== normalized(incoming)) {
      conflicts.push({ id, label: `Contact ${key}`, current, incoming, canReplace: true, kind: 'contact' });
      if (choices[id] !== 'replace') continue;
    }
    data.contact[field] = incoming;
  }
  for (const link of contact.links ?? []) {
    if (data.contact.links.some((current) => normalized(current.url) === normalized(link.url))) continue;
    data.contact.links.push(link);
  }
  for (const [key, incoming] of Object.entries(personal)) {
    if (typeof incoming !== 'string' || !incoming.trim()) continue;
    const field = key as keyof PersonalDetails;
    const current = data.personal?.[field];
    const id = `personal:${key}`;
    if (current && normalized(current) !== normalized(incoming)) {
      conflicts.push({ id, label: `Personal ${key}`, current, incoming, canReplace: true, kind: 'personal' });
      if (choices[id] !== 'replace') continue;
    }
    data.personal = { ...data.personal, [field]: incoming };
  }
  const entryIds = new Map<string, string>();
  const replaced = new Set<string>();
  for (const result of results) {
    for (const incoming of result.entries) {
      const exact = data.entries.find((current) => resumeEntryValue(current) === resumeEntryValue(incoming));
      if (exact) { entryIds.set(incoming.id, exact.id); continue; }
      const matches = data.entries.filter((current) => (compareIdentities ? possibleResumeMatch(current, incoming) : possibleSameEntry(current, incoming)));
      if (matches.length) {
        const id = `entry:${incoming.id}`;
        conflicts.push({ id, label: 'Possibly the same career record', current: matches.map(entryLabel).join('\n'), incoming: entryLabel(incoming), canReplace: matches.length === 1, kind: 'entry', candidates: matches.filter((entry) => !replaced.has(entry.id)).map((entry) => ({ id: entry.id, label: entryLabel(entry) })) });
        const choice = choices[id];
        if (!choice || choice === 'keep') continue;
        if (choice === 'replace' || typeof choice === 'object') {
          const previous = typeof choice === 'object' ? matches.find((entry) => entry.id === choice.existingId) : matches.length === 1 ? matches[0] : undefined;
          if (!previous || replaced.has(previous.id)) continue;
          replaced.add(previous.id);
          const hasStatus = incoming.sourceEvidence?.some((source) => source.field === 'current' || source.field === 'end');
          const current = hasStatus ? incoming.current : previous.current;
          // An omitted field keeps its saved value. Evidence for a replaced field follows the new value.
          const supplied = Object.fromEntries(Object.entries(incoming).filter(([, value]) => value !== undefined && value !== ''));
          const evidence = incoming.sourceEvidence ?? [];
          const oldEvidence = (previous.sourceEvidence ?? []).filter((item) => {
            if (item.field === 'current' || item.field === 'end') return !hasStatus;
            if (item.field.startsWith('academic.') && incoming.academic && incoming.academic.level !== previous.academic?.level) return false;
            return !evidence.some((source) => source.field === item.field);
          });
          const replacement: Entry = {
            ...previous,
            ...supplied,
            id: previous.id,
            current,
            end: current ? undefined : incoming.end ?? previous.end,
            academic: incoming.academic
              ? incoming.academic.level === previous.academic?.level
                ? { ...previous.academic, ...Object.fromEntries(Object.entries(incoming.academic).filter(([, value]) => value !== undefined && value !== '')) }
                : incoming.academic
              : previous.academic,
            sourceEvidence: [...evidence, ...oldEvidence].slice(0, 30),
          };
          data.entries = data.entries.map((entry) => entry.id === previous.id ? replacement : entry);
          entryIds.set(incoming.id, previous.id);
          continue;
        }
      }
      data.entries.push(structuredClone(incoming));
      entryIds.set(incoming.id, incoming.id);
      added.entries++;
    }
    for (const incoming of result.facts) {
      const entryId = incoming.entryId ? entryIds.get(incoming.entryId) : null;
      if (incoming.entryId && !entryId) continue;
      if (data.facts.some((current) => current.entryId === entryId && normalized(current.text) === normalized(incoming.text))) continue;
      data.facts.push({ ...incoming, entryId: entryId ?? null });
      added.facts++;
    }
    for (const skill of result.skills) {
      if (data.skills.some((current) => normalized(current.name) === normalized(skill.name))) continue;
      data.skills.push(structuredClone(skill));
      added.skills++;
    }
    for (const language of result.languages) {
      if (data.languages.some((current) => normalized(current) === normalized(language))) continue;
      data.languages.push(language);
      added.languages++;
    }
  }
  return { data, conflicts, added };
}
