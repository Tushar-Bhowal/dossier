'use client';

import * as React from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ProfileData,
  emptyProfile,
  profileData,
  sanitizeCareerText,
  type Contact,
} from '@roleground/core/profile';
import { redact } from '@roleground/core/resume';
import {
  getProfile,
  saveProfile,
  PROFILE_KEY,
  PROFILE_CHAT_KEY,
  PROFILE_DIRTY_KEY,
} from '@/lib/profile/api';
import { cleanProfile } from '@/lib/profile/draft';
import { extractDocxText } from '@/lib/resume/docxText';
import { extractPdfText } from '@/lib/resume/pdfText';
import { contactFromText } from '@/lib/resume/contact';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useComposerDraft } from './useComposerDraft';

export function ProfileImport({
  onReady,
  disabled,
}: {
  onReady: (text: string) => boolean;
  disabled: boolean;
}) {
  const client = useQueryClient();
  const profile = useQuery({ queryKey: PROFILE_KEY, queryFn: getProfile });
  const importDraft = useComposerDraft();
  const { contact, contactVersion: version } = importDraft;
  const setContact = (contact: Partial<Contact> | null) => importDraft.patch({ contact });
  const setVersion = (contactVersion: number) => importDraft.patch({ contactVersion });
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState('');
  const input = React.useRef<HTMLInputElement>(null);
  const latest = React.useRef({ onReady, disabled });
  const mounted = React.useRef(false);
  React.useEffect(() => {
    latest.current = { onReady, disabled };
  }, [onReady, disabled]);
  React.useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  async function read(file: File) {
    if (file.size > 5 * 1024 * 1024) {
      setError('Choose a PDF or Word file under 5 MB.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const buffer = await file.arrayBuffer();
      const original = file.name.toLowerCase().endsWith('.pdf')
        ? await extractPdfText(new Uint8Array(buffer))
        : file.name.toLowerCase().endsWith('.docx')
          ? await extractDocxText(buffer)
          : '';
      if (!original.trim())
        throw new Error(
          'No readable text found. Use a PDF or .docx file, or describe your experience in the composer.',
        );
      const current = await client.fetchQuery({
        queryKey: PROFILE_KEY,
        queryFn: getProfile,
        staleTime: 0,
      });
      const found = contactFromText(original, redact(original)).contact;
      const safe = sanitizeCareerText(
        original,
        current ?? undefined,
        Object.values(found).filter(
          (value): value is string => typeof value === 'string' && !!value,
        ),
      );
      if (mounted.current && !latest.current.disabled && latest.current.onReady(safe)) {
        setContact(found.name || found.email || found.phone ? found : null);
        setVersion(current?.version ?? 0);
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Unable to read the file.');
    } finally {
      setBusy(false);
      if (input.current) input.current.value = '';
    }
  }
  async function saveContact() {
    if (!contact) return;
    setBusy(true);
    setError('');
    try {
      if (client.getQueryData<boolean>(PROFILE_DIRTY_KEY))
        throw new Error('Save or discard your manual profile draft first.');
      const current = profile.data;
      if ((current?.version ?? 0) !== version)
        throw new Error(
          'Your profile changed since import. Review these details in the manual profile before saving.',
        );
      const base = current ? profileData(current) : emptyProfile(contact.name ?? '');
      const changes = Object.fromEntries(
        Object.entries(contact).filter(
          ([key, value]) => key !== 'links' && typeof value === 'string' && value.trim(),
        ),
      );
      const data = ProfileData.parse(
        cleanProfile({ ...base, contact: { ...base.contact, ...changes } }),
      );
      const saved = await saveProfile(version, data);
      client.setQueryData(PROFILE_KEY, saved);
      void client.invalidateQueries({ queryKey: PROFILE_CHAT_KEY });
      importDraft.patch((latest) => latest.contact === contact ? { contact: null } : {});
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Unable to save contact details.');
      void client.invalidateQueries({ queryKey: PROFILE_KEY });
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="flex flex-col gap-2 text-sm">
      <input
        ref={input}
        type="file"
        accept=".pdf,.docx"
        className="sr-only"
        aria-label="Import resume for profile"
        disabled={disabled || busy}
        onChange={(event) => {
          const file = event.target.files?.[0];
          if (file) void read(file);
        }}
      />
      <Button
        type="button"
        variant="ghost"
        className="h-11 self-start"
        disabled={disabled || busy || profile.isLoading || profile.isError}
        onClick={() => input.current?.click()}
      >
        {busy ? 'Reading…' : 'Import resume into this conversation'}
      </Button>
      <p className="text-xs text-white/60">
        Read locally. Review the career text in the composer before sending. Files are not uploaded;
        automated redaction can miss identifying phrases.
      </p>
      {contact && (
        <details className="rounded-lg border border-white/10 p-3">
          <summary className="min-h-11 cursor-pointer py-3 font-medium">
            Review contact details found in your file
          </summary>
          <p className="mb-3 text-white/60">
            These save directly to your profile, separately from the AI conversation.
          </p>
          {(['name', 'email', 'phone'] as const).map((key) => (
            <label key={key} className="mb-3 block capitalize">
              {key}
              <Input
                className="mt-1 h-11"
                value={contact[key] ?? ''}
                disabled={disabled || busy}
                maxLength={key === 'name' ? 120 : key === 'phone' ? 40 : 254}
                onChange={(event) => setContact({ ...contact, [key]: event.target.value })}
              />
            </label>
          ))}
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              className="h-11"
              disabled={disabled || busy}
              onClick={() => void saveContact()}
            >
              Save reviewed contact details
            </Button>
            <Button
              type="button"
              variant="outline"
              className="h-11"
              disabled={busy}
              onClick={() => setContact(null)}
            >
              Don&apos;t use these details
            </Button>
          </div>
        </details>
      )}
      {error && (
        <p role="alert" className="text-amber-200">
          {error}
        </p>
      )}
    </div>
  );
}
