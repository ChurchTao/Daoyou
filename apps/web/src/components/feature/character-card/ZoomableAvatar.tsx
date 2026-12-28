import { useState, type ReactNode } from 'react';
import { RoundAvatar } from '../cultivator/CultivatorAvatar';
import { CharacterCardDialog } from './CharacterCardDialog';

export function ZoomableAvatar({
  name,
  closeLabel,
  className,
  thumbnail,
  children,
}: {
  name: string;
  closeLabel: string;
  className: string;
  thumbnail: ReactNode;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <RoundAvatar
        className={className}
        action={{
          kind: 'zoom',
          label: `查看${name}的头像大图`,
          onClick: () => setOpen(true),
        }}
      >
        {thumbnail}
      </RoundAvatar>
      {open && (
        <CharacterCardDialog
          title={`${name}的头像`}
          closeLabel={closeLabel}
          onClose={() => setOpen(false)}
        >
          {children}
        </CharacterCardDialog>
      )}
    </>
  );
}
