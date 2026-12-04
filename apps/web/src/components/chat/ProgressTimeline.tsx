import { Check, Circle, LoaderCircle } from 'lucide-react';

export function ProgressTimeline({
  steps,
}: {
  steps: { label: string; state: 'done' | 'active' | 'pending' | 'partial' }[];
}) {
  return (
    <ol className="space-y-2 text-sm" role="status" aria-label="Resume progress">
      {steps.map(({ label, state }) => (
        <li key={label} className="flex items-center gap-2">
          {state === 'done' ? (
            <Check className="size-4 text-emerald-400" aria-hidden />
          ) : state === 'active' ? (
            <LoaderCircle className="size-4 text-primary motion-safe:animate-spin" aria-hidden />
          ) : (
            <Circle className="size-3.5 text-white/45" aria-hidden />
          )}
          <span className="sr-only">
            {state === 'done'
              ? 'Complete: '
              : state === 'active'
                ? 'In progress: '
                : state === 'pending'
                  ? 'Pending: '
                  : 'Incomplete: '}
          </span>
          {label}
        </li>
      ))}
    </ol>
  );
}
