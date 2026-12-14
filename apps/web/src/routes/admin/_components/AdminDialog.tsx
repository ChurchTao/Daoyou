import { Button } from '@app/components/design-system/button';
import { Dialog, DialogActions } from '@app/components/design-system/dialog';

import type { ReactNode } from 'react';

export function AdminDialog({
  open,
  onClose,
  title,
  children,
  footer,
  size = 'default',
  closeLabel = '关闭',
  busy = false,
  error,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
  footer?: ReactNode;
  size?: 'default' | 'wide' | 'full';
  closeLabel?: string;
  busy?: boolean;
  error?: string;
}) {
  return (
    <Dialog.Root
      open={open}
      busy={busy}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
    >
      <Dialog.Surface
        title={title}
        size={size}
        footer={
          <>
            {error && (
              <p role="alert" className="text-crimson mb-2 text-sm">
                {error}
              </p>
            )}
            <DialogActions>
              <Dialog.Close render={<Button variant="secondary" />}>
                {closeLabel}
              </Dialog.Close>
              {footer}
            </DialogActions>
          </>
        }
      >
        {children}
      </Dialog.Surface>
    </Dialog.Root>
  );
}
