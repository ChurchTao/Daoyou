import {
  Dialog,
  DialogActions,
  DialogDismiss,
} from '@app/components/design-system/dialog';

import type { ReactNode } from 'react';
import './character-card.css';

export function CharacterCardDialog({
  title = '道友名片',
  closeLabel = '关闭名片',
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
        footer={
          <DialogActions>
            <DialogDismiss>{closeLabel}</DialogDismiss>
            {footer}
          </DialogActions>
        }
      >
        {children}
      </Dialog.Surface>
    </Dialog.Root>
  );
}
