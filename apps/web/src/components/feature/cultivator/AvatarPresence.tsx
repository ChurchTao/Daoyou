import { cn } from '@app/lib/cn';
import type { ReactNode } from 'react';

export function AvatarPresence({
  children,
  className,
  online,
}: {
  children: ReactNode;
  className: string;
  online?: boolean;
}) {
  return (
    <span className={cn('relative inline-flex shrink-0', className)}>
      {children}
      {online !== undefined && (
        <span
          aria-hidden="true"
          title={online ? '在线' : '离线'}
          className={cn(
            'border-paper absolute right-0 bottom-0 size-3 rounded-full border-2',
            online ? 'bg-teal' : 'bg-crimson',
          )}
        />
      )}
    </span>
  );
}
