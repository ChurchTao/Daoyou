import { Dialog } from '@app/components/design-system/dialog';
import { Button } from '@app/components/design-system/button';

import type { ReactNode, RefObject } from 'react';
import './character-card.css';

export function CharacterCardDialog({
  title = '道友名片',
  closeLabel = '关闭名片',
  onClose,
  footer,
  children,
  initialFocus,
  finalFocus,
}: {
  title?: string;
  closeLabel?: string;
  onClose: () => void;
  footer?: ReactNode;
  children: ReactNode;
  initialFocus?: RefObject<HTMLElement | null>;
  finalFocus?: RefObject<HTMLElement | null>;
}) {
  return (
    <Dialog.Root
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <Dialog.Frame>
        <Dialog.Popup
          className="character-card-dialog pointer-events-auto"
          initialFocus={initialFocus}
          finalFocus={finalFocus}
        >
          <header className="border-ink/15 flex shrink-0 items-center justify-between gap-3 border-b px-4">
            <Dialog.Title className="text-ink-secondary text-sm tracking-widest">
              {title}
            </Dialog.Title>
            <Dialog.Close
              render={<Button variant="secondary" className="min-h-11" />}
            >
              {closeLabel}
            </Dialog.Close>
          </header>
          <div className="battle-scroll min-h-0 overflow-y-auto overscroll-contain p-3 sm:p-4">
            {children}
          </div>
          {footer && (
            <footer aria-label="名片操作" className="character-card-actions">
              {footer}
            </footer>
          )}
        </Dialog.Popup>
      </Dialog.Frame>
    </Dialog.Root>
  );
}
