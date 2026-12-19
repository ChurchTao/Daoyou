import { PaperSurface } from '@app/components/design-system/paper-surface';
import type { ReactNode } from 'react';

export type GameConnectionNoticeProps = {
  label: string;
  role?: 'status' | 'alert';
  action?: ReactNode;
  children: ReactNode;
};

export function GameConnectionNoticeStack({
  children,
}: {
  children: ReactNode;
}) {
  return (
    <div className="pointer-events-none fixed inset-x-4 top-[calc(var(--app-safe-top,0px)+0.75rem)] z-[60] mx-auto flex max-w-md flex-col gap-2">
      {children}
    </div>
  );
}

export function GameConnectionNotice({
  label,
  role = 'status',
  action,
  children,
}: GameConnectionNoticeProps) {
  return (
    <PaperSurface
      as="aside"
      role={role}
      aria-live="polite"
      aria-label={label}
      className="border-ink-border pointer-events-auto flex flex-wrap items-center gap-3 rounded-lg border px-4 py-3 text-sm shadow-lg"
    >
      <p className="min-w-0 flex-1">{children}</p>
      {action ? <div className="shrink-0">{action}</div> : null}
    </PaperSurface>
  );
}
