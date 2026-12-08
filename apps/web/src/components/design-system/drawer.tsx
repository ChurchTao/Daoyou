import { Drawer as BaseDrawer } from '@base-ui/react/drawer';
import { PaperSurface } from '@app/components/ui/PaperSurface';
import { cn } from '@app/lib/cn';
import { Button } from './button';
import { backdropStyle, OverlayViewport } from './overlay';
import type { ReactNode } from 'react';

const widths = {
  sm: 'md:w-[min(25rem,92vw)]',
  md: 'md:w-[min(34rem,92vw)]',
  lg: 'md:w-[min(42rem,92vw)]',
  xl: 'md:w-[min(56rem,94vw)]',
};

interface SurfaceProps {
  title: ReactNode;
  headerContent?: ReactNode;
  children: ReactNode;
  description?: ReactNode;
  footer?: ReactNode;
  size?: keyof typeof widths;
  closeLabel?: ReactNode;
  className?: string;
  bodyClassName?: string;
  backdropClassName?: string;
  placement?: 'edge' | 'centered';
}

function Surface({
  title,
  headerContent,
  children,
  description,
  footer,
  size = 'lg',
  closeLabel = '收起',
  className,
  bodyClassName,
  backdropClassName,
  placement = 'edge',
}: SurfaceProps) {
  return (
    <BaseDrawer.Portal>
      <BaseDrawer.Backdrop className={cn(backdropStyle, backdropClassName)} />
      <BaseDrawer.VirtualKeyboardProvider>
        <BaseDrawer.Viewport
          render={<OverlayViewport />}
          className="pointer-events-none fixed inset-0 z-50"
        >
          <BaseDrawer.Popup
            render={<PaperSurface />}
            className={cn(
              'pointer-events-auto border-ink/20 absolute inset-x-0 bottom-0 flex max-h-[calc(var(--overlay-viewport-height,100dvh)*0.88)] flex-col border-t shadow-2xl md:inset-y-0 md:right-0 md:left-auto md:h-full md:max-h-full md:border-t-0 md:border-l',
              'translate-x-(--drawer-swipe-movement-x) translate-y-(--drawer-swipe-movement-y) motion-safe:transition-[translate,opacity] motion-safe:duration-200 data-swiping:transition-none data-starting-style:translate-y-full data-ending-style:translate-y-full md:data-starting-style:translate-y-0 md:data-ending-style:translate-y-0 md:data-starting-style:translate-x-full md:data-ending-style:translate-x-full',
              widths[size],
              placement === 'centered' &&
                'md:fixed md:inset-[50%_auto_auto_50%] md:h-[min(48rem,94dvh)] md:max-h-[94dvh] md:w-[min(42rem,94vw)] md:-translate-1/2 md:rounded-md md:border md:data-starting-style:opacity-0 md:data-ending-style:opacity-0',
              className,
            )}
          >
            <header className="border-ink/15 shrink-0 border-b border-dashed pt-3 pr-[max(env(safe-area-inset-right),1rem)] pb-3 pl-[max(env(safe-area-inset-left),1rem)] md:pt-[max(var(--app-safe-top),1.25rem)] md:pr-[max(env(safe-area-inset-right),1.25rem)] md:pl-5">
              <div className="flex items-center justify-between gap-3">
                <BaseDrawer.Title
                  className={
                    headerContent ? 'sr-only' : 'text-lg font-semibold'
                  }
                >
                  {title}
                </BaseDrawer.Title>
                {headerContent}
                {closeLabel && (
                  <BaseDrawer.Close render={<Button variant="secondary" />}>
                    {closeLabel}
                  </BaseDrawer.Close>
                )}
              </div>
              {description && (
                <BaseDrawer.Description
                  render={<div />}
                  className="text-ink-secondary mt-2 text-sm leading-6"
                >
                  {description}
                </BaseDrawer.Description>
              )}
            </header>
            <BaseDrawer.Content
              className={cn(
                'battle-scroll min-h-0 flex-1 overflow-y-auto overscroll-contain pt-4 pr-[max(env(safe-area-inset-right),1rem)] pb-[max(env(safe-area-inset-bottom),1rem)] pl-[max(env(safe-area-inset-left),1rem)] md:pr-[max(env(safe-area-inset-right),1.25rem)] md:pb-[max(env(safe-area-inset-bottom),1rem)] md:pl-5',
                bodyClassName,
              )}
            >
              {children}
            </BaseDrawer.Content>
            {footer && (
              <footer className="border-ink/15 bg-bgpaper shrink-0 border-t border-dashed px-4 pt-3 pb-[max(env(safe-area-inset-bottom),0.75rem)]">
                {footer}
              </footer>
            )}
          </BaseDrawer.Popup>
        </BaseDrawer.Viewport>
      </BaseDrawer.VirtualKeyboardProvider>
    </BaseDrawer.Portal>
  );
}

export const Drawer = {
  Root: BaseDrawer.Root,
  Trigger: BaseDrawer.Trigger,
  Close: BaseDrawer.Close,
  Surface,
};
