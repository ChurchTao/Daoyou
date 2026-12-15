import { Button } from '@app/components/design-system/button';
import {
  Dialog,
  DialogActions,
  DialogDismiss,
} from '@app/components/design-system/dialog';

import type { ReactNode } from 'react';
import './character-card.css';

export function CharacterCardDialog({
  title = '道友名片',
  closeLabel,
  onClose,
  footer,
  children,
}: {
  title?: string;
  closeLabel?: string;
  onClose: () => void;
  footer?: ReactNode;
  children: ReactNode;
}) {
  return (
    <Dialog.Root
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <Dialog.Surface
        title={title}
        headerAction={
          !closeLabel && (
            <Dialog.Close
              render={<Button variant="secondary" className="min-h-11" />}
            >
              关闭
            </Dialog.Close>
          )
        }
        footer={
          closeLabel ? (
            <DialogActions>
              <DialogDismiss>{closeLabel}</DialogDismiss>
              {footer}
            </DialogActions>
          ) : (
            <div className="character-card-actions @container -mx-2 flex flex-wrap items-center justify-evenly gap-y-1 [&>[role=alert]]:order-last [&>[role=alert]]:basis-full">
              {footer}
            </div>
          )
        }
      >
        {children}
      </Dialog.Surface>
    </Dialog.Root>
  );
}
