import { ItemSlot, ItemSlotFace } from '@app/components/feature/items/ItemSlot';
import type { ComponentProps, ReactNode } from 'react';

type Slot = ComponentProps<typeof ItemSlot>;

export function AdminItemCell({
  item,
  name,
  quantityLabel,
  children,
}: {
  item: Slot['item'];
  name: string;
  quantityLabel: Slot['quantityLabel'];
  children?: ReactNode;
}) {
  return (
    <div className="flex min-w-0 items-center gap-3">
      {item && (
        <ItemSlot
          item={item}
          quantityLabel={quantityLabel}
          className="size-12 shrink-0"
          customTrigger={{
            label: `预览${name}`,
            render: (slot) => <ItemSlotFace item={slot} hideName />,
          }}
        />
      )}
      <div className="min-w-0 wrap-anywhere">
        <p className="font-semibold">{name}</p>
        {children}
      </div>
    </div>
  );
}
