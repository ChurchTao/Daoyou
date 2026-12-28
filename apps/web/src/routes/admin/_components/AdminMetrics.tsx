import type { ReactNode } from 'react';

export function AdminMetrics({
  label,
  children,
  className,
}: {
  label: string;
  children: ReactNode;
  className: string;
}) {
  return (
    <dl
      aria-label={label}
      className={`border-ink/15 bg-paper-2 grid gap-x-4 gap-y-5 rounded-lg border p-4 sm:p-5 ${className}`}
    >
      {children}
    </dl>
  );
}

export function AdminMetric({
  label,
  children,
  hint,
}: {
  label: string;
  children: ReactNode;
  hint?: ReactNode;
}) {
  return (
    <div className="min-w-0 wrap-anywhere">
      <dt className="text-ink-secondary text-sm">{label}</dt>
      <dd className="mt-1">
        <div className="text-xl font-semibold tracking-tight sm:text-2xl">
          {children}
        </div>
        {hint && (
          <div className="text-ink-secondary mt-1 text-xs leading-5">
            {hint}
          </div>
        )}
      </dd>
    </div>
  );
}
