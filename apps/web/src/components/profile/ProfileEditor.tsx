'use client';

import * as React from 'react';
import {
  EntryKind,
  resumeSection,
  type ResumeUpdateScope,
  AcademicLevel,
  type Contact,
  type Entry,
  type Fact,
  type PersonalDetails,
  type ProfileData,
  type ResumeSourceEvidence,
  type Skill,
} from '@roleground/core/profile';
import { Plus, Trash2, ShieldCheck } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { resizePhoto } from '@/lib/resume/photo';

const box = 'rounded-lg border border-white/10 bg-[#111111] p-4 sm:p-6';
const select =
  'h-11 w-full rounded-lg border border-white/15 bg-[#141414] px-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-primary';
const contactFields: [keyof Omit<Contact, 'links'>, string, string?][] = [
  ['name', 'Full name', 'name'],
  ['firstName', 'First name', 'given-name'],
  ['lastName', 'Last name', 'family-name'],
  ['email', 'Email', 'email'],
  ['phone', 'Phone', 'tel'],
  ['location', 'Location'],
  ['addressLine1', 'Street address', 'address-line1'],
  ['addressLine2', 'Address line 2', 'address-line2'],
  ['city', 'City', 'address-level2'],
  ['state', 'State / province', 'address-level1'],
  ['postalCode', 'Postal / ZIP code', 'postal-code'],
  ['country', 'Country', 'country-name'],
];
const personalFields: [keyof PersonalDetails, string][] = [
  ['dateOfBirth', 'Date of birth'],
  ['gender', 'Gender'],
  ['nationality', 'Nationality'],
  ['maritalStatus', 'Marital status'],
  ['fatherName', 'Father’s name'],
];
const kindLabels: Record<Entry['kind'], string> = {
  job: 'Work experience',
  education: 'Education',
  project: 'Project',
  certification: 'Certification',
  volunteer: 'Volunteering',
  achievement: 'Achievement',
  other: 'Other experience',
};
const academicLabels: Record<AcademicLevel, string> = {
  class10: 'Class 10',
  class12: 'Class 12',
  college: 'College qualification',
};

function ImportedSource({ evidence }: { evidence?: ResumeSourceEvidence[] }) {
  if (!evidence?.length) return null;
  return (
    <details className="mt-3 rounded-lg border border-white/10 p-3 text-sm">
      <summary className="min-h-11 cursor-pointer py-3 font-medium">Resume source at import</summary>
      <p className="text-white/65">These excerpts record the original import. Later edits may differ.</p>
      <ul className="mt-2 space-y-3">
        {evidence.map((source, index) => (
          <li key={`${source.blockId}:${source.field}:${index}`} className="break-words">
            <span className="font-medium">{source.field} · {source.page ? `Page ${source.page}` : source.blockId}</span>
            <blockquote className="mt-1 whitespace-pre-wrap text-white/75">{source.quote}</blockquote>
          </li>
        ))}
      </ul>
    </details>
  );
}

export function ProfileEditor({
  data,
  onChange,
  disabled,
  privateOnly = false,
  resumeScope,
}: {
  data: ProfileData;
  onChange: (data: ProfileData) => void;
  disabled?: boolean;
  privateOnly?: boolean;
  resumeScope?: ResumeUpdateScope;
}) {
  const [entryKind, setEntryKind] = React.useState<Entry['kind'] | AcademicLevel>('job');
  const [remove, setRemove] = React.useState<{
    type: 'entry' | 'fact';
    id: string;
    label: string;
  } | null>(null);
  const [photoError, setPhotoError] = React.useState('');
  const latest = React.useRef({ data, onChange, disabled });
  React.useEffect(() => {
    latest.current = { data, onChange, disabled };
  }, [data, onChange, disabled]);
  const visibleEntries = data.entries.filter((entry) => !resumeScope || resumeScope.sections.includes(resumeSection(entry.kind)));
  const showSkills = !resumeScope || resumeScope.sections.includes('skills');
  const showLanguages = !resumeScope || resumeScope.sections.includes('languages');
  const changeEntry = (id: string, patch: Partial<Entry>) =>
    onChange({
      ...data,
      entries: data.entries.map((entry) => entry.id === id ? {
        ...entry, ...patch,
        sourceEvidence: entry.sourceEvidence?.filter(({ field }) => !Object.hasOwn(patch, field.split('.')[0]!)),
      } : entry),
    });
  const changeFact = (id: string, patch: Partial<Fact>) =>
    onChange({
      ...data,
      facts: data.facts.map((fact) =>
        fact.id === id ? { ...fact, ...patch, source: 'manual', originalText: undefined, sourceEvidence: undefined } : fact,
      ),
    });
  const addFact = (entryId: string | null) =>
    onChange({
      ...data,
      facts: [...data.facts, { id: crypto.randomUUID(), entryId, text: '', source: 'manual' }],
    });
  const factFields = (entryId: string | null) =>
    data.facts
      .filter((fact) => fact.entryId === entryId)
      .map((fact) => (
        <div key={fact.id} className="flex items-start gap-2">
          <div className="flex-1 text-sm font-medium">
            <label>
            Career fact
            <Textarea
              value={fact.text}
              onChange={(event) => changeFact(fact.id, { text: event.target.value })}
              maxLength={400}
              rows={2}
              disabled={disabled}
              className="mt-1"
              placeholder="What you did, the tools you used, and an outcome you can support"
            />
            </label>
            <ImportedSource evidence={fact.sourceEvidence} />
          </div>
          <Button
            type="button"
            variant="ghost"
            className="mt-6 size-11"
            aria-label="Remove career fact"
            disabled={disabled}
            onClick={() =>
              setRemove({ type: 'fact', id: fact.id, label: fact.text || 'this empty fact' })
            }
          >
            <Trash2 className="size-4" />
          </Button>
        </div>
      ));

  return (
    <div className="flex flex-col gap-5">
      {!resumeScope?.preserveContact && <section className={box} id="profile-contact">
        <h2 className="text-lg font-semibold">Contact and address</h2>
        <p className="mt-1 flex items-center gap-2 text-sm text-white/65">
          <ShieldCheck className="size-4 shrink-0" aria-hidden />
          These details stay out of AI requests.
        </p>
        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          {contactFields.map(([key, label, auto]) => (
            <label key={key} className="text-sm font-medium">
              {label}
              {key === 'name' ? ' *' : ''}
              <Input
                value={data.contact[key] ?? ''}
                autoComplete={auto}
                type={key === 'email' ? 'email' : key === 'phone' ? 'tel' : 'text'}
                required={key === 'name'}
                maxLength={
                  key.startsWith('address')
                    ? 200
                    : key === 'postalCode'
                      ? 30
                      : key === 'phone'
                        ? 40
                        : 120
                }
                onChange={(event) =>
                  onChange({ ...data, contact: { ...data.contact, [key]: event.target.value } })
                }
                disabled={disabled}
                className="mt-1 h-11"
              />
            </label>
          ))}
        </div>
        <div className="mt-5 flex flex-col gap-3">
          <h3 className="text-sm font-semibold">Profile links</h3>
          {data.contact.links.map((link, i) => (
            <div key={i} className="grid grid-cols-[minmax(0,1fr)_minmax(0,2fr)_44px] gap-2">
              <Input
                aria-label={`Link ${i + 1} label`}
                value={link.label}
                placeholder="LinkedIn"
                maxLength={40}
                disabled={disabled}
                onChange={(event) =>
                  onChange({
                    ...data,
                    contact: {
                      ...data.contact,
                      links: data.contact.links.map((item, n) =>
                        n === i ? { ...item, label: event.target.value } : item,
                      ),
                    },
                  })
                }
                className="h-11"
              />
              <Input
                aria-label={`Link ${i + 1} address`}
                value={link.url}
                type="url"
                placeholder="https://"
                disabled={disabled}
                onChange={(event) =>
                  onChange({
                    ...data,
                    contact: {
                      ...data.contact,
                      links: data.contact.links.map((item, n) =>
                        n === i ? { ...item, url: event.target.value } : item,
                      ),
                    },
                  })
                }
                className="h-11"
              />
              <Button
                type="button"
                variant="ghost"
                aria-label={`Remove link ${i + 1}`}
                className="size-11"
                disabled={disabled}
                onClick={() =>
                  onChange({
                    ...data,
                    contact: {
                      ...data.contact,
                      links: data.contact.links.filter((_, n) => n !== i),
                    },
                  })
                }
              >
                <Trash2 className="size-4" />
              </Button>
            </div>
          ))}
          <Button
            type="button"
            variant="outline"
            className="h-11 self-start"
            disabled={disabled || data.contact.links.length >= 5}
            onClick={() =>
              onChange({
                ...data,
                contact: {
                  ...data.contact,
                  links: [...data.contact.links, { label: '', url: '' }],
                },
              })
            }
          >
            <Plus className="size-4" />
            Add a link
          </Button>
        </div>
      </section>}
      {!privateOnly && (
        <>
          {(showSkills || showLanguages) && <section className={box}>
            <h2 className="text-lg font-semibold">{resumeScope ? "Skills and languages" : "Career direction"}</h2>
            <div className="mt-4 grid gap-4 sm:grid-cols-2">
              {!resumeScope && <>
              <label className="text-sm font-medium">
                Target role
                <Input
                  value={data.canonicalRole ?? ''}
                  maxLength={80}
                  disabled={disabled}
                  onChange={(event) => onChange({ ...data, canonicalRole: event.target.value })}
                  className="mt-1 h-11"
                />
              </label>
              <label className="text-sm font-medium">
                Resume conventions
                <select
                  value={data.region}
                  className={`${select} mt-1`}
                  disabled={disabled}
                  onChange={(event) =>
                    onChange({ ...data, region: event.target.value as ProfileData['region'] })
                  }
                >
                  <option value="IN">India</option>
                  <option value="abroad">Outside India</option>
                </select>
              </label>
              </>}
              {showSkills && <label className="text-sm font-medium sm:col-span-2">
                Skills, separated by commas
                <Input
                  value={data.skills.map((skill) => skill.name).join(',')}
                  maxLength={6000}
                  disabled={disabled}
                  onChange={(event) =>
                    onChange({
                      ...data,
                      skills: event.target.value.split(',').map((name): Skill => {
                        const existing = data.skills.find((skill) => skill.name.trim().toLowerCase() === name.trim().toLowerCase());
                        return { name, source: existing?.source ?? 'self-declared', ...(existing?.sourceEvidence ? { sourceEvidence: existing.sourceEvidence } : {}) };
                      }),
                    })
                  }
                  className="mt-1 h-11"
                />
              </label>}
              {showLanguages && <label className="text-sm font-medium">
                Languages, separated by commas
                <Input
                  value={data.languages.join(',')}
                  maxLength={1200}
                  disabled={disabled}
                  onChange={(event) =>
                    onChange({ ...data, languages: event.target.value.split(',') })
                  }
                  className="mt-1 h-11"
                />
              </label>}
              {!resumeScope && <label className="text-sm font-medium">
                Skills to learn, separated by commas
                <Input
                  value={data.skillsToLearn.join(',')}
                  maxLength={6000}
                  disabled={disabled}
                  onChange={(event) =>
                    onChange({ ...data, skillsToLearn: event.target.value.split(',') })
                  }
                  className="mt-1 h-11"
                />
              </label>}
            </div>
            {showSkills && data.skills.some((skill) => skill.sourceEvidence?.length) && (
              <details className="mt-4 text-sm">
                <summary className="min-h-11 cursor-pointer py-3 font-medium">Imported skill sources</summary>
                {data.skills.filter((skill) => skill.sourceEvidence?.length).map((skill) => (
                  <div key={skill.name} className="mt-2"><p className="font-medium">{skill.name}</p><ImportedSource evidence={skill.sourceEvidence} /></div>
                ))}
              </details>
            )}
          </section>}
          {(!resumeScope || visibleEntries.length > 0) && <section className={box}>
            <h2 className="text-lg font-semibold">Experience and education</h2>
            <p className="mt-1 text-sm text-white/65">
              Add the entries and facts you want Roleground to draw from. Nothing is generated by
              saving these fields.
            </p>
            <div className="mt-5 flex flex-col gap-4">
              {visibleEntries.map((entry) => (
                <details key={entry.id} open className="rounded-lg border border-white/10 p-4">
                  <summary className="cursor-pointer text-base font-semibold">
                    {entry.academic ? academicLabels[entry.academic.level] : kindLabels[entry.kind]}{' '}
                    · {entry.title || 'New entry'}
                  </summary>
                  <ImportedSource evidence={entry.sourceEvidence} />
                  <div className="mt-4 grid gap-3 sm:grid-cols-2">
                    {(
                      [
                        ['title', 'Title / qualification', 160],
                        ['org', 'Organisation / institution', 160],
                        ['place', 'Location', 120],
                        ['grade', 'Grade / score (optional)', 30],
                        ['link', 'Project / credential link (optional)', 2000],
                        ['credentialId', 'Credential number (private, optional)', 60],
                      ] as const
                    ).map(([key, label, max]) => (
                      <label key={key} className="text-sm font-medium">
                        {key === 'title' && entry.academic
                          ? entry.academic.level === 'college'
                            ? 'Degree / qualification'
                            : 'Qualification'
                          : key === 'org' && entry.academic
                            ? entry.academic.level === 'college'
                              ? 'College / institution'
                              : 'School name'
                            : key === 'grade' && entry.academic
                              ? 'Legacy free-text grade (optional)'
                              : label}
                        <Input
                          value={entry[key] ?? ''}
                          type={key === 'link' ? 'url' : 'text'}
                          maxLength={max}
                          disabled={disabled}
                          onChange={(event) =>
                            changeEntry(entry.id, { [key]: event.target.value || undefined })
                          }
                          className="mt-1 h-11"
                        />
                      </label>
                    ))}
                    <label className="text-sm font-medium">
                      Start date (YYYY or YYYY-MM)
                      <Input
                        value={entry.start ?? ''}
                        placeholder="2022-06"
                        maxLength={7}
                        disabled={disabled}
                        onChange={(event) =>
                          changeEntry(entry.id, { start: event.target.value || undefined })
                        }
                        className="mt-1 h-11"
                      />
                    </label>
                    <label className="text-sm font-medium">
                      {entry.academic ? 'Passing year (YYYY)' : 'End date (YYYY or YYYY-MM)'}
                      <Input
                        value={entry.end ?? ''}
                        placeholder={entry.academic ? '2025' : '2025-03'}
                        maxLength={entry.academic ? 4 : 7}
                        disabled={disabled || entry.current}
                        onChange={(event) =>
                          changeEntry(entry.id, { end: event.target.value || undefined })
                        }
                        className="mt-1 h-11"
                      />
                    </label>
                    <label className="flex min-h-11 items-center gap-2 text-sm font-medium">
                      <input
                        type="checkbox"
                        checked={entry.current}
                        disabled={disabled}
                        onChange={(event) =>
                          changeEntry(entry.id, {
                            current: event.target.checked,
                            ...(event.target.checked ? { end: undefined } : {}),
                          })
                        }
                        className="size-4 accent-[#dc3019]"
                      />
                      Current / ongoing
                    </label>
                  </div>
                  {entry.kind === 'education' && (
                    <div className="mt-4 flex flex-col gap-4 rounded-lg border border-white/10 p-4">
                      <label className="text-sm font-medium">
                        Academic level
                        <select
                          value={entry.academic?.level ?? ''}
                          className={`${select} mt-1`}
                          disabled={disabled}
                          onChange={(event) =>
                            changeEntry(entry.id, {
                              academic: event.target.value
                                ? { ...entry.academic, level: event.target.value as AcademicLevel }
                                : undefined,
                            })
                          }
                        >
                          <option value="">General education / legacy record</option>
                          {AcademicLevel.options.map((level) => (
                            <option key={level} value={level}>
                              {academicLabels[level]}
                            </option>
                          ))}
                        </select>
                      </label>
                      {entry.academic ? (
                        <>
                          <div className="grid gap-3 sm:grid-cols-2">
                            {(['board', 'university', 'branch'] as const)
                              .filter((key) =>
                                key === 'board'
                                  ? entry.academic?.level !== 'college' || entry.academic.board
                                  : entry.academic?.level === 'college' || entry.academic?.[key],
                              )
                              .map((key) => (
                                <label key={key} className="text-sm font-medium">
                                  {key === 'board'
                                    ? 'Board'
                                    : key === 'university'
                                      ? 'University'
                                      : 'Branch / specialization'}
                                  <Input
                                    value={entry.academic?.[key] ?? ''}
                                    maxLength={160}
                                    disabled={disabled}
                                    className="mt-1 h-11"
                                    onChange={(event) => {
                                      if (entry.academic)
                                        changeEntry(entry.id, {
                                          academic: {
                                            ...entry.academic,
                                            [key]: event.target.value || undefined,
                                          },
                                        });
                                    }}
                                  />
                                </label>
                              ))}
                            <label className="text-sm font-medium">
                              Result format
                              <select
                                value={entry.academic.result?.kind ?? ''}
                                className={`${select} mt-1`}
                                disabled={disabled}
                                onChange={(event) => {
                                  if (entry.academic)
                                    changeEntry(entry.id, {
                                      academic: {
                                        ...entry.academic,
                                        result:
                                          event.target.value === 'percentage'
                                            ? { kind: 'percentage', value: NaN }
                                            : event.target.value === 'cgpa'
                                              ? { kind: 'cgpa', value: NaN, scale: NaN }
                                              : undefined,
                                      },
                                    });
                                }}
                              >
                                <option value="">No structured result</option>
                                <option value="percentage">Percentage</option>
                                <option value="cgpa">CGPA with explicit scale</option>
                              </select>
                            </label>
                            {entry.academic.result && (
                              <label className="text-sm font-medium">
                                {entry.academic.result.kind === 'percentage'
                                  ? 'Percentage (0–100)'
                                  : 'CGPA score'}
                                <Input
                                  type="number"
                                  min={0}
                                  max={
                                    entry.academic.result.kind === 'percentage'
                                      ? 100
                                      : Number.isFinite(entry.academic.result.scale)
                                        ? entry.academic.result.scale
                                        : undefined
                                  }
                                  step="any"
                                  value={
                                    Number.isFinite(entry.academic.result.value)
                                      ? entry.academic.result.value
                                      : ''
                                  }
                                  disabled={disabled}
                                  className="mt-1 h-11"
                                  onChange={(event) => {
                                    if (entry.academic?.result)
                                      changeEntry(entry.id, {
                                        academic: {
                                          ...entry.academic,
                                          result: {
                                            ...entry.academic.result,
                                            value: event.target.valueAsNumber,
                                          },
                                        },
                                      });
                                  }}
                                />
                              </label>
                            )}
                            {entry.academic.result?.kind === 'cgpa' && (
                              <label className="text-sm font-medium">
                                CGPA maximum scale
                                <Input
                                  type="number"
                                  min={0}
                                  max={100}
                                  step="any"
                                  value={
                                    Number.isFinite(entry.academic.result.scale)
                                      ? entry.academic.result.scale
                                      : ''
                                  }
                                  disabled={disabled}
                                  className="mt-1 h-11"
                                  onChange={(event) => {
                                    if (entry.academic?.result?.kind === 'cgpa')
                                      changeEntry(entry.id, {
                                        academic: {
                                          ...entry.academic,
                                          result: {
                                            ...entry.academic.result,
                                            scale: event.target.valueAsNumber,
                                          },
                                        },
                                      });
                                  }}
                                />
                              </label>
                            )}
                          </div>
                          <p className="text-xs leading-relaxed text-white/55">
                            Use the result as issued by your institution. Enter the CGPA scale
                            explicitly; Roleground does not convert it to a percentage. Existing
                            free-text grades remain unchanged.
                          </p>
                        </>
                      ) : (
                        <p className="text-xs text-white/55">
                          Choose a level to add structured academic details. Existing grades are not
                          converted automatically.
                        </p>
                      )}
                    </div>
                  )}
                  <div className="mt-4 flex flex-col gap-3">{factFields(entry.id)}</div>
                  <div className="mt-4 flex flex-wrap gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      className="h-11"
                      disabled={disabled || data.facts.length >= 500}
                      onClick={() => addFact(entry.id)}
                    >
                      <Plus className="size-4" />
                      Add a career fact
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      className="h-11 text-red-300"
                      disabled={disabled}
                      onClick={() =>
                        setRemove({
                          type: 'entry',
                          id: entry.id,
                          label: entry.title || 'this entry',
                        })
                      }
                    >
                      <Trash2 className="size-4" />
                      Remove entry
                    </Button>
                  </div>
                </details>
              ))}
              {!resumeScope && <>
              {!data.entries.length && (
                <p className="rounded-lg border border-dashed border-white/15 p-5 text-sm text-white/60">
                  Add your first job, qualification, project or other experience below.
                </p>
              )}
              <div className="flex flex-wrap gap-2">
                <select
                  aria-label="New entry type"
                  value={entryKind}
                  onChange={(event) =>
                    setEntryKind(event.target.value as Entry['kind'] | AcademicLevel)
                  }
                  className={`${select} w-auto`}
                  disabled={disabled}
                >
                  {EntryKind.options.map((kind) => (
                    <option key={kind} value={kind}>
                      {kindLabels[kind]}
                    </option>
                  ))}
                  <optgroup label="Structured academics">
                    {AcademicLevel.options.map((level) => (
                      <option key={level} value={level}>
                        {academicLabels[level]}
                      </option>
                    ))}
                  </optgroup>
                </select>
                <Button
                  type="button"
                  variant="outline"
                  className="h-11"
                  disabled={disabled || data.entries.length >= 100}
                  onClick={() =>
                    onChange({
                      ...data,
                      entries: [
                        ...data.entries,
                        AcademicLevel.safeParse(entryKind).success
                          ? {
                              id: crypto.randomUUID(),
                              kind: 'education',
                              title:
                                entryKind === 'class10'
                                  ? 'Class 10'
                                  : entryKind === 'class12'
                                    ? 'Class 12'
                                    : '',
                              current: false,
                              academic: { level: entryKind as AcademicLevel },
                            }
                          : {
                              id: crypto.randomUUID(),
                              kind: entryKind as Entry['kind'],
                              title: '',
                              current: false,
                            },
                      ],
                    })
                  }
                >
                  <Plus className="size-4" />
                  Add entry
                </Button>
              </div>
              </>}
            </div>
          </section>}
          {(!resumeScope || resumeScope.sections.includes("other")) && <section className={box}>
            <h2 className="text-lg font-semibold">Other career facts</h2>
            <p className="mt-1 text-sm text-white/65">
              Useful facts that do not belong to one entry.
            </p>
            <div className="mt-4 flex flex-col gap-3">{factFields(null)}</div>
            <Button
              type="button"
              variant="outline"
              className="mt-4 h-11"
              disabled={disabled || data.facts.length >= 500}
              onClick={() => addFact(null)}
            >
              <Plus className="size-4" />
              Add a general fact
            </Button>
          </section>}
        </>
      )}
      {!resumeScope?.preservePersonal && <section className={box} id="profile-private">
        <h2 className="text-lg font-semibold">Optional personal details</h2>
        <p className="mt-1 text-sm text-white/65">
          Fill only what you want to store. These details and credential numbers are never sent as
          AI context.
        </p>
        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          {personalFields.map(([key, label]) => (
            <label key={key} className="text-sm font-medium">
              {label}
              <Input
                value={data.personal?.[key] ?? ''}
                type={key === 'dateOfBirth' ? 'date' : 'text'}
                maxLength={key === 'fatherName' ? 120 : 40}
                disabled={disabled}
                onChange={(event) =>
                  onChange({
                    ...data,
                    personal: { ...data.personal, [key]: event.target.value || undefined },
                  })
                }
                className="mt-1 h-11"
              />
            </label>
          ))}
        </div>
        {!resumeScope && <>
        <label className="mt-5 block text-sm font-medium">
          Profile photo (optional; stays out of AI)
          <Input
            type="file"
            accept="image/*"
            disabled={disabled}
            className="mt-1 h-11"
            onChange={async (event) => {
              const input = event.currentTarget;
              const file = input.files?.[0];
              if (!file) return;
              try {
                const photo = await resizePhoto(file);
                setPhotoError('');
                if (!latest.current.disabled)
                  latest.current.onChange({ ...latest.current.data, photo });
              } catch (error) {
                setPhotoError(
                  error instanceof Error ? error.message : 'Unable to read that photo.',
                );
              }
              input.value = '';
            }}
          />
        </label>
        {data.photo && (
          <Button
            type="button"
            variant="ghost"
            className="mt-2 h-11"
            disabled={disabled}
            onClick={() => onChange({ ...data, photo: undefined })}
          >
            Remove photo
          </Button>
        )}
        {photoError && (
          <p role="alert" className="mt-2 text-sm text-amber-200">
            {photoError}
          </p>
        )}
        </>}
      </section>}
      <ConfirmDialog
        open={!!remove}
        onOpenChange={(open) => {
          if (!open) setRemove(null);
        }}
        title={`Remove ${remove?.type === 'entry' ? 'entry' : 'career fact'}?`}
        description={
          remove?.type === 'entry'
            ? `“${remove.label}” and its associated facts will be removed when you save the profile.`
            : `“${remove?.label ?? ''}” will be removed when you save the profile.`
        }
        confirmLabel="Remove from draft"
        onConfirm={() => {
          if (!remove) return;
          onChange(
            remove.type === 'entry'
              ? {
                  ...data,
                  entries: data.entries.filter((entry) => entry.id !== remove.id),
                  facts: data.facts.filter((fact) => fact.entryId !== remove.id),
                }
              : { ...data, facts: data.facts.filter((fact) => fact.id !== remove.id) },
          );
          setRemove(null);
        }}
      />
    </div>
  );
}
