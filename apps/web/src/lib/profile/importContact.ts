import { Contact, PersonalDetails, sanitizeCareerText, type ProfileData, type ResumeSourceBlock } from '@roleground/core/profile';
import { redact } from '@roleground/core/resume';
import { contactFromText, linkLabel, normaliseUrl } from '@/lib/resume/contact';

export function importContact(blocks: ResumeSourceBlock[]) {
  const original = blocks.map((block) => block.text).join('\n');
  const redaction = redact(original);
  const found = contactFromText(original, redaction).contact;
  const contact: Partial<Contact> = { ...found };
  const personal: Partial<PersonalDetails> = {};
  const warnings: string[] = [];
  for (const kind of ['email', 'phone'] as const) {
    if (new Set(redaction.items.filter((item) => item.kind === kind).map((item) => item.value)).size > 1)
      warnings.push(`Several ${kind} values were found. Review which belongs in your profile.`);
  }
  const links = redaction.items.filter((item) => item.kind === 'link').flatMap((item) => {
    const url = normaliseUrl(item.value.replace(/[.,;]+$/, ''));
    return url && /^https?:/.test(url) ? [{ label: linkLabel(url), url }] : [];
  });
  contact.links = [...new Map(links.map((link) => [link.url, link])).values()];
  if (contact.links.length > 5) warnings.push('More than five links were found. Select the links to keep in the profile review.');
  const fields = [
    ['location', /^(?:location|based in)\s*[:–-]\s*(.+)$/i],
    ['addressLine1', /^(?:address|postal address|residential address)\s*[:–-]\s*(.+)$/i],
    ['city', /^city\s*[:–-]\s*(.+)$/i],
    ['state', /^(?:state|province)\s*[:–-]\s*(.+)$/i],
    ['postalCode', /^(?:postal code|zip code|pin code|pincode)\s*[:–-]\s*(.+)$/i],
    ['country', /^country\s*[:–-]\s*(.+)$/i],
  ] as const;
  for (const line of original.split('\n').map((line) => line.trim())) {
    for (const [field, pattern] of fields) {
      const value = pattern.exec(line)?.[1]?.trim();
      if (value) contact[field] = value;
    }
    for (const [field, pattern] of [
      ['gender', /^gender\s*[:–-]\s*(.+)$/i],
      ['nationality', /^nationality\s*[:–-]\s*(.+)$/i],
      ['maritalStatus', /^marital status\s*[:–-]\s*(.+)$/i],
      ['fatherName', /^father(?:’s|'s)? name\s*[:–-]\s*(.+)$/i],
    ] as const) {
      const value = pattern.exec(line)?.[1]?.trim();
      if (value) personal[field] = value;
    }
    const dob = /^(?:date of birth|dob)\s*[:–-]\s*(.+)$/i.exec(line)?.[1]?.trim();
    if (dob) {
      if (/^\d{4}-\d{2}-\d{2}$/.test(dob) && PersonalDetails.shape.dateOfBirth.safeParse(dob).success) personal.dateOfBirth = dob;
      else warnings.push(`Date of birth needs review: “${dob}”. Use YYYY-MM-DD in the populated profile; the date was not guessed.`);
    }
  }
  const valid = Contact.partial().safeParse(contact);
  if (!valid.success) warnings.push('Some locally found contact details need correction before saving.');
  return { contact, personal, warnings };
}

export function sanitizeImportBlocks(blocks: ResumeSourceBlock[], base: ProfileData, contact: Partial<Contact>, personal: Partial<PersonalDetails>): ResumeSourceBlock[] {
  const protectedValues = [
    ...Object.values(contact).filter((value): value is string => typeof value === 'string'),
    ...(contact.links ?? []).map((link) => link.url),
    ...Object.values(personal),
  ];
  const privateLabel = /^(?:name|full name|first name|last name|contact(?: details| information)?|address|postal address|residential address|e-?mail|phone|mobile|location|based in|city|state|province|country|postal code|zip code|pin code|pincode|linkedin|github|portfolio|website)\s*[:–-]/i;
  return blocks.flatMap((block) => {
    const local = block.text.split('\n').filter((line) => !privateLabel.test(line.trim()) && !protectedValues.some((value) => value.trim() && value.trim().toLowerCase() === line.trim().toLowerCase())).join('\n');
    const text = sanitizeCareerText(local, base, protectedValues).trim();
    return text ? [{ ...block, text }] : [];
  });
}
