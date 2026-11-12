'use client';

import * as React from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ProfileData,
  PRIVATE_TOPIC,
  profileData,
  sanitizeCareerText,
  type CareerProfile,
  type Contact,
} from '@roleground/core/profile';
import { redact } from '@roleground/core/resume';
import { FileUp, LoaderCircle, MessageSquare, Send } from 'lucide-react';
import {
  applyProfileProposal,
  cancelProfileProposal,
  getProfileChat,
  PROFILE_CHAT_KEY,
  PROFILE_KEY,
  saveProfile,
  sendProfileMessage,
} from '@/lib/profile/api';
import { extractDocxText } from '@/lib/resume/docxText';
import { extractPdfText } from '@/lib/resume/pdfText';
import { contactFromText } from '@/lib/resume/contact';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { Skeleton } from '@/components/ui/skeleton';
import { ChangesCard } from './ChangesCard';
import { cleanProfile } from '@/lib/profile/draft';
import { ProfileEditor } from './ProfileEditor';
import { SavedAnswers } from './SavedAnswers';

export function ProfileChat({
  profile,
  blocked,
  onImportedContact,
}: {
  profile: CareerProfile;
  blocked: boolean;
  onImportedContact: (contact: Partial<Contact>) => void;
}) {
  const client = useQueryClient();
  const history = useQuery({
    queryKey: PROFILE_CHAT_KEY,
    queryFn: getProfileChat,
    refetchOnWindowFocus: true,
  });
  const [text, setText] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const [reading, setReading] = React.useState(false);
  const [error, setError] = React.useState('');
  const [privateOpen, setPrivateOpen] = React.useState(false);
  const [privateDraft, setPrivateDraft] = React.useState<ProfileData>(() => profileData(profile));
  const [privateDirty, setPrivateDirty] = React.useState(false);
  const [privateBaseVersion, setPrivateBaseVersion] = React.useState(profile.version);
  const [foundContact, setFoundContact] = React.useState<Partial<Contact> | null>(null);
  const [imported, setImported] = React.useState(false);
  const fileInput = React.useRef<HTMLInputElement>(null);
  const [seenVersion, setSeenVersion] = React.useState(profile.version);
  if (seenVersion !== profile.version) {
    setSeenVersion(profile.version);
    if (!privateDirty) {
      setPrivateDraft(profileData(profile));
      setPrivateBaseVersion(profile.version);
    }
  }
  React.useEffect(() => {
    if (!text.trim() && !privateDirty) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [text, privateDirty]);

  async function send() {
    if (!text.trim() || text.length > 20_000 || busy || blocked || privateDirty) return;
    const redaction = redact(text);
    const safeText = sanitizeCareerText(text, profile);
    if (
      PRIVATE_TOPIC.test(text) ||
      !safeText ||
      redaction.items.some((item) => item.kind === 'email' || item.kind === 'phone')
    ) {
      const found = contactFromText('', redaction).contact;
      setPrivateDraft({
        ...profileData(profile),
        contact: {
          ...profile.contact,
          ...(found.email ? { email: found.email } : {}),
          ...(found.phone ? { phone: found.phone } : {}),
        },
      });
      setPrivateBaseVersion(profile.version);
      setPrivateDirty(!!(found.email || found.phone));
      setPrivateOpen(true);
      setError(
        'Use the private input cards below for those details. Your message has not been sent to the AI.',
      );
      return;
    }
    setBusy(true);
    setError('');
    try {
      const result = await sendProfileMessage(safeText, profile.version);
      client.setQueryData(PROFILE_CHAT_KEY, { turns: result.turns, pending: result.pending });
      if (result.privateInput) {
        setPrivateDraft(profileData(profile));
        setPrivateBaseVersion(profile.version);
        setPrivateOpen(true);
      }
      setText('');
      setImported(false);
      setFoundContact(null);
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : 'Unable to prepare that change. Your text is still here.',
      );
    } finally {
      setBusy(false);
    }
  }

  async function importFile(file: File) {
    if (file.size > 5 * 1024 * 1024) {
      setError('Choose a PDF or Word file under 5 MB.');
      return;
    }
    setReading(true);
    setError('');
    try {
      const buffer = await file.arrayBuffer();
      const name = file.name.toLowerCase();
      const original = name.endsWith('.pdf')
        ? await extractPdfText(new Uint8Array(buffer))
        : name.endsWith('.docx')
          ? await extractDocxText(buffer)
          : '';
      if (!original.trim()) {
        setError(
          name.endsWith('.doc')
            ? 'Save the file as .docx or PDF first.'
            : 'No readable text was found. Describe yourself or enter the details manually.',
        );
        return;
      }
      const redaction = redact(original);
      const found = contactFromText(original, redaction).contact;
      setFoundContact(
        Object.values(found).some((value) => typeof value === 'string' && value) ? found : null,
      );
      setText(
        sanitizeCareerText(
          original,
          profile,
          Object.values(found).filter((value): value is string => typeof value === 'string'),
        ),
      );
      setImported(true);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Unable to read that file.');
    } finally {
      setReading(false);
      if (fileInput.current) fileInput.current.value = '';
    }
  }

  async function apply() {
    const pending = history.data?.pending;
    if (!pending || blocked) return;
    setBusy(true);
    setError('');
    try {
      const saved = await applyProfileProposal(pending.id, profile.version);
      client.setQueryData(PROFILE_KEY, saved);
      await client.invalidateQueries({ queryKey: PROFILE_CHAT_KEY });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Unable to save those changes.');
      void client.invalidateQueries({ queryKey: PROFILE_KEY });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-5">
      <div className="rounded-lg border border-white/10 bg-[#111111] p-5">
        <h2 className="flex items-center gap-2 text-xl font-semibold">
          <MessageSquare className="size-5 text-[#ff7a5c]" aria-hidden />
          Build and update your profile
        </h2>
        <p className="mt-2 text-sm leading-relaxed text-white/65">
          Describe your experience, import a resume, or tell me what changed. I propose changes for
          you to review. Contact details and private application answers use the direct input cards
          below.
        </p>
        <div className="mt-4 flex flex-wrap gap-2">
          {['Add my work experience', 'Update my skills', 'Add a project'].map((starter) => (
            <Button
              key={starter}
              variant="outline"
              className="h-11"
              disabled={busy || !!text.trim() || reading}
              onClick={() => setText(starter)}
            >
              {starter}
            </Button>
          ))}
          <Button variant="ghost" className="h-11" onClick={() => setPrivateOpen((open) => !open)}>
            {privateOpen ? 'Hide private input cards' : 'Contact and private answers'}
          </Button>
        </div>
      </div>
      {blocked && (
        <p
          role="alert"
          className="rounded-lg border border-amber-400/25 p-4 text-sm text-amber-100"
        >
          Save or discard your manual draft before requesting or applying chat changes.
        </p>
      )}
      {history.isLoading ? (
        <Skeleton className="h-32" />
      ) : history.isError ? (
        <div role="alert">
          <p>Could not load your profile conversation.</p>
          <Button variant="outline" className="mt-2 h-11" onClick={() => void history.refetch()}>
            Retry
          </Button>
        </div>
      ) : (
        <div className="flex flex-col gap-3" aria-live="polite">
          {history.data?.turns.map((turn, i) => (
            <div
              key={`${turn.createdAt}-${i}`}
              className={`rounded-lg border p-4 ${turn.role === 'user' ? 'ml-5 border-white/10 bg-white/[0.04]' : 'mr-5 border-white/[0.06] bg-[#111111]'}`}
            >
              <p className="text-xs font-semibold text-white/50">
                {turn.role === 'user' ? 'You' : 'Roleground'}
              </p>
              <p className="mt-1 whitespace-pre-wrap break-words text-[15px] leading-relaxed">
                {turn.text}
              </p>
            </div>
          ))}
        </div>
      )}
      {history.data?.pending && (
        <ChangesCard
          current={profile}
          proposal={history.data.pending}
          busy={busy}
          blocked={blocked || privateDirty}
          onApply={() => void apply()}
          onCancel={() => {
            const pending = history.data?.pending;
            if (!pending) return;
            setBusy(true);
            setError('');
            void cancelProfileProposal(pending.id)
              .then(() => client.invalidateQueries({ queryKey: PROFILE_CHAT_KEY }))
              .catch((cause: unknown) =>
                setError(cause instanceof Error ? cause.message : 'Unable to cancel.'),
              )
              .finally(() => setBusy(false));
          }}
        />
      )}
      <section
        hidden={!privateOpen}
        className={
          privateOpen ? 'flex flex-col gap-4 rounded-lg border border-white/10 p-4' : 'hidden'
        }
      >
        <h3 className="text-lg font-semibold">Private input cards</h3>
        <p className="text-sm text-white/65">
          These forms save directly. Their values are not sent to the AI.
        </p>
        <details>
          <summary className="min-h-11 cursor-pointer py-3 font-medium">
            Contact, address and personal details
          </summary>
          <div className="flex flex-col gap-4">
            <ProfileEditor
              privateOnly
              data={privateDraft}
              onChange={(data) => {
                setPrivateDraft(data);
                setPrivateDirty(true);
              }}
              disabled={busy || blocked}
            />
            <Button
              className="h-11 self-start"
              disabled={!privateDirty || busy || blocked || privateBaseVersion !== profile.version}
              onClick={async () => {
                setError('');
                const parsed = ProfileData.safeParse(cleanProfile(privateDraft));
                if (!parsed.success) {
                  setError(parsed.error.issues[0]?.message ?? 'Check your details.');
                  return;
                }
                setBusy(true);
                try {
                  const saved = await saveProfile(privateBaseVersion, parsed.data);
                  client.setQueryData(PROFILE_KEY, saved);
                  setPrivateBaseVersion(saved.version);
                  setPrivateDirty(false);
                  void client.invalidateQueries({ queryKey: PROFILE_CHAT_KEY });
                } catch (cause) {
                  void client.invalidateQueries({ queryKey: PROFILE_KEY });
                  setError(cause instanceof Error ? cause.message : 'Unable to save your details.');
                } finally {
                  setBusy(false);
                }
              }}
            >
              Save private details
            </Button>
            {privateDirty && privateBaseVersion !== profile.version && (
              <p role="alert" className="text-sm text-amber-200">
                Your profile changed elsewhere. Copy your edits, discard this draft, then edit the
                current profile.
              </p>
            )}
            {privateDirty && (
              <Button
                variant="ghost"
                className="h-11 self-start"
                disabled={busy}
                onClick={() => {
                  setPrivateDraft(profileData(profile));
                  setPrivateBaseVersion(profile.version);
                  setPrivateDirty(false);
                }}
              >
                Discard private draft
              </Button>
            )}
          </div>
        </details>
        <details>
          <summary className="min-h-11 cursor-pointer py-3 font-medium">
            Salary, visa, notice period and other saved answers
          </summary>
          <SavedAnswers />
        </details>
      </section>
      {foundContact && (
        <div className="rounded-lg border border-white/10 p-4 text-sm">
          <p className="font-semibold">Contact details found in your file</p>
          <p className="mt-1 break-words text-white/65">
            {[foundContact.name, foundContact.email, foundContact.phone]
              .filter(Boolean)
              .join(' · ')}
          </p>
          <Button
            variant="outline"
            className="mt-3 h-11"
            disabled={busy || blocked}
            onClick={() => onImportedContact(foundContact)}
          >
            Review these in the manual editor
          </Button>
        </div>
      )}
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void send();
        }}
        className="flex flex-col gap-3 rounded-lg border border-white/15 bg-[#111111] p-4"
      >
        {imported && (
          <p className="text-sm font-medium text-amber-100">
            Review the extracted career text and remove any private information before sending. The
            original file stays in your browser.
          </p>
        )}
        <label className="text-sm font-medium" htmlFor="profile-message">
          {imported ? 'Career text to send' : 'Tell me about yourself or a change'}
        </label>
        <Textarea
          id="profile-message"
          value={text}
          onChange={(event) => setText(event.target.value)}
          maxLength={20_000}
          disabled={busy || reading}
          rows={6}
          placeholder="I worked as a backend engineer at… Here is what I did…"
        />
        <div className="flex flex-wrap items-center justify-between gap-3">
          <input
            ref={fileInput}
            type="file"
            accept=".pdf,.docx"
            className="hidden"
            aria-label="Import resume text"
            onChange={(event) => {
              const file = event.target.files?.[0];
              if (file) void importFile(file);
            }}
          />
          <Button
            type="button"
            variant="outline"
            className="h-11"
            disabled={reading || busy || !!text.trim()}
            onClick={() => fileInput.current?.click()}
          >
            {reading ? (
              <LoaderCircle className="size-4 animate-spin" />
            ) : (
              <FileUp className="size-4" />
            )}
            Import PDF or Word
          </Button>
          <span className="text-xs font-medium text-white/50">
            {text.length.toLocaleString()} / 20,000
          </span>
          <Button
            type="submit"
            className="h-11"
            disabled={
              !text.trim() || text.length > 20_000 || busy || reading || blocked || privateDirty
            }
          >
            {busy ? <LoaderCircle className="size-4 animate-spin" /> : <Send className="size-4" />}
            {busy ? 'Preparing…' : 'Propose changes'}
          </Button>
        </div>
      </form>
      {error && (
        <p
          role="alert"
          className="rounded-lg border border-amber-400/30 bg-amber-400/5 p-4 text-sm text-amber-100"
        >
          {error}
        </p>
      )}
    </div>
  );
}
