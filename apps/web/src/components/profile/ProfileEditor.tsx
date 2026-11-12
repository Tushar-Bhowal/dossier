'use client';

import * as React from 'react';
import {
  EntryKind,
  type Contact,
  type Entry,
  type Fact,
  type PersonalDetails,
  type ProfileData,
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

export function ProfileEditor({
  data,
  onChange,
  disabled,
  privateOnly = false,
}: {
  data: ProfileData;
  onChange: (data: ProfileData) => void;
  disabled?: boolean;
  privateOnly?: boolean;
}) {
  const [entryKind, setEntryKind] = React.useState<Entry['kind']>('job');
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
  const changeEntry = (id: string, patch: Partial<Entry>) =>
    onChange({
      ...data,
      entries: data.entries.map((entry) => (entry.id === id ? { ...entry, ...patch } : entry)),
    });
  const changeFact = (id: string, patch: Partial<Fact>) =>
    onChange({
      ...data,
      facts: data.facts.map((fact) =>
        fact.id === id ? { ...fact, ...patch, source: 'manual', originalText: undefined } : fact,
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
          <label className="flex-1 text-sm font-medium">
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
      <section className={box} id="profile-contact">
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
      </section>
      {!privateOnly && (
        <>
          <section className={box}>
            <h2 className="text-lg font-semibold">Career direction</h2>
            <div className="mt-4 grid gap-4 sm:grid-cols-2">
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
              <label className="text-sm font-medium sm:col-span-2">
                Skills, separated by commas
                <Input
                  value={data.skills.map((skill) => skill.name).join(',')}
                  maxLength={6000}
                  disabled={disabled}
                  onChange={(event) =>
                    onChange({
                      ...data,
                      skills: event.target.value.split(',').map((name): Skill => ({
                        name,
                        source:
                          data.skills.find(
                            (skill) =>
                              skill.name.trim().toLowerCase() === name.trim().toLowerCase(),
                          )?.source ?? 'self-declared',
                      })),
                    })
                  }
                  className="mt-1 h-11"
                />
              </label>
              <label className="text-sm font-medium">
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
              </label>
              <label className="text-sm font-medium">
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
              </label>
            </div>
          </section>
          <section className={box}>
            <h2 className="text-lg font-semibold">Experience and education</h2>
            <p className="mt-1 text-sm text-white/65">
              Add the entries and facts you want Roleground to draw from. Nothing is generated by
              saving these fields.
            </p>
            <div className="mt-5 flex flex-col gap-4">
              {data.entries.map((entry) => (
                <details key={entry.id} open className="rounded-lg border border-white/10 p-4">
                  <summary className="cursor-pointer text-base font-semibold">
                    {kindLabels[entry.kind]} · {entry.title || 'New entry'}
                  </summary>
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
                        {label}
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
                      End date (YYYY or YYYY-MM)
                      <Input
                        value={entry.end ?? ''}
                        placeholder="2025-03"
                        maxLength={7}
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
              {!data.entries.length && (
                <p className="rounded-lg border border-dashed border-white/15 p-5 text-sm text-white/60">
                  Add your first job, qualification, project or other experience below.
                </p>
              )}
              <div className="flex flex-wrap gap-2">
                <select
                  aria-label="New entry type"
                  value={entryKind}
                  onChange={(event) => setEntryKind(event.target.value as Entry['kind'])}
                  className={`${select} w-auto`}
                  disabled={disabled}
                >
                  {EntryKind.options.map((kind) => (
                    <option key={kind} value={kind}>
                      {kindLabels[kind]}
                    </option>
                  ))}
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
                        { id: crypto.randomUUID(), kind: entryKind, title: '', current: false },
                      ],
                    })
                  }
                >
                  <Plus className="size-4" />
                  Add entry
                </Button>
              </div>
            </div>
          </section>
          <section className={box}>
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
          </section>
        </>
      )}
      <section className={box} id="profile-private">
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
      </section>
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
