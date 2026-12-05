'use client';

import * as React from 'react';
import { Composer as ChatComposer } from '@/components/chat/Composer';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { ResumeSourceReview } from './ResumeTaskView';
import { LONG_PASTE, type Assistant } from './useAssistant';
import { useComposerDraft } from './useComposerDraft';

const LANG_KEY = 'roleground.assistant.lang';
const MAX_TEXT = 4000;
const MAX_PASTE = 20_000;

export interface ComposerHandle {
  focus: () => void;
  fill: (text: string) => void;
}

export function Composer({
  assistant,
  placeholder,
  large,
  presentation,
  id,
  ref,
}: {
  assistant: Assistant;
  placeholder: string;
  large?: boolean;
  presentation?: 'workspace';
  id: string;
  ref?: React.Ref<ComposerHandle>;
}) {
  const draft = useComposerDraft(assistant.threadId);
  const { text, attachment } = draft;
  const task = assistant.resume;
  const resumeElsewhere = assistant.resumeElsewhere;
  const attached = task.draft && !task.draft.submission ? task.draft : null;
  const [reviewOpen, setReviewOpen] = React.useState(false);
  const [replacement, setReplacement] = React.useState<{ taskId: string; file?: File } | null>(
    null,
  );
  const [lang, setLang] = React.useState(() => {
    try {
      return localStorage.getItem(LANG_KEY) ?? 'en-IN';
    } catch {
      return 'en-IN';
    }
  });
  const area = React.useRef<HTMLTextAreaElement>(null);
  const setText = (value: string) => draft.patch({ text: value });

  React.useImperativeHandle(ref, () => ({
    focus: () => area.current?.focus(),
    fill: (value) => {
      setText(value);
      requestAnimationFrame(() => {
        area.current?.focus();
        area.current?.setSelectionRange(value.length, value.length);
      });
    },
  }));

  const canSend =
    !assistant.blocked &&
    (attached
      ? attached.phase === 'attached' && text.length <= MAX_TEXT
      : text.length <= MAX_TEXT && !!(text.trim() || attachment));

  function send() {
    if (!canSend) return;
    const ok = assistant.submit(
      attached
        ? { kind: 'resume', taskId: attached.id, text }
        : { kind: 'text', text, pastedText: attachment ?? undefined },
    );
    if (!ok) return;
    draft.patch({ text: '', ...(attached ? {} : { attachment: null }) });
    requestAnimationFrame(() => area.current?.focus());
  }

  function pick(file: File) {
    const current = task.current();
    if (current) setReplacement({ taskId: current.id, file });
    else void task.read(file);
  }

  return (
    <>
      <ChatComposer
        id={id}
        variant={large ? 'hero' : 'docked'}
        presentation={presentation}
        textareaRef={area}
        value={text}
        onChange={setText}
        onSubmit={send}
        canSubmit={canSend}
        busy={assistant.busy}
        placeholder={
          attached
            ? 'What would you like to update?'
            : attachment
              ? 'Add a note, or just send'
              : placeholder
        }
        maxLength={MAX_TEXT}
        lang={lang}
        onLangChange={(code) => {
          setLang(code);
          try {
            localStorage.setItem(LANG_KEY, code);
          } catch {
            /* Storage can be disabled. */
          }
        }}
        onDictation={(phrase) =>
          draft.patch((previous) => ({
            text: `${previous.text.trimEnd()} ${phrase}`.trimStart().slice(0, MAX_TEXT),
          }))
        }
        onPaste={(event) => {
          if (attached) return;
          const pasted = event.clipboardData.getData('text');
          if (pasted.length <= LONG_PASTE) return;
          event.preventDefault();
          draft.patch({ attachment: pasted.slice(0, MAX_PASTE) });
        }}
        attachment={
          attached
            ? {
                name: attached.fileName,
                status: attached.error ? 'unreadable' : attached.busy ? 'reading' : 'ready',
                description:
                  attached.error ||
                  attached.busy ||
                  'File stays on this device. Sending shares filtered career text for analysis.',
              }
            : attachment
              ? {
                  name: `Pasted text · ${attachment.length.toLocaleString('en-US')} characters`,
                  status: 'ready',
                  description: 'Review any suggested updates before applying them.',
                }
              : null
        }
        attachmentDetails={
          attached?.blocks.length ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="ml-1"
              onClick={() => setReviewOpen(true)}
            >
              Review text
            </Button>
          ) : null
        }
        acceptDrop
        onPickFile={assistant.canAttachResume ? pick : undefined}
        onRemoveAttachment={() =>
          attached ? setReplacement({ taskId: attached.id }) : draft.patch({ attachment: null })
        }
      />
      {resumeElsewhere && (
        <div className="mt-1 flex items-center gap-1 text-xs text-white/65">
          You have a resume draft in another chat.
          <Button
            type="button"
            variant="ghost"
            size="xs"
            className="text-[#ff936f]"
            onClick={() => assistant.selectThread(resumeElsewhere.threadId)}
          >
            Open draft
          </Button>
        </div>
      )}
      <Dialog open={reviewOpen && !!attached} onOpenChange={setReviewOpen}>
        <DialogContent
          className="max-h-[85dvh] overflow-y-auto sm:max-w-xl"
          aria-describedby={undefined}
        >
          <DialogHeader>
            <DialogTitle>Review resume text</DialogTitle>
          </DialogHeader>
          {attached && <ResumeSourceReview task={task} draft={attached} />}
        </DialogContent>
      </Dialog>
      <ConfirmDialog
        open={!!replacement}
        onOpenChange={(open) => {
          if (!open) setReplacement(null);
        }}
        title="Discard this resume draft?"
        description="The session’s resume text and any unsaved corrections will be removed."
        confirmLabel={replacement?.file ? 'Discard and attach' : 'Discard resume'}
        onConfirm={() => {
          if (!replacement || task.current()?.id !== replacement.taskId || !task.discard()) return;
          if (replacement.file) void task.read(replacement.file);
        }}
      />
    </>
  );
}
