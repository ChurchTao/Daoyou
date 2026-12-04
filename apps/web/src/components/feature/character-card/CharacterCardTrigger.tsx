import { useState, type ReactNode } from 'react';
import { PublicCharacterCardDialog } from './PublicCharacterCardDialog';

export function CharacterCardTrigger({
  id,
  name,
  children,
  onSelectFriend,
}: {
  id: string;
  name: string;
  children: ReactNode;
  onSelectFriend?: (id: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const close = () => setOpen(false);

  return (
    <>
      <button
        type="button"
        aria-label={`查看${name}的名片`}
        aria-haspopup="dialog"
        aria-expanded={open}
        className="focus-visible:outline-crimson min-w-0 cursor-pointer p-0 text-left underline-offset-2 hover:underline"
        onClick={() => setOpen(true)}
      >
        {children}
      </button>
      {open ? (
        <PublicCharacterCardDialog
          key={id}
          id={id}
          onClose={close}
          onSelectFriend={onSelectFriend}
        />
      ) : null}
    </>
  );
}
