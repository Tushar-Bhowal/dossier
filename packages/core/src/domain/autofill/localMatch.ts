import type { FieldDescriptor, FixedTopic, ProfileKey } from '../../contracts/autofill.js';
import type { AcademicLevel } from '../../contracts/resume.js';

function academicLevels(
  field: Pick<FieldDescriptor, 'label' | 'section' | 'helpText' | 'academicLevel'>,
): AcademicLevel[] {
  const text = fieldContextText(field);
  const levels: AcademicLevel[] = [];
  if (
    /\b(?:class\s*(?:10|x)|10th|tenth|ssc|matriculation|secondary school)\b/i.test(text) &&
    !/higher secondary|senior secondary/i.test(text)
  )
    levels.push('class10');
  if (
    /\b(?:class\s*(?:12|xii)|12th|twelfth|hsc|higher secondary|senior secondary|intermediate)\b/i.test(
      text,
    )
  )
    levels.push('class12');
  if (
    /\b(?:college|university|graduation|undergraduate|postgraduate|bachelor|master|degree|b\.?tech|m\.?tech|b\.?sc|m\.?sc)\b/i.test(
      text,
    )
  )
    levels.push('college');
  if (field.academicLevel) levels.push(field.academicLevel);
  return [...new Set(levels)];
}
export function academicLevelConflict(
  field: Pick<FieldDescriptor, 'label' | 'section' | 'helpText' | 'academicLevel'>,
): boolean {
  return academicLevels(field).length > 1;
}
export function academicLevelFor(
  field: Pick<FieldDescriptor, 'label' | 'section' | 'helpText' | 'academicLevel'>,
): AcademicLevel | undefined {
  const levels = academicLevels(field);
  return levels.length === 1 ? levels[0] : undefined;
}

const TOPICS: [RegExp, FixedTopic][] = [
  [/salary|compensation|\bctc\b|\blpa\b|pay expectation|expected.*pay/i, 'salary'],
  [/sponsor|\bvisa\b/i, 'sponsorship'],
  [
    /legally.*(work|employ)|(?:authori[sz]|eligib|permit).*(?:work|employ)|work.*(authori[sz]|permission|eligib)|right to work/i,
    'workAuthorization',
  ],
  [/notice period|available.*start|start.*date|joining date/i, 'noticePeriod'],
  [/relocat/i, 'relocation'],
  [/gender|\bsex\b|pronouns/i, 'eeoGender'],
  [/ethnic|\brace\b/i, 'eeoEthnicity'],
  [/veteran|military/i, 'eeoVeteran'],
  [/disabil/i, 'eeoDisability'],
  [/diversity|equal opportunity|voluntary self.identification/i, 'other'],
];
export function fieldContextText(
  field: Pick<FieldDescriptor, 'label' | 'section' | 'helpText'>,
): string {
  return `${field.label} ${field.section ?? ''} ${field.helpText ?? ''}`;
}
export function fixedTopic(
  field: Pick<FieldDescriptor, 'label' | 'section' | 'helpText'>,
): FixedTopic | undefined {
  const label = fieldContextText(field);
  return TOPICS.find(([pattern]) => pattern.test(label))?.[1];
}

export function unsafeField(label: string): boolean {
  return (
    /password|passcode|\botp\b|one.?time.*(code|password)|security.*(code|answer)|captcha|credit.?card|debit.?card|card.?number|\bcvv\b|\bcvc\b|bank.*account|routing.?number|\biban\b|social security|\bssn\b|aadhaar|aadhar|passport.*number/i.test(
      label,
    ) ||
    /\bconsent\b|\b(?:agree|accept)\b.*\b(?:terms|privacy|policy)\b|\b(?:terms|privacy policy)\b.*\b(?:agree|accept)\b/i.test(
      label,
    )
  );
}

const AUTO: Record<string, ProfileKey> = {
  name: 'fullName',
  'given-name': 'firstName',
  'family-name': 'lastName',
  email: 'email',
  tel: 'phone',
  'street-address': 'addressLine1',
  'address-line1': 'addressLine1',
  'address-line2': 'addressLine2',
  'address-level2': 'city',
  'address-level1': 'state',
  'postal-code': 'postalCode',
  'country-name': 'country',
  organization: 'currentCompany',
  'organization-title': 'currentTitle',
  bday: 'dateOfBirth',
};
const LABELS: [RegExp, ProfileKey][] = [
  [/^(first|given) name$/i, 'firstName'],
  [/^(last|family|sur)name$/i, 'lastName'],
  [/^(full |legal |your )?name$/i, 'fullName'],
  [/^e[ -]?mail( address| id)?$/i, 'email'],
  [/^(mobile|phone|telephone|contact)( number| no)?$/i, 'phone'],
  [/linkedin/i, 'linkedin'],
  [/github/i, 'github'],
  [/portfolio|personal website/i, 'portfolio'],
  [/^address( line)?[ -]?1$|^street address$/i, 'addressLine1'],
  [/^address( line)?[ -]?2$/i, 'addressLine2'],
  [/^(city|town)$/i, 'city'],
  [/^(state|province|region)$/i, 'state'],
  [/postal|zip code/i, 'postalCode'],
  [/^country( of residence)?$/i, 'country'],
  [/^nationality$/i, 'nationality'],
  [/^(date of birth|birth date|dob)$/i, 'dateOfBirth'],
  [/^(current )?(job title|position title|professional title)$/i, 'currentTitle'],
  [/^(current )?(company|employer|organization)$/i, 'currentCompany'],
  [/^(school|college|university|institution)( name)?$/i, 'school'],
  [/^(degree|qualification|highest qualification)$/i, 'degree'],
  [/^(field of study|major)$/i, 'fieldOfStudy'],
  [/graduation year|year of graduation/i, 'graduationYear'],
  [/^(grade|gpa|cgpa|percentage)$/i, 'grade'],
  [/^languages( spoken)?$/i, 'languages'],
  [/^(technical )?skills$/i, 'skills'],
];
export function localMatch(field: FieldDescriptor): ProfileKey | undefined {
  if (fixedTopic(field) || unsafeField(fieldContextText(field))) return undefined;
  const auto = field.autocomplete?.split(/\s+/).at(-1) ?? '';
  if (AUTO[auto]) return AUTO[auto];
  if (field.type === 'email') return 'email';
  if (field.type === 'tel') return 'phone';
  if (
    academicLevelFor(field) ||
    /board|university|cgpa|percentage|grading scale/i.test(field.label)
  ) {
    if (/\bboard\b/i.test(field.label)) return 'board';
    if (/\buniversity\b/i.test(field.label)) return 'university';
    if (/grading scale|maximum (?:c?gpa)|out of/i.test(field.label)) return 'gradingScale';
    if (/\bc?gpa\b/i.test(field.label)) return 'cgpa';
    if (/percent(?:age)?|marks.*%|%.*marks/i.test(field.label)) return 'percentage';
    if (/field of study|major|speciali[sz]ation|branch|stream/i.test(field.label))
      return 'fieldOfStudy';
    if (/passing year|year of passing|graduation year|year of graduation/i.test(field.label))
      return 'graduationYear';
    if (/\b(?:school|college|institution)\b/i.test(field.label)) return 'school';
    if (/\b(?:degree|qualification)\b/i.test(field.label)) return 'degree';
  }
  const label = field.label
    .replace(/\*/g, '')
    .replace(/\((required|optional)\)/gi, '')
    .replace(/[_:]/g, ' ')
    .trim()
    .replace(/\s+/g, ' ');
  return LABELS.find(([pattern]) => pattern.test(label))?.[1];
}

export function optionIndexes(text: string, field: FieldDescriptor): number[] | null {
  const normalize = (value: string) =>
    value.normalize('NFKC').trim().toLowerCase().replace(/\s+/g, ' ');
  const values = field.multiple ? text.split(/\s*[,;\n]\s*/).filter(Boolean) : [text];
  const indexes: number[] = [];
  for (const value of values) {
    const matches = (field.options ?? []).flatMap((option, i) =>
      normalize(option) === normalize(value) ? [i] : [],
    );
    if (matches.length !== 1) return null;
    indexes.push(matches[0]!);
  }
  return indexes.length ? [...new Set(indexes)] : null;
}
