import type { Entry } from '../../contracts/resume.js';
import type { ProfileData } from '../../contracts/profile.js';
import type { ResumeImportResult } from '../../contracts/profileImport.js';
import type { ResumeSection, ResumeUpdateScope } from '../../contracts/profileImportCompare.js';

type Identity = Pick<Entry, 'kind' | 'title' | 'org' | 'start' | 'end' | 'current'>;
export const normalizeImportValue = (value: string) =>
  value.normalize('NFKC').replace(/\s+/g, ' ').trim().toLowerCase();

export function possibleResumeMatch(saved: Identity, incoming: Identity): boolean {
  if (saved.kind !== incoming.kind) return false;
  const label = (value?: string) =>
    value
      ? normalizeImportValue(value)
          .replace(/[^\p{L}\p{N}]+/gu, ' ')
          .trim()
      : '';
  const [savedOrg, incomingOrg, savedTitle, incomingTitle] = [
    saved.org,
    incoming.org,
    saved.title,
    incoming.title,
  ].map(label);
  const sameOrg = !!savedOrg && savedOrg === incomingOrg;
  const sameTitle = !!savedTitle && savedTitle === incomingTitle;
  const sameStart = !!saved.start && saved.start === incoming.start;
  if (sameOrg) return true;
  if (sameTitle && (!savedOrg || !incomingOrg || sameStart)) return true;
  return sameStart && !!saved.end && saved.end === incoming.end;
}

export function resumeSection(kind: Entry['kind']): ResumeSection {
  switch (kind) {
    case 'job':
      return 'experience';
    case 'education':
      return 'education';
    case 'project':
      return 'projects';
    case 'certification':
      return 'certifications';
    default:
      return 'other';
  }
}

export function scopedResumeResult(
  result: ResumeImportResult,
  scope: ResumeUpdateScope,
): ResumeImportResult {
  const entries = result.entries.filter((entry) =>
    scope.sections.includes(resumeSection(entry.kind)),
  );
  const ids = new Set(entries.map(({ id }) => id));
  return {
    ...result,
    entries,
    facts: result.facts.filter(({ entryId }) =>
      entryId ? ids.has(entryId) : scope.sections.includes('other'),
    ),
    skills: scope.sections.includes('skills') ? result.skills : [],
    languages: scope.sections.includes('languages') ? result.languages : [],
  };
}

export function resumeFieldDiffs(
  before: object,
  after: object,
  prefix = '',
): { field: string; before: string; after: string }[] {
  const fields = new Set([...Object.keys(before), ...Object.keys(after)]);
  const differences: { field: string; before: string; after: string }[] = [];
  const previous = before as Record<string, unknown>;
  const next = after as Record<string, unknown>;
  const display = (value: unknown) =>
    value == null || value === '' ? '—' : typeof value === 'string' ? value : JSON.stringify(value);
  for (const key of fields) {
    if (key === 'id' || key === 'sourceEvidence') continue;
    const a = previous[key];
    const b = next[key];
    const field = prefix ? `${prefix} · ${key}` : key;
    if (
      a &&
      b &&
      typeof a === 'object' &&
      typeof b === 'object' &&
      !Array.isArray(a) &&
      !Array.isArray(b)
    ) {
      differences.push(...resumeFieldDiffs(a, b, field));
    } else if (display(a) !== display(b)) {
      differences.push({ field, before: display(a), after: display(b) });
    }
  }
  return differences;
}

export function resumeProfileDiff(base: ProfileData, review: ProfileData) {
  const existing = new Map(base.entries.map((entry) => [entry.id, entry]));
  const changed = review.entries.flatMap((entry) => {
    const prior = existing.get(entry.id);
    const fields = prior ? resumeFieldDiffs(prior, entry) : [];
    return fields.length ? [{ id: entry.id, title: entry.title, fields }] : [];
  });
  const privateFields = [
    ...resumeFieldDiffs(base.contact, review.contact, 'Contact'),
    ...resumeFieldDiffs(base.personal ?? {}, review.personal ?? {}, 'Personal'),
  ];
  const added = review.entries.filter(({ id }) => !existing.has(id));
  const removed = base.entries.filter(({ id }) => !review.entries.some((entry) => entry.id === id));
  const otherFields = resumeFieldDiffs(
    {
      region: base.region,
      canonicalRole: base.canonicalRole,
      skillsToLearn: base.skillsToLearn,
      skills: base.skills.map(({ name }) => name),
      languages: base.languages,
    },
    {
      region: review.region,
      canonicalRole: review.canonicalRole,
      skillsToLearn: review.skillsToLearn,
      skills: review.skills.map(({ name }) => name),
      languages: review.languages,
    },
  );
  const savedFacts = new Map(base.facts.map((fact) => [fact.id, fact]));
  const nextFacts = new Map(review.facts.map((fact) => [fact.id, fact]));
  const factChanges = base.facts.flatMap((fact) => {
    const next = nextFacts.get(fact.id);
    return next?.text === fact.text && next.entryId === fact.entryId
      ? []
      : [{ field: 'Career fact', before: fact.text, after: next?.text ?? 'Removed' }];
  });
  const photoChanged = base.photo?.dataUrl !== review.photo?.dataUrl;
  const hasChanges = !!(
    changed.length ||
    privateFields.length ||
    otherFields.length ||
    added.length ||
    removed.length ||
    factChanges.length ||
    photoChanged ||
    review.facts.some(({ id }) => !savedFacts.has(id))
  );
  return {
    added,
    changed,
    removed,
    privateFields,
    otherFields,
    factChanges,
    photoChanged,
    hasChanges,
  };
}
