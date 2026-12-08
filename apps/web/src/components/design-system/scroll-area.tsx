import { cn } from '@app/lib/cn';
import { ScrollArea as BaseScrollArea } from '@base-ui/react/scroll-area';
import { useRef, type ReactNode } from 'react';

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
  edgeClassName,
  edgeVerticalClassName = 'top-1/2 -translate-y-1/2',
  showStartHint = true,
  scrollButtons = false,
}: {
  children: ReactNode;
  ariaLabel?: string;
  className?: string;
  viewportClassName?: string;
  contentClassName?: string;
  edgeClassName?: string;
  edgeVerticalClassName?: string;
  showStartHint?: boolean;
  scrollButtons?: boolean;
}) {
  const viewport = useRef<HTMLDivElement>(null);
  const scroll = (direction: number) => {
    const element = viewport.current;
    if (!element) return;
    element.scrollBy({
      left: direction * Math.max(120, Math.floor(element.clientWidth * 0.45)),
      behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches
        ? 'instant'
        : 'smooth',
    });
  };
  const edge = cn(
    'bg-bgpaper/90 text-ink-secondary absolute hidden w-4 place-items-center text-sm',
    edgeVerticalClassName,
    edgeClassName,
  );
  return (
    <BaseScrollArea.Root
      className={cn('group/scroll relative min-w-0 overflow-hidden', className)}
    >
      <BaseScrollArea.Viewport
        ref={viewport}
        className={cn(
          'no-scrollbar min-w-0 touch-pan-x overflow-x-auto overscroll-x-contain',
          viewportClassName,
        )}
        aria-label={ariaLabel}
      >
        <BaseScrollArea.Content
          className={cn('flex min-w-max flex-nowrap', contentClassName)}
        >
          {children}
        </BaseScrollArea.Content>
      </BaseScrollArea.Viewport>
      {showStartHint &&
        (scrollButtons ? (
          <button
            type="button"
            aria-label="向左滚动选项"
            onClick={() => scroll(-1)}
            className={cn(
              edge,
              'left-0 z-10 min-h-8 cursor-pointer group-data-overflow-x-start/scroll:grid',
            )}
          >
            ‹
          </button>
        ) : (
          <span
            aria-hidden
            className={cn(
              edge,
              'pointer-events-none left-0 group-data-overflow-x-start/scroll:grid',
            )}
          >
            ‹
          </span>
        ))}
      {scrollButtons ? (
        <button
          type="button"
          aria-label="向右滚动选项"
          onClick={() => scroll(1)}
          className={cn(
            edge,
            'right-0 z-10 min-h-8 cursor-pointer group-data-overflow-x-end/scroll:grid',
          )}
        >
          ›
        </button>
      ) : (
        <span
          aria-hidden
          className={cn(
            edge,
            'pointer-events-none right-0 group-data-overflow-x-end/scroll:grid',
          )}
        >
          ›
        </span>
      )}
    </BaseScrollArea.Root>
  );
}
