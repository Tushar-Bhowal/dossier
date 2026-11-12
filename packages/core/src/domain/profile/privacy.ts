import type { ProfileData } from '../../contracts/profile.js';
import { redact } from '../resume/redact.js';
import { fixedTopic } from '../autofill/localMatch.js';

export const PRIVATE_TOPIC =
  /\b(salary|compensation|ctc|lpa|sponsor\w*|visa|work authori[sz]ation|legally authori[sz]ed|notice period|relocat\w*|gender|ethnic\w*|veteran\w*|disabil\w*|date of birth|dob|nationality|marital|father'?s name|(?:my|full|first|last|given|family|legal) name|(?:my|home|residential|postal) address|(?:my|new) (?:email|e-mail|phone|mobile)|passport|aadhaar|aadhar|social security|ssn|password|one.?time.?password|otp|bank account|credit card|debit card)\b/i;

export function privateProfileValues(profile: ProfileData): string[] {
  return [
    ...Object.entries(profile.contact).flatMap(([key, value]) =>
      key === 'links'
        ? profile.contact.links.map((link) => link.url)
        : typeof value === 'string'
          ? [value]
          : [],
    ),
    ...Object.values(profile.personal ?? {}),
    ...profile.entries.flatMap((entry) => [entry.credentialId, entry.link]),
  ].filter((value): value is string => !!value);
}

export function sanitizeCareerText(
  text: string,
  profile?: ProfileData,
  privateAnswers: string[] = [],
): string {
  let safe = text.replace(/\brg_ext_[A-Za-z0-9_-]+\b/g, '[PRIVATE]');
  for (const value of [...(profile ? privateProfileValues(profile) : []), ...privateAnswers].sort(
    (a, b) => b.length - a.length,
  )) {
    if (value.trim().length < 3) continue;
    safe = safe.replace(
      new RegExp(value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi'),
      '[PRIVATE]',
    );
  }
  return redact(
    safe
      .split('\n')
      .filter((line) => !PRIVATE_TOPIC.test(line) && !fixedTopic({ label: line }))
      .join('\n'),
  ).text.trim();
}
