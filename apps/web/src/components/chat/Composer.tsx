'use client';

import * as React from 'react';
import { ArrowUp, LoaderCircle, Paperclip } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { DictationButton, DictationLanguageSelect } from './DictationControls';
import { AttachmentChip, type ChatAttachment } from './AttachmentChip';

function isTouch(): boolean {
  return typeof window !== 'undefined' && window.matchMedia('(pointer: coarse)').matches;
}

export function Composer({
  variant,
  presentation,
  value,
  onChange,
  onSubmit,
  canSubmit,
  busy = false,
  placeholder,
  lang,
  onLangChange,
  id,
  maxLength,
  textareaRef,
  onPaste,
  onDictation,
  forceUnsupported,
  actions,
  attachmentDetails,
  attachment,
  onPickFile,
  acceptDrop = false,
  onRemoveAttachment,
}: {
  variant: 'hero' | 'docked';
  presentation?: 'workspace';
  value: string;
  onChange: (value: string) => void;
  onSubmit: () => void;
  canSubmit: boolean;
  busy?: boolean;
  placeholder: string;
  lang: string;
  onLangChange: (code: string) => void;
  id: string;
  maxLength: number;
  textareaRef?: React.Ref<HTMLTextAreaElement>;
  onPaste?: React.ClipboardEventHandler<HTMLTextAreaElement>;
  onDictation?: (text: string) => void;
  forceUnsupported?: boolean;
  actions?: React.ReactNode;
  attachmentDetails?: React.ReactNode;
  attachment?: ChatAttachment | null;
  onPickFile?: (file: File) => void;
  acceptDrop?: boolean;
  onRemoveAttachment?: () => void;
}) {
  const fileInput = React.useRef<HTMLInputElement>(null);
  const hero = variant === 'hero';
  const workspace = presentation === 'workspace';

  const textarea = (
    <>
      <label htmlFor={id} className="sr-only">
        {placeholder}
      </label>
      <textarea
        id={id}
        ref={textareaRef}
        onPaste={onPaste}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          // Enter sends on desktop; IME composition (typing Hindi or Bengali) and phones keep Enter as a newline.
          if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing && !isTouch()) {
            e.preventDefault();
            if (canSubmit && !busy) onSubmit();
          }
        }}
        placeholder={placeholder}
        rows={hero ? (workspace ? 2 : 3) : 1}
        maxLength={maxLength}
        className={cn(
          'field-sizing-content block w-full resize-none bg-transparent text-base leading-relaxed text-white outline-none placeholder:text-white/40',
          hero ? 'min-h-[96px] max-h-64 px-3 pt-2.5 pb-1' : 'min-h-10 max-h-40 px-2.5 py-2',
          workspace && 'px-2.5 pt-2.5 pb-2 placeholder:text-white/55 sm:px-3.5',
          workspace && hero && 'min-h-16 sm:min-h-[78px]',
        )}
      />
    </>
  );

  const voiceAndSend = (
    <div className="flex shrink-0 items-center gap-0.5">
      <DictationLanguageSelect compact value={lang} onChange={onLangChange} />
      <DictationButton
        compact
        lang={lang}
        forceUnsupported={forceUnsupported}
        onText={
          onDictation ??
          ((t) => onChange(`${value.trimEnd()} ${t}`.trimStart().slice(0, maxLength)))
        }
      />
      <Button
        type="submit"
        size="icon"
        disabled={!canSubmit || busy}
        aria-label="Send"
        className={cn(
          'ml-1 disabled:bg-white/[0.08] disabled:text-white/45 disabled:shadow-none',
          workspace && 'size-10 rounded-[0.65rem] disabled:opacity-100',
        )}
      >
        {busy ? (
          <LoaderCircle className="size-[18px] motion-safe:animate-spin" />
        ) : (
          <ArrowUp className="size-[18px]" strokeWidth={2.5} />
        )}
      </Button>
    </div>
  );

  const picker = onPickFile && (
    <>
      <input
        ref={fileInput}
        type="file"
        accept="application/pdf,.pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,.docx"
        className="sr-only"
        aria-label="Choose a resume file"
        tabIndex={-1}
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) onPickFile(file);
          e.target.value = '';
        }}
      />
      <Button
        type="button"
        variant="ghost"
        size={workspace ? 'sm' : 'icon'}
        onClick={() => fileInput.current?.click()}
        aria-label={
          workspace ? 'Attach resume (PDF or Word)' : 'Attach your current resume (PDF or Word)'
        }
        title="Attach your current resume (PDF or Word)"
        className={cn(
          'shrink-0 text-white/70',
          workspace &&
            'h-9 gap-1.5 rounded-lg border border-white/10 bg-white/[0.04] px-2.5 text-white/85 hover:bg-white/[0.08]',
        )}
      >
        <Paperclip className={workspace ? 'size-4' : 'size-[18px]'} aria-hidden />
        {workspace && (
          <>
            <span className="min-[360px]:hidden">Attach</span>
            <span className="hidden min-[360px]:inline">Attach resume</span>
          </>
        )}
      </Button>
    </>
  );

  return (
    <form
      onDragOver={(event) => {
        if (!acceptDrop || !onPickFile || !event.dataTransfer.types.includes('Files')) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = 'copy';
      }}
      onDrop={(event) => {
        const file = event.dataTransfer.files[0];
        if (!acceptDrop || !onPickFile || !file) return;
        event.preventDefault();
        event.stopPropagation();
        onPickFile(file);
      }}
      onSubmit={(e) => {
        e.preventDefault();
        if (canSubmit && !busy) onSubmit();
      }}
      className={cn(
        'rounded-lg border border-white/[0.1] bg-[#151515] transition-[border-color,box-shadow] focus-within:border-white/20',
        workspace
          ? cn(
              'rounded-xl border-white/15 bg-[linear-gradient(155deg,#1d1a19,#161515_70%)] p-1.5 shadow-[inset_0_1px_0_rgba(255,255,255,0.07),0_14px_42px_-22px_rgba(0,0,0,0.95)] focus-within:border-primary/50 sm:p-2.5',
              hero &&
                'shadow-[inset_0_1px_0_rgba(255,255,255,0.08),0_12px_52px_-24px_rgba(251,65,40,0.36)] focus-within:shadow-[inset_0_1px_0_rgba(255,255,255,0.08),0_0_0_3px_rgba(251,65,40,0.09),0_12px_52px_-24px_rgba(251,65,40,0.46)]',
            )
          : hero
            ? 'p-2.5 shadow-[inset_0_1px_0_rgba(255,255,255,0.06),0_0_0_6px_rgba(255,255,255,0.02),0_40px_100px_-40px_rgba(251,65,40,0.45)] focus-within:shadow-[inset_0_1px_0_rgba(255,255,255,0.06),0_0_0_6px_rgba(251,65,40,0.08),0_40px_100px_-40px_rgba(251,65,40,0.55)]'
            : 'p-1.5 shadow-[inset_0_1px_0_rgba(255,255,255,0.05),0_20px_50px_-20px_rgba(0,0,0,0.9)]',
      )}
    >
      {attachment && <AttachmentChip attachment={attachment} onRemove={onRemoveAttachment} />}

      {attachmentDetails}
      {hero || workspace ? (
        <>
          {textarea}
          <div
            className={cn(
              'mt-1 flex items-center gap-1',
              workspace && 'justify-between border-t border-white/[0.07] px-1 pt-1.5 sm:px-1.5',
            )}
          >
            {picker}
            {actions}
            <div className="ml-auto">{voiceAndSend}</div>
          </div>
        </>
      ) : (
        <div className="flex items-end gap-1">
          {picker}
          {actions}
          <div className="min-w-0 flex-1">{textarea}</div>
          <div className="pb-0.5">{voiceAndSend}</div>
        </div>
      )}
    </form>
  );
}
