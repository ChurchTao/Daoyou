import { Dialog } from '@app/components/design-system/dialog';
import { Button } from '@app/components/design-system/button';

import { cn } from '@app/lib/cn';
import type { ReactNode } from 'react';

export function AdminDialog({
  open,
  onClose,
  title,
  children,
  footer,
  wide = false,
  busy = false,
  error,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
  footer?: ReactNode;
  wide?: boolean;
  busy?: boolean;
  error?: string;
}) {
  return (
    <Dialog.Root
      open={open}
      onOpenChange={(next, event) => {
        if (next) return;
        if (busy) {
          event.cancel();
          return;
        }
        onClose();
      }}
      disablePointerDismissal
    >
      <Dialog.Frame>
        <Dialog.Popup
          className={cn(
            'pointer-events-auto bg-bgpaper text-ink border-ink/20 max-h-[calc(var(--overlay-viewport-height,100dvh)*0.9)] w-full overflow-hidden border shadow-xl',
            wide ? 'max-w-4xl' : 'max-w-xl',
          )}
        >
          {open && (
            <div className="flex max-h-[calc(var(--overlay-viewport-height,100dvh)*0.9)] flex-col">
              <header className="border-ink/10 flex shrink-0 items-center justify-between gap-4 border-b px-5 py-4">
                <Dialog.Title className="text-lg font-semibold">
                  {title}
                </Dialog.Title>
                <Dialog.Close disabled={busy} render={<Button />}>
                  关闭
                </Dialog.Close>
              </header>
              <div className="battle-scroll min-h-0 overflow-y-auto overscroll-contain p-5">
                {children}
              </div>
              {error && (
                <p
                  role="alert"
                  className="text-crimson shrink-0 px-5 py-3 text-sm"
                >
                  {error}
                </p>
              )}
              {footer && (
                <footer className="border-ink/10 flex shrink-0 flex-wrap items-center justify-end gap-3 border-t px-5 py-3">
                  {footer}
                </footer>
              )}
            </div>
          )}
        </Dialog.Popup>
      </Dialog.Frame>
    </Dialog.Root>
  );
}
