import { AlertCircle, FileText, LoaderCircle, X } from 'lucide-react';
import { cn } from '@/lib/utils';

export interface ChatAttachment {
  name: string;
  status: 'reading' | 'ready' | 'unreadable';
  description: string;
}

export function AttachmentChip({
  attachment,
  onRemove,
}: {
  attachment: ChatAttachment;
  onRemove?: () => void;
}) {
  const unreadable = attachment.status === 'unreadable';
  return (
    <div
      className={cn(
        'mx-1 mt-1 mb-2 flex items-start gap-3 rounded-lg border p-3',
        unreadable ? 'border-amber-500/30 bg-amber-500/10' : 'border-white/10 bg-white/[0.04]',
      )}
    >
      <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-[#dc3019] text-white">
        <FileText className="size-[18px]" aria-hidden />
      </span>
      <div className="min-w-0 flex-1">
        <p className="break-all text-sm font-semibold text-white">{attachment.name}</p>
        <p
          className={cn(
            'mt-0.5 flex items-center gap-1.5 text-[13px] font-medium',
            unreadable ? 'text-amber-200' : 'text-white/60',
          )}
          role={unreadable ? 'alert' : 'status'}
        >
          {attachment.status === 'reading' && (
            <LoaderCircle className="size-3.5 motion-safe:animate-spin" aria-hidden />
          )}
          {unreadable && <AlertCircle className="size-3.5 shrink-0" aria-hidden />}
          {attachment.description}
        </p>
      </div>
      {onRemove && (
        <button
          type="button"
          onClick={onRemove}
          aria-label={`Remove ${attachment.name}`}
          className="flex size-7 shrink-0 items-center justify-center rounded-md text-white/55 hover:bg-white/10 hover:text-white"
        >
          <X className="size-4" />
        </button>
      )}
    </div>
  );
}
