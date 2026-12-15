import { cn } from '@app/lib/cn';
import { ScrollArea as BaseScrollArea } from '@base-ui/react/scroll-area';
import type { ComponentPropsWithRef, ReactNode } from 'react';

function Scrollbar({
  orientation,
}: {
  orientation: 'vertical' | 'horizontal';
}) {
  const vertical = orientation === 'vertical';
  return (
    <BaseScrollArea.Scrollbar
      orientation={orientation}
      className={cn(
        'z-10 opacity-40 transition-opacity data-hovering:opacity-75 data-scrolling:opacity-100 pointer-coarse:pointer-events-none',
        vertical ? 'w-2 px-0.5' : 'h-2 py-0.5',
      )}
    >
      <BaseScrollArea.Thumb
        className={cn('bg-ink/50 rounded-full', vertical ? 'w-full' : 'h-full')}
      />
    </BaseScrollArea.Scrollbar>
  );
}

/** 引用和滚动事件绑定到实际滚动的 Viewport，供列表恢复位置与焦点。 */
export function VerticalScroll({
  children,
  label,
  edgeFade = true,
  viewportClassName,
  contentClassName,
  className,
  ...viewportProps
}: {
  children: ReactNode;
  label: string;
  edgeFade?: boolean;
  viewportClassName?: string;
  contentClassName?: string;
  className?: string;
} & Pick<
  ComponentPropsWithRef<'div'>,
  'ref' | 'role' | 'tabIndex' | 'onScroll' | 'aria-busy' | 'aria-live'
>) {
  return (
    <BaseScrollArea.Root
      className={cn('relative flex min-h-0 min-w-0 flex-col', className)}
    >
      <BaseScrollArea.Viewport
        role="group"
        {...viewportProps}
        data-scroll-viewport=""
        aria-label={label}
        style={{ overflowX: 'hidden', overflowY: 'auto' }}
        className={cn(
          'focus-visible:outline-teal min-h-0 flex-auto focus-visible:outline-2 focus-visible:outline-offset-2 data-has-overflow-y:overscroll-y-contain',
          viewportClassName,
        )}
        onMouseDownCapture={(event) => {
          // A standalone iOS window can otherwise scroll the whole page when a row receives focus.
          if (
            event.button !== 0 ||
            !window.matchMedia('(display-mode: standalone)').matches
          )
            return;
          const control =
            event.target instanceof Element
              ? event.target.closest('button')
              : null;
          if (control instanceof HTMLButtonElement && !control.disabled)
            event.preventDefault();
        }}
      >
        <BaseScrollArea.Content
          style={{ minWidth: 0 }}
          className={contentClassName}
        >
          {children}
        </BaseScrollArea.Content>
      </BaseScrollArea.Viewport>
      {edgeFade && (
        <>
          <div
            aria-hidden
            className="from-bgpaper pointer-events-none absolute top-0 right-2 left-0 hidden h-4 bg-linear-to-b to-transparent [[data-overflow-y-start]>&]:block"
          />
          <div
            aria-hidden
            className="from-bgpaper pointer-events-none absolute right-2 bottom-0 left-0 hidden h-4 bg-linear-to-t to-transparent [[data-overflow-y-end]>&]:block"
          />
        </>
      )}
      <Scrollbar orientation="vertical" />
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
          'min-w-0 data-has-overflow-x:overscroll-x-contain',
          viewportClassName,
        )}
        style={{ overflowX: 'auto', overflowY: 'hidden' }}
        aria-label={ariaLabel}
        role={ariaLabel ? 'group' : undefined}
      >
        <BaseScrollArea.Content
          className={cn('flex min-w-max flex-nowrap', contentClassName)}
        >
          {children}
        </BaseScrollArea.Content>
      </BaseScrollArea.Viewport>
      <Scrollbar orientation="horizontal" />
    </BaseScrollArea.Root>
  );
}
