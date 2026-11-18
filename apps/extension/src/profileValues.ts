import type { CareerProfile } from '@roleground/core/profile';
import type { ProfileKey } from '@roleground/core/autofill';
import { academicLevelFor } from '@roleground/core/autofill';
import type { ScannedField } from './types';

export const JOB_KEYS = new Set<ProfileKey>(['currentTitle', 'currentCompany', 'yearsExperience']);
export const EDUCATION_KEYS = new Set<ProfileKey>(['school', 'degree', 'fieldOfStudy', 'graduationYear', 'grade', 'board', 'university', 'percentage', 'cgpa', 'gradingScale']);

export function recordChoiceKey(field: ScannedField, key: ProfileKey): string {
  return `${field.group}:${JOB_KEYS.has(key) ? 'job' : `education:${academicLevelFor(field) ?? 'any'}`}`;
}

export function compatibleRecords(profile: CareerProfile, field: ScannedField, key: ProfileKey) {
  const level = academicLevelFor(field);
  return profile.entries.filter((entry) => JOB_KEYS.has(key) ? entry.kind === 'job' : entry.kind === 'education' && (!level || entry.academic?.level === level));
}

export function profileValues(profile: CareerProfile, recordId?: string): Partial<Record<ProfileKey, string>> {
  const contact = profile.contact;
  const link = (host: string) => contact.links.find((item) => { try { return new URL(item.url).hostname.replace(/^www\./, '') === host; } catch { return false; } })?.url;
  const chosen = profile.entries.find((entry) => entry.id === recordId);
  const job = chosen?.kind === 'job' ? chosen : undefined;
  const education = chosen?.kind === 'education' ? chosen : undefined;
  return {
    fullName: contact.name, firstName: contact.firstName, lastName: contact.lastName,
    email: contact.email, phone: contact.phone, location: contact.location,
    addressLine1: contact.addressLine1, addressLine2: contact.addressLine2, city: contact.city,
    state: contact.state, postalCode: contact.postalCode, country: contact.country,
    linkedin: link('linkedin.com'), github: link('github.com'),
    portfolio: contact.links.find((item) => /portfolio|personal|website/i.test(item.label))?.url,
    otherLink: contact.links.find((item) => !/linkedin|github|portfolio|personal|website/i.test(item.label))?.url,
    currentTitle: job?.title, currentCompany: job?.org,
    school: education?.org, degree: education?.title, graduationYear: education?.end?.slice(0, 4), grade: education?.grade,
    board: education?.academic?.board, university: education?.academic?.university, fieldOfStudy: education?.academic?.branch,
    percentage: education?.academic?.result?.kind === 'percentage' ? String(education.academic.result.value) : undefined,
    cgpa: education?.academic?.result?.kind === 'cgpa' ? String(education.academic.result.value) : undefined,
    gradingScale: education?.academic?.result?.kind === 'cgpa' ? String(education.academic.result.scale) : undefined,
    languages: profile.languages.join(', '), skills: profile.skills.map((skill) => skill.name).join(', '),
    nationality: profile.personal?.nationality, dateOfBirth: profile.personal?.dateOfBirth,
  };
}
