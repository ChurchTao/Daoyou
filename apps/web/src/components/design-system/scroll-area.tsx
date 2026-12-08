import { cn } from '@app/lib/cn';
import { ScrollArea as BaseScrollArea } from '@base-ui/react/scroll-area';
import type { ReactNode } from 'react';

export function VerticalScroll({
  children,
  label,
  viewportClassName,
  contentClassName,
  className,
}: {
  children: ReactNode;
  label: string;
  viewportClassName?: string;
  contentClassName?: string;
  className?: string;
}) {
  return (
    <BaseScrollArea.Root className={cn('group/scroll relative', className)}>
      <BaseScrollArea.Viewport
        role="group"
        aria-label={label}
        className={cn(
          'focus-visible:outline-teal [&::-webkit-scrollbar-thumb]:bg-ink/20 [scrollbar-width:thin] [scrollbar-color:var(--color-ink-border)_transparent] overflow-y-auto overscroll-y-contain focus-visible:outline-2 focus-visible:outline-offset-2 [&::-webkit-scrollbar]:w-1 [&::-webkit-scrollbar-button]:hidden [&::-webkit-scrollbar-thumb]:rounded-full [&::-webkit-scrollbar-track]:bg-transparent',
          viewportClassName,
        )}
        onMouseDownCapture={(event) => {
          // A standalone iOS window can otherwise scroll the whole page when a row receives focus.
          if (event.button !== 0) return;
          const control =
            event.target instanceof Element
              ? event.target.closest('button')
              : null;
          if (control instanceof HTMLButtonElement && !control.disabled)
            event.preventDefault();
        }}
      >
        <BaseScrollArea.Content className={contentClassName}>
          {children}
        </BaseScrollArea.Content>
      </BaseScrollArea.Viewport>
      <div
        aria-hidden
        className="from-bgpaper pointer-events-none absolute top-0 right-2 left-0 hidden h-4 bg-linear-to-b to-transparent group-data-overflow-y-start/scroll:block"
      />
      <div
        aria-hidden
        className="from-bgpaper pointer-events-none absolute right-2 bottom-0 left-0 hidden h-4 bg-linear-to-t to-transparent group-data-overflow-y-end/scroll:block"
      />
    </BaseScrollArea.Root>
  );
}

export function HorizontalScroll({
  children,
  ariaLabel,
  className,
  viewportClassName,
  contentClassName,
}: {
  children: ReactNode;
  ariaLabel?: string;
  className?: string;
  viewportClassName?: string;
  contentClassName?: string;
}) {
  return (
    <BaseScrollArea.Root className={cn('min-w-0', className)}>
      <BaseScrollArea.Viewport
        className={cn(
          'min-w-0 [scrollbar-width:thin] [scrollbar-color:var(--color-ink-border)_transparent] overflow-x-auto overscroll-x-contain',
          viewportClassName,
        )}
        aria-label={ariaLabel}
        role={ariaLabel ? 'group' : undefined}
      >
        <BaseScrollArea.Content
          className={cn('flex min-w-max flex-nowrap', contentClassName)}
        >
          {children}
        </BaseScrollArea.Content>
      </BaseScrollArea.Viewport>
    </BaseScrollArea.Root>
  );
}
