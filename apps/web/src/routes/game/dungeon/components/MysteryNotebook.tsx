import { Button } from '@app/components/design-system/button';
import { Dialog } from '@app/components/design-system/dialog';
import { Textarea } from '@app/components/design-system/input';

const MAX_LENGTH = 2000;

export function MysteryNotebook({
  text,
  open,
  onOpenChange,
  onChange,
}: {
  text: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onChange: (text: string) => void;
}) {
  return (
    <Dialog.Root
      open={open}
      onOpenChange={onOpenChange}
      modal={false}
      disablePointerDismissal
    >
      <Dialog.Portal>
        <Dialog.Popup className="bg-paper border-ink/20 fixed inset-x-0 bottom-0 z-[60] grid h-[45dvh] grid-rows-[auto_minmax(0,1fr)] gap-3 border p-4 shadow-lg lg:inset-x-auto lg:right-6 lg:bottom-6 lg:h-80 lg:w-96">
          <div className="flex items-center justify-between gap-2">
            <Dialog.Title className="font-heading">笔记</Dialog.Title>
            <Dialog.Close render={<Button variant="secondary" />}>
              收起
            </Dialog.Close>
          </div>
          <Textarea
            resizable={false}
            aria-label="笔记内容"
            value={text}
            maxLength={MAX_LENGTH}
            placeholder="随手记下疑点、推断和想再查的地方……"
            onChange={(event) => onChange(event.currentTarget.value)}
          />
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
