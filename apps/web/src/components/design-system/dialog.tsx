import { Dialog as BaseDialog } from '@base-ui/react/dialog';
import { AlertDialog as BaseAlertDialog } from '@base-ui/react/alert-dialog';
import { PaperSurface } from '@app/components/ui/PaperSurface';
import { cn } from '@app/lib/cn';
import { Button } from './button';
import { backdropStyle, OverlayViewport } from './overlay';
import type { ReactNode } from 'react';

interface SurfaceProps {
  title?: ReactNode;
  headerAction?: ReactNode;
  description?: ReactNode;
  footer?: ReactNode;
  children?: ReactNode;
  className?: string;
  initialFocus?: BaseDialog.Popup.Props['initialFocus'];
  finalFocus?: BaseDialog.Popup.Props['finalFocus'];
}

const viewportStyle =
  'pointer-events-none fixed inset-0 z-50 grid place-items-center pt-[max(var(--app-safe-top),0.75rem)] pr-[max(env(safe-area-inset-right),0.75rem)] pb-[max(env(safe-area-inset-bottom),0.75rem)] pl-[max(env(safe-area-inset-left),0.75rem)]';
const popupStyle =
  'pointer-events-auto border-ink/20 relative flex max-h-full min-h-0 w-full max-w-md flex-col border p-4 md:p-5';
const titleStyle = 'text-ink font-heading shrink-0 text-[1.35rem]';
const bodyStyle =
  'battle-scroll max-h-[min(60dvh,calc(var(--overlay-viewport-height,100dvh)-10rem))] min-h-0 overflow-x-hidden overflow-y-auto overscroll-contain';
const footerStyle = 'border-ink/15 mt-4 shrink-0 border-t border-dashed pt-3';

function Surface({
  title,
  headerAction,
  description,
  footer,
  children,
  className,
  initialFocus,
  finalFocus,
}: SurfaceProps) {
  return (
    <BaseDialog.Portal>
      <BaseDialog.Backdrop className={backdropStyle} />
      <BaseDialog.Viewport
        render={<OverlayViewport />}
        className={viewportStyle}
      >
        <BaseDialog.Popup
          render={<PaperSurface />}
          className={cn(popupStyle, className)}
          initialFocus={initialFocus}
          finalFocus={finalFocus}
        >
          {(title || headerAction) && (
            <header
              className={cn(
                'shrink-0',
                headerAction && 'flex items-center justify-between gap-3',
              )}
            >
              {title && (
                <BaseDialog.Title
                  className={cn(titleStyle, !headerAction && 'text-center')}
                >
                  {title}
                </BaseDialog.Title>
              )}
              {headerAction}
            </header>
          )}
          {description && (
            <BaseDialog.Description className="text-ink-secondary mt-2 text-sm">
              {description}
            </BaseDialog.Description>
          )}
          <div className={cn(bodyStyle, title && 'mt-3')}>{children}</div>
          {footer && <footer className={footerStyle}>{footer}</footer>}
        </BaseDialog.Popup>
      </BaseDialog.Viewport>
    </BaseDialog.Portal>
  );
}

function AlertSurface({
  title,
  description,
  footer,
  children,
  className,
  initialFocus,
  finalFocus,
}: SurfaceProps) {
  return (
    <BaseAlertDialog.Portal>
      <BaseAlertDialog.Backdrop className={backdropStyle} />
      <BaseAlertDialog.Viewport
        render={<OverlayViewport />}
        className={viewportStyle}
      >
        <BaseAlertDialog.Popup
          render={<PaperSurface />}
          className={cn(popupStyle, className)}
          initialFocus={initialFocus}
          finalFocus={finalFocus}
        >
          <BaseAlertDialog.Title className={cn(titleStyle, 'text-center')}>
            {title}
          </BaseAlertDialog.Title>
          {description && (
            <BaseAlertDialog.Description className="text-ink-secondary mt-2 text-sm">
              {description}
            </BaseAlertDialog.Description>
          )}
          <div className={cn(bodyStyle, 'mt-3')}>{children}</div>
          {footer && <footer className={footerStyle}>{footer}</footer>}
        </BaseAlertDialog.Popup>
      </BaseAlertDialog.Viewport>
    </BaseAlertDialog.Portal>
  );
}

function Frame({
  children,
  backdropClassName,
}: {
  children: ReactNode;
  backdropClassName?: string;
}) {
  return (
    <BaseDialog.Portal>
      <BaseDialog.Backdrop className={cn(backdropStyle, backdropClassName)} />
      <BaseDialog.Viewport
        render={<OverlayViewport />}
        className={viewportStyle}
      >
        {children}
      </BaseDialog.Viewport>
    </BaseDialog.Portal>
  );
}

export const Dialog = {
  Root: BaseDialog.Root,
  Trigger: BaseDialog.Trigger,
  Popup: BaseDialog.Popup,
  Title: BaseDialog.Title,
  Close: BaseDialog.Close,
  createHandle: BaseDialog.createHandle,
  Frame,
  Surface,
};
export const AlertDialog = {
  Root: BaseAlertDialog.Root,
  Trigger: BaseAlertDialog.Trigger,
  Close: BaseAlertDialog.Close,
  createHandle: BaseAlertDialog.createHandle,
  Surface: AlertSurface,
};

export function DialogActions({ children }: { children: ReactNode }) {
  return <div className="flex justify-end gap-2">{children}</div>;
}

export function DialogDismiss({ children = '收起' }: { children?: ReactNode }) {
  return (
    <BaseDialog.Close render={<Button variant="secondary" />}>
      {children}
    </BaseDialog.Close>
  );
}
